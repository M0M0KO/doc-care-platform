import { assignTask } from '../staff/ownership.js';
import { eligible, workTime, followId, validFuture, applyCall } from '../staff/schedule.js';

export const volunteerSample = 'call-xu';
export const isOpenReview = (r) => ['pending', 'returned'].includes(r.review?.status);
export const waitingContact = (p) =>
  p?.records?.findLast((r) => isOpenReview(r) && r.result === 'contacted');
export const reviewKey = (r) => (r.result === 'contacted' ? r.taskId : 'CHECK-' + r.callId);
export const volunteerRecord = (r, who) =>
  !!who && (r.volunteerRef ? r.volunteerRef === who.ref : !!r.volunteerId && r.volunteerId === who.id);

export function workLog(a, event, actor, at = workTime(), detail = {}) {
  (a.history ??= []).push({ event, by: actor.name, at, ...detail });
}
export function assignment(data, task) {
  return (data.taskAssignments[task.id] ??= {
    patientId: task.patientId,
    staffRef: '',
    operator: '',
    history: [],
  });
}
export function delegate(data, task, member, actor, at = workTime()) {
  const patient = data.patients.find((p) => p.id === task.patientId);
  if (
    !actor ||
    !eligible(patient) ||
    task.id !== followId(patient) ||
    patient.status === 'done' ||
    waitingContact(patient)
  )
    return false;
  if (
    member &&
    (!member.assigned.includes(task.patientId) || patient.volunteerScope?.[member.ref] === false)
  )
    return false;
  const a = assignment(data, task);
  if (member ? a.volunteer?.ref === member.ref : a.staffOnly) return false;
  workLog(a, 'delegate', actor, at, { from: a.volunteer?.name || '', to: member?.name || '' });
  if (member) {
    delete a.staffOnly;
    a.volunteer = { ref: member.ref, name: member.name };
  } else {
    a.staffOnly = true;
    delete a.volunteer;
  }
  return true;
}

export function offer(data, task, target, actor, reason, at = workTime()) {
  const a = data.taskAssignments[task.id];
  if (
    !target ||
    !a?.staffRef ||
    a.handoff ||
    target.ref === a.staffRef ||
    !reason ||
    actor.ref !== a.staffRef
  )
    return false;
  a.handoff = { from: a.operator, to: target.name, toRef: target.ref, reason, at };
  workLog(a, 'offer', actor, at, { ...a.handoff });
  return true;
}

export function respond(data, task, actor, decision, reason = '', at = workTime()) {
  const a = data.taskAssignments[task.id],
    offer = a?.handoff;
  if (!offer || !actor || !['accept', 'decline', 'withdraw'].includes(decision)) return false;
  if (decision === 'withdraw' ? actor.ref !== a.staffRef : actor.ref !== offer.toRef) return false;
  if (decision === 'decline' && !reason) return false;
  delete a.handoff;
  if (decision === 'accept')
    return assignTask(data, task, actor, actor, at, { event: 'accept', reason: offer.reason });
  workLog(a, decision, actor, at, { from: offer.from, to: offer.to, reason });
  return true;
}

export function volunteerTasks(data) {
  const rows = [];
  for (const p of data.patients) {
    for (const r of p.records || []) {
      if (!isOpenReview(r)) continue;
      rows.push({
        id: reviewKey(r),
        patientId: p.id,
        category: 'review',
        title: '审核志愿者随访',
        detail: r.operator,
        priority: 2,
        callId: r.callId,
      });
    }
  }
  return rows;
}

export function assignedCaller(data, p, who) {
  if (
    !eligible(p) ||
    !who?.ref ||
    !who.assigned?.includes(p.id) ||
    p.volunteerScope?.[who.ref] === false
  )
    return false;
  const a = data.taskAssignments[followId(p)];
  return !a?.staffOnly && (!a?.volunteer || a.volunteer.ref === who.ref);
}

// A reached call stays open until signed off. A missed call reserves the next slot immediately.
export function recordVolunteerCall(data, p, r, who) {
  if (!assignedCaller(data, p, who) || p.status === 'done' || waitingContact(p)) return false;
  if (
    r?.volunteerRef !== who.ref ||
    r.patientId !== p.id ||
    p.records.some((row) => row.callId === r.callId)
  )
    return false;
  const a = data.taskAssignments[followId(p)];
  if (!r.callId || !['retry', 'unreachable', 'contacted'].includes(r.result)) return false;
  if (r.result !== 'contacted' && !validFuture(r.nextContact, r.date)) return false;
  r.review = { status: 'pending', history: [] };
  if (r.result === 'contacted') {
    r.taskId = followId(p);
    p.records.push(r);
  } else {
    applyCall(p, r);
    if (a?.staffRef)
      data.taskAssignments[reviewKey(r)] = {
        patientId: p.id,
        staffRef: a.staffRef,
        operator: a.operator,
        updatedAt: r.date,
      };
  }
  return true;
}
export function checkCall(p, r, actor, decision, note, at = workTime()) {
  if (!actor || !p?.records?.includes(r) || !isOpenReview(r)) return false;
  if (!['returned', 'approved', 'resubmit'].includes(decision)) return false;
  if (decision === 'resubmit') {
    if (!note || r.review.status !== 'returned' || !volunteerRecord(r, actor)) return false;
  } else if (decision === 'returned' && (!note || r.review.status === 'returned')) return false;
  if (decision === 'approved' && r.result === 'contacted') {
    if (r.taskId !== followId(p)) return false;
    if (eligible(p)) {
      if (!p.importedFollowupDate && p.lastFollowup) p.importedFollowupDate = p.lastFollowup;
      p.lastFollowup = r.date.slice(0, 10);
      p.status = 'done';
      p.followTaskId = r.taskId;
      delete p.followUp;
    }
  }
  r.review.status = decision === 'resubmit' ? 'pending' : decision;
  r.review.history.push({ at, by: actor.name, status: decision, note });
  return true;
}
