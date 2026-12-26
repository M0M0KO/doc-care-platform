import { eligible, timelineStamp, workTime } from '../staff/schedule.js';
import { behaviorItems } from '../guidance/review.js';
import { careDecisionOwner } from '../staff/care-review.js';
import { getCollection } from '../collection/model.js';
import { validLink, equipment } from '../wearable/devices.js';
import { signalDay } from '../wearable/stream.js';
import { openBandChecks } from '../wearable/checks.js';
import { phaseRows, stagePeriods } from '../recovery/phases.js';
import { researchRows } from '../research/model.js';
import { taskDeadline, waitHours } from './overdue.js';

// The same exceptions that reduce a rate populate its drill-down. A zero
// denominator remains unknown. Minutes are summed, never averaged by patient.
function measure(rows, passes) {
  const gaps = rows.filter((row) => !passes(row));
  return { count: rows.length - gaps.length, total: rows.length, gaps };
}

function careSnapshot(data, tasks, active, now) {
  const day = now.slice(0, 10);
  const plans = [],
    feedback = [],
    reviews = [],
    handovers = [];
  for (const plan of data.personalCarePlans || []) {
    const { patientId, date, time } = plan;
    if (!active.has(patientId)) continue;
    const when = timelineStamp(time ? date + 'T' + time : date);
    if (when && when <= now) plans.push({ patientId, date: when, done: plan.completed });
    const replies = new Set(
      (plan.reviews || []).filter((r) => r.feedbackId && r.reply?.trim()).map((r) => r.feedbackId),
    );
    for (const f of plan.feedback || []) {
      if (!f.id || timelineStamp(f.at) > now) continue;
      feedback.push({ patientId, date: timelineStamp(f.at), done: replies.has(f.id) });
    }
  }
  for (const p of active.values()) {
    const decisions = p.careDecisions || [];
    const superseded = new Set(decisions.map((r) => r.previousId).filter(Boolean));
    for (const d of decisions) {
      const date = timelineStamp(d.nextReview);
      if (!d.id || !date || date > day) continue;
      reviews.push({
        patientId: p.id,
        date,
        owner: careDecisionOwner(data, d),
        done: superseded.has(d.id),
      });
    }
  }
  const observations = behaviorItems(data)
    .filter((r) => active.has(r.patientId) && timelineStamp(r.loggedAt) <= now)
    .map((r) => ({
      patientId: r.patientId,
      owner: r.owner,
      origin: r.origin,
      date: timelineStamp(r.loggedAt),
      done: r.state === 'reviewed',
    }));
  const visited = new Set();
  for (const task of tasks) {
    if (!active.has(task.patientId) || visited.has(task.id)) continue;
    visited.add(task.id);
    const clock = taskDeadline(task, data, now).waits.find((r) => r.kind === 'handover');
    if (clock)
      handovers.push({
        patientId: task.patientId,
        date: clock.since,
        owner: data.taskAssignments[task.id]?.staffRef,
        late: clock.late,
      });
  }
  return {
    plans: measure(plans, (r) => r.done),
    feedback: measure(feedback, (r) => r.done),
    reviews: measure(reviews, (r) => r.done),
    observations: measure(observations, (r) => r.done),
    handovers: measure(handovers, (r) => !r.late),
    handoverHours: waitHours(data, 'handover'),
  };
}

function collectionSnapshot(data, active, now) {
  const required = [],
    checks = [],
    supplement = [];
  let visits = 0;
  for (const visit of data.imaging.visits) {
    const { id, patientId } = visit;
    if (!active.has(patientId)) continue;
    const view = getCollection(data, patientId, id);
    if (!view) continue;
    visits++;
    for (const row of view.rows) {
      if (row.plan === 'skip') continue;
      const item = {
        patientId,
        visitId: id,
        date: visit.date,
        key: row.key,
        ready: row.status === 'ready',
        failed: row.qc === 'fail',
        available: row.available,
      };
      const due = timelineStamp(row.plannedAt || visit.date);
      if (row.plan === 'required' && due && due <= now) required.push(item);
      if (row.available || row.files || item.failed) checks.push(item);
      if (row.task) supplement.push({ ...item, owner: row.owner, due: row.due });
    }
  }
  return {
    visits,
    required: measure(required, (r) => r.ready),
    checks: measure(checks, (r) => r.ready),
    failed: checks.filter((r) => r.failed).length,
    supplement: supplement.sort((a, b) => a.due.localeCompare(b.due)),
  };
}

