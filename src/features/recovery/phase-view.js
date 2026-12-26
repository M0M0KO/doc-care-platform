import { state } from '../../data/store.js';
import { dialog } from '../../core/dom.js';
import { currentRoute } from '../../core/navigation.js';
import { onLeave } from '../coordination/admin-ops.js';
import { eligible, workTime, timelineStamp, appointment, scheduledTime } from '../staff/schedule.js';
import { surveyText } from '../volunteer/survey.js';
import { phaseTitle } from './model.js';
import {
  anchors,
  callKey,
  canConfirmPhase,
  phaseRows,
  savePhasePlan,
  stagePeriods,
  stageWindows,
} from './phases.js';

const stageName = (row, t) =>
  row.phase === 'annual'
    ? t(`第 ${row.months / 12} 年`, `Year ${row.months / 12}`)
    : phaseTitle(row.phase, t);
const caption = {
  upcoming: ['未到期', 'Upcoming'],
  due: ['待随访', 'Due'],
  late: ['已超窗', 'Late'],
  review: ['待核实结局', 'Confirm outcome'],
  confirmed: ['已核实', 'Confirmed'],
};
const anchorTitle = (plan, t) => t(...anchors.find(([key]) => key === plan.anchor).slice(1));
const callDay = (call) => timelineStamp(call.date).slice(0, 10);
const allow = (ui, p) =>
  ui.signedInStaff() &&
  ui.staff() &&
  eligible(p) &&
  currentRoute().startsWith('work-') &&
  (currentRoute() !== 'work-patient' || p.id === ui.ctx().patient.id);
const fullDay = () => workTime().slice(0, 10);

