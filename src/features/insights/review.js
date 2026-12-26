import { recordRef } from '../../core/records.js';
import { inputVersion } from '../reports/inputs.js';
import { eligible, workTime } from '../staff/schedule.js';
import { onLeave } from '../coordination/admin-ops.js';

export const topics = {
  care: ['日常照护', 'Daily care'],
  scales: ['行为评估', 'Assessments'],
  records: ['采集与报告', 'Records and reports'],
  band: ['手环监测', 'Wristband'],
  follow: ['长期随访', 'Follow-up'],
};
export const topicList = (keys, t) => keys.map((k) => t(...topics[k])).join(' · ');

// Versions only. Acknowledgements, viewing a record, handoffs and changing UI
// language must not cause a new change alert. No duplicate raw files or notes.
export function wristEvents(data, id) {
  return (data.careEvents || []).filter(
    (e) => e.patientId === id && e.deviceId && ['missing', 'removed', 'recovered'].includes(e.type),
  );
}
function inputVersions(data, p) {
  const own = (r) => r.patientId === p.id;
  const forPatient = (rows) => (rows || []).filter(own);
  const visits = forPatient(data.imaging?.visits);
  const calls = (p.records || []).filter((r) => !r.patientId || own(r));
  const w = p.wearable;
  const drafts = forPatient(data.informationDrafts);
  const assets = forPatient(data.imaging?.assets);
  const files = forPatient(data.fileSubmissions);
  const releases = forPatient(p.reportReleases);
  // Retain the visit that changed even if the reviewer has another visit selected.
  const recordsByVisit = Object.fromEntries(
    [...visits, { id: '' }].map((v) => {
      const same = (r) => (r.visitId || '') === v.id;
      return [
        v.id,
        inputVersion([
          v.date,
          p.collection?.[v.id],
          drafts.filter(same),
          assets
            .filter(same)
            .map((r) => [
              r.id,
              r.kind,
              r.date,
              r.level,
              r.summary,
              r.reference,
              r.permission,
              r.identityChecked,
            ]),
          files.filter(same).map((r) => [r.id, r.kind, r.date, r.status]),
          releases.filter(same).map((r) => [r.version, r.at]),
        ]),
      ];
    }),
  );
  return {
    care: inputVersion([
      forPatient(data.dailyCareRecords),
      forPatient(data.personalCarePlans),
      p.dailyCare,
      p.careDecisions,
      data.careJourneys?.[p.id],
      forPatient(data.serviceRequests).map((r) => [
        r.id,
        r.status,
        r.history?.length,
        r.questions?.length,
        r.needsReply,
        r.reply,
      ]),
    ]),
    scales: inputVersion(forPatient(data.assessments)),
    recordsByVisit,
    records: inputVersion(recordsByVisit),
    band: inputVersion([
      w?.history,
      w?.gaps,
      w?.receipts,
      w?.checks?.filter(own),
      wristEvents(data, p.id),
      forPatient(data.careAlerts).map((r) => [
        r.id,
        r.created,
        r.status,
        r.recovered,
        r.outcome,
        r.familyResponse,
      ]),
    ]),
    follow: inputVersion([
      p.followUp,
      p.phasePlan,
      p.milestones?.filter((r) => !r.patientId || own(r)),
      p.lastFollowup,
      calls.filter((r) => r.result || r.type === 'appointment' || r.volunteerRef),
      forPatient(data.outcomeRecords),
    ]),
  };
}
export const reviewsOf = (p) => (p.insightReviews || []).filter((r) => r.patientId === p.id);
export function reviewState(data, p) {
  const last = reviewsOf(p).at(-1);
  const versions = inputVersions(data, p);
  const changed = last ? Object.keys(topics).filter((k) => last.versions?.[k] !== versions[k]) : [];
  const changedVisits = changed.includes('records')
    ? (data.imaging?.visits || [])
        .filter(
          (v) =>
            v.patientId === p.id &&
            last.versions?.recordsByVisit?.[v.id] !== versions.recordsByVisit[v.id],
        )
        .map((v) => ({ id: v.id, date: v.date }))
    : [];
  const taskId = changed.length ? 'CHANGES-' + p.id + '-' + last.id : '';
  const assignment = data.taskAssignments?.[taskId];
  const owner = taskId ? (assignment ? assignment.staffRef : last.staffRef) : '';
  const revision = JSON.stringify([p.id, last?.id, versions, owner, assignment?.history?.length]);
  return { last, versions, changed, changedVisits, taskId, owner, revision };
}

export function saveInsight(data, id, actor, members, values, at = workTime()) {
  const matches = data.patients.filter((r) => r.id === id);
  const p = matches[0];
  if (
    matches.length !== 1 ||
    !eligible(p) ||
    !actor?.ref ||
    !members.some((r) => r.ref === actor.ref) ||
    onLeave(data, actor.ref, at)
  )
    return 'access';
  const current = reviewState(data, p);
  if (values.revision !== current.revision || (current.last && !current.taskId)) return 'stale';
  if (current.owner && current.owner !== actor.ref && members.some((m) => m.ref === current.owner))
    return 'owner';
  const note = values.note?.trim(),
    brief = values.brief?.trim() || '';
  if (
    !note ||
    note.length > 500 ||
    brief.length > 400 ||
    values.confirmed !== true ||
    !!brief !== values.share
  )
    return 'review';
  (p.insightReviews ??= []).push({
    id: recordRef(),
    patientId: id,
    at,
    staffRef: actor.ref,
    by: actor.name,
    note,
    brief,
    changed: current.changed,
    versions: current.versions,
    taskId: current.taskId,
  });
  return '';
}
