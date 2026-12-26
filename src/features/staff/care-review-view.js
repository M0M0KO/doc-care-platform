import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { eligible, scheduledTime, workTime } from './schedule.js';
import {
  canAdjust,
  careSources,
  planCaption,
  planVersion,
  reviewPlan,
  sourceKey,
  sourceName,
  waitingFeedback,
} from './care-review.js';

export function careThread(plan, ui, professional = false) {
  const { h, t, tag } = ui;
  const reviews = plan.reviews || [];
  const notes = (plan.feedback || []).map((row) => ({ ...row, message: true }));
  // Reviews and replies can share a minute. Follow the feedback link to retain their order.
  const messages = [];
  for (const r of reviews) {
    const note = notes.find((n) => n.id === r.feedbackId);
    if (note) messages.push(note);
    messages.push(r);
  }
  const pending = waitingFeedback(plan);
  if (pending) messages.push({ ...pending, message: true });
  function line(r) {
    if (r.message)
      return `<div class="care-message">
      <b>${t('家属反馈', 'Family feedback')}</b> ${h(scheduledTime(r.at))} ${r.id === pending?.id ? tag(t('待回复', 'Awaiting reply'), 'warm') : ''}
      <p>${h(r.text)}</p></div>`;
    const decision =
      r.decision === 'keep'
        ? t('维持原安排', 'Plan unchanged')
        : r.decision === 'adjust'
          ? t('已调整安排', 'Plan updated')
          : t('新增安排', 'Task added');
    const diff =
      r.decision === 'adjust'
        ? `<p>${h(planCaption(r.before))} → <strong>${h(planCaption(r.after))}</strong></p>`
        : '';
    const basis = professional
      ? `<small>${t('复核依据', 'Based on')} · ${h(sourceName(r.basis, t))} ${r.basis.kind === 'assessment' || r.basis.kind === 'call' ? h(r.basis.id) : ''}</small>`
      : '';
    return `<div class="care-message care-reply"><b>${decision}</b> · ${h(r.by)} · ${h(scheduledTime(r.at))}
      ${diff}${basis}${r.reply ? `<p>${h(r.reply)}</p>` : ''}</div>`;
  }
  if (!professional && messages[0]?.decision === 'add' && !messages[0].reply) messages.shift();
  if (!messages.length) return '';
  const recent = messages.splice(messages.at(-1)?.feedbackId ? -2 : -1);
  return `<div class="care-thread">${recent.map(line).join('')}${messages.length ? `<details><summary>${t('查看此前记录', 'View earlier entries')}</summary>${messages.map(line).join('')}</details>` : ''}</div>`;
}

