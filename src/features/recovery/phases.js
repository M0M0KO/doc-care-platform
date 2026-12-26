import { recordRef } from '../../core/records.js';
import { onLeave } from '../coordination/admin-ops.js';
import { eligible, timelineStamp, workTime } from '../staff/schedule.js';

export const stagePeriods = ['month1', 'month3', 'month6', 'month12', 'annual'];
export const anchors = [
  ['enrolled', '登记日', 'Registration'],
  ['discharge', '出院或转院日', 'Discharge or transfer'],
  ['onset', '发病或受伤日', 'Onset or injury'],
  ['custom', '另选基准日', 'Other reference date'],
];
const validDay = (v) => typeof v === 'string' && v.length === 10 && timelineStamp(v) === v;
const day = (date) => date.toISOString().slice(0, 10);
const shift = (date, delta) => day(new Date(Date.parse(date) + delta * 86400000));

// Always use the original calendar day. Jan 31 -> Feb 28/29 -> Apr 30, never Mar 2.
export function monthTarget(base, months) {
  if (!validDay(base) || !Number.isInteger(months) || months < 1) return '';
  const dt = new Date(base);
  const d = dt.getUTCDate();
  dt.setUTCMonth(dt.getUTCMonth() + months + 1, 0);
  dt.setUTCDate(Math.min(d, dt.getUTCDate()));
  return dt.getUTCFullYear() < 10000 ? day(dt) : '';
}

function validPlan(plan) {
  return (
    plan &&
    validDay(plan.base) &&
    anchors.some(([k]) => k === plan.anchor) &&
    Number.isInteger(plan.window) &&
    plan.window >= 0 &&
    plan.window <= 14 &&
    Array.isArray(plan.periods) &&
    plan.periods.length > 0 &&
    new Set(plan.periods).size === plan.periods.length &&
    plan.periods.every((k) => stagePeriods.includes(k))
  );
}

export function stageWindows(plan, now = workTime()) {
  if (!validPlan(plan) || !validDay(now.slice(0, 10))) return [];
  const stages = [];
  const add = (phase, months) => {
    const target = monthTarget(plan.base, months);
    if (!target) return;
    const end = shift(target, plan.window);
    if (!validDay(end)) return;
    stages.push({ phase, months, target, start: shift(target, -plan.window), end });
  };
  for (const phase of stagePeriods.slice(0, 4)) {
    if (plan.periods.includes(phase)) add(phase, Number(phase.slice(5)));
  }
  if (plan.periods.includes('annual')) {
    // 12 months is the first anniversary. Include the next annual visit for planning.
    const last = Math.max(2, Number(now.slice(0, 4)) - Number(plan.base.slice(0, 4)) + 1);
    for (let year = 2; year <= last; year++) add('annual', year * 12);
  }
  return stages;
}

export function savePhasePlan(data, patientId, actor, values, members, now = workTime()) {
  const p = data.patients.find((row) => row.id === patientId);
  if (
    !eligible(p) ||
    !actor?.ref ||
    !members.some((m) => m.ref === actor.ref) ||
    onLeave(data, actor.ref, now)
  )
    return 'access';
  const old = p.phasePlan;
  if ((old?.revision || 0) !== values.revision) return 'stale';
  const { anchor, base, periods, owner } = values;
  const config = { anchor, base, periods, owner, window: values.window };
  if (
    !validPlan(config) ||
    base > now.slice(0, 10) ||
    (anchor === 'enrolled' && base !== p.enrolled) ||
    !members.some((m) => m.ref === owner) ||
    onLeave(data, owner, now) ||
    !stageWindows(config, now).length
  )
    return 'invalid';
  const confirmed = (p.milestones || []).filter((m) => m.stageId);
  if (
    confirmed.some(
      (m) =>
        !periods.includes(m.phase) ||
        base !== m.base ||
        old?.window !== config.window ||
        old.anchor !== anchor,
    )
  )
    return 'locked';
  const changedDates =
    old && (base !== old.base || old.anchor !== anchor || old.window !== config.window);
  const history = old
    ? [
        ...(old.history || []),
        {
          base: old.base,
          anchor: old.anchor,
          window: old.window,
          periods: old.periods,
          owner: old.owner,
          at: old.at,
          by: old.by,
        },
      ]
    : [];
  p.phasePlan = {
    ...config,
    id: old && !changedDates ? old.id : recordRef(),
    revision: values.revision + 1,
    at: now,
    by: actor.name,
    staffRef: actor.ref,
    history,
  };
  return '';
}

