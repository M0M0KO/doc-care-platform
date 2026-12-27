import { eligible, timelineStamp, workTime } from '../staff/schedule.js';
import { workRecords } from './statistics.js';
import { canClaimVolunteerCall, volunteerRecord } from './work.js';

const latest = (a, b) => timelineStamp(b.at).localeCompare(timelineStamp(a.at));

export function memberWork(data, tasks, member, period, now = workTime()) {
  const { start, day, pending, history, calls } = workRecords(data, tasks, period, now);
  const volunteer = Array.isArray(member.assigned);
  const patients = [];
  const open = [];
  const incoming = [];
  const following = new Set();
  for (const { task, assignment, owner, delegate, clock } of pending) {
    if (!volunteer && assignment?.handoff?.toRef === member.ref) {
      incoming.push({
        task,
        from: assignment.handoff.from,
        at: assignment.handoff.at,
        late: clock.late.has('handover'),
      });
    }
    if ((volunteer ? delegate : owner) !== member.ref) continue;
    following.add(task.patientId);
    open.push({
      patientId: task.patientId,
      task,
      assignment,
      overdue: clock.overdue,
      due: task.deadline || clock.timing?.at,
      since: clock.waits[0]?.since,
    });
  }
  // Current responsibility is independent of who closed tasks in previous rounds.
  for (const p of data.patients) {
    if (p.archivedAt) continue;
    const assigned = following.has(p.id);
    if (!volunteer) {
      const coordinator = p.coordinator?.ref === member.ref;
      if (coordinator || assigned)
        patients.push({ patientId: p.id, status: coordinator ? 'coordinator' : 'following' });
      continue;
    }
    if (!member.assigned.includes(p.id) || p.volunteerScope?.[member.ref] === false) continue;
    const records = (p.records || []).filter((r) => volunteerRecord(r, member));
    const returned = eligible(p) ? records.filter((r) => r.review?.status === 'returned') : [];
    for (const record of returned) {
      open.push({
        patientId: p.id,
        correction: true,
        since: record.review.history?.at(-1)?.at || record.date,
        overdue: false,
      });
    }
    let status = 'authorised';
    if (assigned) status = 'delegated';
    else if (returned.length) status = 'returned';
    else if (canClaimVolunteerCall(data, p, member, now)) status = 'available';
    else if (records.some((r) => r.review?.status === 'pending')) status = 'pending';
    patients.push({ patientId: p.id, status });
  }
  open.sort(
    (a, b) =>
      Number(b.overdue) - Number(a.overdue) ||
      (a.due || a.since || '9999').localeCompare(b.due || b.since || '9999'),
  );
  const done = history.filter((r) => r.actedBy === member.ref).sort(latest);
  const phone = calls
    .filter((r) => r.caller === member.ref)
    .map(({ patientId, record }) => ({
      patientId,
      at: record.date,
      result: record.result,
      review: record.review?.status,
    }))
    .sort(latest);
  return { volunteer, start, day, patients, open, incoming, done, calls: phone };
}
