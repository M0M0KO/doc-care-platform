import { recordRef } from '../../core/records.js';
import { eligible, workTime } from '../staff/schedule.js';
import { equipment, minute, stamp, onePatient, dayStart, validLink } from './devices.js';

export const channels = Object.freeze(['heart', 'ppg', 'activity', 'skin']);
export const gapTypes = Object.freeze(['charging', 'removed', 'missing', 'offline', 'optical']);
// Simulated minutes are never stored as clinical measurements. Days are replayed
// deterministically from the issuance record and gaps, including after a reload.
const seed = (text) => [...text].reduce((v, c) => (v * 31 + c.charCodeAt(0)) % 997, 1);

function sampleGaps(binding, date, salt) {
  const midnight = dayStart(date);
  const schedule = [
    ['missing', 135 + (salt % 53), 12],
    ['charging', 560, 15],
    ['optical', 800 + (salt % 25), 17],
    ['removed', 930 + (salt % 18), 25],
    ['offline', 1080, 40],
  ];
  return schedule.map(([kind, from, len]) => ({
    binding: binding.id,
    id: binding.id + ':' + date + ':' + kind,
    kind,
    start: stamp(midnight + from),
    end: stamp(midnight + from + len),
    sample: true,
  }));
}

function interruptions(data, patient, eq, binding, date, start, end, now) {
  const list = binding.sample ? sampleGaps(binding, date, seed(binding.id + date)) : [];
  for (const item of eq.gaps) if (item.binding === binding.id) list.push(item);
  // Existing wear forms record a duration ending at the observation time. Only use
  // explicitly patient-linked records, and clip them to that assignment.
  for (const e of data.careEvents || []) {
    if (
      e.patientId !== patient.id ||
      e.deviceId !== binding.deviceId ||
      !['missing', 'removed'].includes(e.type)
    )
      continue;
    const stop = minute(e.date);
    if (
      !Number.isFinite(stop) ||
      !(e.minutes > 0) ||
      stop <= minute(binding.start) ||
      (binding.end && stop > minute(binding.end))
    )
      continue;
    list.push({
      id: 'wear-' + binding.id + '-' + e.episode + '-' + e.date,
      binding: binding.id,
      kind: e.type,
      start: stamp(Math.max(minute(binding.start), stop - e.minutes)),
      end: e.date,
    });
  }
  return list
    .filter((g) => minute(g.start) < end && minute(g.end) > start)
    .map((g) => ({
      ...g,
      deviceId: binding.deviceId,
      end: binding.end && binding.end < g.end ? binding.end : g.end,
      receivedAt: eq.receipts.find((r) => r.gapId === g.id && minute(r.at) <= now)?.at,
    }));
}

// Find a day with at least one recorded channel without replaying every minute
// of a patient's history. A reservation alone has no monitoring interval.
export function lastReadingDay(data, patient, at = workTime()) {
  if (!validLink(data, patient)) return '';
  const eq = equipment(data, patient);
  const now = minute(at);
  let latest = -Infinity;
  for (const binding of eq.assignments) {
    const start = minute(binding.start);
    let end = Math.min(now, binding.end ? minute(binding.end) : Infinity);
    while (end > start && end - 1 > latest) {
      const day = stamp(end - 1).slice(0, 10);
      const gap = interruptions(data, patient, eq, binding, day, end - 1, end, now).find(
        (g) => !g.receivedAt && g.kind !== 'optical',
      );
      if (!gap) {
        latest = end - 1;
        break;
      }
      end = minute(gap.start);
    }
  }
  return Number.isFinite(latest) ? stamp(latest).slice(0, 10) : '';
}

export function addGap(data, pid, actor, entry, at = workTime()) {
  const p = onePatient(data, pid);
  if (
    !eligible(p) ||
    !validLink(data, p) ||
    !actor?.ref ||
    !actor.name ||
    !gapTypes.includes(entry.kind)
  )
    return 'invalid';
  const eq = equipment(data, p);
  const { binding, kind, start, end } = entry;
  const b = eq.assignments.find((x) => x.id === binding);
  if (
    !b?.start ||
    !Number.isFinite(minute(start)) ||
    !Number.isFinite(minute(end)) ||
    !Number.isFinite(minute(at)) ||
    end <= start ||
    end > at ||
    start < b.start ||
    (b.end && end > b.end)
  )
    return 'range';
  if (
    eq.gaps.some((g) => g.binding === binding && g.kind === kind && g.start === start && g.end === end)
  )
    return 'duplicate';
  eq.gaps.push({ id: recordRef(), binding, kind, start, end, at, by: actor.name, staffRef: actor.ref });
  p.wearable = eq;
  return '';
}

