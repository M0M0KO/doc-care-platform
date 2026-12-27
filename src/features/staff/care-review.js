import { recordRef } from '../../core/records.js';
import { assessmentTotal } from '../assessments/scoring.js';
import { onLeave } from '../coordination/admin-ops.js';
import { linkedLabel, linkedSources } from './care-review-sources.js';
import { eligible, timelineStamp, workTime } from './schedule.js';

export function waitingFeedback(plan) {
  const last = plan?.feedback?.at(-1);
  return last && !plan.reviews?.some((r) => r.feedbackId === last.id) ? last : null;
}

const planFor = (data, patient, id) =>
  data.personalCarePlans.find((plan) => plan.patientId === patient.id && plan.id === id);

// A stale dialog must not overwrite a new review, completion or family message.
export const planVersion = (plan) =>
  plan ? [plan.reviews?.length || 0, plan.feedback?.length || 0, !!plan.completed].join('-') : '';

export function noteOnPlan(data, patient, id, version, text, at = workTime()) {
  if (!eligible(patient)) return false;
  const plan = planFor(data, patient, id);
  text = text.trim();
  if (
    !plan ||
    plan.date !== at.slice(0, 10) ||
    planVersion(plan) !== version ||
    waitingFeedback(plan) ||
    !text ||
    text.length > 500 ||
    plan.feedback?.at(-1)?.text === text
  )
    return false;
  plan.feedback ||= [];
  plan.feedback.push({ id: recordRef(), at, title: plan.title, text });
  return true;
}

export function careSources(data, patient, plan, at = workTime()) {
  const list = linkedSources(data, patient, at);
  for (const a of data.assessments || []) {
    if (a.patientId === patient.id && a.id && a.reviewed && ['CRS-R', 'SECONDs'].includes(a.type)) {
      list.push({ kind: 'assessment', id: a.id, date: a.date, type: a.type, score: assessmentTotal(a) });
    }
  }
  for (const r of patient.records || []) {
    if (r.callId && r.review?.status === 'approved') {
      list.push({ kind: 'call', id: r.callId, date: r.date });
    }
  }
  list.sort((x, y) => String(y.date).localeCompare(String(x.date)));
  const feedback = waitingFeedback(plan);
  if (feedback && plan.patientId === patient.id)
    list.unshift({ kind: 'feedback', id: feedback.id, date: feedback.at });
  const keys = new Map();
  for (const row of list) keys.set(sourceKey(row), (keys.get(sourceKey(row)) || 0) + 1);
  return list.filter((row) => keys.get(sourceKey(row)) === 1);
}

export const sourceKey = (source) => source.kind + ':' + source.id;
export function sourceName(source, t) {
  if (source.kind === 'manual') return source.text;
  const label = linkedLabel(source, t);
  if (label) return label;
  const name =
    source.kind === 'assessment'
      ? source.type + (source.score == null ? '' : ' · ' + source.score)
      : source.kind === 'call'
        ? t('已审核随访', 'Reviewed call')
        : t('家属反馈', 'Family feedback');
  return name + ' · ' + String(source.date).replace('T', ' ');
}

export const canAdjust = (plan, today) => !plan.completed && plan.date >= today;
export const planCaption = (p) => [p.time, p.title].filter(Boolean).join(' · ');

// Validate the entire day plan on an append-only copy. A conflict on a later
// day or task must not leave earlier tasks on the family's checklist.
export function scheduleCarePlan(data, patient, actor, values, items, at = workTime()) {
  if (
    !eligible(patient) ||
    !items.length ||
    values.id ||
    values.decision !== 'add' ||
    data.patients.filter((p) => p.id === patient.id).length !== 1 ||
    !data.patients.includes(patient)
  )
    return 'unavailable';
  const draft = { ...data, personalCarePlans: [...data.personalCarePlans] };
  for (const { title, time } of items) {
    const problem = reviewPlan(draft, patient, actor, { ...values, title, time }, at);
    if (problem) return problem;
  }
  data.personalCarePlans = draft.personalCarePlans;
  return '';
}

