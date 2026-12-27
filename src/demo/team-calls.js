import { BASE_DATE } from '../core/constants.js';
import {
  checkCall,
  delegate,
  recordVolunteerCall,
  volunteerSample,
} from '../features/coordination/work.js';
import { assignTask } from '../features/staff/ownership.js';
import { applyCall, followId } from '../features/staff/schedule.js';
import { minute, stamp } from '../features/wearable/devices.js';

import { lin, zhou, originalPatient } from './team.js';
const xu = { name: '许安', ref: volunteerSample, assigned: ['DOC-0001', 'DOC-0002'] };
const followTask = (p) => ({ id: followId(p), patientId: p.id });

function staffCall(p, actor, date, notes, result = 'contacted', nextContact = '', nextNote = '') {
  const outcome = { contacted: '已完成资料核对', unreachable: '暂未联系到', retry: '已约好回拨' };
  return {
    callId: 'CALL-' + p.id + '-staff',
    patientId: p.id,
    operator: actor.name,
    staffRef: actor.ref,
    date,
    result,
    notes,
    text: outcome[result] + '。' + notes,
    nextContact,
    nextNote,
  };
}

function close(data, r, actor) {
  (data.handledTasks ??= []).push({
    id: r.taskId,
    patientId: r.patientId,
    category: 'contact',
    volunteerReview: !!r.review,
    actedBy: actor.ref,
    at: r.review?.history.at(-1).at || r.date,
    operator: actor.name,
    owner: actor.name,
    note: r.text,
  });
}

// Complete the previous round in isolation so approval cannot close the current phone task.
function previousRound(data, p, owner, at, correct) {
  const previous = { ...p, followTaskId: 'FOLLOW-' + p.id + '-prior', records: [...p.records] };
  const task = followTask(previous);
  if (data.taskAssignments[task.id] || data.handledTasks?.some((h) => h.id === task.id)) return;
  const round = { patients: [previous], taskAssignments: {} };
  const days = correct ? 5 : 3;
  const notes = correct ? '家属接听，已核对居家照护情况。' : '家属确认仍在机构照护，近期情况平稳。';
  const r = {
    callId: 'CALL-' + p.id + '-prior',
    patientId: p.id,
    volunteerRef: xu.ref,
    operator: xu.name,
    date: at(days, '10:00'),
    result: 'contacted',
    survey: {
      version: 1,
      contact: 'family',
      careSetting: correct ? 'home' : 'facility',
      change: correct ? 'notAsked' : 'same',
      support: 'none',
    },
    notes,
    text: '志愿者 · 许安 · 已接通 · ' + notes,
  };
  assignTask(round, task, owner, owner, at(days, '09:00'));
  if (
    !delegate(round, task, xu, owner, at(days, '09:15')) ||
    !recordVolunteerCall(round, previous, r, xu)
  )
    return;
  if (correct) {
    checkCall(previous, r, owner, 'returned', '请向家属补充核实近期变化。', at(4, '12:00'));
    checkCall(previous, r, xu, 'resubmit', '已回电核实，家属反馈近期情况稳定。', at(4, '14:00'), {
      version: 1,
      change: 'same',
    });
  }
  const approvedAt = correct ? at(4, '15:00') : at(3, '11:00');
  if (!checkCall(previous, r, owner, 'approved', '已核对随访记录。', approvedAt)) return;
  data.taskAssignments[task.id] = round.taskAssignments[task.id];
  p.records.push(r);
  p.importedFollowupDate = previous.importedFollowupDate;
  p.lastFollowup = previous.lastFollowup;
  p.due = at(1).slice(0, 10);
  close(data, r, owner);
}

function seedCallback(data, p, now, tomorrow) {
  const plan = p.followUp;
  const log = p.records[1];
  const note = '家属希望上午联系，确认评估资料。';
  const reason = '家属需要时间整理评估资料。';
  if (!plan && p.records.length === 1) {
    applyCall(p, staffCall(p, zhou, now, reason, 'retry', tomorrow, note));
    assignTask(data, followTask(p), zhou, zhou, now);
    return;
  }
  // Preserve the original appointment, including the exact time shown to the family.
  if (
    plan?.kind === 'callback' &&
    p.records.length === 2 &&
    log.type === 'appointment' &&
    log.action === 'add' &&
    log.operator === zhou.name &&
    log.scheduledAt === plan.at &&
    log.taskId === plan.id &&
    [note, 'Family prefers a morning call about records.'].includes(plan.note)
  ) {
    const call = staffCall(p, zhou, log.date, reason, 'retry', plan.at, plan.note);
    p.records.splice(1, 0, { ...call, taskId: plan.id });
  }
}

export function seedTeamCalls(data, now, disabled = new Set()) {
  const start = minute(now);
  if (!data.sampleTasksAdded || !Number.isFinite(start)) return;
  const at = (days, time = '00:00') => stamp(start - days * 1440).slice(0, 11) + time;
  // An older demo tab may already have claims, changed appointments or completed calls.
  function original(id, status, owner) {
    const p = originalPatient(data, id, at(7));
    if (
      !p ||
      p.status !== status ||
      p.followTaskId ||
      p.recurrence ||
      p.volunteerScope?.[xu.ref] === false
    )
      return;
    if (!p.followUp && p.due !== (status === 'overdue' ? '2026-12-07' : BASE_DATE)) return;
    const key = followId(p);
    const a = data.taskAssignments[key];
    if (
      a &&
      (!owner ||
        a.staffRef !== owner.ref ||
        a.patientId !== id ||
        a.history?.length ||
        a.staffOnly ||
        a.volunteer ||
        a.handoff ||
        a.cover)
    )
      return;
    if (data.handledTasks?.some((h) => h.id === key)) return;
    if (id !== 'DOC-0006' && (p.followUp || p.records.length !== 1)) return;
    return p;
  }
  for (const [id, owner] of [
    ['DOC-0001', lin],
    ['DOC-0002', zhou],
  ]) {
    if (disabled.has(owner.ref) || disabled.has(xu.ref)) continue;
    const p = original(id, 'overdue', owner);
    if (!p) continue;
    previousRound(data, p, owner, at, owner === zhou);
    const task = followTask(p);
    if (!data.taskAssignments[task.id]) assignTask(data, task, owner, owner, now);
    if (owner === zhou) delegate(data, task, xu, owner, now);
  }

  const missed = original('DOC-0005', 'pending');
  if (missed && !disabled.has(lin.ref)) {
    const call = staffCall(
      missed,
      lin,
      at(2, '14:30'),
      '首次拨打无人接听。',
      'unreachable',
      at(1, '10:30'),
      '换个时段重拨。',
    );
    applyCall(missed, call);
  }

  const callback = original('DOC-0006', 'pending', zhou);
  if (callback && !disabled.has(zhou.ref)) seedCallback(data, callback, now, at(-1, '10:00'));

  for (const [id, owner, days, notes] of [
    ['DOC-0013', lin, 1, '已与家属核对机构照护和评估日期。'],
    ['DOC-0014', zhou, 4, '已核对居家照护记录，家属确认本周记录完整。'],
    ['DOC-0015', lin, 7, '家属已确认近期照护地点和联系时间。'],
  ]) {
    if (disabled.has(owner.ref)) continue;
    const p = original(id, 'done');
    if (!p) continue;
    const r = staffCall(p, owner, at(days, '10:30'), notes);
    assignTask(data, followTask(p), owner, owner, at(days, '09:00'));
    p.status = 'pending';
    applyCall(p, r);
    close(data, r, owner);
  }
}
