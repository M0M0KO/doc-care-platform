import { assignTask } from '../staff/ownership.js';
import { scheduleNextRound } from '../staff/recurrence.js';
import { validSurvey } from '../volunteer/survey.js';
import { validAnswers, validCallGuide, linkReviewedAnswers } from '../volunteer/guide.js';
import { eligible, workTime, followId, validFuture, applyCall } from '../staff/schedule.js';

export const volunteerSample = 'call-xu';
export const onLeave = (data, ref, now = workTime()) =>
  data.staffLeaves?.find((r) => !r.endedAt && r.fromRef === ref && r.start <= now && now < r.end);
export const isOpenReview = (r) => ['pending', 'returned'].includes(r.review?.status);
export const waitingContact = (p) =>
  p?.archivedAt ? undefined : p?.records?.findLast((r) => isOpenReview(r) && r.result === 'contacted');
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
export function mayDispatchCall(a, actor) {
  // Volunteer profiles carry patient access in "assigned", never staff authority.
  return !!(
    actor?.ref &&
    !actor.assigned &&
    (!a?.staffRef || a.staffRef === actor.ref || actor.ref === 'admin')
  );
}
export function delegate(data, task, member, actor, at = workTime()) {
  const patient = data.patients.find((p) => p.id === task.patientId);
  if (
    !mayDispatchCall(data.taskAssignments[task.id], actor) ||
    !eligible(patient) ||
    patient.archivedAt ||
    task.id !== followId(patient) ||
    patient.status === 'done' ||
    waitingContact(patient)
  )
    return false;
  if (member && (!authorised(patient, member) || onLeave(data, member.ref, at))) return false;
  const a = assignment(data, task);
  if (member ? a.volunteer?.ref === member.ref : a.staffOnly && !volunteerReturn(a)) return false;
  workLog(a, 'delegate', actor, at, { from: a.volunteer?.name || '', to: member?.name || '' });
  delete a.callCover;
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
  if (decision === 'accept')
    return assignTask(data, task, actor, actor, at, { event: 'accept', reason: offer.reason });
  delete a.handoff;
  workLog(a, decision, actor, at, { from: offer.from, to: offer.to, reason });
  return true;
}

export function volunteerTasks(data) {
  const rows = [];
  for (const p of data.patients) {
    if (p.archivedAt) continue;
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

function authorised(p, who) {
  return !!(
    eligible(p) &&
    !p.archivedAt &&
    who?.ref &&
    who.assigned?.includes(p.id) &&
    p.volunteerScope?.[who.ref] !== false
  );
}

// Patient access allows claiming an open round, never logging a call without the claim.
export function assignedCaller(data, p, who, at = workTime()) {
  if (!authorised(p, who) || p.status === 'done' || onLeave(data, who.ref, at)) return false;
  const a = data.taskAssignments[followId(p)];
  if (
    a?.callCover &&
    !data.staffLeaves?.some(
      (r) =>
        r.id === a.callCover.leaveId && r.toRef === who.ref && !r.endedAt && r.start <= at && at < r.end,
    )
  )
    return false;
  return !a?.staffOnly && (!a?.patientId || a.patientId === p.id) && a?.volunteer?.ref === who.ref;
}

export function canClaimVolunteerCall(data, p, who, at = workTime()) {
  if (!authorised(p, who) || p.status === 'done' || waitingContact(p) || onLeave(data, who.ref, at))
    return false;
  const a = data.taskAssignments[followId(p)];
  return !a?.staffOnly && !a?.volunteer;
}

export function claimVolunteerCall(data, p, who, at = workTime()) {
  if (!canClaimVolunteerCall(data, p, who, at)) return false;
  const a = assignment(data, { id: followId(p), patientId: p.id });
  a.volunteer = { ref: who.ref, name: who.name };
  workLog(a, 'volunteerClaim', who, at, { to: who.name });
  return true;
}

// A staff handover must not lose an unresolved return or reopen volunteer claiming.
export function volunteerReturn(a) {
  if (!a?.staffOnly) return null;
  const last = a.history?.findLast((r) => r.event === 'volunteerReturn' || r.event === 'delegate');
  return last?.event === 'volunteerReturn' ? last : null;
}

export function returnVolunteerCall(data, p, who, reason, at = workTime()) {
  const note = typeof reason === 'string' ? reason.trim() : '';
  if (!assignedCaller(data, p, who, at) || waitingContact(p) || !note || note.length > 500) return false;
  const a = data.taskAssignments[followId(p)];
  workLog(a, 'volunteerReturn', who, at, { from: who.name, reason: note, ref: who.ref });
  delete a.callCover;
  delete a.volunteer;
  a.staffOnly = true;
  return true;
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
  if (!validSurvey(r.result, r.survey) || !validCallGuide(data, p, r, who)) return false;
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
        staffRef: a.cover?.ref || a.staffRef,
        operator: a.cover?.name || a.operator,
        updatedAt: r.date,
      };
  }
  return true;
}
export function checkCall(p, r, actor, decision, note, at = workTime(), survey, { answers, data } = {}) {
  if (!actor || p?.archivedAt || !p?.records?.includes(r) || !isOpenReview(r)) return false;
  if (!['returned', 'approved', 'resubmit'].includes(decision)) return false;
  if (survey !== undefined && (decision !== 'resubmit' || !validSurvey(r.result, survey))) return false;
  if (
    answers !== undefined &&
    (decision !== 'resubmit' || !validAnswers(r.guide?.prompts, answers) || !answers.some(Boolean))
  )
    return false;
  if (decision !== 'resubmit' && (actor.assigned || actor.ref === r.volunteerRef)) return false;
  if (r.guide && decision === 'approved' && (!data?.patients?.includes(p) || p.id !== r.patientId))
    return false;
  if (decision === 'resubmit') {
    if (
      (!note && !survey && !answers) ||
      r.review.status !== 'returned' ||
      !volunteerRecord(r, actor) ||
      (data && onLeave(data, actor.ref, at)) ||
      p.volunteerScope?.[actor.ref] === false ||
      (actor.assigned && !actor.assigned.includes(p.id))
    )
      return false;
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
  r.review.history.push({
    at,
    by: actor.name,
    status: decision,
    note,
    ...(survey && { survey }),
    ...(answers && { answers }),
  });
  if (decision === 'approved' && r.guide) linkReviewedAnswers(data, p, r, at);
  if (decision === 'approved' && r.result === 'contacted' && eligible(p)) scheduleNextRound(p, at);
  return true;
}