function resolveBasis(data, patient, plan, values, at) {
  const source =
    values.basis === 'manual'
      ? { kind: 'manual', text: values.source?.trim() }
      : careSources(data, patient, plan, at).find((row) => sourceKey(row) === values.basis);
  if (!source || (source.kind === 'manual' && (!source.text || source.text.length > 150))) return null;
  if (values.expectedBasis && JSON.stringify(values.expectedBasis) !== JSON.stringify(source))
    return null;
  return source;
}

export function seriesDates(date, every, end) {
  if (!every || every === '0') return [date];
  if (
    ![1, 2, 7, 14, 30].includes(+every) ||
    !end ||
    end.length !== 10 ||
    timelineStamp(end) !== end ||
    end <= date ||
    timelineStamp(date) !== date
  )
    return [];
  const start = Date.parse(date),
    last = Date.parse(end),
    step = Number(every) * 86400000;
  const count = Math.floor((last - start) / step) + 1;
  if (!Number.isFinite(count) || count < 2 || count > 90) return [];
  return Array.from({ length: count }, (_, i) => new Date(start + i * step).toISOString().slice(0, 10));
}

export function reviewPlan(data, patient, actor, values, at = workTime()) {
  if (!actor?.ref || !actor.name || !eligible(patient) || onLeave(data, actor.ref, at))
    return 'unavailable';
  const { id, version, decision } = values;
  const plan = id ? planFor(data, patient, id) : null;
  const pending = waitingFeedback(plan);
  const assigned = pending && data.taskAssignments?.['FEED-' + plan.id + '-' + pending.id];
  if (assigned?.staffRef && assigned.staffRef !== actor.ref) return 'owner';
  const today = at.slice(0, 10);
  if (
    id
      ? !plan || !['adjust', 'keep'].includes(decision) || planVersion(plan) !== version
      : decision !== 'add'
  )
    return 'unavailable';
  if (decision === 'adjust' && !canAdjust(plan, today)) return 'locked';
  const source = resolveBasis(data, patient, plan, values, at);
  if (!source) return 'basis';
  const reply = values.reply?.trim() || '';
  if ((!reply && plan) || reply.length > 500) return 'reply';
  const date = plan?.date || values.date;
  const dates = seriesDates(date, values.repeat, values.until);
  if (!dates.length || (plan && dates.length > 1)) return 'repeat';
  const before = plan ? { title: plan.title, time: plan.time } : null;
  const after = decision === 'keep' ? { ...before } : { title: values.title?.trim(), time: values.time };
  if (decision !== 'keep') {
    const slot = date + 'T' + after.time;
    if (
      !after.title ||
      after.title.length > 150 ||
      !date ||
      date < today ||
      slot.length !== 16 ||
      timelineStamp(slot) !== slot
    )
      return 'fields';
    if (before && before.time === after.time && before.title === after.title) return 'unchanged';
    if (
      data.personalCarePlans.some(
        (p) =>
          p !== plan &&
          p.patientId === patient.id &&
          dates.includes(p.date) &&
          p.title === after.title &&
          p.time === after.time,
      )
    )
      return 'duplicate';
  }
  const previous = plan?.reviews?.at(-1);
  const feedbackId = waitingFeedback(plan)?.id;
  if (
    decision === 'keep' &&
    !feedbackId &&
    previous?.decision === 'keep' &&
    previous.reply === reply &&
    JSON.stringify(previous.basis) === JSON.stringify(source)
  )
    return 'duplicate';
  const entry = {
    id: recordRef(),
    at,
    by: actor.name,
    staffRef: actor.ref,
    basis: source,
    feedbackId,
    decision,
    before,
    after,
    reply,
  };
  if (plan) {
    plan.reviews ||= [];
    plan.reviews.push(entry);
    Object.assign(plan, after);
  } else {
    const firstId = 'PLAN-' + recordRef();
    const series =
      dates.length > 1
        ? {
            seriesId: firstId,
            seriesStaffRef: actor.ref,
            seriesEvery: +values.repeat,
            seriesStart: date,
            seriesEnd: values.until,
            seriesCount: dates.length,
          }
        : {};
    // Each day owns its own completion, replies and edits. Link to a single
    // creation review so one series doesn't publish dozens of duplicate messages.
    data.personalCarePlans.push(
      ...dates.map((day, i) => ({
        id: i ? 'PLAN-' + recordRef() : firstId,
        patientId: patient.id,
        date: day,
        ...series,
        ...after,
        completed: false,
        // This label is also used by the family assistant. Keep the evidence in the staff review.
        source: '工作人员登记',
        operator: actor.name,
        reviews: i ? [] : [entry],
      })),
    );
  }
  return '';
}

