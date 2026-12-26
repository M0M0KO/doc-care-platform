import { collectionKeys } from '../collection/model.js';
import { cohort, researchRows, summarize } from './model.js';

// Export is rebuilt from the synthetic panel for every authorization and every
// download. Only controlled codes and counts enter CSV, never source fields.
function manifest(rows) {
  const columns = [
    'schema',
    'site',
    'planned',
    'due',
    'dated_due',
    'raw',
    'checked',
    'span',
    ...collectionKeys,
  ];
  const lines = rows.map((row) => {
    const m = summarize([row]);
    const cells = [
      'demo_v1',
      row.center,
      m.required,
      m.due,
      m.done,
      m.raw,
      m.ready,
      row.span,
      ...collectionKeys.map((key) => row.items[key].code),
    ];
    return cells.join(',');
  });
  // Sort by the export projection so the patient list order carries no linkage.
  return '\uFEFF' + [columns.join(','), ...lines.sort()].join('\r\n') + '\r\n';
}

export function createRelease(read, record) {
  let permit = null;
  function check() {
    const { demo, role, data, assignments, filter } = read();
    if (role !== 'admin' || demo !== true) return null;
    const rows = cohort(researchRows(data, assignments), filter);
    if (!rows.length) return null;
    const csv = manifest(rows);
    const scope = JSON.stringify([filter, rows.map((r) => [r.patientId, r.visitId, r.center]), csv]);
    return { scope, csv, count: rows.length };
  }
  return {
    revoke() {
      permit = null;
    },
    authorize(consent) {
      permit = null;
      if (consent !== true) return false;
      const next = check();
      if (!next) return false;
      const version = record('authorize', next.count);
      if (!Number.isSafeInteger(version) || version < 1) return false;
      permit = { scope: next.scope, version };
      return true;
    },
    take() {
      const active = permit;
      permit = null;
      if (!active) return null;
      const next = check();
      if (!next || next.scope !== active.scope || !record('export', next.count, active.version))
        return null;
      return { csv: next.csv, version: active.version };
    },
  };
}