export function registerPhaseView(ui, openMilestone) {
  const {
    t,
    h,
    action,
    field,
    date,
    input,
    btn,
    tag,
    opt,
    tick,
    modal,
    handlers,
    staffMembers,
    signedInStaff,
  } = ui;
  const owner = (row) =>
    staffMembers().find((m) => m.ref === row.owner)?.name || t('待分配', 'Unassigned');
  const badge = (row) =>
    tag(t(...caption[row.status]), row.overdue ? 'warm' : row.status === 'upcoming' ? 'quiet' : '');
  const handoffHint = () =>
    t('请先接手该阶段待办，再核实结局。', 'Accept this milestone task before confirming its outcome.');
  const stageButton = (row) =>
    !canConfirmPhase(row, signedInStaff())
      ? `<small>${handoffHint()}</small>`
      : btn(
          'notes',
          row.call ? t('核实通话与结局', 'Check call and outcome') : t('核实阶段结局', 'Check outcome'),
          action('phase-open', row.id),
          'soft',
        );
  const details = (
    row,
  ) => `<div class="v-row"><strong>${stageName(row, t)} · ${h(row.target)}</strong>${badge(row)}</div>
    <p class="v-muted">${h(row.start)} – ${h(row.end)} · ${h(owner(row))}</p>
    ${row.call ? `<p>${t('已联系，待核实', 'Reached, outcome pending')} · ${h(scheduledTime(row.call.date))}${callDay(row.call) > row.end ? ' · ' + t('超窗联系', 'Late contact') : ''}</p>` : ''}
    ${row.milestone ? `<p>${t('实际随访', 'Follow-up')} · ${h(row.milestone.date)} · ${row.inWindow ? t('窗内', 'In window') : t('超窗', 'Late')}</p>` : ''}`;
  function shortcuts(p, row) {
    if (!allow(ui, p) || row.milestone) return '';
    if (ui.waitingContact(p)) return ui.reviewSummary(p);
    const appt = appointment(p);
    return `<div class="v-row">
    ${appt?.at ? `<span>${t('当前电话计划', 'Current call')} · ${h(scheduledTime(appt.at))}</span>` : ''}
    ${row.open && !row.call ? btn('phone', t('记录电话随访', 'Log a call'), action('follow', p.id), 'soft') : ''}
    ${!row.call ? btn('calendar', p.followUp ? t('查看或调整电话计划', 'Check or change call') : t('安排阶段电话', 'Schedule stage call'), action('phase-schedule', row.id), 'plain') : ''}</div>`;
  }
  ui.phaseItem = (row, p, calendar = false) => {
    const show = allow(ui, p) && row.open;
    return `<article class="phase-window" data-phase="${row.phase}">
        <div>${calendar ? `<b>${h(ui.patientOption(p.id))}</b>` : ''}${details(row)}</div>
        <div class="v-row">${show ? stageButton(row) : ''}${shortcuts(p, row)}</div>
      </article>`;
  };
  ui.phaseSummary = (p) => {
    if (!ui.staff() || !eligible(p)) return '';
    const plan = p.phasePlan;
    const control = allow(ui, p)
      ? btn(
          'calendar',
          plan ? t('调整阶段计划', 'Edit milestone plan') : t('设置阶段随访', 'Set up milestones'),
          action('phase-plan', p.id),
          'soft',
        )
      : '';
    if (!plan)
      return `<div class="v-between phase-setup"><span>${t('根据基准日跟进阶段结局，可与周期电话并用。', 'Use date windows to track milestones alongside repeat calls.')}</span>${control}</div>`;
    const rows = phaseRows(state, workTime(), p.id);
    if (!rows.length) return control;
    const pending = rows.filter((x) => x.open).length;
    return `<section class="phase-section"><div class="v-between"><h3>${t('阶段随访', 'Milestones')} · ${t(`${pending} 项待跟进`, `${pending} open`)}</h3>${control}</div>
      <p>${anchorTitle(plan, t)} · ${h(plan.base)} · ±${plan.window} ${t('天', 'days')}</p>
      <div class="phase-rows">${rows.map((r) => ui.phaseItem(r, p)).join('')}</div>
    </section>`;
  };
  const config = (form) => ({
    anchor: form.elements.anchor.value,
    base: form.elements.base.value,
    window: form.elements.window.value === '' ? null : Number(form.elements.window.value),
    periods: Array.from(form.querySelectorAll('[name=period]:checked'), (x) => x.value),
    owner: form.elements.owner.value,
    revision: Number(form.dataset.revision),
  });
  handlers['phase-plan'] = (id) => {
    const p = state.patients.find((x) => x.id === id);
    if (currentRoute() !== 'work-patient' || !allow(ui, p)) return;
    const plan = p.phasePlan;
    const locked = (p.milestones || []).filter((m) => m.stageId).map((m) => m.phase);
    const roster = staffMembers().filter((m) => !onLeave(state, m.ref));
    const enrolled = timelineStamp(p.enrolled).slice(0, 10);
    const base = plan?.base || enrolled || fullDay();
    const anchor = plan?.anchor || (enrolled ? 'enrolled' : 'custom');
    const initial = [plan?.owner, p.coordinator?.ref, signedInStaff().ref].find((ref) =>
      roster.some((m) => m.ref === ref),
    );
    modal(
      t('阶段随访计划', 'Milestone plan'),
      `<form id="phase-plan-form" class="v-stack" data-ui-form="phasePlan" data-patient="${h(id)}" data-revision="${plan?.revision || 0}">
      <strong>${h(ui.patientOption(id))}</strong>
      <div class="v-two">
        ${field(
          t('基准日来源', 'Reference'),
          `<select name="anchor" ${locked.length ? 'disabled' : ''}>${anchors
            .filter(([key]) => key !== 'enrolled' || enrolled)
            .map(([k, cn, en]) => opt(k, t(cn, en), anchor))
            .join('')}</select>`,
        )}
        ${field(t('基准日期', 'Reference date'), date('base', base, `required max="${fullDay()}"`))}
        ${field(t('窗口前后天数（0–14）', 'Days either side (0–14)'), input('window', plan?.window ?? 7, `type="number" required min="0" max="14" step="1" ${locked.length ? 'readonly' : ''}`))}
        ${field(t('默认负责人', 'Default owner'), `<select name="owner" required>${roster.map((m) => opt(m.ref, m.name, initial)).join('')}</select>`)}
      </div>
      <fieldset class="phase-periods"><legend>${t('跟进阶段', 'Planned milestones')}</legend>
      <div class="v-row">${stagePeriods.map((key) => tick('period', key === 'annual' ? t('第 2 年起每年', 'Yearly from year 2') : phaseTitle(key, t), `value="${key}" ${plan ? (plan.periods.includes(key) ? 'checked' : '') : key !== 'annual' ? 'checked' : ''} ${locked.includes(key) ? 'disabled' : ''}`)).join('')}</div></fieldset>
      <div class="phase-preview" aria-live="polite"></div>
      <small>${t('阶段到窗后进入待办。电话计划需另行安排，通话后仍需专业核实。已分配的待办保留当前负责人。', 'Milestones become tasks when their windows open. Schedule calls separately. A reached call still needs review. Existing assignments are kept.')}</small>
      ${locked.length ? `<small>${t('已有确认记录，基准日期、窗口及已确认的阶段已锁定。', 'The reference date, windows and confirmed periods are locked after confirmation.')}</small>` : ''}
    </form>`,
      'phase-plan-form',
      t('保存阶段计划', 'Save milestone plan'),
    );
    const form = dialog.querySelector('#phase-plan-form');
    const refresh = () => {
      const ref = form.elements.anchor.value;
      form.elements.base.readOnly = !!locked.length || ref === 'enrolled';
      if (ref === 'enrolled') form.elements.base.value = enrolled;
      const stages = stageWindows(config(form));
      form.querySelector('.phase-preview').innerHTML =
        stages
          .map(
            (s) =>
              `<div class="v-between"><b>${stageName(s, t)} · ${s.target}</b><span>${s.start} – ${s.end}</span></div>`,
          )
          .join('') ||
        t('请选择阶段，核对基准日期与窗口。', 'Choose periods and check the reference and window.');
    };
    form.oninput = refresh;
    refresh();
  };
  ui.forms.phasePlan = (form) => {
    const p = state.patients.find((x) => x.id === form.dataset.patient);
    if (
      !dialog.open ||
      form.id !== 'phase-plan-form' ||
      currentRoute() !== 'work-patient' ||
      !allow(ui, p)
    )
      return;
    const err = savePhasePlan(state, p.id, signedInStaff(), config(form), staffMembers());
    if (err)
      return ui.error(
        err === 'invalid'
          ? t(
              '请选择至少一个阶段，核对基准日、窗口与负责人。',
              'Choose one or more periods and check date, window and owner.',
            )
          : t('资料或权限已变化，请重新打开计划。', 'Information or access changed. Reopen the plan.'),
      );
    ui.commitWork(t('阶段计划已保存', 'Milestone plan saved'));
    ui.focusRecovery();
  };
  handlers['phase-schedule'] = (id) => {
    const row = phaseRows(state).find((s) => s.id === id);
    const p = row && state.patients.find((x) => x.id === row.patientId);
    if (!allow(ui, p) || row.milestone || ui.held(p)) return;
    handlers.schedule(p.id);
    const form = dialog.querySelector('#schedule-form');
    if (!form) return;
    if (!p.followUp) {
      const next = row.target + 'T' + ui.defaultCallback();
      if (next > workTime()) form.elements.nextContact.value = next;
      form.elements.agenda.value =
        stageName(row, t) +
        ' · ' +
        t('核实交流、活动及照护需要', 'Check communication, movement and support needs');
    }
    form.insertAdjacentHTML(
      'afterbegin',
      `<div class="phase-preview">${details(row)}<small>${t('电话时间可以另定。保存会更新当前电话计划，不改阶段窗口。', 'Saving replaces the current call time. The milestone window stays unchanged.')}</small></div>`,
    );
  };
  handlers['phase-open'] = (id) => {
    const row = phaseRows(state).find((s) => s.id === id && s.open);
    if (
      !row ||
      !allow(
        ui,
        state.patients.find((p) => p.id === row.patientId),
      )
    )
      return;
    if (!canConfirmPhase(row, signedInStaff())) {
      return modal(
        t('阶段随访', 'Milestone follow-up'),
        `<div class="v-stack">${details(row)}<p>${handoffHint()}</p></div>`,
      );
    }
    openMilestone(row.patientId, row);
  };
  ui.offerPhaseReview = (p, record) => {
    if (!p?.phasePlan || !allow(ui, p)) return;
    const row = phaseRows(state, workTime(), p.id).find(
      (s) => s.open && s.call && callKey(s.call) === callKey(record),
    );
    if (row && canConfirmPhase(row, signedInStaff())) openMilestone(p.id, row);
  };
  ui.phaseAllowed = (p) => allow(ui, p);
  ui.phasePrefill = (row, p) => {
    const call = row.call;
    const at = call ? callDay(call) : fullDay();
    const src = call
      ? [
          call.volunteerRef
            ? t('已审核志愿者随访', 'Approved volunteer call')
            : t('电话随访', 'Staff call'),
          call.operator,
          scheduledTime(call.date),
        ]
          .filter(Boolean)
          .join(' · ')
      : '';
    const text = call
      ? [
          surveyText(call, t),
          call.notes,
          ...(call.review?.history || []).filter((r) => r.status === 'resubmit').map((r) => r.note),
        ]
          .filter(Boolean)
          .join(' / ')
      : '';
    const prompt = `<div class="phase-preview">${details(row)}${shortcuts(p, row)}
       <small>${t('仅在核实后保存。通话、原始量表及后续预约保持不变。', 'Save after review. Original calls, scales and appointments stay unchanged.')}</small>
       ${call ? tick('useCall', t('关联上面的通话并采用通话日期', 'Link this call and use its date'), 'checked') : ''}
       ${text.length > 1000 ? `<small>${t('通话内容较长，请查阅原记录后填写摘要。', 'Review the original lengthy call and enter a summary.')}</small>` : ''}
    </div>`;
    return { at, src, text: text.length > 1000 ? '' : text, prompt };
  };
}
