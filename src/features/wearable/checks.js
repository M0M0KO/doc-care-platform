import { recordRef } from '../../core/records.js';
import { onLeave } from '../coordination/admin-ops.js';
import { assignTask } from '../staff/ownership.js';
import { eligible, workTime } from '../staff/schedule.js';
import { dayStart, equipment, minute, onePatient, validLink } from './devices.js';
import { signalDay } from './stream.js';

export const bandTaskId = (id) => 'BAND-CHECK-' + id;
export const bandAnswers = {
  charging: ['当时在充电', 'Charging'],
  removed: ['当时已摘下', 'Removed'],
  offline: ['当时未连接', 'Disconnected'],
  worn: ['当时仍佩戴', 'Still worn'],
  unknown: ['情况不明', 'Unknown'],
};

const clean = (s) => (typeof s === 'string' ? s.trim() : '');
const validMember = (data, members, ref, at) =>
  ref && !onLeave(data, ref, at) && members.find((m) => m.ref === ref && m.name);
const rows = (p) => p?.wearable?.checks || [];
const sameGap = (row, gap) =>
  row.binding === gap.binding &&
  (row.gapId === gap.id || (row.start === gap.start && row.end === gap.end));

export const gapCheck = (p, gap) => rows(p).find((r) => r.patientId === p.id && sameGap(r, gap));

// Re-read the original episode on submit. An interval ID alone is insufficient:
// a different patient could now be wearing the same device.
export function checkableGap(data, patientId, day, gapId, at = workTime()) {
  const p = onePatient(data, patientId);
  if (
    !eligible(p) ||
    !validLink(data, p) ||
    !Number.isFinite(dayStart(day)) ||
    !Number.isFinite(minute(at))
  )
    return null;
  const matches = signalDay(data, p, day, at).events.filter((g) => g.id === gapId);
  const g = matches[0];
  return matches.length === 1 && !g.receivedAt && g.kind !== 'charging' && g.end <= at && !gapCheck(p, g)
    ? g
    : null;
}

function currentCheck(data, p, row) {
  const task = data.taskAssignments?.[bandTaskId(row.id)];
  const receipt = p.wearable.receipts.find((r) => r.gapId === row.gapId);
  return {
    ...row,
    receivedAt: receipt?.at || '',
    activeOwner: task ? task.staffRef || '' : row.owner,
    activeName: task ? task.operator || '' : row.ownerName,
    revision: [
      task?.history?.length || 0,
      row.replies.length,
      receipt?.at,
      task ? task.staffRef : row.owner,
    ].join('|'),
  };
}

export function openBandChecks(data, patientId = '') {
  return data.patients
    .filter((p) => (!patientId || p.id === patientId) && eligible(p))
    .flatMap((p) =>
      rows(p)
        .filter((r) => r.patientId === p.id && r.status === 'open')
        .map((r) => currentCheck(data, p, r)),
    )
    .sort((a, b) => a.due.localeCompare(b.due) || a.askedAt.localeCompare(b.askedAt));
}

export function requestBandCheck(data, pid, actor, members, input, at = workTime()) {
  const person = validMember(data, members, actor?.ref, at);
  const owner = validMember(data, members, input.owner, at);
  if (!person || !owner) return 'owner';
  const { due, day, gapId } = input;
  const reason = clean(input.reason);
  if (
    !reason ||
    reason.length > 300 ||
    due?.length !== 10 ||
    !Number.isFinite(dayStart(due)) ||
    due < at.slice(0, 10)
  )
    return 'fields';
  const gap = checkableGap(data, pid, day, gapId, at);
  if (!gap) return 'stale';
  const p = onePatient(data, pid);
  const row = {
    id: recordRef(),
    patientId: pid,
    gapId: gap.id,
    binding: gap.binding,
    start: gap.start,
    end: gap.end,
    kind: gap.kind,
    askedAt: at,
    askedBy: person.name,
    requester: person.ref,
    owner: owner.ref,
    ownerName: owner.name,
    due,
    reason,
    share: input.share === true,
    status: 'open',
    replies: [],
  };
  const task = { id: bandTaskId(row.id), patientId: pid };
  data.taskAssignments ??= {};
  if (!assignTask(data, task, owner, person, at)) return 'stale';
  p.wearable ??= equipment(data, p);
  (p.wearable.checks ??= []).push(row);
  return '';
}

// Scope is checked by the caller (assigned volunteer only). Never pass device
// identifiers, medical records, staff notes or patient names into the prompt.
export function bandPrompts(data, patientId) {
  const p = patientId && onePatient(data, patientId);
  if (!eligible(p) || !validLink(data, p)) return [];
  return openBandChecks(data, patientId)
    .filter((r) => r.share && !r.receivedAt && !r.replies.length)
    .map(({ id, start, end }) => ({ id, start, end }));
}

// A checked volunteer answer is evidence for the reviewer, never a closure or
// replacement of the synthetic signal. Keep the original call ID for follow-up.
export function replyBandCheck(data, patientId, id, callId, choice, at = workTime()) {
  const p = onePatient(data, patientId);
  if (
    !eligible(p) ||
    !validLink(data, p) ||
    !callId ||
    typeof choice !== 'string' ||
    !Object.hasOwn(bandAnswers, choice) ||
    !Number.isFinite(minute(at))
  )
    return false;
  const row = rows(p).find((r) => r.patientId === patientId && r.id === id && r.status === 'open');
  const calls = p.records.filter((r) => r.callId === callId);
  const r = calls[0];
  if (
    !row ||
    !row.share ||
    row.replies.length ||
    calls.length !== 1 ||
    r.patientId !== patientId ||
    !r.volunteerRef ||
    r.result !== 'contacted' ||
    r.review?.status !== 'approved' ||
    !Number.isFinite(minute(r.date)) ||
    r.date < row.askedAt ||
    r.date > at
  )
    return false;
  row.replies.push({ at, callId, choice });
  return true;
}

export function evidenceCalls(p, row, at = workTime()) {
  if (row.patientId !== p.id) return [];
  return p.records.filter(
    (r) =>
      r.result === 'contacted' &&
      (r.callId || r.taskId) &&
      (!r.patientId || r.patientId === p.id) &&
      (r.volunteerRef ? r.review?.status === 'approved' : r.staffRef) &&
      Number.isFinite(minute(r.date)) &&
      r.date >= row.askedAt &&
      r.date <= at,
  );
}

export function resolveBandCheck(data, pid, actor, members, input, at = workTime()) {
  const person = validMember(data, members, actor?.ref, at);
  const p = onePatient(data, pid);
  if (!person || !eligible(p) || !validLink(data, p) || !Number.isFinite(minute(at))) return 'stale';
  const matches = rows(p).filter((r) => r.patientId === pid && r.id === input.id && r.status === 'open');
  const row = matches[0];
  if (matches.length !== 1 || row.askedAt > at) return 'stale';
  const current = currentCheck(data, p, row);
  if (current.revision !== input.revision) return 'stale';
  if (current.activeOwner !== person.ref) return 'owner';
  const result = clean(input.result);
  if (!result || result.length > 500) return 'result';
  const callId = clean(input.callId);
  if (callId && evidenceCalls(p, row, at).filter((r) => (r.callId || r.taskId) === callId).length !== 1)
    return 'stale';
  Object.assign(row, {
    status: 'done',
    closedAt: at,
    by: person.name,
    staffRef: person.ref,
    result,
    callId,
  });
  return '';
}
