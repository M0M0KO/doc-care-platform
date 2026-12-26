import { getCollection } from '../collection/model.js';
import { workTime } from '../staff/schedule.js';
import { onePatient, dayStart, minute, stamp, validLink } from './devices.js';
import { signalDay, channels, percent } from './stream.js';

export const names = {
  heart: ['心率', 'Heart rate', 'bpm'],
  ppg: ['PPG 振幅', 'PPG amplitude', 'a.u.'],
  activity: ['腕部活动', 'Wrist activity', 'a.u.'],
  skin: ['贴肤温度', 'Skin temperature', '°C'],
};
const translate = (lang) => (cn, en) => (lang === 'en' ? en : cn);

export { validLink } from './devices.js';

function aligned(start, end, now, load) {
  const n = minute(start),
    stop = end ? minute(end) : n + 1;
  const valid = Number.isFinite(n) && Number.isFinite(stop) && stop > n && stop <= minute(now);
  const length = valid ? stop - n : 0;
  const result = {
    start,
    end,
    duration: end && valid ? length : null,
    planned: 0,
    observed: 0,
    counts: Object.fromEntries(channels.map((k) => [k, 0])),
    status: 'unknown',
  };
  if (!valid || length > 31 * 1440) return result;
  for (let ts = n; ts < stop; ) {
    const day = stamp(ts).slice(0, 10),
      base = dayStart(day),
      samples = load(day);
    const limit = Math.min(stop - base, 1440);
    for (let i = ts - base; i < limit; i++) {
      const point = samples[i];
      if (!point) continue;
      result.planned++;
      if (point.worn) result.observed++;
      for (const ch of channels) if (point[ch] != null) result.counts[ch]++;
    }
    ts = base + limit;
  }
  if (result.planned) result.status = end ? 'interval' : 'point';
  else result.status = 'outside';
  return result;
}

export function alignVisit(data, p, visit, now = workTime(), cache = new Map()) {
  if (!p || !visit || p.id !== visit.patientId || !validLink(data, p)) return [];
  const view = getCollection(data, p.id, visit.id);
  if (!view) return [];
  const load = (day) => {
    if (!cache.has(day)) cache.set(day, signalDay(data, p, day, now).samples);
    return cache.get(day);
  };
  const rows = [];
  for (const row of view.rows) {
    if (!['CRS-R', 'SECONDs', 'eeg'].includes(row.key) || row.plan === 'skip') continue;
    const type = row.key === 'eeg' ? 'EEG' : row.key;
    const put = (id, date, start = '', end = '', reviewed = false) => {
      const metrics = aligned(start, end, now, load);
      rows.push({ id, date, type, reviewed, ...metrics });
    };
    const assessments = row.sources.filter((x) => x.level === 'assessment');
    if (row.key === 'eeg' || !assessments.length) {
      if (row.available || (row.key === 'eeg' && (row.start || row.date)))
        put(
          row.key,
          row.start.slice(0, 10) || row.date,
          row.start && row.end ? row.start : '',
          row.end || '',
          row.verified,
        );
    } else
      for (const s of assessments) {
        // A clock time is a point observation. Only use a documented start/end pair
        // when the visit has one assessment and the recorded time agrees.
        const when = s.date && s.time ? s.date + 'T' + s.time : '';
        const paired =
          assessments.length === 1 &&
          row.start &&
          row.end &&
          (when ? row.start === when : s.date && row.start.slice(0, 10) === s.date);
        put(
          s.id,
          s.date,
          paired ? row.start : when,
          paired ? row.end : '',
          s.verified && (!paired || row.verified),
        );
      }
  }
  return rows.sort((a, b) => (b.start || b.date).localeCompare(a.start || a.date));
}

export function alignmentText(line, t, key = 'heart') {
  const count = line.counts[key];
  if (line.status === 'unknown') return t('时间信息不足，无法判定', 'Insufficient timing');
  if (line.status === 'outside') return t('无对应佩戴时段', 'Outside monitored periods');
  if (line.status === 'point')
    return count
      ? t('该分钟有记录', 'Recorded that minute')
      : t('该分钟无读数', 'No reading that minute');
  return t(`${count} / ${line.duration} 分钟有效`, `${count} / ${line.duration} min usable`);
}

