import { addCheckedMetrics } from '../raw/reviews.js';
import { familySamples } from '../../demo/family-records.js';
import { assessmentTotal, CRS_R_FIELDS } from '../assessments/scoring.js';
import { assessmentVisit, assessmentWhen, compareAssessments } from '../assessments/visits.js';
import { containsPrivateData } from '../assistant/care-boundary.js';
import { collectionName, contextFields } from '../collection/labels.js';
import { getCollection } from '../collection/model.js';
import { collectionSample } from '../collection/samples.js';
import { timelineStamp, workTime } from '../staff/schedule.js';
import { onePatient, dayStart, stamp } from '../wearable/devices.js';
import { names } from '../wearable/report.js';
import { channels, trends } from '../wearable/stream.js';
import { clinicalValue, sampleExcerpt, simulatedScan } from './samples.js';

const written = {
  clinical: 'clinical',
  eeg: 'eeg',
  mri: 'structural',
  t1: 'structural',
  t2: 'structural',
  rest: 'functional',
  task: 'functional',
  diffusion: 'diffusion',
  pet: 'pet',
};
const dateOnly = (date) => /^\d{4}-\d\d-\d\d$/.test(date) && timelineStamp(date) === date;
const recorded = (item, end) =>
  dateOnly(item.date) &&
  item.date <= end &&
  (!item.time || timelineStamp(assessmentWhen(item)) === item.date + 'T' + item.time);

// The IDs are editable in demo storage. Check the bootstrap records as well,
// and project only enumerated values, scores and exact bundled text below.
function demoPatient(data, id) {
  if (!/^DOC-00(0[1-9]|1\d|2[0-4])$/.test(id)) return null;
  const p = onePatient(data, id);
  const day = 8 + ((Number(id.slice(-2)) - 1) % 20);
  const enrolled = '2026-11-' + String(day).padStart(2, '0');
  if (
    !p ||
    p.archivedAt ||
    p.enrolled !== enrolled ||
    !p.records?.some((r) => r.date === enrolled && r.text === '完成演示档案登记与资料授权记录')
  )
    return null;
  return p;
}

function writtenReports(data, patient, visit, board, scopes, t, add) {
  for (const row of board.rows) {
    const scope = written[row.key];
    if (
      !scope ||
      !scopes.has(scope) ||
      row.status !== 'ready' ||
      !dateOnly(row.date) ||
      row.date > visit.date
    )
      continue;
    // Match the individual report's original-fixture guard. An edited register
    // or a new source invalidates the preset even if the row still passes QC.
    if (
      row.presetScan &&
      row.sample &&
      !row.sources.length &&
      !patient.collection?.[visit.id]?.rows?.[row.key] &&
      simulatedScan[row.key]
    ) {
      add(
        scope,
        [
          row.date,
          collectionName(row.key, t),
          t(
            '模拟质控小结，仅预置结果，未分析原始影像',
            'Simulated QC summary. Preset only. No images were analyzed.',
          ),
          t(...simulatedScan[row.key]),
        ].join(' · '),
      );
      continue;
    }
    for (const source of row.sources) {
      // An MRI draft can describe three different studies. Never forward
      // the full text, even if the selected sequence has passed QC.
      const excerpt = sampleExcerpt(row, source);
      if (!excerpt || (source.date && source.date > visit.date)) continue;
      add(scope, row.date + ' · ' + collectionName(row.key, t) + ' · ' + t(...excerpt));
      if (scope !== 'clinical') continue;
      const draft = data.informationDrafts.find(
        (r) => r.patientId === patient.id && r.visitId === visit.id,
      );
      const seed = collectionSample(data, patient, visit, draft)?.clinical;
      for (const [key, zh, en] of contextFields) {
        const value = board.clinical[key];
        if (!value || value !== seed?.[key]) continue;
        if (key === 'careSetting' && !['机构照护', '居家照护'].includes(value)) continue;
        add(scope, t(zh, en) + ' · ' + clinicalValue(value, t));
      }
    }
  }
}

const behaviors = [
  ['自发行为', 'Spontaneous behavior'],
  ['遵嘱运动', 'Commands'],
  ['交流', 'Communication'],
  ['视觉追踪', 'Pursuit'],
  ['视觉固定', 'Fixation'],
  ['疼痛定位', 'Pain localization'],
  ['定向行为', 'Oriented behavior'],
  ['觉醒', 'Arousal'],
];
const results = [
  ['未记录', 'Unrecorded'],
  ['达到', 'Met'],
  ['未达到', 'Not met'],
  ['跳过', 'Skipped'],
  ['观察', 'Observed'],
];
function assessmentLine(row, t) {
  const crs = row.type === 'CRS-R';
  const fields = [assessmentWhen(row), row.type + ' ' + assessmentTotal(row) + (crs ? '/23' : '/8')];
  if (crs) {
    for (const [key, zh, max] of CRS_R_FIELDS)
      fields.push(t(zh, key) + ' ' + row.scores[key] + '/' + max);
  } else {
    if (Number.isFinite(row.index) && row.index >= 0 && row.index < 100)
      fields.push('Index ' + row.index);
    behaviors.forEach((labels, i) => {
      const item = row.seconds?.items?.[i];
      if (!Number.isInteger(item?.flag) || !results[item.flag]) return;
      const count =
        typeof item.count === 'string' &&
        /^\d{1,2}(?:\/\d{1,2})?(?: · \d{1,2}\/\d{1,2}){0,3}$/.test(item.count)
          ? ' ' + item.count
          : '';
      fields.push(t(...labels) + ' ' + t(...results[item.flag]) + count);
    });
  }
  return fields.join(' · ');
}

