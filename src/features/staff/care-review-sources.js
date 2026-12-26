import { phaseTitle } from '../recovery/model.js';
import { alignVisit } from '../wearable/report.js';
import { validLink } from '../wearable/devices.js';
import { signalDay } from '../wearable/stream.js';
import { timelineStamp } from './schedule.js';

export const releaseKey = (entry) => 'release:' + entry.visitId + '@' + entry.version;

export function linkedSources(data, patient, at) {
  const rows = [];
  const visits = (data.imaging?.visits || []).filter((v) => v.patientId === patient.id && v.id);
  const inVisit = (id) => visits.filter((v) => v.id === id).length === 1;
  for (const r of patient.reportReleases || []) {
    if (
      r.patientId !== patient.id ||
      !inVisit(r.visitId) ||
      !Number.isInteger(r.version) ||
      r.version < 1 ||
      !r.physician ||
      !r.at
    )
      continue;
    rows.push({
      kind: 'release',
      id: releaseKey(r).slice('release:'.length),
      date: r.at,
      visitId: r.visitId,
      visitDate: r.date,
      version: r.version,
      physician: r.physician,
    });
  }
  for (const row of patient.milestones || []) {
    if (!row.id || !row.date || !row.phase || (row.patientId && row.patientId !== patient.id)) continue;
    rows.push({ kind: 'milestone', id: row.id, date: row.date, phase: row.phase });
  }
  // Current device status is not evidence about a particular visit. Only use
  // closed visit days or reviewed assessment windows with timed readings.
  if (!visits.length || !data.devices || !validLink(data, patient)) return rows;
  const cache = new Map();
  for (const v of visits) {
    if (!inVisit(v.id)) continue;
    if (v.date && v.date < at.slice(0, 10) && timelineStamp(v.date) === v.date) {
      if (!cache.has(v.date)) cache.set(v.date, signalDay(data, patient, v.date, at).samples);
      const points = cache.get(v.date).filter(Boolean);
      const minutes = points.filter((x) => x.heart != null).length;
      if (minutes)
        rows.push({
          kind: 'wearable',
          id: v.id + '@day',
          visitId: v.id,
          date: v.date,
          minutes,
          total: points.length,
        });
    }
    for (const row of alignVisit(data, patient, v, at, cache)) {
      if (!row.reviewed || !['point', 'interval'].includes(row.status) || !row.counts.heart) continue;
      rows.push({
        kind: 'wearable',
        id: v.id + '@' + row.id + '@' + row.start,
        visitId: v.id,
        type: row.type,
        date: row.start,
        end: row.end,
        minutes: row.counts.heart,
        total: row.duration || 1,
      });
    }
  }
  return rows;
}

export function linkedLabel(source, t) {
  if (source.kind === 'release')
    return [
      t('签发报告', 'Released report'),
      source.visitDate,
      t('第 ' + source.version + ' 版', 'v' + source.version),
      source.physician,
    ]
      .filter(Boolean)
      .join(' · ');
  if (source.kind === 'milestone')
    return [t('阶段随访', 'Milestone'), phaseTitle(source.phase, t), source.date].join(' · ');
  if (source.kind === 'wearable') {
    const from = source.date.replace('T', ' ');
    const to = source.end
      ? ' – ' +
        (source.end.slice(0, 10) === source.date.slice(0, 10)
          ? source.end.slice(11)
          : source.end.replace('T', ' '))
      : '';
    return [
      t('手环心率', 'Wristband HR'),
      source.type,
      from + to,
      source.minutes + ' / ' + source.total + t(' 分钟有效', ' usable min'),
    ]
      .filter(Boolean)
      .join(' · ');
  }
  return '';
}
