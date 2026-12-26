import { recordRef } from '../../core/records.js';
import { assessmentTotal } from '../assessments/scoring.js';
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

export function careSources(data, patient, plan) {
  const list = [];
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
  return list;
}

export const sourceKey = (source) => source.kind + ':' + source.id;
export function sourceName(source, t) {
  if (source.kind === 'manual') return source.text;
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

export function reviewPlan(data, patient, actor, values, at = workTime()) {
  if (!actor?.ref || !actor.name || !eligible(patient)) return 'unavailable';
  const { id, version, decision, basis } = values;
  const plan = id ? planFor(data, patient, id) : null;
  const today = at.slice(0, 10);
  if (
    id
      ? !plan || !['adjust', 'keep'].includes(decision) || planVersion(plan) !== version
      : decision !== 'add'
  )
    return 'unavailable';
  if (decision === 'adjust' && !canAdjust(plan, today)) return 'locked';
  const source =
    basis === 'manual'
      ? { kind: 'manual', text: values.source?.trim() }
      : careSources(data, patient, plan).find((row) => sourceKey(row) === basis);
  if (!source || (source.kind === 'manual' && (!source.text || source.text.length > 150)))
    return 'basis';
  const reply = values.reply?.trim() || '';
  if ((!reply && plan) || reply.length > 500) return 'reply';
  const date = plan?.date || values.date;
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
          p.date === date &&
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
    data.personalCarePlans.push({
      id: 'PLAN-' + recordRef(),
      patientId: patient.id,
      date,
      ...after,
      completed: false,
      // This label is also used by the family assistant. Keep the evidence in the staff review.
      source: '工作人员登记',
      operator: actor.name,
      reviews: [entry],
    });
  }
  return '';
}
