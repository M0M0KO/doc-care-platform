import { inputVersion } from '../reports/inputs.js';
import { methods, methodVersion, caution, sourceLabel, orderedMetrics } from './methods.js';

// Browser storage is editable. Only summaries checked in this browser runtime can
// enter a model request. Previously saved reviews remain available to staff.
const currentChecks = new WeakMap();
const strings = (rows, width) =>
  Array.isArray(rows) &&
  rows.length <= 24 &&
  rows.every(
    (row) =>
      Array.isArray(row) &&
      row.length === width &&
      row.every((s) => typeof s === 'string' && s.length <= 400),
  );

function valid(review, patient, visit) {
  return (
    review?.patientId === patient.id &&
    visit.patientId === patient.id &&
    review.visitId === visit.id &&
    review.date === visit.date &&
    Object.hasOwn(methods, review.kind) &&
    typeof review.sample === 'boolean' &&
    review.method === methodVersion &&
    typeof review.reviewer === 'string' &&
    !!review.reviewer &&
    typeof review.at === 'string' &&
    strings(review.metrics, 3) &&
    review.metrics.length > 0 &&
    strings(review.warnings, 2)
  );
}
export function reviewsFor(patient, visit) {
  const entries = patient.signalReviews;
  if (!Array.isArray(entries)) return [];
  return Object.keys(methods)
    .map((kind) => entries.findLast((x) => x?.kind === kind && valid(x, patient, visit)))
    .filter(Boolean);
}

export function acceptReview(patient, visit, { kind, sample, result, reviewer, at, confirmed }) {
  if (patient.archivedAt || confirmed !== true || result?.blocked !== false) return false;
  const row = {
    patientId: patient.id,
    visitId: visit.id,
    date: visit.date,
    kind,
    sample,
    method: methodVersion,
    reviewer,
    at,
    metrics: result.metrics,
    warnings: result.warnings,
  };
  if (!valid(row, patient, visit)) return false;
  // Keep one working copy per visit/protocol. Signed report snapshots stay unchanged.
  const old = patient.signalReviews ?? [];
  if (!Array.isArray(old)) return false;
  patient.signalReviews = old.filter((r) => !(r?.kind === kind && r.visitId === visit.id));
  patient.signalReviews.push(row);
  currentChecks.set(row, inputVersion(row));
  return true;
}

export function reviewedRows(patient, visit, t) {
  return reviewsFor(patient, visit).map((row) => {
    const { kind, date, method, metrics, sample, at } = row;
    const label = t(...methods[kind].name);
    const findings = orderedMetrics(kind, metrics).map(([zh, en, value]) => t(zh, en) + ' · ' + value);
    return {
      key: 'local-' + kind,
      title: label + ' · ' + t('本机计算', 'Local analysis'),
      kind,
      mode: 'computed',
      status: 'ready',
      dates: [date],
      findings,
      summary: sourceLabel(sample, t) + ' · ' + findings[0],
      limits: [...row.warnings.map((w) => t(...w)), caution(kind, t)],
      sources: [
        method + ' · ' + sourceLabel(sample, t) + ' · ' + date,
        t('人工核对', 'Reviewed') + ' · ' + at + ' UTC+8',
      ],
      versionKey: inputVersion([
        row.patientId,
        row.visitId,
        date,
        kind,
        method,
        sample,
        metrics,
        row.warnings,
      ]),
    };
  });
}

export function checkedForModel(patient, visit, scopes) {
  return reviewsFor(patient, visit).filter(
    (r) => scopes.includes(methods[r.kind].scope) && currentChecks.get(r) === inputVersion(r),
  );
}

export function addCheckedMetrics(patient, visit, scopes, t, add) {
  for (const r of checkedForModel(patient, visit, scopes)) {
    const { name, scope } = methods[r.kind];
    const prefix = [
      r.date,
      t(...name),
      sourceLabel(r.sample, t),
      t('已人工核对的本机计算', 'Reviewed local metrics'),
    ].join(' · ');
    // Include provenance in every line. The per-scope budget also covers written sources.
    const fields = orderedMetrics(r.kind, r.metrics).map(([zh, en, value]) => t(zh, en) + ' ' + value);
    fields.push(...r.warnings.map((w) => t(...w)), caution(r.kind, t));
    let line = prefix;
    for (const field of fields) {
      const next = line + ' · ' + field;
      if (next.length <= 350) line = next;
      else {
        if (line !== prefix) add(scope, line);
        line = prefix + ' · ' + field;
      }
    }
    if (line !== prefix) add(scope, line);
  }
}