function wristbandSnapshot(data, active, now) {
  const day = now.slice(0, 10);
  const dates = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.parse(day) - (6 - i) * 86400000).toISOString().slice(0, 10),
  );
  const rows = [];
  let closed = 0;
  for (const p of active.values()) {
    closed += (p.wearable?.checks || []).filter(
      (r) => r.patientId === p.id && r.status === 'done',
    ).length;
    if (!validLink(data, p) || !equipment(data, p).assignments.some((b) => b.start)) continue;
    const row = { patientId: p.id, planned: 0, heart: 0, worn: 0 };
    for (const date of dates) {
      for (const point of signalDay(data, p, date, now).samples) {
        if (!point) continue;
        row.planned++;
        if (point.worn) row.worn++;
        if (point.heart != null) row.heart++;
      }
    }
    if (row.planned) rows.push(row);
  }
  const total = rows.reduce((sum, r) => sum + r.planned, 0);
  const minutes = (key) => ({
    total,
    count: rows.reduce((sum, r) => sum + r[key], 0),
    gaps: rows
      .filter((r) => r[key] < r.planned)
      .map((r) => ({ patientId: r.patientId, count: r[key], total: r.planned })),
  });
  const gaps = openBandChecks(data)
    .filter((r) => active.has(r.patientId))
    .map((r) => ({
      patientId: r.patientId,
      date: r.start,
      end: r.end,
      due: r.due,
      owner: r.activeOwner,
      received: !!r.receivedAt,
    }));
  return {
    start: dates[0],
    people: rows.length,
    heart: minutes('heart'),
    worn: minutes('worn'),
    checks: { count: closed, total: closed + gaps.length, gaps },
  };
}

function studySnapshot(data, active, phases, now) {
  // Reuse the research population rules. Never read personal notes,
  // saved cohorts, user assignments or export permissions here.
  const ids = new Set(
    researchRows(data, {}, now)
      .filter((r) => active.has(r.patientId))
      .map((r) => r.patientId),
  );
  const scoped = phases.filter((r) => ids.has(r.patientId));
  const planned = new Set(scoped.map((r) => r.patientId));
  const started = scoped
    .filter((r) => r.start <= now.slice(0, 10))
    .map((r) => ({
      patientId: r.patientId,
      phase: r.phase,
      months: r.months,
      start: r.start,
      end: r.end,
      reached: !!(r.milestone ? r.milestone.callId : r.call),
      confirmed: !!r.milestone,
      date: r.milestone?.date || '',
      inWindow: r.inWindow,
      overdue: r.overdue,
    }));
  const stats = (rows) => ({
    total: rows.length,
    reached: rows.filter((r) => r.reached).length,
    confirmed: rows.filter((r) => r.confirmed).length,
    inWindow: rows.filter((r) => r.inWindow).length,
    overdue: rows.filter((r) => r.overdue).length,
    gaps: rows.filter((r) => !r.inWindow),
  });
  return {
    people: ids.size,
    planned: planned.size,
    upcoming: scoped.length - started.length,
    ...stats(started),
    stages: stagePeriods.map((phase) => ({ phase, ...stats(started.filter((r) => r.phase === phase)) })),
  };
}

export function adminQuality(data, tasks, now = workTime(), includeStudy = false) {
  const counts = new Map();
  for (const p of data.patients) counts.set(p.id, (counts.get(p.id) || 0) + 1);
  const active = new Map(
    data.patients
      .filter(
        (p) =>
          p.id &&
          eligible(p) &&
          counts.get(p.id) === 1 &&
          (!p.enrolled || timelineStamp(p.enrolled) <= now),
      )
      .map((p) => [p.id, p]),
  );
  const phases = phaseRows(data, now).filter((r) => active.has(r.patientId));
  const due = phases
    .filter((r) => r.start <= now.slice(0, 10))
    .map((r) => ({
      patientId: r.patientId,
      months: r.months,
      date: r.start,
      end: r.end,
      owner: r.owner,
      overdue: r.overdue,
      reached: !!r.call,
      done: !!r.milestone,
    }));
  return {
    now,
    people: active.size,
    care: careSnapshot(data, tasks, active, now),
    collection: collectionSnapshot(data, active, now),
    wearable: wristbandSnapshot(data, active, now),
    followUp: measure(due, (r) => r.done),
    study: includeStudy ? studySnapshot(data, active, phases, now) : null,
  };
}
