import { getCollection, collectionKeys } from '../collection/model.js';
import { dateGap } from '../collection/labels.js';
import { timelineStamp, workTime } from '../staff/schedule.js';

export const centers = ['A', 'B', 'C', 'none'];
export const criteria = ['ready', 'available', 'raw', 'pending', 'failed', 'missing'];
export const images = collectionKeys.filter((k) => !['clinical', 'CRS-R', 'SECONDs'].includes(k));
export const spans = ['same_day', '1_3d', '4_7d', 'over_7d', 'unknown'];
const validDay = (s) => typeof s === 'string' && s.length === 10 && timelineStamp(s) === s;
const defaultCenter = (p) =>
  p.source === '合作医院 A' ? 'A' : p.source === '合作医院 B' ? 'B' : 'none';

// Only the original simulation panel is eligible. Names, custom records, ambiguous
// IDs, archived patients and new patients cannot expand the research population.
function isFixture(p) {
  const n = Number(String(p.id).slice(-4));
  if (!Number.isInteger(n) || n < 1 || n > 24 || p.id !== 'DOC-' + String(n).padStart(4, '0'))
    return false;
  const enrolled = '2026-11-' + String(8 + ((n - 1) % 20)).padStart(2, '0');
  return (
    !p.archivedAt &&
    p.enrolled === enrolled &&
    p.records?.[0]?.date === enrolled &&
    p.records[0].text === '完成演示档案登记与资料授权记录'
  );
}

function item(r, saved, visitDate, now) {
  const required = r.plan === 'required';
  const due = required && (r.plannedAt ? r.plannedAt <= now : visitDate <= now.slice(0, 10));
  const available = r.plan !== 'skip' && r.available;
  const raw = available && r.raw;
  const ready = r.status === 'ready';
  const failed = r.plan !== 'skip' && r.qc === 'fail';
  const pending = r.status === 'pending' && !failed;
  const missing = due && !available;
  const code = failed
    ? 'failed'
    : r.files && !available && r.plan !== 'skip'
      ? 'file_only'
      : missing
        ? 'missing'
        : r.status === 'missing' && !due
          ? 'planned'
          : r.status;
  // A report date, a planned time, a filename or a visit date cannot establish
  // an acquisition. Require an explicit collection date or a dated primary source.
  const date =
    r.start?.slice(0, 10) ||
    saved?.date ||
    (r.sample && r.key === 'clinical' ? r.date : '') ||
    r.sources.findLast((s) => s.verified && ['assessment', 'raw'].includes(s.level) && s.date)?.date;
  const collected = available && validDay(date);
  return {
    key: r.key,
    required,
    due,
    ready,
    available,
    raw,
    pending,
    failed,
    missing,
    code,
    date: collected ? date : '',
    collected,
    undated: available && !collected,
  };
}

function spanGroup(days) {
  if (days === null) return 'unknown';
  return days === 0 ? 'same_day' : days <= 3 ? '1_3d' : days <= 7 ? '4_7d' : 'over_7d';
}

export function researchRows(data, assignments = {}, now = workTime()) {
  if (data.sampleTasksAdded !== true) return [];
  const rows = [];
  for (const v of data.imaging.visits) {
    const p = data.patients.find((patient) => patient.id === v.patientId);
    if (!p || !isFixture(p) || !validDay(v.date)) continue;
    const view = getCollection(data, p.id, v.id);
    if (!view) continue;
    const center = centers.includes(assignments[p.id]) ? assignments[p.id] : defaultCenter(p);
    const entries = view.rows.map((r) => item(r, p.collection?.[v.id]?.rows?.[r.key], v.date, now));
    const items = Object.fromEntries(entries.map((e) => [e.key, e]));
    const days = entries
      .filter((e) => images.includes(e.key) && e.ready && e.date)
      .map((e) => e.date)
      .sort();
    const span = days.length < 2 ? null : dateGap(days.at(-1), days[0]);
    rows.push({ patientId: p.id, visitId: v.id, date: v.date, center, items, span: spanGroup(span) });
  }
  return rows;
}

export function summarize(rows, key = '') {
  const all = rows.flatMap((r) => (key ? [r.items[key]] : Object.values(r.items)));
  const due = all.filter((x) => x.due);
  const done = due.filter((x) => x.collected).length;
  const count = (k) => all.filter((x) => x[k]).length;
  return {
    patients: new Set(rows.map((r) => r.patientId)).size,
    visits: rows.length,
    required: count('required'),
    due: due.length,
    done,
    completion: due.length ? Math.round((done * 100) / due.length) : null,
    available: count('available'),
    raw: count('raw'),
    ready: count('ready'),
    pending: count('pending'),
    failed: count('failed'),
    missing: count('missing'),
    undated: count('undated'),
  };
}

// Use checked, dated modalities from the same visit. The unit is a calendar
// day, not an exact duration. Zero is distinct from unknown.
export function gaps(rows, from, to) {
  const days = [];
  const counts = Object.fromEntries(spans.map((s) => [s, 0]));
  for (const { items } of rows) {
    const a = items[from],
      b = items[to];
    const difference = a?.ready && b?.ready && from !== to ? dateGap(b.date, a.date) : null;
    const value = difference === null ? null : Math.abs(difference);
    if (value !== null) days.push(value);
    counts[spanGroup(value)]++;
  }
  days.sort((a, b) => a - b);
  const mid = Math.floor(days.length / 2);
  return {
    counts,
    known: days.length,
    median: days.length ? (days[mid] + days[days.length - 1 - mid]) / 2 : null,
  };
}

export function cohort(rows, { center = 'all', keys = [], criterion = 'ready', span = 'all' } = {}) {
  if (
    !criteria.includes(criterion) ||
    !Array.isArray(keys) ||
    keys.some((key) => !collectionKeys.includes(key))
  )
    return [];
  return rows.filter(
    (r) =>
      (center === 'all' || center === r.center) &&
      (span === 'all' || span === r.span) &&
      keys.every((k) => r.items[k][criterion]),
  );
}
