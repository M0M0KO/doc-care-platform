import { patientSections } from '../../config/routes.js';
import { getCollection } from '../collection/model.js';
import { isFollowupRecord, patientEvents } from '../staff/events.js';
import { timelineStamp, workTime } from '../staff/schedule.js';
import { validLink } from '../wearable/devices.js';
import { lastReadingDay } from '../wearable/stream.js';

// An empty follow-up visit must not hide records from an earlier visit.
export function latestDataCollection(data, patientId) {
  const visits = data.imaging.visits
    .filter((v) => v.patientId === patientId)
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date));
  for (const visit of visits) {
    const collection = getCollection(data, patientId, visit.id);
    const rows = collection?.rows.filter((r) => r.available || r.files > 0);
    if (rows?.length) return { visitId: visit.id, visitDate: collection.visitDate, rows };
  }
  return null;
}

export function latestDataVisit(data, patientId) {
  return latestDataCollection(data, patientId)?.visitId || '';
}

// Apply the role's own filters first. Each badge then counts patients, before pagination.
export function sectionList(data, patients, section, ui) {
  const editions = ui.patientReportEditions();
  const counts = {};
  let rows;
  for (const [key] of patientSections) {
    const matching = patients.filter(sectionFilter(data, key, ui, editions));
    counts[key] = matching.length;
    if (key === section) rows = matching;
  }
  const [, cn, en, symbol] = patientSections.find(([key]) => key === section);
  return { rows, counts, editions, section, label: ui.t(cn, en), symbol };
}

export function sectionFilter(data, section, ui, editions) {
  switch (section) {
    case 'timeline':
      return (p) =>
        Boolean(timelineStamp(p.importedFollowupDate || p.lastFollowup)) ||
        patientEvents(data, p.id, ui, { skipRegistration: true }).length > 0;
    case 'care': {
      const ids = new Set(data.dailyCareRecords.map((r) => r.patientId));
      for (const plan of data.personalCarePlans) ids.add(plan.patientId);
      return (p) => ids.has(p.id) || !!p.careDecisions?.length;
    }
    case 'followup': {
      const ids = new Set(data.outcomeRecords.map((r) => r.patientId));
      for (const alert of data.careAlerts) if (alert.contactRecords?.length) ids.add(alert.patientId);
      // New files get a default due date before a call has been scheduled.
      return (p) =>
        Boolean(
          ids.has(p.id) ||
            timelineStamp(p.importedFollowupDate || p.lastFollowup) ||
            timelineStamp(p.followUp?.at) ||
            p.recurrence?.start ||
            p.phasePlan?.id ||
            p.milestones?.some((m) => !m.patientId || m.patientId === p.id) ||
            p.records?.some(isFollowupRecord),
        );
    }
    case 'data': {
      // Older assessments can belong to the patient without a visit ID.
      const assessed = new Set(data.assessments.map((r) => r.patientId));
      return (p) => assessed.has(p.id) || !!latestDataVisit(data, p.id);
    }
    case 'report': {
      const reports = editions ?? ui.patientReportEditions();
      return (p) => reports.has(p.id);
    }
    case 'watch': {
      const at = workTime();
      const readings = new Set(
        data.devices
          .filter(({ wear }) => Number.isFinite(wear?.skinTemperature) || wear?.wornMinutes > 0)
          .map((d) => d.patientId),
      );
      return (p) => (readings.has(p.id) && validLink(data, p)) || !!lastReadingDay(data, p, at);
    }
    default:
      return () => true;
  }
}
