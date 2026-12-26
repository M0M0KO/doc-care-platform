import { assessmentTotal } from '../assessments/scoring.js';
import { assessmentVisit } from '../assessments/visits.js';
import { eligible, timelineStamp, workTime } from '../staff/schedule.js';
import { checks, plans, contextFields, dateGap } from './labels.js';
import { collectionSample } from './samples.js';

export const collectionKeys = Object.freeze([
  'clinical',
  'CRS-R',
  'SECONDs',
  'eeg',
  't1',
  't2',
  'rest',
  'task',
  'diffusion',
  'asl',
  'mri',
  'other',
  'pet',
]);
const levels = new Map([
  ['原始采集', 'raw'],
  ['已有专业报告', 'report'],
  ['派生结果', 'derived'],
]);
const materials = ['raw', 'report', 'derived'];
const fields = [
  ...materials,
  'plan',
  'plannedAt',
  'qc',
  'reason',
  'note',
  'date',
  'start',
  'end',
  'owner',
  'due',
  'task',
];
const day = (s) => typeof s === 'string' && s.length === 10 && timelineStamp(s) === s;
const minute = (s) => typeof s === 'string' && s.length === 16 && timelineStamp(s) === s;
const text = (s) => (typeof s === 'string' ? s.trim() : '');
const order = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);

function match(data, patientId, visitId) {
  if (!patientId || !visitId) return null;
  const patients = data.patients.filter((p) => p.id === patientId);
  const visits = data.imaging.visits.filter((v) => v.patientId === patientId && v.id === visitId);
  return patients.length === 1 && visits.length === 1
    ? { patient: patients[0], visit: visits[0] }
    : null;
}

// A source is always bound by the pair of IDs. The day of a visit, a modification
// timestamp or a file name cannot establish the acquisition time or MRI sequence.
function collectSources(data, patient, visit) {
  const matches = (r) => r.patientId === patient.id && r.visitId === visit.id;
  const draft = data.informationDrafts?.find(matches);
  const sample = collectionSample(data, patient, visit, draft);
  const byKey = Object.fromEntries(collectionKeys.map((k) => [k, []]));
  function add(kind, item, level, verified, summary = '', id = item.id) {
    if (!Object.hasOwn(byKey, kind)) return;
    const date = day(item.date) ? item.date : '';
    const time = date && minute(date + 'T' + item.time) ? item.time : '';
    byKey[kind].push({
      id,
      kind,
      level,
      source: text(item.source),
      reference: text(item.reference),
      date,
      time,
      offsetDays: dateGap(date, visit.date),
      verified,
      summary: text(summary),
    });
  }
  const assets = (data.imaging.assets || []).filter(matches);
  for (const item of assets) {
    const kind = item.kind === 'other' && text(item.summary).startsWith('[MRI ?]') ? 'mri' : item.kind;
    const level = levels.get(item.level) || 'note';
    const verified =
      item.identityChecked === true && item.permission === 'approved' && !!text(item.reference);
    add(kind, item, level, verified, item.summary);
  }
  for (const item of data.assessments || []) {
    if (
      item.patientId !== patient.id ||
      (item.visitId ? !matches(item) : assessmentVisit(item, data.imaging.visits) !== visit)
    )
      continue;
    if (!['CRS-R', 'SECONDs'].includes(item.type)) continue;
    const score = assessmentTotal(item);
    add(
      item.type,
      item,
      'assessment',
      item.reviewed === true && score !== null,
      score === null ? '' : score + (item.type === 'CRS-R' ? ' / 23' : ' / 8'),
    );
  }
  for (const item of (data.fileSubmissions || []).filter(matches)) {
    // The browser registered file metadata only. Do not infer a transferred original.
    add(item.mriTypeLabel ? 'mri' : item.kind, item, 'file', false);
  }
  for (const kind of ['clinical', 'eeg', 'pet', 'mri']) {
    if (!text(draft?.[kind])) continue;
    const source = draft.sourcesByKind?.[kind] || draft.source;
    const declared = sample?.rows[kind]?.date || sample?.rows[kind]?.start;
    const reported = declared && ['院内书面报告', 'Hospital reports'].includes(source);
    const item = { source, date: draft.date };
    const targets =
      reported && kind === 'mri' && sample.rows.rest?.start ? [kind, 'rest', 'task'] : [kind];
    for (const key of targets) {
      add(key, item, reported ? 'report' : 'note', !!reported, draft[kind], 'draft-' + kind);
    }
  }
  const clinical = assets
    .filter((a) => a.kind === 'clinical' && a.permission === 'approved' && a.identityChecked)
    .sort((a, b) => text(a.date).localeCompare(text(b.date)))
    .at(-1)?.metadata;
  return { byKey, sample, clinical };
}