export function registerCareReview(ui) {
  const {
    h,
    t,
    tag,
    btn,
    action,
    icon,
    field,
    date,
    input,
    area,
    modal,
    handlers,
    forms,
    opt,
    error,
    signedInStaff,
  } = ui;
  const today = () => workTime().slice(0, 10);
  const current = () =>
    currentRoute() === 'work-patient' &&
    ui.staff() &&
    state.patients.find((p) => p.id === state.staffWorkspace.patientId);
  const find = (p, id) => state.personalCarePlans.find((x) => x.patientId === p.id && x.id === id);
  const errors = {
    unavailable: ['记录已更新，请重新打开。', 'The record changed. Reopen it.'],
    locked: ['已完成或往日事项请保留原安排。', 'Keep completed or past tasks unchanged.'],
    basis: [
      '请选取可核对的记录，或填写其他已核实依据。',
      'Select a reviewed record or enter a verified source.',
    ],
    fields: ['请核对事项、日期和时间。', 'Check the task, date and time.'],
    unchanged: ['内容未变化，请选择维持原安排。', 'Nothing changed. Select Keep plan.'],
    reply: ['请填写给家属的答复。', 'Write a reply to the family.'],
    duplicate: ['已有相同记录，请勿重复提交。', 'This entry already exists.'],
  };
  function open(id) {
    const p = current(),
      actor = signedInStaff();
    if (!eligible(p) || !actor) return;
    const plan = id && find(p, id);
    if (id && !plan) return;
    const pending = waitingFeedback(plan);
    const sources = careSources(state, p, plan);
    const selected = pending ? sourceKey(sources[0]) : 'manual';
    const editing = plan && canAdjust(plan, today());
    const disposition = plan
      ? field(
          t('复核结果', 'Decision'),
          `<select name="decision">${opt('keep', t('维持原安排', 'Keep plan'))}${editing ? opt('adjust', t('调整本次安排', 'Change this task')) : ''}</select>`,
        )
      : '';
    const fields = `<div class="v-stack" data-plan-fields ${plan ? 'hidden' : ''}>
      ${field(t('要做什么？', 'What needs doing?'), input('title', plan?.title || '', 'required maxlength="150"' + (plan ? ' disabled' : '')))}
      <div class="v-two">${field(t('日期', 'Date'), date('date', plan?.date || today(), plan ? 'readonly' : `required min="${today()}"`))}${field(t('时间', 'Time'), input('time', plan?.time || '', 'type="time" required' + (plan ? ' disabled' : '')))}</div>
    </div>`;
    modal(
      plan ? t('复核照护计划', 'Review care plan') : t('安排照护', 'Add a care task'),
      `<form class="v-stack care-review-form" id="care-plan-review" data-ui-form="careReview" data-patient="${h(p.id)}" data-id="${h(id)}" data-version="${planVersion(plan)}">
      <strong>${h(ui.patientOption(p.id))} · ${h(actor.name)}</strong>
      ${plan ? `<div class="care-message">${h(plan.date)} · ${h(planCaption(plan))}${pending ? `<p>${t('家属反馈', 'Family feedback')} · ${h(pending.text)}</p>` : ''}</div>` : ''}
      ${field(t('复核依据', 'Basis for review'), `<select name="basis">${sources.map((s) => opt(sourceKey(s), sourceName(s, t) + (s.kind === 'feedback' ? '' : ' · ' + s.id), selected)).join('')}${opt('manual', t('其他已核实依据', 'Other verified source'), selected)}</select>`)}
      <div data-plan-source ${pending ? 'hidden' : ''}>${field(t('个人计划来源', 'Plan source'), input('source', '', 'required maxlength="150"' + (pending ? ' disabled' : '')))}</div>
      ${disposition}${fields}
      ${plan && !editing ? `<small>${t('已完成或往日事项保留原记录。如需新安排，请另外添加。', 'Completed and past tasks stay on file. Add a separate task if needed.')}</small>` : ''}
      ${field(plan ? t('给家属的答复', 'Reply to the family') : t('给家属的说明（选填）', 'Note to family (optional)'), area('reply', '', t('说明安排及原因，不提供诊疗建议。', 'Explain the plan without giving medical advice.'), `maxlength="500" ${plan ? 'required' : ''}`))}
      <small>${t('家属可在清单中看到安排、说明和复核人。', 'Families see the task, reply and reviewer in their checklist.')}</small></form>`,
      'care-plan-review',
      plan ? t('确认并答复', 'Confirm and reply') : t('保存安排', 'Save task'),
    );
    const form = dialog.querySelector('#care-plan-review');
    form.elements.basis.onchange = () => {
      const manual = form.elements.basis.value === 'manual';
      form.querySelector('[data-plan-source]').hidden = !manual;
      form.elements.source.disabled = !manual;
    };
    if (editing)
      form.elements.decision.onchange = () => {
        const keep = form.elements.decision.value === 'keep';
        form.querySelector('[data-plan-fields]').hidden = keep;
        form.elements.title.disabled = form.elements.time.disabled = keep;
      };
  }
  handlers.plan = () => open('');
  handlers['care-review'] = (id) => open(id);
  forms.careReview = (form, v) => {
    const p = current();
    if (!p || p.id !== form.dataset.patient || form.id !== 'care-plan-review' || !dialog.open) return;
    const { id, version } = form.dataset;
    const problem = reviewPlan(state, p, signedInStaff(), {
      id,
      version,
      decision: id ? v('decision') : 'add',
      title: v('title'),
      date: v('date'),
      time: v('time'),
      basis: v('basis'),
      source: v('source'),
      reply: v('reply'),
    });
    if (problem) return error(t(...errors[problem]));
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(
      id
        ? t('复核结果已写入家属清单', 'Review saved to the family checklist')
        : t('已保存照护安排', 'Task saved'),
    );
  };
  return function careDesk(p) {
    const stamp = today();
    const rows = state.personalCarePlans
      .filter((plan) => plan.patientId === p.id)
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    if (!rows.length) return '';
    const active = rows.filter((r) => r.date === stamp || waitingFeedback(r));
    const remaining = rows.filter((r) => r.date !== stamp && !waitingFeedback(r)).reverse();
    const pending = active.filter(waitingFeedback).length;
    const editable = eligible(p) && signedInStaff();
    function row(r) {
      const dateLabel = r.date === stamp ? t('今天', 'Today') : r.date;
      return `<article class="v-line care-plan-row"><div class="v-between">
        <div><b>${h(dateLabel)} · ${h(planCaption(r))}</b>
          ${!r.reviews?.length ? `<p class="v-muted">${h([r.source, r.operator].filter(Boolean).join(' · '))}</p>` : ''}</div>
        <div class="v-row">${r.completed ? tag(t('已记完成', 'Done')) : editable && r.date === stamp ? btn('check', t('已完成', 'Mark done'), action('done', r.id), 'soft') : ''}
        ${editable ? btn('edit', waitingFeedback(r) ? t('复核并答复', 'Review and reply') : t('复核计划', 'Review task'), action('care-review', r.id), waitingFeedback(r) ? 'solid' : 'plain') : ''}</div></div>
        ${careThread(r, ui, true)}</article>`;
    }
    return `<section class="v-box v-stack" id="care-desk"><div class="v-between"><h2>${icon('calendar')}${t('个性化照护计划', 'Personal care plan')}</h2>
    ${pending ? tag(t(`${pending} 条反馈待回复`, `${pending} awaiting reply`), 'warm') : ''}</div>
    ${active.map(row).join('')}${remaining.length ? `<details><summary>${t('其他日期', 'Other dates')} (${remaining.length})</summary>${remaining.map(row).join('')}</details>` : ''}</section>`;
  };
}