export function restoreGap(data, pid, actor, id, day, at = workTime()) {
  const p = onePatient(data, pid);
  if (
    !eligible(p) ||
    !validLink(data, p) ||
    !actor?.ref ||
    !actor.name ||
    !Number.isFinite(dayStart(day))
  )
    return 'invalid';
  const eq = equipment(data, p);
  const gap = signalDay(data, p, day, at).events.find((e) => e.id === id && e.kind === 'offline');
  if (!gap || gap.end > at || gap.receivedAt || eq.receipts.some((r) => r.gapId === id)) return 'stale';
  eq.receipts.push({ gapId: id, at, by: actor.name, staffRef: actor.ref });
  p.wearable = eq;
  return '';
}

const missing = 1,
  off = 2,
  optical = 4;
export function signalDay(data, p, date, at = workTime()) {
  const eq = equipment(data, p),
    first = dayStart(date),
    now = minute(at);
  const samples = Array(1440).fill(null),
    events = [];
  if (!Number.isFinite(first) || !Number.isFinite(now)) return { samples, events };
  for (const b of eq.assignments) {
    if (!b.start) continue;
    const from = Math.max(first, minute(b.start));
    const end = Math.min(first + 1440, now, b.end ? minute(b.end) : Infinity);
    if (!(end > from)) continue;
    const flags = new Uint8Array(1440);
    for (const g of interruptions(data, p, eq, b, date, from, end, now)) {
      events.push(g);
      if (g.receivedAt) continue;
      const bits =
        g.kind === 'optical' ? optical : ['charging', 'removed'].includes(g.kind) ? off : missing;
      const limit = Math.min(minute(g.end), end) - first;
      for (let i = Math.max(minute(g.start), from) - first; i < limit; i++) flags[i] |= bits;
    }
    const salt = seed(b.deviceId + date);
    for (let i = from - first; i < end - first; i++) {
      const bits = flags[i];
      const x = (i + salt) / 37;
      const activity = Math.max(
        0,
        Math.round(12 + 10 * Math.sin(x) + 7 * Math.cos(1.7 * x) + 5 * Math.sin(i / 5)),
      );
      // Heart rate and optical amplitude are separate synthetic channels.
      const bad = !!(bits & (missing | off));
      samples[i] = {
        worn: !(bits & off) && !(bits & missing),
        heart:
          bad || bits & optical
            ? null
            : Math.round(70 + 4 * Math.cos(x) + activity / 3 + 2 * Math.sin(i / 5)),
        ppg:
          bad || bits & optical
            ? null
            : Math.round((1 + 0.2 * Math.sin(1.1 * x) + 0.06 * Math.cos(i / 9)) * 100) / 100,
        activity: bad ? null : activity,
        skin: bad ? null : Math.round((33 + 0.42 * Math.sin(x / 3) + 0.1 * Math.cos(i / 22)) * 10) / 10,
      };
    }
  }
  return { samples, events: events.sort((a, b) => b.start.localeCompare(a.start)) };
}

export const percent = (num, total) => (total ? Math.round((1000 * num) / total) / 10 : null);
const accumulator = () => ({ n: 0, total: 0 });
function aggregate(values) {
  const groups = Object.fromEntries(channels.map((ch) => [ch, accumulator()]));
  let planned = 0,
    worn = 0;
  for (const row of values) {
    if (!row) continue;
    planned++;
    if (row.worn) worn++;
    for (const ch of channels)
      if (row[ch] != null) {
        groups[ch].total += row[ch];
        groups[ch].n++;
      }
  }
  for (const ch of channels) {
    const g = groups[ch];
    g.mean = g.n ? Math.round((g.total / g.n) * 100) / 100 : null;
    g.coverage = percent(g.n, planned);
  }
  return { planned, worn, coverage: percent(worn, planned), groups };
}

// Half-open windows prevent double counting at assignment, day and upload boundaries.
export function trends(data, pid, date, range = 'day', at = workTime()) {
  const p = onePatient(data, pid),
    end = dayStart(date);
  if (!p || !validLink(data, p) || !Number.isFinite(end) || !['day', 'week', 'month'].includes(range))
    return null;
  const days = range === 'day' ? 1 : range === 'week' ? 7 : 30;
  const values = [],
    bins = [];
  const events = new Map();
  for (let offset = days - 1; offset >= 0; offset--) {
    const day = stamp(end - offset * 1440).slice(0, 10),
      result = signalDay(data, p, day, at);
    values.push(...result.samples);
    for (const event of result.events)
      if (!events.has(event.id)) events.set(event.id, { ...event, day });
    const size = days === 1 ? 5 : 1440;
    for (let i = 0; i < 1440; i += size) {
      const slice = result.samples.slice(i, i + size);
      const label = days === 1 ? stamp(end + i).slice(11) : day.slice(5);
      bins.push({ day, label, ...aggregate(slice) });
    }
  }
  return {
    date,
    range,
    days,
    start: stamp(end - (days - 1) * 1440).slice(0, 10),
    ...aggregate(values),
    bins,
    hourly:
      days === 1
        ? Array.from({ length: 24 }, (_, i) => ({
            label: String(i).padStart(2, '0') + ':00',
            ...aggregate(values.slice(i * 60, i * 60 + 60)),
          }))
        : [],
    events: [...events.values()].sort((a, b) => b.start.localeCompare(a.start)),
  };
}
