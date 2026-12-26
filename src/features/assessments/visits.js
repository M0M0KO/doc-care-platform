// A missing clock time is a date-only observation. Do not manufacture midnight.
export function assessmentWhen(record) {
  return record.time ? record.date + ' ' + record.time : record.date;
}

// Dates and HH:mm are zero-padded Beijing wall times. Stable sorting preserves entry
// order for ties and keeps date-only rows together before that day's timed entries.
export function compareAssessments(a, b) {
  return a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '');
}

export function assessmentHistory(records, selected) {
  const rows = records.filter((a) => a.patientId === selected.patientId).sort(compareAssessments);
  const end = rows.findIndex((a) => a.id === selected.id);
  return rows.slice(0, end + 1);
}

// Legacy assessments had only a patient and date. Never guess between two visits.
export function assessmentVisit(record, visits) {
  if (record.visitId)
    return visits.find((v) => v.patientId === record.patientId && v.id === record.visitId);
  const sameDay = visits.filter((v) => v.patientId === record.patientId && v.date === record.date);
  return sameDay.length === 1 ? sameDay[0] : undefined;
}
