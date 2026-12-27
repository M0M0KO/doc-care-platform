import { dialog } from '../../core/dom.js';
import { currentRoute } from '../../core/navigation.js';
import { legacyHooks } from '../../core/hooks.js';
import { state } from '../../data/store.js';
import { onLeave } from '../coordination/admin-ops.js';
import { eligible, scheduledTime, workTime } from './schedule.js';
import {
  canAdjust,
  careDecisionOwner,
  careSources,
  openCareDecisions,
  planCaption,
  planVersion,
  saveCareDecision,
  sourceKey,
  sourceName,
} from './care-review.js';
import { basisField, bindBasis, repeatFields, bindRepeat } from './care-review-fields.js';

const decisions = {
  keep: ['维持现有照护', 'Maintain care'],
  adjust: ['调整照护安排', 'Adjust care'],
  defer: ['暂缓调整', 'Defer change'],
};

export function registerCareDecisions(ui, errors) {
  const {
    h,
    t,
    field,
    area,
    input,
    opt,
    tick,
    date,
    action,
    btn,
    tag,
    handlers,
    modal,
    error,
    signedInStaff,
    staffMembers,
  } = ui;
  const today = () => workTime().slice(0, 10);
  const members = () => staffMembers().filter((m) => !onLeave(state, m.ref));
  const assigned = (r) => members().find((m) => m.ref === careDecisionOwner(state, r));
  const current = () =>
    ['work-patient', 'work-integrations', 'work-reports'].includes(currentRoute()) &&
    ui.staff() &&
    signedInStaff() &&
    state.patients.find((p) => p.id === state.staffWorkspace.patientId);
  const label = (d) => t(...decisions[d]);
  let snapshot = null;
  function open(id, basis = '', previousId = '') {
    const p = current();
    if (!eligible(p) || p.id !== id) return;
    const actor = signedInStaff(),
      sources = careSources(state, p);
    const openRows = openCareDecisions(p);
    const prior = previousId
      ? openRows.find((r) => r.id === previousId)
      : openRows.find((r) => sourceKey(r.basis) === basis);
    if (previousId && !prior) return;
    const previousOwner = prior && assigned(prior);
    if (previousOwner && actor.ref !== previousOwner.ref) {
      legacyHooks.toast(
        t('请由当前负责人复核，或先转派。', 'The current owner must review or reassign this task.'),
      );
      return;
    }
    if (!basis && prior) basis = sourceKey(prior.basis);
    const selected = sources.some((s) => sourceKey(s) === basis) ? basis : 'manual';
    if (basis && selected === 'manual' && !prior) return;
    const plans = state.personalCarePlans
      .filter((a) => a.patientId === id && canAdjust(a, today()))
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const versions = new Map(plans.map((x) => [x.id, planVersion(x)]));
    const tomorrow = workTime(Date.now() + 86400000).slice(0, 10);
    modal(
      t('照护复核与下一步', 'Care review and next steps'),
      `<form class="v-stack care-review-form" id="care-decision-form" data-ui-form="careDecision" data-patient="${h(p.id)}">
        <strong>${h(ui.patientOption(p.id))} · ${h(actor.name)}</strong>
        ${
          prior
            ? `<div class="care-message"><b>${t('上次决定', 'Previous decision')} · ${label(prior.decision)}</b>
          <p>${h(sourceName(prior.basis, t))}</p><p>${h(prior.note)}</p>
          <small>${t('复核日期', 'Review date')} · ${h(prior.nextReview)}</small></div>`
            : ''
        }
        ${basisField(ui, sources, selected)}
        ${field(
          t('本次决定', 'Decision'),
          ui.select(
            'decision',
            Object.entries(decisions).map(([k, v]) => [k, ...v]),
          ),
        )}
        <div class="v-stack" data-decision-plan hidden>
          ${field(t('调整哪项安排？', 'Which task?'), `<select name="planId">${opt('', t('新增照护安排', 'Add a care task'))}${plans.map((a) => opt(a.id, a.date + ' · ' + planCaption(a))).join('')}</select>`)}
          ${field(t('照护事项', 'Care task'), input('title', '', 'required maxlength="150"'))}
          <div class="v-two">${field(t('执行日期', 'Task date'), date('date', today(), `required min="${today()}"`))}${field(t('时间', 'Time'), input('time', '', 'type="time" required'))}</div>
          ${repeatFields(ui)}
          ${field(t('给家属的说明', 'Explanation for family'), area('reply', '', t('在家属清单中显示。', 'Shown in the family checklist.'), 'required maxlength="500"'))}
          <small>${t('修改原安排只影响选中日期。如有待回复的反馈，上述说明同时答复该反馈。', 'Only the selected date changes. This message also answers any pending feedback for that task.')}</small>
        </div>
        ${field(t('复核说明（仅团队可见）', 'Internal rationale'), area('note', '', t('记录依据、判断和下次需要核实的问题。', 'Record the reason and what to check next.'), 'required maxlength="500"'))}
        <div class="v-two">
          ${field(
            t('下次复核负责人', 'Next reviewer'),
            `<select name="owner" required>${members()
              .map((m) => opt(m.ref, m.name, actor.ref))
              .join('')}</select>`,
          )}
          ${field(t('下次复核日期', 'Next review date'), date('nextReview', '', `required min="${tomorrow}"`))}
        </div>
        <small>${t('维持或暂缓均保留原清单。安排复核不会自动预约电话。', 'Maintaining or deferring leaves the checklist unchanged. The review does not book a call.')}</small>
        ${tick('confirmed', t('我已核对依据、照护决定和复核日期。', 'I checked the source, decision and next review date.'))}
      </form>`,
      'care-decision-form',
      t('确认复核', 'Confirm review'),
    );
    const form = dialog.querySelector('#care-decision-form'),
      c = form.elements;
    snapshot = {
      form,
      patientId: p.id,
      actor: actor.ref,
      previousId: prior?.id || '',
      count: p.careDecisions?.length || 0,
      sources,
      versions,
    };
    bindBasis(form, sources, ui);
    const group = form.querySelector('[data-decision-plan]');
    const update = bindRepeat(form, ui, () => c.decision.value === 'adjust' && !c.planId.value);
    c.decision.onchange = () => {
      group.hidden = c.decision.value !== 'adjust';
      for (const f of group.querySelectorAll('input,select,textarea')) f.disabled = group.hidden;
      update();
    };
    c.planId.onchange = () => {
      const picked = plans.find((a) => a.id === c.planId.value);
      c.title.value = picked?.title || '';
      c.time.value = picked?.time || '';
      c.date.value = picked?.date || today();
      c.date.readOnly = !!picked;
      update();
    };
    c.decision.onchange();
  }

  handlers['care-decision'] = (id) => open(current()?.id, '', id);
  ui.openCareDecision = open;
  ui.forms.careDecision = (form, v) => {
    const p = current(),
      s = snapshot;
    if (
      !s ||
      !p ||
      !dialog.open ||
      form !== s.form ||
      p.id !== s.patientId ||
      p.id !== form.dataset.patient ||
      signedInStaff()?.ref !== s.actor
    )
      return;
    const planId = v('planId');
    const expectedBasis = s.sources.find((row) => sourceKey(row) === v('basis'));
    if (v('basis') !== 'manual' && !expectedBasis) return error(t(...errors.basis));
    const issue = saveCareDecision(state, p.id, signedInStaff(), staffMembers(), {
      previousId: s.previousId,
      count: s.count,
      decision: v('decision'),
      basis: v('basis'),
      source: v('source'),
      expectedBasis,
      planId,
      version: s.versions.get(planId),
      title: v('title'),
      date: v('date'),
      time: v('time'),
      repeat: v('repeat'),
      until: v('until'),
      reply: v('reply'),
      owner: v('owner'),
      nextReview: v('nextReview'),
      note: v('note'),
      confirmed: v('confirmed') === 'on',
    });
    if (issue) return error(t(...errors[issue]));
    snapshot = null;
    ui.commitWork(t('已保存照护决定和下次复核日期', 'Saved the care decision and next review date'));
    const workspace = document.getElementById('agent-workspace');
    if (workspace) workspace.open = true;
  };
  return (p) => {
    const canEdit = eligible(p) && signedInStaff();
    const pending = openCareDecisions(p),
      ids = new Set(pending.map((r) => r.id));
    const closed = (p.careDecisions || []).filter((r) => !ids.has(r.id)).reverse();
    if (!canEdit && !pending.length && !closed.length) return '';
    const entry = (r, active) => {
      const member = active && assigned(r);
      const name = active ? member?.name || t('待分配', 'Unassigned') : r.ownerName;
      const due =
        r.nextReview < today()
          ? t('已逾期', 'Overdue')
          : r.nextReview === today()
            ? t('今天', 'Today')
            : '';
      const task =
        r.planId && state.personalCarePlans.find((a) => a.patientId === p.id && a.id === r.planId);
      return `<article class="care-message review-decision">
        <div class="v-between"><b>${label(r.decision)} · ${h(sourceName(r.basis, t))}</b>${active && due ? tag(due, 'warm') : ''}</div>
        <small>${h(scheduledTime(r.at))} · ${h(r.by)} · ${t('仅团队可见', 'Internal')}</small><p>${h(r.note)}</p>
        ${task ? `<p>${t('关联事项', 'Linked task')} · ${h(task.date)} · ${h(planCaption(task))}</p>` : ''}
        <div class="v-between"><span>${active ? t('下次复核', 'Next review') : t('已复核', 'Reviewed')} · ${h(r.nextReview)} · ${h(name)}</span>
        ${active && canEdit && (!member || canEdit.ref === member.ref) ? btn('check', t('继续复核', 'Review again'), action('care-decision', r.id), 'soft') : ''}</div>
      </article>`;
    };
    return `<div class="v-stack" id="care-decisions"><div class="v-between"><strong>${t('照护决定与下次复核', 'Decisions and next reviews')}</strong>
     ${canEdit ? btn('edit', t('新增照护复核', 'Review care'), action('care-decision'), 'soft') : ''}</div>
     ${pending.map((r) => entry(r, true)).join('')}
     ${closed.length ? ui.more(t('以往复核', 'Earlier reviews'), closed.map((r) => entry(r, false)).join(''), false, 'time') : ''}</div>`;
  };
}
