import { recordRef } from '../../core/records.js';
// Wall times are always China Standard Time, including on browsers in other zones.
const minute = 60_000;
const offset = 480 * minute;
export function workTime(now = Date.now()) {
  return new Date(now + offset).toISOString().slice(0, 16);
}
export function timelineStamp(input) {
  const source = String(input || '').trim();
  if (/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(source)) {
    const ms = Date.parse(source);
    return Number.isFinite(ms) ? workTime(ms) : '';
  }
  const match = source.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/,
  );
  if (!match) return '';
  const [, y, m, d, h, min] = match;
  const pad = (n) => n.padStart(2, '0');
  const day = `${y}-${pad(m)}-${pad(d)}`;
  const stamp = day + 'T' + (h ? pad(h) + ':' + min : '00:00');
  const ms = Date.parse(stamp + '+08:00');
  if (!Number.isFinite(ms) || workTime(ms) !== stamp) return '';
  return h ? stamp : day;
}
export function validFuture(at, now = workTime()) {
  return typeof at === 'string' && at.length === 16 && timelineStamp(at) === at && at > now;
}
export function quickTime(option, now = Date.now()) {
  if (option === 'tomorrow') return workTime(now + 1440 * minute).slice(0, 10) + 'T10:00';
  return workTime(now + 60 * minute);
}
export const scheduledTime = (at) => timelineStamp(at).replace('T', ' ');
export const followId = (p) => p.followUp?.id || p.followTaskId || 'FOLLOW-' + p.id;
export const eligible = (p) =>
  p && !p.archivedAt && p.vitalStatus !== 'deceased-verified' && p.vitalStatus !== 'death-reported';

// v53 wrote the same kind for missed calls and agreed callbacks. Only the
// matching, automatically logged missed attempt changes the meaning of an old slot.
export function planKind(p) {
  const plan = p.followUp;
  if (plan?.kind !== 'callback' || plan.familyConfirmed) return plan?.kind || 'routine';
  const records = p.records || [];
  const i = records.findLastIndex((r) => r.type === 'appointment' && r.taskId === plan.id);
  const attempt = records[i - 1];
  return attempt?.result === 'unreachable' &&
    attempt.taskId === plan.id &&
    attempt.date === records[i].date &&
    attempt.nextContact === plan.at &&
    records[i].scheduledAt === plan.at
    ? 'retry'
    : 'callback';
}

export function familyAppointment(p) {
  const current = appointment(p);
  return current?.kind === 'callback' ? current : null;
}

export function appointment(p) {
  if (!eligible(p) || p.status === 'done') return null;
  return {
    id: followId(p),
    at: timelineStamp(p.followUp?.at || p.due),
    kind: planKind(p),
    note: p.followUp?.note || '',
  };
}
export function dueBucket(at, now = workTime()) {
  if (!at) return 'open';
  const today = now.slice(0, 10);
  if (at.slice(0, 10) > today) return 'later';
  if (at.slice(0, 10) < today || (at.length > 10 && at < now)) return 'late';
  return 'today';
}
export function followStatus(p, now = workTime()) {
  if (!eligible(p)) return 'paused';
  if (p.status === 'done') return 'done';
  return dueBucket(appointment(p).at, now) === 'late' ? 'overdue' : 'pending';
}
export function taskTiming(task, data) {
  if (task.category !== 'contact') return null;
  if (task.id.startsWith('FOLLOW-')) {
    return appointment(data.patients.find((p) => p.id === task.patientId));
  }
  const alert = data.careAlerts.find((a) => a.id === task.id);
  if (alert?.status === 'retry')
    return { id: task.id, kind: 'retry', at: timelineStamp(alert.nextContact) };
  return null;
}

function logPlan(p, action, prior, owner, now) {
  const plan = p.followUp;
  p.records.push({
    type: 'appointment',
    taskId: plan.id,
    date: now,
    action,
    scheduledAt: plan.at,
    previousAt: prior,
    operator: owner,
    kind: planKind(p),
    notes: plan.note,
    text:
      (action === 'cancel' ? '取消' : action === 'move' ? '调整' : '安排') +
      (planKind(p) === 'retry' ? '内部重试' : planKind(p) === 'callback' ? '预约回拨' : '随访') +
      ' · ' +
      scheduledTime(plan.at) +
      (plan.note ? ' · ' + plan.note : ''),
  });
}

// A callback keeps its task and owner. A completed call followed by a new appointment
// gets a separate identity so the finished cycle stays in history.
export function planCall(p, { at, kind = 'routine', note = '', operator, now = workTime() }) {
  if (
    !eligible(p) ||
    p.records?.some(
      (r) => r.result === 'contacted' && ['pending', 'returned'].includes(r.review?.status),
    ) ||
    !validFuture(at, now) ||
    !['routine', 'callback', 'retry', 'records'].includes(kind)
  )
    return null;
  const prior = p.followUp;
  const original = prior?.original || { status: p.status, due: p.due };
  const id = p.status === 'done' ? 'FOLLOW-' + p.id + '-' + recordRef() : followId(p);
  p.followUp = {
    id,
    at,
    kind,
    note,
    original,
    ...(kind === 'callback' ? { familyConfirmed: true } : {}),
  };
  p.due = at.slice(0, 10);
  p.status = 'pending';
  logPlan(p, prior ? 'move' : 'add', prior?.at || '', operator, now);
  return id;
}

export function cancelPlan(p, operator, now = workTime()) {
  if (!p.followUp) return;
  const { original } = p.followUp;
  logPlan(p, 'cancel', '', operator, now);
  p.status = original?.status || 'pending';
  if (original) p.due = original.due;
  delete p.followUp;
  delete p.recurrence;
}

export function applyCall(p, record) {
  if (!eligible(p) || (record.nextContact && !validFuture(record.nextContact, record.date))) return null;
  if (p.status === 'done') p.followTaskId = 'FOLLOW-' + p.id + '-' + recordRef();
  record.taskId = followId(p);
  const done = record.result === 'contacted';
  // Preserve the date-only history in older files before the first new result replaces it.
  if (done && !p.importedFollowupDate && timelineStamp(p.lastFollowup)) {
    p.importedFollowupDate = p.lastFollowup;
  }
  p.records.push(record);
  if (done) {
    p.status = 'done';
    p.lastFollowup = record.date.slice(0, 10);
    p.followTaskId = record.taskId;
    delete p.followUp;
  } else {
    p.status = 'pending';
    // Once an attempt is logged, cancelling the next slot must not discard the open call.
    p.due = record.date.slice(0, 10);
    p.followTaskId = record.taskId;
    if (p.followUp) p.followUp.original = { status: 'pending', due: p.due };
  }
  if (record.nextContact) {
    // In persisted call results "retry" means the family agreed to a callback.
    const kind = done
      ? 'routine'
      : record.result === 'incomplete'
        ? 'records'
        : record.result === 'retry'
          ? 'callback'
          : 'retry';
    return planCall(p, {
      at: record.nextContact,
      kind,
      note: record.nextNote || '',
      operator: record.operator,
      now: record.date,
    });
  }
  if (!done) delete p.followUp;
  return null;
}
