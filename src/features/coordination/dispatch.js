import { state, persistState } from '../../data/store.js';
import { staffTasks } from '../../legacy/staff.js';
import { dialog } from '../../core/dom.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { legacyHooks } from '../../core/hooks.js';
import { assignTask, taskOwner } from '../staff/ownership.js';
import { workTime, followId, scheduledTime, taskTiming } from '../staff/schedule.js';
import { delegate, mayDispatchCall, offer, respond, volunteerReturn, workLog } from './work.js';
import { waitLines, taskDeadline } from './overdue.js';
import { requestTitle } from './requests.js';
import { applyLeaves, onLeave, stopLeave } from './admin-ops.js';
import { collectionName } from '../collection/labels.js';
import { extraTitle } from './additional.js';

const careArt = {
  feedback: 'family',
  observation: 'eye',
  collection: 'camera',
  care: 'calendar',
  band: 'watch',
  phase: 'calendar',
  synthesis: 'chart',
};

export function taskKind(task, ui) {
  const { t } = ui;
  if (task.careKind) {
    const title = extraTitle(task.careKind, t);
    const subject = task.careKind === 'collection' && task.key && collectionName(task.key, t);
    return { art: careArt[task.careKind], title: subject ? title + ' · ' + subject : title };
  }
  if (task.callId) return { art: 'team', title: t('审核志愿者随访', 'Review a volunteer call') };
  if (task.category === 'service') {
    const question = state.serviceRequests.find((r) => r.id === task.id);
    return {
      art: question?.origin === 'volunteer' ? 'team' : 'family',
      title: question ? requestTitle(question, ui) : t('家属求助', 'Family request'),
    };
  }
  if (task.id.startsWith('FOLLOW-')) return { art: 'call', title: t('电话随访', 'Follow-up') };
  if (task.category === 'contact' && state.careAlerts.some((a) => a.id === task.id))
    return { art: 'watch', title: t('手表核实', 'Watch check') };
  const scale = state.assessments.find((r) => r.id === task.id);
  return scale
    ? { art: 'notes', title: t('核对 ', 'Review ') + scale.type }
    : { art: 'folder', title: t('核实结局', 'Outcome check') };
}

export const taskName = (task, ui) => taskKind(task, ui).title;