// Reports use a completed visit day. Today's changing display never invalidates a
// reviewed report every minute. Only closed assessment times enter the alignment.
export function wearableReport(data, patientId, visitId, lang = 'zh', now = workTime()) {
  const t = translate(lang);
  const out = {
    available: false,
    simulated: true,
    title: t('手环监测', 'Wristband'),
    summary: t(
      '本次访视无对应手环记录。当前设备状态单独展示。',
      'No timed wristband data for this visit. Current device status is shown separately.',
    ),
    details: [],
    limitations: [
      t(
        '仅为虚构信号，不能据此判断意识或恢复情况。',
        'Synthetic signals cannot establish awareness or recovery.',
      ),
    ],
    coverage: null,
    alignment: [],
    signature: '',
    dates: [],
  };
  const p = onePatient(data, patientId);
  const visits = data.imaging.visits.filter((v) => v.patientId === patientId && v.id === visitId);
  const v = visits[0];
  if (!p || visits.length !== 1 || !Number.isFinite(dayStart(v.date))) return out;
  if (!validLink(data, p)) {
    out.summary = t('请核对设备归属。', 'Check the device assignment.');
    out.conflict = true;
    return out;
  }
  const cache = new Map();
  const closed = v.date < now.slice(0, 10);
  const series = closed ? signalDay(data, p, v.date, now).samples : [];
  if (closed) cache.set(v.date, series);
  const samples = series.filter(Boolean);
  out.alignment = alignVisit(data, p, v, now, cache);
  const matches = out.alignment.filter((r) => r.reviewed && ['point', 'interval'].includes(r.status));
  if (!samples.length && !matches.length) {
    if (!closed)
      out.summary = t(
        '访视日尚未结束，请在手环页面查看当日趋势。',
        'Day in progress. See the wristband page for trends.',
      );
    return out;
  }
  if (!samples.some((s) => s.worn) && !matches.some((r) => r.observed > 0)) {
    out.coverage = samples.length ? 0 : null;
    out.summary = t(
      '本次访视无有效佩戴记录。请核对中断时段。',
      'No observed wear for this visit. Check the interruption log.',
    );
    return out;
  }
  out.available = true;
  const signature = { date: v.date, minutes: samples.length, values: {}, matches };
  if (samples.length) {
    const observed = samples.filter((row) => row.worn).length;
    out.coverage = percent(observed, samples.length);
    signature.worn = observed;
    out.dates.push(v.date);
    out.summary = t(
      `${v.date} · 有效佩戴 ${observed} / ${samples.length} 分钟（${out.coverage}%）`,
      `${v.date} · Observed wear ${observed} / ${samples.length} min (${out.coverage}%)`,
    );
    for (const ch of channels) {
      const values = samples.map((x) => x[ch]).filter((x) => x != null);
      const mean = values.length
        ? Math.round((values.reduce((x, y) => x + y, 0) / values.length) * 100) / 100
        : null;
      const [cn, en, unit] = names[ch];
      out.details.push(
        t(cn, en) +
          ' · ' +
          t('均值 ', 'Mean ') +
          (mean == null ? '—' : mean + ' ' + unit) +
          ' · ' +
          values.length +
          ' / ' +
          samples.length +
          ' min',
      );
      signature.values[ch] = [mean, values.length];
    }
  } else
    out.summary = t(
      '仅展示有对应模拟时段的已核对检查。',
      'Reviewed examinations with matching intervals only.',
    );
  for (const row of matches) {
    out.details.push(
      row.type +
        ' · ' +
        row.start.replace('T', ' ') +
        ' · ' +
        t('心率', 'Heart rate') +
        ' · ' +
        alignmentText(row, t),
    );
    if (!out.dates.includes(row.date)) out.dates.push(row.date);
  }
  if (out.alignment.some((r) => r.status === 'unknown'))
    out.limitations.push(
      t('缺少确切时刻的记录无法判定重叠。', 'Imprecise times cannot establish overlap.'),
    );
  if (out.alignment.some((r) => !r.reviewed))
    out.limitations.push(t('待核对记录未纳入。', 'Pending examinations excluded.'));
  signature.unknown = out.alignment.some((r) => r.status === 'unknown');
  signature.pending = out.alignment.some((r) => !r.reviewed);
  out.signature = JSON.stringify(signature);
  return out;
}