export function callKey(r) {
  return r?.callId || (r?.taskId && r?.staffRef ? r.taskId + '@' + r.date : '');
}
function contacts(p, at) {
  const used = new Set((p.milestones || []).map((m) => m.callId).filter(Boolean));
  const counts = new Map();
  const rows = (p.records || []).filter((r) => {
    const id = callKey(r),
      when = timelineStamp(r.date);
    if (
      !id ||
      !when ||
      when > at ||
      used.has(id) ||
      r.result !== 'contacted' ||
      (r.patientId && r.patientId !== p.id)
    )
      return false;
    if (r.volunteerRef || r.volunteerId || r.review) {
      if (r.review?.status !== 'approved' || !r.callId || r.patientId !== p.id) return false;
    } else if (!r.staffRef) return false;
    counts.set(id, (counts.get(id) || 0) + 1);
    return true;
  });
  return rows
    .filter((r) => counts.get(callKey(r)) === 1)
    .reverse()
    .sort((a, b) => timelineStamp(b.date).localeCompare(timelineStamp(a.date)));
}

// A schedule is opt-in. Never infer a completed follow-up from a task, charge,
// imported date, unanswered call or a volunteer submission awaiting review.
export function phaseRows(data, at = workTime(), patientId = '') {
  const rows = [];
  const today = at.slice(0, 10);
  if (!validDay(today)) return rows;
  for (const p of data.patients) {
    if ((patientId && p.id !== patientId) || !eligible(p) || !p.phasePlan?.id) continue;
    const plan = p.phasePlan;
    const stages = stageWindows(plan, at);
    const calls = contacts(p, at.length === 10 ? today + 'T23:59' : at);
    for (const [index, stage] of stages.entries()) {
      const id = p.id + '-' + plan.id + '-' + stage.months;
      const milestone = p.milestones?.find((m) => m.stageId === id) || null;
      const open = !milestone && today >= stage.start;
      const overdue = open && today > stage.end;
      // A delayed callback can inform the most recent missed stage only. A staff
      // member must confirm it as late and it never counts as on-time coverage.
      const next = stages[index + 1]?.start;
      const candidates = open
        ? calls.filter((c) => {
            const d = timelineStamp(c.date).slice(0, 10);
            return d >= stage.start && (!next || d < next);
          })
        : [];
      const call =
        candidates.find((c) => timelineStamp(c.date).slice(0, 10) <= stage.end) || candidates[0] || null;
      const status = milestone
        ? 'confirmed'
        : !open
          ? 'upcoming'
          : call
            ? 'review'
            : overdue
              ? 'late'
              : 'due';
      const assignment = data.taskAssignments?.['PHASE-CHECK-' + id];
      const owner = assignment ? assignment.staffRef || '' : plan.owner;
      rows.push({
        ...stage,
        id,
        patientId: p.id,
        base: plan.base,
        revision: plan.revision,
        status,
        overdue,
        open,
        owner,
        call,
        milestone,
        inWindow: !!milestone && milestone.date >= stage.start && milestone.date <= stage.end,
      });
    }
  }
  return rows.sort((a, b) => a.target.localeCompare(b.target) || a.patientId.localeCompare(b.patientId));
}

// A handoff offer does not transfer responsibility until it is accepted.
export const canConfirmPhase = (row, actor) => !!actor?.ref && (!row.owner || row.owner === actor.ref);

// Re-evaluate the same plan, contact and assignment at submit time.
export function milestoneLink(data, patientId, values, now, actor) {
  const stage = phaseRows(data, now, patientId).find((x) => x.id === values.stageId);
  if (
    !stage?.open ||
    stage.revision !== values.revision ||
    stage.phase !== values.phase ||
    stage.owner !== values.owner ||
    values.date < stage.start ||
    callKey(stage.call) !== values.expectedCall
  )
    return null;
  if (!canConfirmPhase(stage, actor)) return { error: 'access' };
  if (
    values.callId &&
    (values.callId !== callKey(stage.call) ||
      values.date !== timelineStamp(stage.call?.date).slice(0, 10))
  )
    return null;
  return {
    stageId: stage.id,
    base: stage.base,
    target: stage.target,
    start: stage.start,
    end: stage.end,
    callId: values.callId || '',
  };
}
