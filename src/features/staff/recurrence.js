import { assignTask } from './ownership.js';
import { eligible, planCall, timelineStamp, workTime } from './schedule.js';

const oneDay = 86400000;
const stamp = (value) => Date.parse(value + '+08:00');

const lastMinute = stamp('9999-12-31T23:59');

export function recurrenceRule(start, interval, end, note = '') {
  const days = Number(interval);
  if (
    !Number.isInteger(days) ||
    days < 1 ||
    days > 365 ||
    start?.length !== 16 ||
    timelineStamp(start) !== start ||
    (end && (end.length !== 10 || timelineStamp(end) !== end || end <= start.slice(0, 10)))
  )
    return null;
  const rule = { start, days, end: end || '', note };
  return nextOccurrence(rule, start) ? rule : null;
}

// Anchor the series to the agreed plan, not to a late phone call or an approval time.
// Skip missed intervals rather than creating several open rounds for one patient.
export function nextOccurrence(rule, after) {
  if (
    !rule ||
    !Number.isInteger(rule.days) ||
    rule.days < 1 ||
    rule.days > 365 ||
    !rule.start ||
    rule.start.length !== 16 ||
    timelineStamp(rule.start) !== rule.start
  )
    return '';
  const first = stamp(rule.start);
  const step = rule.days * oneDay;
  const elapsed = stamp(after) - first;
  if (!Number.isFinite(elapsed)) return '';
  const time = first + Math.max(1, Math.floor(elapsed / step) + 1) * step;
  if (time > lastMinute) return '';
  const at = workTime(time);
  return rule.end && at.slice(0, 10) > rule.end ? '' : at;
}

export function scheduleNextRound(p, now = workTime()) {
  if (!eligible(p) || p.status !== 'done' || !p.recurrence || p.followUp) return null;
  const rule = p.recurrence;
  const at = nextOccurrence(rule, rule.current > now ? rule.current : now);
  if (!at) {
    delete p.recurrence;
    return null;
  }
  const id = planCall(p, { at, kind: 'routine', note: rule.note, operator: '周期计划', now });
  if (id) {
    rule.current = at;
    p.followUp.recurring = true;
  }
  return id;
}

// Volunteer approval can create the next round during review. Carry forward
// staff responsibility only, never the volunteer's one-round authorisation.
export function transferRecurringOwners(state, actor, members) {
  for (const p of state.patients) {
    const id = p.followUp?.id;
    if (!eligible(p) || !p.followUp?.recurring || !id || state.taskAssignments[id]) continue;
    const previous = state.taskAssignments[p.followTaskId];
    const owner = members.find((m) => m.ref === (previous?.cover?.ref || previous?.staffRef)) || actor;
    assignTask(state, { id, patientId: p.id }, owner, actor);
  }
}

// Projections are display-only. They are never queued, counted, or shown as bookings.
export function projectedDates(p, month, now = workTime()) {
  const rule = p?.recurrence;
  if (!rule || !p.followUp || !eligible(p) || p.status === 'done') return [];
  const dates = [];
  const priorMinute = workTime(stamp(month + '-01T00:00') - 60000);
  const cursor = [rule.current || rule.start, p.followUp.at, now, priorMinute].sort().at(-1);
  let at = nextOccurrence(rule, cursor);
  while (at && at.slice(0, 7) === month && dates.length < 31) {
    dates.push(at);
    at = nextOccurrence(rule, at);
  }
  return dates;
}
