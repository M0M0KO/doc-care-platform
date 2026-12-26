import { checklistDays } from '../family/checklist.js';
import { getCollection } from '../collection/model.js';
import { collectionName, rowStatus } from '../collection/labels.js';
import { assessmentTotal, CRS_R_FIELDS } from '../assessments/scoring.js';
import { compareAssessments } from '../assessments/visits.js';
import { onePatient, validLink } from '../wearable/devices.js';
import { signalDay, percent } from '../wearable/stream.js';
import { timelineStamp, workTime, scheduledTime } from '../staff/schedule.js';
import { phaseTitle, supportTitle } from './model.js';

const pageSize = 6;
const caption = (items) => items.filter(Boolean).join(' · ');
const validDate = (value) =>
  typeof value === 'string' && value.length === 10 && timelineStamp(value) === value;
const datePart = (v) => timelineStamp(v).slice(0, 10);
const dayMs = 86400000;
const isoDay = (n) => new Date(n).toISOString().slice(0, 10);
export const recentStart = (date, n) => isoDay(Date.parse(date) - (n - 1) * dayMs);

// The denominator is assigned time elapsed on the selected date. Never substitute
// today's device state, wearing time, or zero for a missing historical assignment.
function bandDay(data, p, day, at) {
  if (!data.devices || !validLink(data, p)) return null;
  const samples = signalDay(data, p, day, at).samples.filter(Boolean);
  if (!samples.length) return null;
  const minutes = (k) => samples.filter((x) => x[k] != null).length;
  const heart = minutes('heart');
  return {
    planned: samples.length,
    heart,
    ppg: minutes('ppg'),
    activity: minutes('activity'),
    skin: minutes('skin'),
    coverage: percent(heart, samples.length),
  };
}

const fields = ['Auditory', 'Visual', 'Motor', 'Oromotor / verbal', 'Communication', 'Arousal'];
function assessed(a, t) {
  if (a.type === 'CRS-R')
    return CRS_R_FIELDS.map(([key, title], index) => t(title, fields[index]) + ' ' + a.scores[key]).join(
      ' / ',
    );
  // Missing and skipped items must never be counted as failed responses.
  const flags = [
    t('未记', 'Missing'),
    t('达到', 'Met'),
    t('未达到', 'Not met'),
    t('跳过', 'Skipped'),
    t('观察', 'Observed'),
  ];
  const items = a.seconds?.items;
  if (!items || !Object.keys(items).length) return t('无分项记录', 'No item details');
  return Array.from(
    { length: 8 },
    (_, i) => String.fromCharCode(65 + i) + ' ' + (flags[Number(items[i]?.flag)] || flags[0]),
  ).join(' / ');
}

function modalities(data, p, visits, put, family, t) {
  for (const visit of visits) {
    const collection = getCollection(data, p.id, visit.id);
    if (!collection) continue;
    for (const row of collection.rows) {
      if (
        !row.available ||
        ['CRS-R', 'SECONDs'].includes(row.key) ||
        row.status === 'skipped' ||
        (family && (!row.verified || row.status !== 'ready'))
      )
        continue;
      const explicit =
        row.start || p.collection?.[visit.id]?.rows?.[row.key]?.date || (row.sample && row.date);
      // Source dates are independent of the visit. Label them as such when
      // there is no acquisition date. A dated file alone is not an exam.
      const dates = explicit
        ? [explicit]
        : [
            ...new Set(
              row.sources
                .filter((s) => s.level !== 'file' && s.date)
                .map((s) => s.date + (s.time ? 'T' + s.time : '')),
            ),
          ];
      if (!dates.length) dates.push('');
      for (const when of dates) {
        const timing = explicit ? t('采集登记', 'Acquisition record') : t('资料日期', 'Record date');
        const clock = when.length > 10 ? scheduledTime(when).slice(11) : '';
        put(
          when,
          'scans',
          collectionName(row.key, t),
          caption([
            timing,
            clock,
            row.end && t('至 ', 'until ') + scheduledTime(row.end),
            rowStatus(row, t),
            t('访视 ', 'Visit ') + visit.date,
            !family && visit.id,
          ]),
        );
      }
    }
  }
  for (const r of p.reportReleases || []) {
    if (r.patientId !== p.id || !r.physician || !r.brief || !visits.some((v) => v.id === r.visitId))
      continue;
    put(
      r.at,
      'scans',
      t('已签发报告', 'Signed report') + ' V' + r.version,
      caption([t('资料日期 ', 'Record date ') + r.date, r.brief]),
    );
  }
}