function checkedAssessments(data, patient, end, visits, boardFor, t, add) {
  const rows = (data.assessments || [])
    .filter((row) => {
      if (
        row.patientId !== patient.id ||
        !['CRS-R', 'SECONDs'].includes(row.type) ||
        row.reviewed !== true ||
        !recorded(row, end) ||
        assessmentTotal(row) === null
      )
        return false;
      const visit = assessmentVisit(row, data.imaging.visits);
      if (!visit || !visits.has(visit.id)) return false;
      const group = boardFor(visit).rows.find((r) => r.key === row.type);
      return group && group.plan !== 'skip' && group.qc !== 'fail';
    })
    .sort(compareAssessments);
  // Preserve both series when one has many more measurements.
  const crs = rows.filter((r) => r.type === 'CRS-R');
  const seconds = rows.filter((r) => r.type === 'SECONDs');
  const recent = [
    ...crs.slice(-Math.max(5, 10 - seconds.length)),
    ...seconds.slice(-Math.max(5, 10 - crs.length)),
  ];
  for (const row of recent.sort(compareAssessments)) add('scales', assessmentLine(row, t));
}

const gaps = {
  missing: ['缺测', 'Missing readings'],
  removed: ['脱戴', 'Removed'],
  charging: ['充电', 'Charging'],
  optical: ['光学信号缺测', 'Optical gap'],
  offline: ['离线', 'Offline'],
};
function wearable(data, patient, visit, t, add) {
  const midnight = stamp(dayStart(visit.date) + 1440);
  const now = workTime();
  const cutoff = now < midnight ? now : midnight;
  const day = trends(data, patient.id, visit.date, 'day', cutoff);
  if (!day?.planned) return;
  add(
    'wearable',
    visit.date +
      ' · ' +
      t('模拟手环 · 佩戴分钟', 'Simulated wearable · minutes worn') +
      ' ' +
      day.worn +
      '/' +
      day.planned +
      ' (' +
      day.coverage +
      '%)',
  );
  for (const key of channels) {
    const group = day.groups[key];
    if (!group.n) continue;
    const [zh, en, unit] = names[key];
    add(
      'wearable',
      t(zh, en) +
        t(' · 均值 ', ' · mean ') +
        group.mean +
        ' ' +
        unit +
        t(' · 有效分钟 ', ' · valid minutes ') +
        group.n +
        '/' +
        day.planned +
        ' (' +
        group.coverage +
        '%)',
    );
  }
  for (const event of day.events.slice(0, 5)) {
    const start = timelineStamp(event.start),
      end = timelineStamp(event.end);
    if (!Object.hasOwn(gaps, event.kind) || !start || !end) continue;
    const from = start.slice(0, 10) < visit.date ? '00:00' : start.slice(11);
    const until = end < cutoff ? end : cutoff;
    const to = until === midnight ? '24:00' : until.slice(11);
    add(
      'wearable',
      from +
        '–' +
        to +
        ' · ' +
        t(...gaps[event.kind]) +
        (event.receivedAt ? t(' · 已补传', ' · backfilled') : ''),
    );
  }
}

const observations = [
  ['眼睛睁开过', 'Eyes opened'],
  ['手有动作', 'Hand movement'],
  ['有声音后动了', 'Movement after sound'],
  ['没看到新变化', 'No new changes observed'],
  ['测量了体温', 'Temperature measured'],
];
function care(data, patient, end, visits, t, add) {
  const notes = (data.dailyCareRecords || [])
    .filter(
      (r) => r.patientId === patient.id && (!r.visitId || visits.has(r.visitId)) && recorded(r, end),
    )
    .sort(compareAssessments);
  for (const note of notes) {
    const facts = observations
      .filter(([key]) => Array.isArray(note.selections) && note.selections.includes(key))
      .map((labels) => t(...labels));
    if (familySamples.observation.includes(note.detail)) facts.push(t(...familySamples.observation));
    if (Number.isFinite(note.temperature) && note.temperature >= 20 && note.temperature <= 50)
      facts.push(t('体温计读数 ', 'Thermometer reading ') + note.temperature.toFixed(1) + ' °C');
    if (facts.length)
      add('care', [assessmentWhen(note), t('家属观察', 'Family observation'), ...facts].join(' · '));
  }
}