function summarize(row, sources, clinical, visitDate) {
  const records = sources.filter((s) => s.level !== 'file');
  const files = sources.length - records.length;
  const locked = Object.fromEntries(materials.map((k) => [k, records.some((s) => s.level === k)]));
  for (const key of materials) row[key] = locked[key] || !!row[key];
  const hasClinical = row.key === 'clinical' && Object.values(clinical).some(Boolean);
  const available = records.length > 0 || materials.some((key) => row[key]) || hasClinical;
  const date = row.start.slice(0, 10) || row.date || records.at(-1)?.date || '';
  const blocked = records.some((s) => s.level !== 'note' && !s.verified);
  // A new unreviewed source can invalidate the previous check for this row.
  if (blocked && row.qc === 'pass') row.qc = 'pending';
  const verified = available && row.qc === 'pass';
  const status =
    row.plan === 'skip'
      ? 'skipped'
      : verified
        ? 'ready'
        : available || files || row.qc === 'fail'
          ? 'pending'
          : row.plannedAt
            ? 'planned'
            : row.plan === 'required' || row.task
              ? 'missing'
              : 'empty';
  return {
    ...row,
    locked,
    files,
    available,
    verified,
    status,
    sources,
    date,
    offsetDays: dateGap(date, visitDate),
  };
}

function projection(data, patient, visit, register) {
  const { byKey, sample, clinical: metadata } = collectSources(data, patient, visit);
  const clinical = Object.fromEntries(
    contextFields.map(([k]) => [
      k,
      text(register.clinical?.[k] ?? metadata?.[k] ?? sample?.clinical?.[k]),
    ]),
  );
  const rows = collectionKeys.map((key) => {
    const sources = byKey[key].sort(order);
    const preset = sample?.rows[key];
    const seed = preset?.presetScan && sources.length ? undefined : preset;
    const checked = sources.length > 0 && sources.every((s) => s.level === 'assessment' && s.verified);
    const row = {
      key,
      sample: !!seed,
      plan: 'unknown',
      plannedAt: '',
      date: '',
      start: '',
      end: '',
      qc: checked ? 'pass' : 'pending',
      reason: '',
      owner: '',
      due: '',
      note: '',
      task: false,
      history: [],
      ...seed,
      ...register.rows?.[key],
    };
    row.history = row.history.map((entry) => ({ ...entry }));
    const assigned = row.task && data.taskAssignments?.[collectionTaskId(visit.id, row)];
    if (assigned) row.owner = assigned.staffRef;
    return summarize(row, sources, clinical, visit.date);
  });
  const count = (test) => rows.filter(test).length;
  return {
    rows,
    clinical,
    visitDate: visit.date,
    summary: {
      total: rows.length,
      planned: count((r) => r.plan === 'required'),
      available: count((r) => r.available),
      ready: count((r) => r.status === 'ready'),
      pending: count((r) => r.status === 'pending'),
      missing: count((r) => r.status === 'missing'),
      tasks: count((r) => r.task),
    },
  };
}

export function collectionTaskId(visitId, row) {
  return (
    'COL-' +
    visitId +
    '-' +
    row.key +
    '-' +
    (row.history || []).filter((e) => e.event === 'opened').length
  );
}
export function getCollection(data, patientId, visitId) {
  const pair = match(data, patientId, visitId);
  if (!pair) return null;
  return projection(data, pair.patient, pair.visit, pair.patient.collection?.[visitId] || {});
}

// The register stays on the patient, keyed by visit. Operational changes (e.g. a
// reminder deadline) must not invalidate a signed report or overwrite its sources.
function validationError(key, patch, row, clinical, visit) {
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'clinical') continue;
    if (!fields.includes(k)) return 'field';
    if (materials.includes(k) && (key === 'CRS-R' || key === 'SECONDs')) return 'field';
    if (materials.includes(k) || k === 'task') {
      if (typeof v !== 'boolean') return 'field';
    } else if (typeof v !== 'string' || v.length > 5000) return 'field';
  }
  if (!plans.some(([v]) => v === row.plan) || !checks.some(([v]) => v === row.qc)) return 'field';
  if ((row.date && !day(row.date)) || (row.due && !day(row.due))) return 'date';
  if ([row.start, row.end, row.plannedAt].some((s) => s && !minute(s))) return 'time';
  if (row.end && (!row.start || row.end <= row.start)) return 'time';
  if (row.start && row.date && row.start.slice(0, 10) !== row.date) return 'time';
  if (row.task && (!row.owner || !row.due || row.plan === 'skip')) return 'task';
  if ((row.qc === 'fail' || row.plan === 'skip' || row.task) && !row.reason) return 'reason';
  if (Object.hasOwn(patch, 'clinical')) {
    if (
      key !== 'clinical' ||
      !patch.clinical ||
      typeof patch.clinical !== 'object' ||
      Array.isArray(patch.clinical)
    )
      return 'clinical';
    for (const [k, v] of Object.entries(patch.clinical))
      if (!Object.hasOwn(clinical, k) || typeof v !== 'string' || v.length > 5000) return 'clinical';
  }
  const onset = patch.clinical?.onsetDate ?? clinical.onsetDate;
  if (key === 'clinical' && onset && (!day(onset) || onset > visit.date)) return 'clinical';
  return '';
}

