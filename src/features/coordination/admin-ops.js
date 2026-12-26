import { recordRef } from '../../core/records.js';
import { assignTask } from '../staff/ownership.js';
import { eligible, followId, timelineStamp, workTime } from '../staff/schedule.js';
import { delegate, workLog } from './work.js';

export const onLeave = (data, ref, now = workTime()) =>
  data.staffLeaves?.find((r) => !r.endedAt && r.fromRef === ref && r.start <= now && now < r.end);

const noteValid = (reason) => typeof reason === 'string' && !!reason.trim() && reason.length <= 500;
const validTime = (at) => typeof at === 'string' && at.length === 16 && timelineStamp(at) === at;
const adminOnly = (actor) => actor?.ref === 'admin';

// Intervals are half-open. One person can cover several colleagues, but never while away.
export function scheduleLeave(
  data,
  staff,
  { fromRef, toRef, start, end, reason },
  actor,
  now = workTime(),
) {
  const from = staff.find((m) => m.ref === fromRef);
  const to = staff.find((m) => m.ref === toRef);
  if (!adminOnly(actor) || !from || !to || from === to || !noteValid(reason)) return 'invalid';
  if (!validTime(start) || !validTime(end) || start >= end || end <= now) return 'time';
  const leaves = (data.staffLeaves ??= []);
  if (
    leaves.some(
      (r) =>
        !r.endedAt &&
        start < r.end &&
        end > r.start &&
        (fromRef === r.fromRef || fromRef === r.toRef || toRef === r.fromRef),
    )
  )
    return 'overlap';
  leaves.push({
    id: recordRef(),
    fromRef,
    from: from.name,
    toRef,
    to: to.name,
    start,
    end,
    reason: reason.trim(),
    by: actor.name,
    at: now,
  });
  return '';
}

export function stopLeave(leave, reason, actor, now = workTime()) {
  if (!adminOnly(actor) || !leave || leave.endedAt || leave.end <= now || !noteValid(reason))
    return false;
  Object.assign(leave, { endedAt: now, endedBy: actor.name, endReason: reason.trim() });
  return true;
}

// Only touch work that is still open. The cover marker disappears on any explicit
// reassignment or accepted handover. Never pull such work back when leave ends.
export function applyLeaves(data, tasks, now = workTime()) {
  if (!data.staffLeaves?.length) return false;
  let changed = false;
  for (const task of tasks) {
    const a = data.taskAssignments[task.id];
    if (!a) continue;
    const log = (event, by, from, to) => {
      workLog(a, event, { name: by }, now, { from, to });
      a.updatedAt = now;
      changed = true;
    };
    if (a.cover) {
      const leave = data.staffLeaves.find((r) => r.id === a.cover.leaveId);
      if (leave && (leave.endedAt || now >= leave.end)) {
        if (a.staffRef === leave.toRef) {
          if (a.handoff) {
            log('leaveWithdraw', leave.endedBy || leave.by, a.operator, a.handoff.to);
            delete a.handoff;
          }
          log('coverEnd', leave.endedBy || leave.by, a.operator, a.cover.name);
          a.staffRef = a.cover.ref;
          a.operator = a.cover.name;
        }
        delete a.cover;
        changed = true;
      }
    }
    const leave = onLeave(data, a.staffRef, now);
    if (a.handoff) {
      const conflict = leave || onLeave(data, a.handoff.toRef, now);
      if (conflict) {
        log('leaveWithdraw', conflict.by, a.operator, a.handoff.to);
        delete a.handoff;
      }
    }
    if (!leave || a.cover) continue;
    log('coverStart', leave.by, a.operator, leave.to);
    a.cover = { leaveId: leave.id, ref: a.staffRef, name: a.operator };
    a.staffRef = leave.toRef;
    a.operator = leave.to;
  }
  return changed;
}

function patientLog(p, event, actor, at, detail) {
  (p.adminLog ??= []).push({ event, at, by: actor.name, ...detail });
}

export function changeArchive(p, archive, reason, actor, now = workTime()) {
  if (!adminOnly(actor) || !p || !!p.archivedAt === archive || !noteValid(reason)) return false;
  if (archive) {
    p.archivedAt = now;
    p.archivedBy = actor.name;
    p.archiveReason = reason.trim();
  } else {
    delete p.archivedAt;
    delete p.archivedBy;
    delete p.archiveReason;
  }
  patientLog(p, archive ? 'archive' : 'restore', actor, now, { reason: reason.trim() });
  return true;
}

export function batchScope(data, tasks, mode, ids) {
  const selected = new Set(ids);
  const byPatient = mode === 'admin-patients';
  const work = tasks.filter((r) => selected.has(byPatient ? r.patientId : r.id));
  const patientIds = byPatient ? selected : new Set(work.map((r) => r.patientId));
  const patients = data.patients.filter((p) => patientIds.has(p.id) && !p.archivedAt);
  if (
    !selected.size ||
    patients.length !== patientIds.size ||
    (!byPatient && work.length !== selected.size)
  )
    return null;
  const calls = work.filter(
    (r) =>
      r.category === 'contact' &&
      patients.some((p) => p.id === r.patientId && eligible(p) && followId(p) === r.id),
  );
  // Reject a stale form instead of reassigning work that changed while it was open.
  const version = JSON.stringify([
    patients.map((p) => [p.id, p.coordinator?.ref, p.volunteerScope]),
    work.map((r) => [r.id, r.category, data.taskAssignments[r.id]]),
  ]);
  return { byPatient, patients, work, calls, version };
}

export function applyBatch(
  data,
  scope,
  { owner, includeWork, volunteer, dispatch, reason },
  actor,
  now = workTime(),
) {
  if (
    !adminOnly(actor) ||
    !scope ||
    !noteValid(reason) ||
    (!owner && !volunteer) ||
    (owner && (owner.assigned || onLeave(data, owner.ref, now))) ||
    (volunteer && !Array.isArray(volunteer.assigned)) ||
    (dispatch && !volunteer)
  )
    return null;
  const result = { owners: 0, tasks: 0, access: 0, calls: 0, skipped: 0 };
  const info = { reason: reason.trim() };
  const permitted = new Set(volunteer?.assigned || []);
  for (const p of scope.patients) {
    if (owner && scope.byPatient && p.coordinator?.ref !== owner.ref) {
      patientLog(p, 'coordinator', actor, now, { from: p.coordinator?.name, to: owner.name, ...info });
      p.coordinator = { ref: owner.ref, name: owner.name };
      result.owners++;
    }
    if (volunteer && !permitted.has(p.id)) {
      (p.volunteerScope ??= {})[volunteer.ref] = true;
      permitted.add(p.id);
      patientLog(p, 'grant', actor, now, { to: volunteer.name, ...info });
      result.access++;
    }
  }
  const caller = volunteer && { ...volunteer, assigned: [...permitted] };
  for (const row of scope.work) {
    const a = data.taskAssignments[row.id];
    const changeStaff = owner && (!scope.byPatient || includeWork) && a?.staffRef !== owner.ref;
    const changeCaller = dispatch && scope.calls.includes(row) && a?.volunteer?.ref !== caller.ref;
    if ((changeStaff || changeCaller) && a?.handoff) {
      result.skipped++;
      continue;
    }
    if (changeStaff && assignTask(data, row, owner, actor, now, { event: 'reassign', ...info }))
      result.tasks++;
    if (changeCaller) {
      if (a?.volunteer || a?.staffOnly || !delegate(data, row, caller, actor, now)) result.skipped++;
      else {
        data.taskAssignments[row.id].history.at(-1).reason = info.reason;
        result.calls++;
      }
    }
  }
  return result;
}
