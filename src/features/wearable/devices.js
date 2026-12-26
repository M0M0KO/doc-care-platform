import { recordRef } from '../../core/records.js';
import { eligible, timelineStamp, workTime } from '../staff/schedule.js';

// Internal coordinates are minutes on the Beijing wall clock (no browser-local dates).
export const minute = (s) =>
  typeof s === 'string' && s.length === 16 && timelineStamp(s) === s ? Date.parse(s + 'Z') / 60000 : NaN;
export const stamp = (n) => new Date(n * 60000).toISOString().slice(0, 16);
export const dayStart = (date) => minute(date + 'T00:00');
export const onePatient = (data, id) => {
  const patients = data.patients.filter((p) => p.id === id);
  return patients.length === 1 ? patients[0] : null;
};

// Only devices matched to the original fictional cases have a simulated past.
// A legacy device without known assignment times remains visible with unknown coverage.
export function equipment(data, p) {
  if (p.wearable) return p.wearable;
  const device = data.devices.find((d) => d.patientId === p.id);
  const result = { assignments: [], history: [], gaps: [], receipts: [] };
  if (!device) return result;
  const i = Number(p.id.slice(-2));
  const sample =
    /^DOC-00(0[1-9]|1[0-2])$/.test(p.id) &&
    device.id === 'S-' + p.id.slice(-3) &&
    device.id === p.device &&
    p.enrolled === '2026-11-' + String(i + 7).padStart(2, '0') &&
    p.records?.[0]?.text === '完成演示档案登记与资料授权记录';
  const start = sample ? stamp(dayStart(p.enrolled) - 7 * 1440) : '';
  result.assignments.push({ id: 'original-' + p.id, deviceId: device.id, start, end: '', sample });
  return result;
}

export const activeBinding = (eq) => eq.assignments.find((a) => !a.end);
export const deviceVersion = (eq) => [eq.history.length, activeBinding(eq)?.id, eq.reserved].join('|');

export function validLink(data, p) {
  const devices = data.devices.filter((d) => d.patientId === p.id);
  const eq = equipment(data, p);
  const assigned = activeBinding(eq);
  if (eq.assignments.filter((a) => !a.end).length > 1 || (assigned && eq.reserved)) return false;
  const code = assigned?.deviceId || eq.reserved;
  if (code && data.patients.some((q) => q !== p && (q.wearable?.reserved === code || q.device === code)))
    return false;
  if (!assigned)
    return !devices.length && !p.device && (!code || !data.devices.some((d) => d.id === code));
  return (
    devices.length === 1 &&
    assigned.deviceId === devices[0].id &&
    (!p.device || assigned.deviceId === p.device) &&
    data.devices.filter((d) => d.id === assigned.deviceId).length === 1
  );
}

function unavailable(data, code) {
  return (
    data.devices.some((d) => d.id.toUpperCase() === code) ||
    data.patients.some((p) => p.wearable?.reserved === code || p.device?.toUpperCase() === code) ||
    data.careAlerts?.some((a) => a.deviceId === code && a.status !== 'closed')
  );
}

// Keep the existing device list as the current inventory for alerts and family cards.
// Reissued serial numbers receive a fresh episode namespace so old alerts never reopen.
function issue(data, patient, eq, code, at) {
  const id = recordRef();
  eq.assignments.push({ id, deviceId: code, start: at, end: '', sample: false });
  patient.device = code;
  const prefix = 'WEAR-' + code + '-';
  const episodes = (data.careAlerts || [])
    .filter((a) => a.id?.startsWith(prefix))
    .map((a) => Number(a.id.slice(prefix.length)))
    .filter(Number.isSafeInteger);
  data.devices.push({
    id: code,
    patientId: patient.id,
    online: true,
    battery: 100,
    lastSeen: at.replace('T', ' '),
    type: '手环',
    wear: {
      episode: 1 + Math.max(0, ...episodes),
      contact: 'on',
      skinTemperature: null,
      missingMinutes: 0,
      removedMinutes: 0,
      wornMinutes: 0,
      responded: false,
    },
  });
}

export function changeDevice(data, pid, actor, change, at = workTime()) {
  const p = onePatient(data, pid);
  if (!actor?.name || !actor.ref || !p || p.archivedAt || !Number.isFinite(minute(at))) return 'invalid';
  const eq = equipment(data, p),
    current = activeBinding(eq);
  const { operation, version } = change;
  const before = current?.deviceId || eq.reserved || '';
  const idle = !current && !eq.reserved;
  if (version !== deviceVersion(eq) || (eq.history.at(-1)?.at || '') > at || (current?.start || '') > at)
    return 'stale';
  const permitted = idle ? ['bind'] : current ? ['replace', 'return'] : ['issue', 'cancel'];
  if (!permitted.includes(operation) || (!eligible(p) && !['return', 'cancel'].includes(operation)))
    return 'invalid';
  const entry = change.deviceId?.trim().toUpperCase();
  const newDevice = ['bind', 'replace'].includes(operation);
  if (newDevice && (!entry || !/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(entry))) return 'serial';
  if (newDevice && unavailable(data, entry)) return 'inUse';
  const note = change.note?.trim();
  if (!note || note.length > 160) return 'reason';
  const actual = data.devices.filter((d) => d.patientId === p.id);
  if (!validLink(data, p)) return 'stale';
  if (current && data.careAlerts?.some((a) => a.deviceId === before && a.status !== 'closed'))
    return 'alert';
  if (
    operation === 'issue' &&
    data.careAlerts?.some((a) => a.deviceId === before && a.status !== 'closed')
  )
    return 'alert';
  const after = newDevice ? entry : operation === 'issue' ? before : '';
  if (current) {
    current.end = at;
    data.devices.splice(data.devices.indexOf(actual[0]), 1);
    p.device = '';
  }
  eq.reserved = operation === 'bind' ? after : '';
  if (operation === 'issue' || operation === 'replace') issue(data, p, eq, after, at);
  eq.history.push({
    id: recordRef(),
    operation,
    at,
    before,
    after,
    note,
    by: actor.name,
    staffRef: actor.ref,
  });
  p.wearable = eq;
  return '';
}