export function saveCollection(data, patientId, visitId, key, patch, actor = '', now = workTime()) {
  const pair = match(data, patientId, visitId);
  if (!pair || pair.patient.archivedAt) return { ok: false, error: 'visit' };
  if (!collectionKeys.includes(key) || !patch || typeof patch !== 'object' || Array.isArray(patch))
    return { ok: false, error: 'field' };
  const { patient, visit } = pair;
  const register = patient.collection?.[visitId] || {};
  const current = projection(data, patient, visit, register);
  const before = current.rows.find((r) => r.key === key);
  const changes = Object.fromEntries(
    Object.entries(patch).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]),
  );
  const owner = before.task && data.taskAssignments?.[collectionTaskId(visit.id, before)];
  if (
    owner &&
    (!owner.staffRef ||
      owner.staffRef !== actor?.ref ||
      (Object.hasOwn(changes, 'owner') && changes.owner !== owner.staffRef))
  )
    return { ok: false, error: 'owner' };
  const row = { ...before, ...changes };
  if (!Object.hasOwn(changes, 'date') && typeof changes.start === 'string' && changes.start)
    row.date = changes.date = changes.start.slice(0, 10);
  const clinical = { ...current.clinical };
  const error = validationError(key, patch, row, clinical, visit);
  if (error) return { ok: false, error };
  const record = { ...register.rows?.[key] };
  const next = { ...register, rows: { ...register.rows, [key]: record } };
  for (const k of fields) {
    if (!Object.hasOwn(changes, k) || before.locked[k] || changes[k] === before[k]) continue;
    record[k] = changes[k];
  }
  if (changes.clinical) {
    next.clinical = { ...register.clinical };
    for (const [k, v] of Object.entries(changes.clinical))
      if (v.trim() !== clinical[k]) next.clinical[k] = v.trim();
  }
  const result = projection(data, patient, visit, next).rows.find((r) => r.key === key);
  if (row.qc === 'pass' && !result.verified && changes.qc === 'pass') return { ok: false, error: 'qc' };
  if (!result.available && row.qc === 'pass') record.qc = 'pending';
  const changed = ['owner', 'due', 'reason', 'note'].some((k) => row[k] !== before[k]);
  if (row.task !== before.task || (row.task && changed)) {
    const event = row.task ? (before.task ? 'updated' : 'opened') : 'closed';
    const operator = typeof actor === 'string' ? actor : actor?.name || actor?.ref || '';
    const entry = {
      event,
      actor: operator,
      at: now,
      owner: row.owner || before.owner,
      due: row.due || before.due,
      reason: row.reason || before.reason,
      note: row.note,
    };
    record.history = [...before.history, entry];
    if (!row.task) record.owner = record.due = '';
  }
  patient.collection = { ...patient.collection, [visitId]: next };
  return { ok: true };
}

export function openCollectionTasks(data) {
  const tasks = [];
  for (const visit of data.imaging.visits) {
    const patientId = visit.patientId;
    const patient = data.patients.find((p) => p.id === patientId);
    if (!eligible(patient)) continue;
    const saved = patient.collection?.[visit.id]?.rows;
    const demo =
      data.sampleTasksAdded &&
      /^DOC-000[1-9]$/.test(patientId) &&
      visit.id === 'VIS-' + patientId + '-01';
    if (!demo && !Object.values(saved || {}).some((r) => r.task)) continue;
    const view = getCollection(data, patientId, visit.id);
    for (const row of view?.rows || []) {
      if (row.task) tasks.push({ patientId, visitId: visit.id, visitDate: view.visitDate, ...row });
    }
  }
  return tasks.sort((a, b) => a.due.localeCompare(b.due) || a.patientId.localeCompare(b.patientId));
}