export function registerDispatch(ui) {
  const {
    h,
    t,
    btn,
    field,
    area,
    tag,
    opt,
    modal,
    action,
    handlers,
    forms,
    staffMembers,
    volunteers,
    adminActor,
    signedInStaff,
    error,
    patientOption,
  } = ui;
  const actor = () => adminActor() || signedInStaff();
  const assignment = (id) => state.taskAssignments[id];
  const getTask = (id) => staffTasks().find((x) => x.id === id);
  const member = (ref) => staffMembers().find((m) => m.ref === ref);
  function commit(message) {
    if (!actor()) return;
    if (adminActor()) persistState(legacyHooks.toast);
    else legacyHooks.save();
    if (dialog.open) dialog.close();
    legacyHooks.render();
    legacyHooks.toast(message);
  }
  const taskLabel = (task) =>
    [patientOption(task.patientId), taskName(task, ui), scheduledTime(taskTiming(task, state)?.at)]
      .filter(Boolean)
      .join(' · ');
  const transferLink = (ref) =>
    btn('staff', t('交接任务', 'Hand over tasks'), action('team-hand', ref), 'soft');
  function transfer(rows, source = '') {
    const user = actor(),
      admin = adminActor();
    if (!user) return;
    if (!rows.length) return legacyHooks.toast(t('当前没有可交接的任务', 'No tasks to hand over'));
    const targets = staffMembers().filter((x) => x.ref !== source && !onLeave(state, x.ref));
    if (!admin && !targets.length)
      return legacyHooks.toast(t('没有其他启用的工作人员。', 'No other staff are available.'));
    const label = admin ? t('任务改派', 'Reassign work') : t('发起交接', 'Hand over work');
    const choices = rows
      .map(
        (r) =>
          `<label class="v-tick"><input type="checkbox" name="tasks" value="${h(r.id)}" checked><span>${h(taskLabel(r))}${assignment(r.id)?.handoff ? ' · ' + t('待接手', 'Awaiting acceptance') : ''}</span></label>`,
      )
      .join('');
    modal(
      label,
      `<form id="team-transfer" data-ui-form="transfer" class="v-stack">
    <p class="v-note">${admin ? t('保存后立即改派，所选任务原有的交接申请会撤销。预约时间保持不变。', 'Saves immediately, superseding outstanding handovers. Appointment times stay the same.') : t('接班人确认前仍由您负责。对方可逐项接手或退回。', 'You remain responsible until the recipient accepts each task.')}</p>
    <fieldset class="coord-checks"><legend>${t('选择任务', 'Tasks')} (${rows.length})</legend>${choices}</fieldset>
    ${field(t('交给谁', 'Send to'), `<select name="target" required>${opt('', t('请选择', 'Choose'))}${targets.map((m) => opt(m.ref, ui.duties.option(m, targets))).join('')}${admin ? opt('pool', t('退回待分配', 'Return to unassigned')) : ''}</select>`)}
    ${field(t('交接说明（仅团队可见）', 'Handover note (team only)'), area('reason', '', t('说明下一步要做什么', 'What needs doing next?'), 'required maxlength="500"'))}
    </form>`,
      'team-transfer',
      admin ? t('确认改派', 'Reassign') : t('发起交接', 'Send handover'),
    );
  }
  handlers['team-hand'] = (ref) => {
    const user = actor();
    if (!user || (!adminActor() && ref !== user.ref)) return;
    transfer(
      staffTasks().filter(
        (r) =>
          assignment(r.id)?.staffRef === ref &&
          (adminActor() || (!assignment(r.id).handoff && !assignment(r.id).cover)),
      ),
      ref,
    );
  };
  handlers['team-transfer-one'] = (id) => {
    const row = getTask(id);
    if (
      !row ||
      !signedInStaff() ||
      assignment(id)?.staffRef !== signedInStaff().ref ||
      assignment(id).handoff ||
      assignment(id).cover
    )
      return;
    transfer([row], signedInStaff().ref);
  };
  handlers['team-open'] = (id) => {
    if (!adminActor()) return;
    const row = getTask(id);
    if (row) transfer([row], assignment(id)?.staffRef || '');
  };
  forms.transfer = (form, val, data) => {
    const user = actor(),
      admin = adminActor();
    if (!user || form.id !== 'team-transfer') return;
    const target = member(val('target')),
      reason = val('reason').slice(0, 500);
    const rows = [...new Set(data.getAll('tasks'))].map(getTask);
    if (
      !rows.length ||
      !reason ||
      onLeave(state, target?.ref) ||
      (!target && !(admin && val('target') === 'pool'))
    )
      return error(
        t('请选择任务、接班人并填写说明。', 'Select tasks and a recipient, then enter a note.'),
      );
    if (
      rows.some(
        (r) =>
          !r ||
          (!admin &&
            (assignment(r.id)?.staffRef !== user.ref ||
              assignment(r.id).handoff ||
              assignment(r.id).cover)) ||
          (target && assignment(r.id)?.staffRef === target.ref),
      )
    )
      return error(t('任务归属已变化，请重新选择。', 'Assignments changed. Please select again.'));
    const changed = rows.filter((r) =>
      admin
        ? assignTask(state, r, target, user, workTime(), { event: 'reassign', reason })
        : offer(state, r, target, user, reason),
    );
    if (!changed.length) return error(t('任务归属未变。', 'No assignment changed.'));
    commit(
      t(
        admin ? '已改派 ' + changed.length + ' 项任务' : '已发起 ' + changed.length + ' 项交接',
        changed.length + ' tasks updated',
      ),
    );
  };
  function handovers() {
    const user = signedInStaff();
    if (!user) return '';
    const items = staffTasks().filter((r) => {
      const a = assignment(r.id);
      return a?.handoff && [a.staffRef, a.handoff.toRef].includes(user.ref);
    });
    if (!items.length) return '';
    return `<section class="v-box v-stack coord-pending"><h2>${t('交接中', 'Handovers')} · ${items.length}</h2>${items
      .map((r) => {
        const o = assignment(r.id).handoff,
          receive = o.toRef === user.ref;
        return `<div class="v-between v-line"><div><strong>${h(taskLabel(r))}</strong><p>${h(o.from)} → ${h(o.to)} · ${h(scheduledTime(o.at))}</p><p>${h(o.reason)}</p>${waitLines(taskDeadline(r, state), t)}</div>
       <div class="v-row">${receive ? btn('check', t('确认接手', 'Accept'), action('team-accept', r.id), 'solid') + btn('', t('退回', 'Decline'), action('team-decline', r.id)) : btn('', t('撤回交接', 'Withdraw'), action('team-withdraw', r.id))}</div></div>`;
      })
      .join('')}</section>`;
  }
  function decide(id, key, reason = '') {
    const row = getTask(id),
      user = signedInStaff();
    if (!user || !row || onLeave(state, user.ref) || !respond(state, row, user, key, reason))
      return error(t('请检查交接状态和退回说明。', 'Check the handover or reason.'));
    commit(
      key === 'accept'
        ? t('已接手，任务归入我的待办', 'Accepted. Check My tasks.')
        : t('已退回原负责人', 'Returned to sender'),
    );
  }
  handlers['team-accept'] = (id) => decide(id, 'accept');
  handlers['team-withdraw'] = (id) => decide(id, 'withdraw');
  handlers['team-decline'] = (id) => {
    if (!signedInStaff() || assignment(id)?.handoff?.toRef !== signedInStaff().ref) return;
    modal(
      t('退回交接', 'Decline handover'),
      `<form class="v-stack" data-id="${h(id)}" data-ui-form="decline" id="team-decline">${field(t('退回原因', 'Reason'), area('reason', '', '', 'required maxlength="500"'))}</form>`,
      'team-decline',
      t('退回', 'Decline'),
    );
  };
  forms.decline = (f, val) => decide(f.dataset.id, 'decline', val('reason').slice(0, 500));

  const isCall = (r) => r?.id.startsWith('FOLLOW-') && r.category === 'contact';
  function canDelegate(row) {
    return isCall(row) && mayDispatchCall(assignment(row.id), actor());
  }
  function returnNote(a) {
    const r = volunteerReturn(a);
    return r
      ? `<div class="v-note vol-return-note"><b>${t('志愿者退回原因', 'Reason for return')} · ${h(r.by)} · ${h(scheduledTime(r.at))}</b><p>${h(r.reason)}</p></div>`
      : '';
  }
  function volunteerAction(row) {
    if (!canDelegate(row)) return '';
    const a = assignment(row.id);
    return btn(
      'person',
      a?.volunteer
        ? t('更改或收回', 'Reassign or take back')
        : volunteerReturn(a)
          ? t('处理退回', 'Review return')
          : t('分配志愿者', 'Assign volunteer'),
      action('team-assign-vol', row.id),
      'soft',
    );
  }
  handlers['team-assign-vol'] = (id) => {
    const row = getTask(id),
      user = actor();
    if (!canDelegate(row)) return;
    const ordered = volunteers().filter(
      (x) => x.assigned.includes(row.patientId) && !onLeave(state, x.ref),
    );
    const a = assignment(id),
      current = a?.volunteer;
    const selected = current?.ref || (a?.staffOnly ? '' : 'choose');
    const staffLabel = current
      ? t('收回任务，由工作人员随访', 'Take back for staff follow-up')
      : t('由工作人员随访', 'Staff call');
    const taking = !a?.staffRef && user.ref !== 'admin';
    const options = [
      selected === 'choose'
        ? `<option disabled selected value="choose">${t('请选择本轮执行人', 'Choose a caller')}</option>`
        : '',
      opt('', staffLabel, selected),
      ...ordered.map((m) => opt(m.ref, ui.duties.option(m, ordered), selected)),
    ].join('');
    const scope = ordered.length
      ? t(
          '获得患者授权的志愿者可以认领空缺任务。每轮仅限一人执行，工作人员负责审核。',
          'Authorised volunteers may claim open calls. Only one caller per round. Staff review the results.',
        )
      : t('暂无在岗且获授权的志愿者。', 'No authorised volunteer is on duty.');
    modal(
      t('分配志愿者', 'Assign volunteer'),
      `<form class="v-stack" id="assign-volunteer" data-ui-form="delegate" data-id="${h(id)}" data-previous="${h(selected)}"><b>${h(taskLabel(row))}</b>
   ${returnNote(a)}
   ${field(t('本轮电话执行人', 'Caller for this round'), `<select name="volunteer">${options}</select>`)}
   ${taking ? `<p>${t('保存后由您负责跟进本轮随访。', 'Saving also makes you responsible for this round.')}</p>` : ''}
   <p class="v-note">${scope}</p></form>`,
      ordered.length || current || !a?.staffOnly || volunteerReturn(a) ? 'assign-volunteer' : '',
      t('保存分配', 'Save assignment'),
    );
  };
  forms.delegate = (form, val) => {
    const user = actor(),
      row = getTask(form.dataset.id),
      ref = val('volunteer'),
      v = volunteers().find((m) => m.ref === ref);
    if (form.id !== 'assign-volunteer' || !canDelegate(row)) return;
    if (!CareCloud.callsReady)
      return error(
        t(
          '请先核对同步状态，读取最新分工后再继续。',
          'Check sync status and load the latest assignments first.',
        ),
      );
    const a = assignment(row.id);
    if (form.dataset.previous !== (a?.volunteer?.ref || (a?.staffOnly ? '' : 'choose')))
      return error(t('分工已更新，请重新打开任务。', 'Assignment changed. Reopen this task.'));
    if (form.elements.volunteer?.value !== ref || (ref && !v))
      return error(t('请选择本轮执行人。', 'Choose a caller for this round.'));
    if (!delegate(state, row, v, user))
      return error(t('执行人未变或未获得授权。', 'Caller unchanged or not authorised.'));
    if (!taskOwner(state.taskAssignments, row.id, staffMembers()).ref && signedInStaff())
      assignTask(state, row, user, user);
    commit(t('已更新电话分工', 'Call assignment saved'));
  };
  function revoke(p, ref, user) {
    const a = assignment(followId(p));
    if (a?.callCover && state.staffLeaves.some((r) => r.id === a.callCover.leaveId && r.fromRef === ref))
      delete a.callCover;
    if (a?.volunteer?.ref !== ref || p.status === 'done') return;
    workLog(a, 'delegate', user, workTime(), { from: a.volunteer.name, to: '' });
    delete a.volunteer;
    a.staffOnly = true;
    if (a.callCover) a.callCover.toRef = '';
  }
  ui.syncVolunteerScope = (m, before, after) => {
    const user = adminActor();
    if (!user) return;
    for (const p of state.patients) {
      if (p.archivedAt) continue;
      const active = after.includes(p.id);
      if (active === before.includes(p.id)) continue;
      (p.volunteerScope ??= {})[m.ref] = active;
      if (!active) revoke(p, m.ref, user);
      (p.adminLog ??= []).push({
        at: workTime(),
        by: user.name,
        event: active ? 'grant' : 'revoke',
        to: m.name,
      });
    }
    persistState(legacyHooks.toast);
  };
  ui.disableMessage = (name, role) => {
    const prompt = t('确定停用账号 ', 'Disable account ') + name + t('？', '?');
    if (role === 'staff')
      return (
        prompt +
        '\n' +
        t(
          '未交接的任务会退回待分配，相关交接申请将撤销，负责的档案将解除分配。可先取消并选择「交接任务」。',
          'Outstanding work will return to the pool, handovers will be cancelled and coordinator assignments cleared. Cancel to hand work over first.',
        )
      );
    if (role === 'volunteer')
      return (
        prompt +
        '\n' +
        t(
          '本轮电话将交回工作人员，已提交的记录仍可审核。',
          'Assigned calls will return to staff. Existing submissions will remain available for review.',
        )
      );
    return prompt;
  };
  ui.beforeDisable = (ref, role) => {
    const user = adminActor();
    if (!user) return;
    const pending = staffTasks().concat(
      state.patients.flatMap((p) => (p.archivedTaskIds || []).map((id) => ({ id, patientId: p.id }))),
    );
    if (role === 'staff' || role === 'volunteer') {
      for (const leave of state.staffLeaves || []) {
        if (role === 'volunteer' && leave.toRef === ref && !leave.endedAt && workTime() < leave.end)
          leave.substituteDisabled = true;
        else if (leave.fromRef === ref || leave.toRef === ref)
          stopLeave(leave, t('相关账号停用', 'Account disabled'), user);
      }
      applyLeaves(state, pending);
    }
    for (const p of state.patients) {
      if (role === 'volunteer') revoke(p, ref, user);
      if (p.coordinator?.ref === ref) {
        (p.adminLog ??= []).push({
          at: workTime(),
          by: user.name,
          event: 'coordinator',
          from: p.coordinator.name,
          to: '',
        });
        delete p.coordinator;
      }
    }
    for (const row of pending) {
      const a = assignment(row.id);
      if (!a) continue;
      if (a.handoff && [a.handoff.toRef, a.staffRef].includes(ref)) {
        workLog(a, 'withdraw', user, workTime(), { from: a.operator, to: a.handoff.to });
        delete a.handoff;
      }
      if (role === 'staff' && a.staffRef === ref) {
        workLog(a, 'disable', user, workTime(), { from: a.operator });
        a.staffRef = '';
      }
    }
    persistState(legacyHooks.toast);
  };
  ui.handoverLink = (ref) =>
    staffTasks().some((r) => assignment(r.id)?.staffRef === ref) ? transferLink(ref) : '';
  ui.staffCoordination = (route) => {
    const me = signedInStaff();
    if (!me) return '';
    if (route !== 'work-today') return '';
    const review = ui.reviewLink();
    return `<div class="v-row coord-bar">${transferLink(me.ref)}${review}</div>${handovers()}`;
  };
  ui.workTags = (task) => {
    const a = assignment(task.id);
    return [
      a?.cover ? tag(t('替班 · ', 'Covering · ') + a.cover.name, 'quiet') : '',
      a?.callCover && isCall(task) ? tag(t('电话替班', 'Call cover'), 'quiet') : '',
      a?.handoff ? tag(t('待接手 · ', 'Handover · ') + a.handoff.to, 'warm') : '',
      isCall(task) && a?.staffOnly
        ? volunteerReturn(a)
          ? tag(t('志愿者已退回', 'Returned by volunteer'), 'warm')
          : tag(t('工作人员随访', 'Staff call'), 'quiet')
        : '',
      a?.volunteer && !task.callId
        ? tag(t('志愿者 · ', 'Volunteer · ') + a.volunteer.name, 'quiet')
        : '',
    ].join('');
  };
  ui.taskTools = (row) => {
    const me = signedInStaff(),
      a = assignment(row.id);
    if (!me) return '';
    const last = a?.history?.at(-1);
    const reason = a?.handoff?.reason || (last?.event !== 'volunteerReturn' && last?.reason);
    const hand =
      a?.staffRef === me.ref && !a.handoff && !a.cover
        ? btn('staff', t('交接给同事', 'Hand over'), action('team-transfer-one', row.id), 'soft')
        : '';
    return `<div class="v-row">${hand}${volunteerAction(row)}</div>${isCall(row) ? returnNote(a) : ''}${reason ? `<p class="v-note">${t('交接说明', 'Handover note')} · ${h(reason)}</p>` : ''}`;
  };
  Object.assign(ui, { commitWork: commit, volunteerAction });
}
