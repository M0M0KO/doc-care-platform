import { assessmentVisit } from '../assessments/visits.js';

// 签名只统一对象键顺序，数组保留原有次序。
export function canonicalReportInput(value) {
  if (Array.isArray(value)) return value.map(canonicalReportInput);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonicalReportInput(value[key])]),
    );
  return value;
}

// 同一访视的量表可回看 6 天，其他记录仅取当天。
export function inReportWindow(record, visit, visits) {
  if (!visit || (record.visitId && record.visitId !== visit.id)) return false;
  if (record.patientId && visit.patientId && record.patientId !== visit.patientId) return false;
  if (!record.visitId && visits && assessmentVisit(record, visits)?.id !== visit.id) return false;
  const days = (Date.parse(visit.date) - Date.parse(record.date)) / 86400000;
  return (
    days === 0 ||
    (['CRS-R', 'SECONDs'].includes(record.type) && record.visitId === visit.id && days > 0 && days <= 6)
  );
}
