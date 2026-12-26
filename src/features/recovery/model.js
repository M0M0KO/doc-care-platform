import { workTime, eligible, timelineStamp } from '../staff/schedule.js';
import { onLeave } from '../coordination/admin-ops.js';
import { recordRef } from '../../core/records.js';
import { compareAssessments } from '../assessments/visits.js';
import { assessmentTotal } from '../assessments/scoring.js';
import { milestoneLink } from './phases.js';

export const phases = [
  ['intake', '首次登记', 'Intake'],
  ['discharge', '出院或转院', 'Discharge or transfer'],
  ['month1', '1 个月', '1 month'],
  ['month3', '3 个月', '3 months'],
  ['month6', '6 个月', '6 months'],
  ['month12', '12 个月', '12 months'],
  ['annual', '年度随访', 'Annual follow-up'],
  ['other', '其他随访', 'Other follow-up'],
];
export const support = [
  ['full', '全程协助', 'Full support'],
  ['some', '部分协助', 'Some support'],
  ['none', '无需协助', 'No assistance reported'],
  ['unknown', '情况不详', 'Unknown'],
];
const caption = (list, key, t) => {
  const row = list.find((x) => x[0] === key);
  return row ? t(row[1], row[2]) : '';
};
export const phaseTitle = (phase, t) => caption(phases, phase, t);
export const supportTitle = (key, t) => caption(support, key, t);
export function recoverySummary(data, id, family = false) {
  const patient = data.patients.find((p) => p.id === id);
  if (!patient) return null;
  const records = (patient.milestones || [])
    .filter((r) => (!r.patientId || r.patientId === id) && (!family || r.brief))
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date));
  const milestones = family
    ? records.map(({ phase, date, brief }) => ({ phase, date, brief }))
    : records;
  const scales = data.assessments
    .filter(
      (r) =>
        r.patientId === id &&
        (!r.visitId || data.imaging.visits.some((v) => v.id === r.visitId && v.patientId === id)) &&
        r.reviewed === true &&
        ['SECONDs', 'CRS-R'].includes(r.type) &&
        assessmentTotal(r) != null,
    )
    .sort(compareAssessments);
  const visits = data.imaging.visits
    .filter((v) => v.patientId === id)
    .sort((a, b) => a.date.localeCompare(b.date));
  const summaries = visits.map((v) => ({
    date: v.date,
    count: scales.filter((a) => a.visitId === v.id).length,
  }));
  const outcomes = family
    ? []
    : data.outcomeRecords
        .filter((r) => r.patientId === id)
        .reverse()
        .sort((a, b) => b.date.localeCompare(a.date));
  return { milestones, scales, summaries, outcomes };
}

// A follow-up observation never overwrites vital status, the appointment, or a formal scale.
export function saveMilestone(data, id, actor, info, now = workTime()) {
  const patient = data.patients.find((p) => p.id === id);
  if (!eligible(patient) || !actor?.ref || !actor.name || onLeave(data, actor.ref, now)) return 'access';
  const { phase, assistance, date } = info;
  if (
    !phases.some((x) => x[0] === phase) ||
    !support.some((x) => x[0] === assistance) ||
    !info.confirmed ||
    typeof date !== 'string' ||
    date.length !== 10 ||
    timelineStamp(date) !== date ||
    date > now.slice(0, 10)
  )
    return 'invalid';
  const source = info.source?.trim(),
    note = info.note?.trim(),
    brief = info.brief?.trim() || '';
  if (!source || !note || source.length > 140 || note.length > 1000 || brief.length > 500)
    return 'invalid';
  const list = patient.milestones || [];
  if (list.length !== info.count) return 'stale';
  const stage = info.stageId ? milestoneLink(data, id, info, now, actor) : {};
  if (!stage || (info.callId && !info.stageId)) return 'stale';
  if (stage.error) return stage.error;
  if (info.stageId && brief && info.share !== true) return 'invalid';
  if (
    list.some(
      (x) =>
        x.date === date &&
        x.phase === phase &&
        x.note === note &&
        x.source === source &&
        x.assistance === assistance &&
        x.brief === brief,
    )
  )
    return 'duplicate';
  const evidence = data.outcomeRecords.find(
    (x) => x.id === info.outcomeId && x.patientId === id && x.verified && x.date <= date,
  );
  if (info.outcomeId && !evidence) return 'link';
  (patient.milestones ??= []).push({
    id: recordRef(),
    ...stage,
    date,
    phase,
    assistance,
    note,
    source,
    brief,
    outcomeId: evidence?.id || '',
    at: now,
    by: actor.name,
    staffRef: actor.ref,
  });
  return '';
}
