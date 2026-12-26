import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { state } from '../../data/store.js';
import { eligible, workTime, scheduledTime } from '../staff/schedule.js';
import { onLeave } from '../coordination/admin-ops.js';
import { onePatient } from './devices.js';
import { gapNames } from './plots.js';
import {
  checkableGap,
  gapCheck,
  requestBandCheck,
  openBandChecks,
  bandAnswers,
  evidenceCalls,
  resolveBandCheck,
} from './checks.js';

const errors = {
  owner: ['请确认负责人在岗且分工未变。', 'Check the assignment and staff availability.'],
  fields: ['请填写核实问题，期限不能早于今天。', 'Enter a question and a due date from today onward.'],
  stale: ['时段或任务已更新，请重新打开。', 'This interval or task changed. Reopen it.'],
  result: ['请记录核实结果。', 'Record the outcome.'],
};

export function registerBandChecks(ui, currentPatient, updated) {
  const { t, h, field, opt, btn, action, handlers, forms, modal, tag, input, area, tick } = ui;
  const today = () => workTime().slice(0, 10);
  const staff = () => ui.staff() && ui.role() === 'staff' && ui.signedInStaff();
  const span = (row) =>
    scheduledTime(row.start) +
    ' – ' +
    (row.end.slice(0, 10) === row.start.slice(0, 10) ? row.end.slice(11) : scheduledTime(row.end));
  const handle = (code) => (code ? ui.error(t(...errors[code])) : updated());
  const overdue = (r) => (r.due < today() ? tag(t('已逾期', 'Overdue'), 'warm') : '');
  const hasOwner = (r) => ui.staffMembers().find((m) => m.ref === r.activeOwner);
  const summary = (row) => `<div class="wb-check-info"><div class="v-row">
    <b>${h(span(row))}</b>${overdue(row)}
    ${row.receivedAt ? tag(t('已补传，待确认', 'Uploaded, review needed')) : ''}
    ${row.replies.length ? tag(t('有随访反馈', 'Call response')) : ''}</div>
    <p>${h(row.reason)}</p>
    <small>${t('负责人', 'Owner')} · ${h(hasOwner(row)?.name || t('待分配', 'Unassigned'))} · ${t('期限', 'Due')} ${h(row.due)}</small></div>`;

  function panel(p) {
    if (!ui.staff() || !eligible(p)) return '';
    const rows = openBandChecks(state, p.id);
    if (!rows.length) return '';
    return `<details class="wb-check-list" open><summary>${t('待核实时段', 'Intervals to verify')} · ${rows.length}</summary>
      <small>${t('该患者所有日期。补传和随访答复需要负责人确认。', 'All dates for this patient. The owner confirms uploads and call responses.')}</small>
      ${rows
        .map(
          (row) => `<div class="wb-row">${summary(row)}
      ${staff() ? btn('', hasOwner(row)?.ref === staff().ref ? t('记录核实结果', 'Record outcome') : t('查看任务', 'View task'), action('band-check', row.id), 'soft') : ''}</div>`,
        )
        .join('')}</details>`;
  }

  function controls(p, event) {
    const row = gapCheck(p, event);
    if (row) {
      if (row.status !== 'done') return tag(t('待核实', 'Awaiting check'), 'warm');
      const result = ui.staff()
        ? `<details><summary>${t('核实记录', 'Check details')}</summary>
        <p>${h(row.reason)}</p><p>${h(row.result)}</p>
        <small>${h(row.by)} · ${h(scheduledTime(row.closedAt))}
        ${row.callId ? t(' · 已关联通话', ' · Linked call') : ''}</small>${responses(row)}</details>`
        : '';
      return `<div class="wb-result">${tag(t('已核实', 'Verified'))}${result}</div>`;
    }
    if (
      !staff() ||
      !eligible(p) ||
      event.kind === 'charging' ||
      event.receivedAt ||
      event.end > workTime()
    )
      return '';
    return btn(
      '',
      t('转为核实任务', 'Request check'),
      action('band-request', event.id) + ` data-day="${h(event.day)}"`,
      'plain',
    );
  }

  handlers['band-request'] = (gapId, el) => {
    const p = currentPatient(),
      actor = staff();
    if (!actor || !p || el.closest('#wearable-panel')?.dataset.patient !== p.id) return;
    const day = el.dataset.day;
    const gap = checkableGap(state, p.id, day, gapId);
    if (!gap) return legacyHooks.toast(t(...errors.stale));
    const members = ui.staffMembers().filter((m) => !onLeave(state, m.ref));
    modal(
      t('转为核实任务', 'Request check'),
      `<form id="band-request" data-ui-form="bandRequest" class="v-stack" data-patient="${h(p.id)}" data-day="${h(day)}" data-gap="${h(gapId)}">
       <b>${h(ui.patientOption(p.id))} · ${t(...gapNames[gap.kind])}</b>
       <p>${h(span(gap))} · UTC+8</p>
       ${field(t('需要核实什么？（仅团队可见）', 'What needs verification? (team only)'), area('reason', '', t('例如，请确认当天该时段是否取下手环。', 'For example, check whether the band was removed.'), 'required maxlength="300"'))}
       <div class="v-two">${field(t('负责人', 'Owner'), `<select name="owner" required>${members.map((m) => opt(m.ref, m.name, actor.ref)).join('')}</select>`)}
       ${field(t('核实期限', 'Due date'), input('due', today(), `type="date" min="${today()}" required`))}</div>
       ${tick('share', t('请已分配的志愿者在下次随访核实佩戴情况', 'Ask the assigned volunteer to check wear on the next call'), '')}
       <small>${t('勾选后，志愿者只收到时段和标准问题。不会自动安排电话或发送通知。', 'Only the interval and a standard question will appear. No calls or notifications are scheduled.')}</small>
       </form>`,
      'band-request',
      t('创建任务', 'Create task'),
    );
  };

  forms.bandRequest = (form, v) => {
    const p = currentPatient();
    if (!dialog.open || form.id !== 'band-request' || !staff() || !p || form.dataset.patient !== p.id)
      return;
    handle(
      requestBandCheck(state, p.id, staff(), ui.staffMembers(), {
        day: form.dataset.day,
        gapId: form.dataset.gap,
        owner: v('owner'),
        due: v('due'),
        reason: v('reason'),
        share: v('share') === 'on',
      }),
    );
  };

  function responses(row) {
    return row.replies
      .map(
        (r) =>
          `<p>${t('已审核的随访反馈', 'Reviewed call response')} · ${h(scheduledTime(r.at))} · ${t(...bandAnswers[r.choice])}</p>`,
      )
      .join('');
  }
  function find(id) {
    const rows = openBandChecks(state).filter((r) => r.id === id);
    return rows.length === 1 ? rows[0] : null;
  }
  ui.openBandCheck = (id) => {
    if (!staff()) return;
    const row = find(id);
    if (!row) return legacyHooks.toast(t(...errors.stale));
    const p = onePatient(state, row.patientId);
    if (!p) return;
    const canClose = staff().ref === row.activeOwner;
    const calls = evidenceCalls(p, row);
    const form = canClose
      ? `<form id="band-check" data-ui-form="bandCheck" class="v-stack" data-patient="${h(row.patientId)}"
       data-id="${h(id)}" data-revision="${h(row.revision)}">
        ${calls.length ? field(t('关联本次核实的通话（选填）', 'Link a call (optional)'), `<select name="callId">${opt('', t('不关联', 'No linked call'))}${calls.map((r) => opt(r.callId || r.taskId, scheduledTime(r.date) + ' · ' + r.operator, row.replies[0]?.callId)).join('')}</select>`) : ''}
        ${field(t('核实结果（仅团队可见）', 'Outcome (team only)'), area('result', '', '', 'required maxlength="500"'))}
        <small>${t('确认后结果保存在原时段。核实不会生成缺失的读数。', 'The result stays with the interval. Verification cannot restore missing samples.')}</small>
      </form>`
      : `<p>${t('请由当前负责人核实，或在团队待办中先完成分配。', 'Only the owner can resolve this task. Assign it from the team queue if needed.')}</p>`;
    modal(
      t('核实手环时段', 'Verify wristband interval'),
      `<div class="v-stack"><b>${h(ui.patientOption(row.patientId))} · ${t(...gapNames[row.kind])}</b>
        ${summary(row)}
        ${row.receivedAt ? `<p>${t('补传时间', 'Upload time')} · ${h(scheduledTime(row.receivedAt))}</p>` : ''}
        ${responses(row)}
        ${row.share && !row.replies.length && !row.receivedAt ? `<small>${t('已标注为随访核实问题，等待反馈。', 'Flagged for follow-up. Awaiting a response.')}</small>` : ''}
        ${canClose ? btn('calendar', t('安排随访', 'Schedule a call'), action('band-call', id), 'soft') : ''}
        ${form}</div>`,
      canClose ? 'band-check' : '',
      t('确认办结', 'Resolve'),
    );
  };
  handlers['band-check'] = ui.openBandCheck;
  handlers['band-call'] = (id) => {
    const row = find(id);
    if (
      !dialog.open ||
      !staff() ||
      !row ||
      row.activeOwner !== staff().ref ||
      dialog.querySelector('#band-check')?.dataset.id !== id
    )
      return;
    handlers.schedule(row.patientId);
    const agenda = dialog.querySelector('#schedule-form [name=agenda]');
    if (!agenda) return;
    const prompt = t('核实手环佩戴时段', 'Check wristband wear') + ' · ' + span(row);
    const next = [agenda.value, prompt].filter(Boolean).join(' · ');
    if (!agenda.value.includes(prompt) && next.length <= agenda.maxLength) agenda.value = next;
  };
  forms.bandCheck = (form, v) => {
    if (!dialog.open || form.id !== 'band-check' || !staff()) return;
    handle(
      resolveBandCheck(state, form.dataset.patient, staff(), ui.staffMembers(), {
        id: form.dataset.id,
        revision: form.dataset.revision,
        result: v('result'),
        callId: v('callId'),
      }),
    );
  };
  return { panel, controls };
}
