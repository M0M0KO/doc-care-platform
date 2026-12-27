import { guideFeedback } from '../volunteer/guide.js';
import {
  basisField,
  bindBasis,
  bindPlanFields,
  planFields,
  readPlanItems,
} from './care-review-fields.js';
import { registerCareDecisions } from './care-review-decision.js';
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
  scheduleCarePlan,
  sourceKey,
  sourceName,
  waitingFeedback,
} from './care-review.js';

function scheduleLabel(plan, { h, t }) {
  if (!plan.seriesId) return '';
  const interval =
    plan.seriesEvery === 1
      ? t('每天', 'Daily')
      : t('每 ' + plan.seriesEvery + ' 天', 'Every ' + plan.seriesEvery + ' days');
  return `<small class="care-series">${h(interval)} · ${h(plan.seriesStart)} – ${h(plan.seriesEnd)} · ${h(t('共 ' + plan.seriesCount + ' 次', plan.seriesCount + ' tasks'))}</small>`;
}

export function careThread(plan, ui, professional = false) {
  const { h, t, tag } = ui;
  // Refer to the shared instructions, never the first day's private feedback or later edits.
  const schedule = professional ? '' : scheduleLabel(plan, ui);
  const origin =
    plan.seriesId &&
    plan.id !== plan.seriesId &&
    state.personalCarePlans.find(
      (p) => p.patientId === plan.patientId && p.id === plan.seriesId && p.seriesId === plan.seriesId,
    )?.reviews?.[0];
  const reviews = origin?.decision === 'add' ? [origin, ...(plan.reviews || [])] : plan.reviews || [];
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
      <p>${h(r.text)}</p>${professional && guideFeedback(r, t) ? `<small>${h(guideFeedback(r, t))}</small>` : ''} </div>`;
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
    const source = professional
      ? h(sourceName(r.basis, t)) +
        (['assessment', 'call'].includes(r.basis.kind) ? ' ' + h(r.basis.id) : '')
      : '';
    if (professional && r.decision === 'add' && !r.reply) {
      return `<small class="v-muted" data-care-review="${h(r.id)}">${h(r.by)} · ${h(scheduledTime(r.at))} · ${t('计划依据', 'Plan basis')} · ${source}</small>`;
    }
    const basis = professional ? `<small>${t('复核依据', 'Based on')} · ${source}</small>` : '';
    return `<div class="care-message care-reply" data-care-review="${h(r.id)}"><b>${decision}</b> · ${h(r.by)} · ${h(scheduledTime(r.at))}
      ${diff}${basis}${r.reply ? `<p>${h(r.reply)}</p>` : ''}</div>`;
  }
  if (!professional && messages[0]?.decision === 'add' && !messages[0].reply) messages.shift();
  if (!messages.length) return schedule ? `<div class="care-thread">${schedule}</div>` : '';
  const recent = messages.splice(messages.at(-1)?.feedbackId ? -2 : -1);
  return `<div class="care-thread">${schedule}${recent.map(line).join('')}${messages.length ? `<details><summary>${t('查看此前记录', 'View earlier entries')}</summary>${messages.map(line).join('')}</details>` : ''}</div>`;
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
    duplicate: [
      '安排与已有记录重复，请调整时间或内容。',
      'A task already exists for this date and time.',
    ],
    repeat: ['请选择涵盖 2 至 90 次安排的结束日期。', 'Choose an end date for 2–90 occurrences.'],
    owner: [
      '请核对当前负责人与下次复核人，确认均为在岗工作人员。',
      'Check the assigned reviewer and the next reviewer are available.',
    ],
    open: [
      '同一依据已有后续复核，请从患者档案继续复核。',
      'There is an open review for this source. Continue from the patient file.',
    ],
    decision: [
      '请核对决定、说明和确认项，复核日期应在今天之后。',
      'Check the decision, rationale and confirmation. Use a future review date.',
    ],
  };
  const decisions = registerCareDecisions(ui, errors);
  let reviewContext = null;
  function open(id, adjust = false) {
    const p = current(),
      actor = signedInStaff();
    if (!eligible(p) || !actor) return;
    const plan = id && find(p, id);
    if (id && !plan) return;
    const pending = waitingFeedback(plan);
    const assigned = pending && state.taskAssignments?.['FEED-' + plan.id + '-' + pending.id];
    if (assigned?.staffRef && assigned.staffRef !== actor.ref) {
      legacyHooks.toast(
        t('请由当前负责人回复或先完成交接。', 'The assigned reviewer must reply or hand off the task.'),
      );
      return;
    }
    const sources = careSources(state, p, plan);
    const selected = pending ? sourceKey(sources[0]) : 'manual';
    const editing = plan && canAdjust(plan, today());
    const disposition = plan
      ? field(
          t('复核结果', 'Decision'),
          `<select name="decision">${opt('keep', t('维持原安排', 'Keep plan'))}${editing ? opt('adjust', t('调整本次安排', 'Change this task')) : ''}</select>`,
        )
      : '';
    const fields = plan
      ? `<div class="v-stack" data-plan-fields hidden>
      ${field(t('照护事项', 'Care task'), input('title', plan.title, 'required maxlength="150" disabled'))}
      <div class="v-two">${field(t('日期', 'Date'), date('date', plan.date, 'readonly'))}${field(t('时间', 'Time'), input('time', plan.time, 'type="time" required disabled'))}</div>
    </div>`
      : planFields(ui, today());
    modal(
      plan ? t('复核照护计划', 'Review care plan') : t('制定照护计划', 'Create a care plan'),
      `<form class="v-stack care-review-form" id="care-plan-review" data-ui-form="careReview" data-patient="${h(p.id)}" data-id="${h(id)}" data-version="${planVersion(plan)}">
      <strong>${h(ui.patientOption(p.id))} · ${h(actor.name)}</strong>
      ${plan ? `<div class="care-message">${h(plan.date)} · ${h(planCaption(plan))}${pending ? `<p>${t('家属反馈', 'Family feedback')} · ${h(pending.text)}</p>` : ''}</div>` : ''}
      ${disposition}${fields}
      ${basisField(ui, sources, selected, !plan)}
      ${plan && !editing ? `<small>${t('已完成或往日事项保留原记录。如需新安排，请另外添加。', 'Completed and past tasks stay on file. Add a separate task if needed.')}</small>` : ''}
      ${field(plan ? t('给家属的答复', 'Reply to the family') : t('给家属的说明（选填）', 'Note to family (optional)'), area('reply', '', '', `maxlength="500" ${plan ? 'required' : ''}`))}
      </form>`,
      'care-plan-review',
      plan ? t('确认并答复', 'Confirm and reply') : t('保存到家属清单', 'Save to family checklist'),
    );
    const form = dialog.querySelector('#care-plan-review');
    reviewContext = { form, sources, actor: actor.ref, patientId: p.id, id, version: planVersion(plan) };
    bindBasis(form, sources, ui);
    if (!plan) bindPlanFields(form, ui);
    if (editing) {
      form.elements.decision.onchange = () => {
        const keep = form.elements.decision.value === 'keep';
        form.querySelector('[data-plan-fields]').hidden = keep;
        form.elements.title.disabled = form.elements.time.disabled = keep;
      };
      if (adjust) {
        form.elements.decision.value = 'adjust';
        form.elements.decision.onchange();
      }
    }
  }
  handlers.plan = () => open('');
  handlers['care-review'] = (id, button) => open(id, button?.hasAttribute('data-plan-adjust'));
  forms.careReview = (form, v) => {
    const p = current();
    if (!p || p.id !== form.dataset.patient || form.id !== 'care-plan-review' || !dialog.open) return;
    const actor = signedInStaff();
    if (
      reviewContext?.form !== form ||
      reviewContext.actor !== actor?.ref ||
      reviewContext.patientId !== p.id
    )
      return;
    const { id, version } = reviewContext;
    const expectedBasis = reviewContext.sources.find((row) => sourceKey(row) === v('basis'));
    if (v('basis') !== 'manual' && !expectedBasis) return error(t(...errors.basis));
    const values = {
      id,
      version,
      decision: id ? v('decision') : 'add',
      title: v('title'),
      date: v('date'),
      time: v('time'),
      basis: v('basis'),
      expectedBasis,
      repeat: v('repeat'),
      until: v('until'),
      source: v('source'),
      reply: v('reply'),
    };
    const problem = id
      ? reviewPlan(state, p, actor, values)
      : scheduleCarePlan(state, p, actor, values, readPlanItems(form));
    if (problem) return error(t(...errors[problem]));
    reviewContext = null;
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(
      id
        ? t('复核结果已写入家属清单', 'Review saved to the family checklist')
        : t('照护计划已加入家属清单', 'Care plan added to the family checklist'),
    );
  };
  return function careDesk(p) {
    const stamp = today();
    const rows = state.personalCarePlans
      .filter((plan) => plan.patientId === p.id)
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    if (!rows.length && !eligible(p) && !p.careDecisions?.length) return '';
    const active = rows.filter((r) => r.date === stamp);
    const past = rows.filter((r) => r.date < stamp).reverse();
    const future = rows.filter((r) => r.date > stamp);
    const next = active.length ? [] : future.filter((r) => r.date === future[0].date);
    const later = future.slice(next.length);
    const replies = past.filter(waitingFeedback);
    const history = past.filter((r) => !waitingFeedback(r));
    const pending = rows.filter(waitingFeedback).length;
    const editable = eligible(p) && signedInStaff();
    function row(r) {
      const dateLabel = r.date === stamp ? t('今天', 'Today') : r.date;
      const adjust = !waitingFeedback(r) && canAdjust(r, stamp);
      const updateLabel = waitingFeedback(r)
        ? t('复核并答复', 'Review and reply')
        : adjust
          ? t('调整本次', 'Edit task')
          : t('复核计划', 'Review task');
      return `<article class="v-line care-plan-row"><div class="v-between">
        <div><b>${h(dateLabel)} · ${h(planCaption(r))}</b>
          ${scheduleLabel(r, ui)}
          ${!r.seriesId && !r.reviews?.length ? `<p class="v-muted">${h([r.source, r.operator].filter(Boolean).join(' · '))}</p>` : ''}</div>
        <div class="v-row">${r.completed ? tag(t('已完成', 'Done')) : editable && r.date === stamp ? btn('check', t('标记完成', 'Mark done'), action('done', r.id), 'soft') : ''}
        ${editable ? btn('edit', updateLabel, action('care-review', r.id) + (adjust ? ' data-plan-adjust' : ''), waitingFeedback(r) ? 'solid' : 'plain') : ''}</div></div>
        ${careThread(r, ui, true)}</article>`;
    }
    const done = active.filter((r) => r.completed).length;
    const progress = active.length
      ? tag(t(`今天已完成 ${done} / ${active.length}`, `Today · ${done} / ${active.length} done`))
      : '';
    const create = editable
      ? btn(
          'plus',
          active.length || next.length
            ? t('新增照护事项', 'Add care tasks')
            : t('制定照护计划', 'Create care plan'),
          action('plan'),
          'solid',
        )
      : '';
    const empty =
      active.length || next.length
        ? ''
        : `<p class="v-muted">${!editable && eligible(p) ? t('暂无安排，照护计划由工作人员制定。', 'No tasks scheduled. Staff can create a care plan here.') : t('暂无待执行的照护安排。', 'No upcoming care tasks.')}</p>`;
    return `<section class="v-box v-stack" id="care-desk"><div class="v-between"><h2>${icon('calendar')}${t('个性化照护计划', 'Personal care plan')}</h2>
    <div class="v-row">${progress}${pending ? tag(t(`${pending} 条反馈待回复`, `${pending} awaiting reply`), 'warm') : ''}${create}</div></div>
    ${replies.map(row).join('')}${empty}${active.map(row).join('')}${next.map(row).join('')}
    ${later.length ? ui.more(t(`后续安排（${later.length}）`, `Later tasks (${later.length})`), later.map(row).join(''), false, 'calendar') : ''}
    ${history.length ? ui.more(t(`以往安排（${history.length}）`, `Previous tasks (${history.length})`), history.map(row).join(''), false, 'time') : ''}
    ${decisions(p)}</section>`;
  };
}