export function openCareDecisions(patient) {
  const rows = patient?.careDecisions || [];
  const closed = new Set(rows.map((d) => d.previousId).filter(Boolean));
  return rows
    .filter((d) => d.id && d.nextReview && !closed.has(d.id))
    .sort((a, b) => a.nextReview.localeCompare(b.nextReview));
}

export function careDecisionOwner(data, row) {
  const assignment = data.taskAssignments?.['PLAN-CHECK-' + row.id];
  return assignment ? assignment.staffRef || '' : row.owner;
}

export function saveCareDecision(data, patientId, actor, members, values, at = workTime()) {
  const targets = data.patients.filter((p) => p.id === patientId);
  const patient = targets[0];
  const staff = (ref) => members.find((x) => x.ref === ref && !onLeave(data, ref, at));
  if (targets.length !== 1 || !eligible(patient) || !actor?.ref || !staff(actor.ref))
    return 'unavailable';
  const { previousId, decision, nextReview, owner, confirmed, count } = values;
  const note = values.note?.trim();
  const rows = patient.careDecisions || [];
  const open = openCareDecisions(patient);
  if (count !== rows.length) return 'unavailable';
  if (previousId) {
    const previous = open.find((row) => row.id === previousId);
    if (!previous) return 'unavailable';
    const assignee = staff(careDecisionOwner(data, previous));
    if (assignee && assignee.ref !== actor.ref) return 'owner';
  }
  if (!staff(owner)) return 'owner';
  if (
    !['keep', 'adjust', 'defer'].includes(decision) ||
    !note ||
    note.length > 500 ||
    !nextReview ||
    nextReview.length !== 10 ||
    timelineStamp(nextReview) !== nextReview ||
    nextReview <= at.slice(0, 10) ||
    confirmed !== true
  )
    return 'decision';
  const basis = resolveBasis(data, patient, null, values, at);
  if (!basis) return 'basis';
  if (
    open.some(
      (row) =>
        row.id !== previousId &&
        (basis.kind === 'manual'
          ? row.basis.kind === 'manual' && row.basis.text === basis.text
          : sourceKey(row.basis) === sourceKey(basis)),
    )
  )
    return 'open';
  const record = {
    id: recordRef(),
    at,
    staffRef: actor.ref,
    by: staff(actor.ref).name,
    owner,
    ownerName: staff(owner).name,
    decision,
    note,
    nextReview,
    basis,
    previousId: previousId || '',
    planId: '',
  };
  if (decision === 'adjust') {
    if (!values.reply?.trim()) return 'reply';
    const start = data.personalCarePlans.length;
    const error = reviewPlan(
      data,
      patient,
      staff(actor.ref),
      {
        ...values,
        decision: values.planId ? 'adjust' : 'add',
        id: values.planId,
        expectedBasis: basis,
      },
      at,
    );
    if (error) return error;
    record.planId = values.planId || data.personalCarePlans[start].id;
  }
  (patient.careDecisions ??= []).push(record);
  return '';
}
