import { currentRoute } from '../../core/navigation.js';
import { legacyHooks } from '../../core/hooks.js';
import { state, persistState } from '../../data/store.js';
import { staffTasks } from '../../legacy/staff.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { scheduledTime, workTime } from '../staff/schedule.js';
import { applyLeaves, changeArchive, scheduleLeave, staffCallPool, stopLeave } from './admin-ops.js';

export function registerAdminOps(ui, current) {
  const {
    btn,
    action,
    h,
    t,
    field,
    input,
    area,
    opt,
    tag,
    modal,
    forms,
    handlers,
    adminActor,
    staffMembers,
    patientOption,
    error,
  } = ui;
  const manage = (section) => adminActor() && currentRoute() === 'admin-' + section;
  const roster = () => [...staffMembers(), ...ui.volunteers()];
  const coverNames = (r) => {
    const members = roster();
    const name = (ref, fallback) => members.find((m) => m.ref === ref)?.name || fallback;
    const target = r.toRef && !r.substituteDisabled ? name(r.toRef, r.to) : t('工作人员', 'Staff');
    return h(name(r.fromRef, r.from) + ' → ' + target);
  };
  const patient = (id) => state.patients.find((p) => p.id === id);
  const reasonField = (label) => field(label, area('reason', '', '', 'required maxlength="500"'));
  const ready = () => {
    if (CareCloud.callsReady) return true;
    error(t('请先核对同步状态。', 'Check sync status first.'));
    return false;
  };
  let activeRoster = '';
  ui.syncStaffLeaves = () => {
    if (!state.staffLeaves?.length || !ui.role() || (ui.admin() && !adminActor())) return false;
    const now = workTime();
    const changed = applyLeaves(state, staffTasks(), now);
    if (changed) persistState(legacyHooks.toast);
    // The schedule also changes while there are no tasks to move.
    const roster = state.staffLeaves
      .filter((r) => !r.endedAt && r.start <= now && now < r.end)
      .map((r) => r.id)
      .join(',');
    const refresh =
      roster !== activeRoster &&
      adminActor() &&
      ['admin-team', 'admin-patients'].includes(currentRoute());
    activeRoster = roster;
    return changed || !!refresh;
  };
  function leaveButton(ref) {
    return btn('calendar', t('请假替班', 'Schedule cover'), action('leave-open', ref), 'plain');
  }
  const dates = (r) => h(scheduledTime(r.start) + ' – ' + scheduledTime(r.end));
  function leaveList() {
    const now = workTime();
    const entries = (state.staffLeaves || [])
      .filter((r) => !r.endedAt && r.end > now)
      .sort((a, b) => a.start.localeCompare(b.start));
    if (!entries.length) return '';
    return `<section class="v-box v-stack"><h2>${t('请假与替班（北京时间）', 'Leave and cover (UTC+8)')}</h2>
    ${entries
      .map((r) => {
        const active = r.start <= now;
        return `<article class="v-line v-between" data-leave="${h(r.id)}">
        <div><div class="v-row"><strong>${coverNames(r)}</strong>${tag(active ? t('替班中', 'Active') : t('已排班', 'Scheduled'), active ? 'warm' : 'quiet')}</div>
        <p>${dates(r)}</p><small>${h(r.reason)}</small></div>
        ${btn('', active ? t('提前结束', 'End early') : t('取消排班', 'Cancel cover'), action('leave-stop', r.id), 'plain')}</article>`;
      })
      .join('')}</section>`;
  }
  handlers['leave-open'] = (ref) => {
    const from = roster().find((m) => m.ref === ref);
    if (!manage('team') || !from) return;
    const caller = Array.isArray(from.assigned);
    const others = (caller ? ui.volunteers() : staffMembers()).filter(
      (m) => m.ref !== ref && (!caller || m.assigned.some((id) => from.assigned.includes(id))),
    );
    const pool =
      caller && staffMembers().length
        ? opt(staffCallPool, t('工作人员按原分工接手', 'Staff team · existing owners'))
        : '';
    if (!others.length && !pool)
      return error(t('需要另一位启用的工作人员替班。', 'Another active staff member is required.'));
    const placeholder = others.length ? opt('', t('请选择', 'Choose')) : '';
    const hint = caller
      ? others.length
        ? t(
            '志愿者只接手已授权的电话，其余由工作人员处理。',
            'Volunteers cover authorised calls only. Staff handle the rest.',
          )
        : ''
      : t(
          '替班时撤回待确认的交接，预约不变。到期交回未改派的剩余任务。',
          'Cover cancels pending handovers and keeps bookings. Unfinished tasks return unless reassigned.',
        );
    const now = Date.now();
    const dateInput = (name, ms) => input(name, workTime(ms), 'required type="datetime-local"');
    modal(
      t('请假替班', 'Schedule cover') + ' · ' + from.name,
      `<form id="staff-leave" data-ui-form="staffLeave" data-ref="${h(ref)}" class="v-stack">
      ${field(t('替班人', 'Covering member'), `<select name="target" required>${placeholder}${others.map((m) => opt(m.ref, ui.duties.option(m, others))).join('')}${pool}</select>`)}
      ${field(t('开始时间（北京时间）', 'Start (UTC+8)'), dateInput('start', now))}
      ${field(t('结束时间（北京时间）', 'End (UTC+8)'), dateInput('end', now + 86400000))}
      ${reasonField(t('排班说明（仅管理员可见）', 'Scheduling note (admins only)'))}
      ${hint ? `<small class="v-muted">${hint}</small>` : ''}
    </form>`,
      'staff-leave',
      t('确认排班', 'Schedule cover'),
    );
  };
  forms.staffLeave = (form, val) => {
    if (!manage('team') || form.id !== 'staff-leave' || !ready()) return;
    const issue = scheduleLeave(
      state,
      roster(),
      {
        fromRef: form.dataset.ref,
        toRef: val('target'),
        start: val('start'),
        end: val('end'),
        reason: val('reason'),
      },
      adminActor(),
    );
    if (issue === 'time')
      return error(
        t(
          '结束时间须晚于开始时间和当前时间。',
          'The end must be after both the start and the current time.',
        ),
      );
    if (issue === 'overlap')
      return error(
        t('时间冲突。请核对两人的休假和替班安排。', 'Conflict. Check leave and cover for both members.'),
      );
    if (issue === 'scope')
      return error(
        t(
          '替班人已无共同授权患者，请重新选择。',
          'Patient access has changed. Choose another substitute.',
        ),
      );
    if (issue)
      return error(t('请选择有效替班人并填写排班说明。', 'Choose a covering member and enter a note.'));
    applyLeaves(state, staffTasks());
    ui.commitWork(t('已保存替班安排', 'Cover scheduled'));
  };
  const leaveEntry = (id) => state.staffLeaves?.find((r) => r.id === id);
  handlers['leave-stop'] = (id) => {
    const r = leaveEntry(id);
    if (!manage('team') || !r || r.endedAt || r.end <= workTime()) return;
    const label = r.start > workTime() ? t('取消排班', 'Cancel cover') : t('提前结束', 'End early');
    modal(
      label,
      `<form id="leave-cancel" data-ui-form="stopLeave" data-id="${h(id)}" class="v-stack">
      <b>${coverNames(r)}</b><p>${dates(r)}</p>
      ${reasonField(t('原因', 'Reason'))}
      <small>${t('尚在替班中的未完成任务将立即交回。', 'Any open tasks still under cover return immediately.')}</small>
    </form>`,
      'leave-cancel',
      label,
    );
  };
  forms.stopLeave = (form, val) => {
    if (!manage('team') || form.id !== 'leave-cancel' || !ready()) return;
    if (!stopLeave(leaveEntry(form.dataset.id), val('reason'), adminActor()))
      return error(t('请核对排班状态和原因。', 'Check the schedule and reason.'));
    applyLeaves(state, staffTasks());
    ui.commitWork(t('替班安排已结束', 'Cover ended'));
  };
  handlers['patient-archive'] = (id) => {
    const p = patient(id);
    if (!manage('patients') || !p) return;
    const count = staffTasks().filter((row) => row.patientId === id).length;
    const label = p.archivedAt ? t('恢复档案', 'Restore file') : t('归档', 'Archive');
    const info = p.archivedAt
      ? t(
          '恢复后，原有记录、未办结的任务及有效授权将重新可用。',
          'Restoring reactivates the file, open work and valid access grants.',
        )
      : t(
          '归档后，档案将从日常列表移除，暂停 ' +
            count +
            ' 项待办。保留历史和授权记录，可在「已归档」中恢复。',
          'Remove this file from active lists and pause ' +
            count +
            ' open tasks. History and access records are kept. Restore from Archived.',
        );
    modal(
      label + ' · ' + patientOption(id),
      `<form id="patient-archive" data-ui-form="patientArchive" data-id="${h(id)}" data-previous="${h(p.archivedAt || '')}" class="v-stack">
      ${ui.hint(info, !p.archivedAt)}
      ${reasonField(p.archivedAt ? t('恢复原因', 'Reason for restoring') : t('归档原因', 'Reason for archiving'))}
    </form>`,
      'patient-archive',
      label,
    );
  };
  forms.patientArchive = (form, val) => {
    if (!manage('patients') || form.id !== 'patient-archive' || !ready()) return;
    const p = patient(form.dataset.id),
      archive = !form.dataset.previous;
    const pending =
      archive &&
      staffTasks()
        .filter((r) => r.patientId === p?.id)
        .map((r) => r.id);
    if (
      !p ||
      (p.archivedAt || '') !== form.dataset.previous ||
      !changeArchive(p, archive, val('reason'), adminActor())
    )
      return error(t('请核对档案状态并填写原因。', 'Check the file status and enter a reason.'));
    current().selected.delete(p.id);
    if (archive) {
      // Track paused work so disabling a staff account still releases it while archived.
      p.archivedTaskIds = pending;
    } else {
      delete p.archivedTaskIds;
      applyLeaves(state, staffTasks());
    }
    ui.commitWork(
      archive
        ? t('已归档，可筛选「已归档」查看', 'Archived. Choose Archived to view.')
        : t('档案已恢复', 'File restored'),
    );
  };
  return { leaveList, leaveButton };
}