const topics = [
  ['请帮我看报告', 'Report help'],
  ['手表需要帮助', 'Watch help'],
  ['我想问照护问题', 'Care question'],
  ['希望工作人员联系我', 'Call request'],
];
const statuses = [
  ['待处理', 'Pending'],
  ['待工作人员处理', 'Awaiting staff'],
  ['处理中', 'In progress'],
  ['已完成', 'Completed'],
];
function followup(data, patient, end, visits, t, add) {
  const events = [];
  const log = (record, stamp, label) => {
    const at = timelineStamp(stamp);
    if (!at || at.slice(0, 10) > end || (record.visitId && !visits.has(record.visitId))) return;
    events.push(at + ' · ' + label);
  };
  for (const r of patient.records) {
    if (r.result !== 'contacted' || (r.patientId && r.patientId !== patient.id)) continue;
    if (r.volunteerRef || r.volunteerId || r.review) {
      if (r.review?.status !== 'approved' || r.patientId !== patient.id) continue;
    } else if (!r.staffRef) continue;
    log(r, r.date, t('随访已接通', 'Follow-up reached'));
  }
  for (const r of data.serviceRequests || []) {
    if (r.patientId !== patient.id) continue;
    const topic = topics.find(([key]) => key === r.quickTopic);
    const status = statuses.find(([key]) => key === r.status);
    const latest = timelineStamp(r.history?.at(-1)?.date);
    const parts = [t('家属求助', 'Family request')];
    if (topic) parts.push(t(...topic));
    if (status && (!latest || latest.slice(0, 10) <= end)) parts.push(t(...status));
    log(r, r.createdAt || r.date, parts.join(' · '));
  }
  for (const event of events.sort()) add('followup', event);
}

function releases(patient, visits, t, add) {
  for (const entry of patient.reportReleases || []) {
    if (
      entry.patientId !== patient.id ||
      !visits.has(entry.visitId) ||
      visits.get(entry.visitId).date !== entry.date ||
      !Number.isSafeInteger(entry.version) ||
      entry.version < 1 ||
      !entry.by ||
      !entry.physician ||
      !entry.brief ||
      !timelineStamp(entry.at) ||
      !Array.isArray(entry.reports?.zh)
    )
      continue;
    const n = entry.reports.zh.filter((row) => row.status === 'ready').length;
    // The visit date is the data cutoff. Signing can occur after the visit.
    // The physician's brief and professional text are both editable, not fixtures.
    if (n)
      add(
        'reports',
        entry.date +
          ' · ' +
          t('已签发版本 ', 'Released version ') +
          entry.version +
          t(' · 已核对项目 ', ' · checked sections ') +
          n +
          t(' · 未发送简报原文', ' · brief text excluded'),
      );
  }
}

function bounded(groups) {
  const encoder = new TextEncoder();
  const result = Object.fromEntries([...groups].map(([key, lines]) => [key, lines.slice(-10)]));
  // Keep at least one record in each authorized category. Drop older records first.
  while (encoder.encode(JSON.stringify(result)).length > 18000) {
    const longest = Object.values(result).sort((a, b) => b.length - a.length)[0];
    if (longest.length < 2) return {};
    longest.shift();
  }
  return result;
}

// Reused by the preview and the actual request. This projection never includes
// model drafts, source files, IDs, names, or arbitrary clinical and call notes.
export function patientContext(
  data,
  patientId,
  visitId,
  scopes,
  language = 'zh',
  includeChecked = false,
) {
  const patient = demoPatient(data, patientId);
  if (!patient || !visitId || !Array.isArray(scopes)) return {};
  const all = data.imaging.visits.filter((v) => v.patientId === patient.id);
  const selected = all.filter((v) => v.id === visitId);
  if (selected.length !== 1 || !dateOnly(selected[0].date)) return {};
  const visit = selected[0],
    end = visit.date;
  const seen = new Set();
  const visits = new Map();
  for (const v of all) {
    if (seen.has(v.id)) visits.delete(v.id);
    else if (v.id && dateOnly(v.date) && (v === visit || v.date < end)) visits.set(v.id, v);
    seen.add(v.id);
  }
  const allowed = new Set(scopes);
  const groups = new Map();
  const t = (zh, en) => (language === 'en' ? en : zh);
  function add(scope, line) {
    if (!allowed.has(scope) || containsPrivateData(line) || [...line].length > 350) return;
    if (!groups.has(scope)) groups.set(scope, []);
    groups.get(scope).push(line);
  }
  const boards = new Map();
  function boardFor(v) {
    if (!boards.has(v.id)) boards.set(v.id, getCollection(data, patient.id, v.id));
    return boards.get(v.id);
  }
  if (Object.values(written).some((key) => allowed.has(key)))
    writtenReports(data, patient, visit, boardFor(visit), allowed, t, add);
  if (allowed.has('scales')) checkedAssessments(data, patient, end, visits, boardFor, t, add);
  if (allowed.has('wearable')) wearable(data, patient, visit, t, add);
  if (allowed.has('care')) care(data, patient, end, visits, t, add);
  if (allowed.has('followup')) followup(data, patient, end, visits, t, add);
  if (allowed.has('reports')) releases(patient, visits, t, add);
  if (includeChecked) addCheckedMetrics(patient, visit, scopes, t, add);
  return bounded(groups);
}