function careItems(data, p, put, today, family, t) {
  for (const day of checklistDays(data, p, today)) {
    if (day.rows.length === 1 && !day.done) continue;
    const items = day.rows.map(
      (row) => (row.done ? '✓ ' : '○ ') + (row.title || t('日常观察', 'Daily observation')),
    );
    put(
      day.date,
      'care',
      t('清单已完成 ', 'Checklist done ') + day.done + '/' + items.length,
      items.join(' / '),
    );
  }
  for (const r of data.dailyCareRecords || []) {
    if (r.patientId !== p.id) continue;
    const checked = r.requestReview && r.behaviorReview?.status === 'reviewed';
    if (!family && (r.observation || r.detail))
      put(r.date, 'care', t('家属日常观察', 'Family observation'), r.observation || r.detail);
    if (checked && r.behaviorReview.reply)
      put(
        r.behaviorReview.at,
        'care',
        t('观察已复核', 'Observation reviewed'),
        caption([t('观察日 ', 'Observed ') + r.date, r.behaviorReview.reply]),
      );
  }
  for (const plan of data.personalCarePlans || []) {
    if (plan.patientId !== p.id) continue;
    for (const r of plan.reviews || [])
      if (r.reply)
        put(
          r.at,
          'care',
          t('照护计划回复', 'Care plan update'),
          caption([plan.date, r.after?.title, r.reply]),
        );
  }
  if (family) return;
  for (const r of p.careDecisions || []) {
    const decision = {
      keep: t('维持照护', 'Maintain care'),
      adjust: t('调整照护', 'Adjust care'),
      defer: t('暂缓调整', 'Defer change'),
    }[r.decision];
    if (decision) put(r.at, 'care', decision, caption([r.note, t('复核 ', 'Review ') + r.nextReview]));
  }
}

function followUps(p, put, family, t) {
  for (const r of p.milestones || []) {
    if ((r.patientId && r.patientId !== p.id) || (family && !r.brief)) continue;
    const detail = family ? r.brief : caption([r.source, supportTitle(r.assistance, t), r.note]);
    put(r.date, 'follow', t('阶段结局', 'Milestone') + ' · ' + phaseTitle(r.phase, t), detail);
  }
  if (family) return;
  const prior = datePart(p.importedFollowupDate || p.lastFollowup);
  if (prior && !p.records?.some((r) => r.result === 'contacted' && datePart(r.date) === prior)) {
    put(
      prior,
      'follow',
      t('历史随访', 'Previous call'),
      t('原档案仅记录了日期', 'Date only in the original record'),
    );
  }
  for (const r of p.records || []) {
    if ((r.patientId && r.patientId !== p.id) || r.type === 'appointment') continue;
    const result = {
      contacted: t('已联系', 'Reached'),
      unreachable: t('未接通', 'Not reached'),
      incomplete: t('待补充', 'Incomplete'),
      retry: t('已约回拨', 'Callback'),
    }[r.result];
    const volunteer = !!(r.volunteerRef || r.volunteerId || r.review);
    if (!result || (volunteer && r.review?.status !== 'approved')) continue;
    put(
      r.date,
      'follow',
      caption([
        volunteer ? t('志愿者随访已审', 'Approved volunteer call') : t('电话随访', 'Call'),
        result,
      ]),
      caption([scheduledTime(r.date), r.operator, r.notes || r.text]),
    );
    if (r.requestReview && r.behaviorObservation)
      put(r.observedAt, 'care', t('志愿者转述', 'Volunteer observation'), r.behaviorObservation);
  }
}

// Family rows are projected here, before dates, counts or pagination are computed.
// No private call, draft report or unshared outcome should affect even a day count.
export function trajectory(data, id, options = {}) {
  const { family = false, from = '', through = '', page = 0, at = workTime(), t = (cn) => cn } = options;
  const p = onePatient(data, id);
  const today = datePart(at);
  if (
    !p ||
    !today ||
    (from && !validDate(from)) ||
    (through && !validDate(through)) ||
    (from && from > today) ||
    (through && through > today) ||
    (from && through && from > through)
  )
    return null;
  const byDate = new Map(),
    undated = [];
  const getDay = (date) => {
    if (!byDate.has(date)) byDate.set(date, { date, scales: [], scans: [], care: [], follow: [] });
    return byDate.get(date);
  };
  const put = (when, group, title, detail) => {
    const date = datePart(when);
    if (!date) {
      undated.push({ title, detail });
      return;
    }
    if (date < from || date > (through || today)) return;
    getDay(date)[group].push({ title, detail });
  };
  const visits = (data.imaging?.visits || []).filter((v) => v.patientId === id);
  modalities(data, p, visits, put, family, t);
  const scales = (data.assessments || [])
    .filter(
      (a) =>
        a.patientId === id &&
        a.reviewed === true &&
        ['CRS-R', 'SECONDs'].includes(a.type) &&
        assessmentTotal(a) != null &&
        (!a.visitId || visits.some((v) => v.id === a.visitId)),
    )
    .sort(compareAssessments);
  for (const a of scales) {
    const score = assessmentTotal(a);
    put(
      a.date,
      'scales',
      caption([a.time, a.type + ' ' + score + (a.type === 'CRS-R' ? '/23' : '/8')]),
      caption([t('已核对量表', 'Checked form'), !family && a.id, assessed(a, t)]),
    );
  }
  careItems(data, p, put, today, family, t);
  followUps(p, put, family, t);
  // A short, explicit window also displays days without a chart entry.
  const end = through || today;
  const continuous = !!from && Date.parse(end) - Date.parse(from) < 31 * dayMs;
  if (continuous) for (let n = Date.parse(from); n <= Date.parse(end); n += dayMs) getDay(isoDay(n));
  else if (
    !through &&
    (data.devices?.some((d) => d.patientId === id) || p.wearable?.assignments?.some((a) => !a.end))
  )
    getDay(today);
  const all = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
  const pages = Math.max(1, Math.ceil(all.length / pageSize));
  const current = Math.max(0, Math.min(pages - 1, page));
  const rows = all.slice(current * pageSize, (current + 1) * pageSize);
  for (const row of rows) row.band = bandDay(data, p, row.date, at);
  return { rows, page: current, pages, count: all.length, continuous, undated };
}
