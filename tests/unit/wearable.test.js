import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import {
  activeBinding,
  equipment,
  deviceVersion,
  changeDevice,
  minute,
  stamp,
} from '../../src/features/wearable/devices.js';
import {
  signalDay,
  trends,
  addGap,
  restoreGap,
  lastReadingDay,
} from '../../src/features/wearable/stream.js';
import { alignVisit, wearableReport, validLink } from '../../src/features/wearable/report.js';

const actor = { ref: 'staff-1', name: '工作人员' };
const day = '2026-12-26';
const at = (time) => day + 'T' + time;
const change = (state, p, operation, time, deviceId = '', more = {}) =>
  changeDevice(
    state,
    p.id,
    actor,
    { operation, deviceId, note: operation, version: deviceVersion(equipment(state, p)), ...more },
    time,
  );
function issued(start = at('09:00')) {
  const state = initialState();
  const p = state.patients.find((p) => p.id === 'DOC-0013');
  assert.equal(change(state, p, 'bind', start, 'wb-731'), '');
  assert.equal(change(state, p, 'issue', start), '');
  return { state, p, binding: activeBinding(p.wearable).id };
}

test('最近手环数据日排除仅绑定和整段缺测，保留回收前的有效数据', () => {
  const { state, p, binding } = issued();
  assert.equal(lastReadingDay(state, p, at('09:00')), '');
  assert.equal(lastReadingDay(state, p, at('09:01')), day);
  const gap = { binding, kind: 'missing', start: at('09:00'), end: at('09:30') };
  assert.equal(addGap(state, p.id, actor, gap, at('09:30')), '');
  assert.equal(lastReadingDay(state, p, at('09:30')), '');
  assert.equal(change(state, p, 'return', at('10:00')), '');
  assert.equal(lastReadingDay(state, p, '2026-12-27T01:00'), day);
  assert.equal(lastReadingDay(state, state.patients[13], at('10:00')), '');
});

test('设备编号全局唯一，绑定不计入佩戴，校验过期请求与经办说明', () => {
  const state = initialState(),
    p = state.patients[12],
    q = state.patients[13],
    time = at('09:00');
  const version = deviceVersion(equipment(state, p));
  assert.equal(change(state, p, 'bind', time, 'a b'), 'serial');
  assert.equal(change(state, p, 'bind', time, 'S-001'), 'inUse');
  assert.equal(change(state, p, 'bind', time, 'TEST', { note: '  ' }), 'reason');
  assert.equal(change(state, p, 'bind', time, ' wb-02 '), '');
  assert.equal(lastReadingDay(state, p, at('10:00')), '');
  assert.equal(change(state, q, 'bind', time, 'WB-02'), 'inUse');
  assert.equal(change(state, p, 'issue', time, '', { version }), 'stale');
  assert.equal(trends(state, p.id, day, 'day', at('10:00')).coverage, null);
  assert.equal(change(state, p, 'cancel', time), '');
  assert.equal(change(state, q, 'bind', time, 'WB-02'), '');
  assert.equal(change(state, q, 'issue', time), '');
  assert.equal(q.device, 'WB-02');
  assert.equal(q.wearable.history.at(-1).by, actor.name);
  p.archivedAt = time;
  assert.equal(change(state, p, 'bind', time, 'WB-03'), 'invalid');
});

test('未关闭提醒阻止回收，换绑允许复用编号但隔离患者历史、设备提醒编号与发放前时间', () => {
  const { state, p } = issued(),
    q = state.patients[13],
    old = p.device;
  state.careAlerts = [{ id: 'WEAR-' + old + '-4', deviceId: old, patientId: p.id, status: 'new' }];
  assert.equal(change(state, p, 'return', at('09:10')), 'alert');
  state.careAlerts[0].status = 'closed';
  assert.equal(change(state, p, 'replace', at('09:10'), 'WB-NEW'), '');
  assert.equal(change(state, p, 'return', at('09:30')), '');
  assert.equal(change(state, q, 'bind', at('09:30'), old), '');
  assert.equal(change(state, q, 'issue', at('09:30')), '');
  assert.equal(state.devices.find((d) => d.id === old).wear.episode, 5);
  assert.equal(validLink(state, p), true);
  state.careEvents = [
    { deviceId: old, patientId: p.id, date: at('09:06'), minutes: 5, type: 'missing', episode: 1 },
    { deviceId: old, patientId: p.id, date: at('09:46'), minutes: 6, type: 'removed', episode: 1 },
  ];
  const previous = trends(state, p.id, day, 'day', at('10:00')),
    current = trends(state, q.id, day, 'day', at('10:00'));
  assert.equal(previous.planned, 30);
  assert.equal(previous.worn, 25);
  assert.equal(previous.events.length, 1);
  assert.equal(current.planned, 30);
  assert.equal(current.worn, 30);
  assert.equal(current.events.length, 0);
  assert.equal(p.wearable.assignments[0].end, p.wearable.assignments[1].start);
});

test('充电、脱戴和离线重叠只扣一次，补传按接收时间恢复可用分钟，光学缺失不影响其他通道', () => {
  const { state, p, binding } = issued();
  const log = (kind, a, b) =>
    addGap(state, p.id, actor, { binding, kind, start: at(a), end: at(b) }, at('10:00'));
  assert.equal(log('offline', '08:45', '09:10'), 'range');
  assert.equal(log('offline', '09:45', '10:01'), 'range');
  assert.equal(log('offline', '09:45', '09:45'), 'range');
  assert.equal(log('offline', '09:00', '09:30'), '');
  assert.equal(log('offline', '09:00', '09:30'), 'duplicate');
  assert.equal(log('charging', '09:10', '09:20'), '');
  assert.equal(log('removed', '09:15', '09:25'), '');
  assert.equal(log('optical', '09:25', '09:40'), '');
  const id = p.wearable.gaps[0].id;
  const before = trends(state, p.id, day, 'day', at('10:00'));
  assert.equal(before.coverage, 50);
  assert.equal(before.bins[108].groups.heart.mean, null);
  assert.equal(before.groups.heart.n, 20);
  assert.equal(restoreGap(state, p.id, actor, id, day, at('10:01')), '');
  assert.equal(restoreGap(state, p.id, actor, id, day, at('10:01')), 'stale');
  assert.equal(restoreGap(state, p.id, actor, p.wearable.gaps[1].id, day, at('10:01')), 'stale');
  assert.equal(trends(state, p.id, day, 'day', at('10:00')).worn, 30);
  const after = trends(state, p.id, day, 'day', at('10:01'));
  assert.equal(after.worn, 46);
  assert.equal(after.groups.heart.n, 31);
  assert.equal(after.groups.ppg.n, 31);
  assert.equal(after.groups.activity.n, 46);
  assert.equal(after.groups.skin.n, 46);
  assert.equal(after.events.find((e) => e.id === id).receivedAt, at('10:01'));
});

test('跨日按北京时间截断，周月按已发放时间加权，连续中断只计一个事件', () => {
  const start = '2026-12-25T23:30',
    now = at('00:30');
  const { state, p, binding } = issued(start);
  assert.ok(Number.isNaN(minute('2026-02-29T00:01')));
  assert.equal(stamp(minute(start) + 60), now);
  assert.equal(
    addGap(
      state,
      p.id,
      actor,
      { kind: 'missing', binding, start: '2026-12-25T23:55', end: at('00:15') },
      now,
    ),
    '',
  );
  const today = trends(state, p.id, day, 'day', now);
  assert.equal(today.bins.length, 288);
  assert.equal(today.planned, 30);
  assert.equal(today.worn, 15);
  assert.equal(today.bins[6].planned, 0);
  for (const [range, length] of [
    ['week', 7],
    ['month', 30],
  ]) {
    const r = trends(state, p.id, day, range, now);
    assert.equal(r.bins.length, length);
    assert.equal(r.events.length, 1);
    assert.equal(r.planned, 60);
    assert.equal(r.worn, 40);
    assert.equal(r.coverage, 66.7);
    assert.equal(r.groups.heart.coverage, 66.7);
    assert.equal(r.bins[0].coverage, null);
  }
});

test('旧设备无发放证据时不推断历史，身份冲突或非本次访视不产生报告', () => {
  const state = initialState(),
    p = state.patients[0],
    v = state.imaging.visits[0];
  const report = () => wearableReport(state, p.id, v.id, 'zh', at('10:00'));
  assert.equal(report().available, true);
  assert.equal(
    wearableReport(state, p.id, state.imaging.visits[1].id, 'zh', at('10:00')).available,
    false,
  );
  const duplicate = { ...state.devices.find((d) => d.patientId === p.id), patientId: 'DOC-0013' };
  state.devices.push(duplicate);
  assert.equal(report().conflict, true);
  assert.equal(report().available, false);
  state.devices.pop();
  p.records = [];
  assert.equal(equipment(state, p).assignments[0].sample, false);
  assert.equal(report().available, false);
  assert.equal(trends(state, p.id, day, 'day', at('10:00')).coverage, null);
  state.imaging.visits.push({ ...v });
  assert.equal(report().available, false);
});

test('同日不同访视的量表和 EEG 独立对照，单时刻、缺时刻、待核对和超出佩戴时间分别处理', () => {
  const state = initialState(),
    p = state.patients[0],
    visit = state.imaging.visits[0];
  const other = { ...visit, id: 'visit-else' };
  state.imaging.visits.push(other);
  const date = '2026-11-07';
  p.collection = {
    [visit.id]: {
      rows: {
        eeg: { start: date + 'T09:10', end: date + 'T09:40', qc: 'pass', plan: 'required', raw: true },
      },
    },
  };
  const fields = { patientId: p.id, visitId: visit.id, date, type: 'SECONDs', score: 4, reviewed: true };
  state.assessments = [
    { ...fields, id: 'a', time: '09:15' },
    { ...fields, id: 'b', time: '09:25', type: 'CRS-R', total: 8 },
    { ...fields, id: 'c' },
    { ...fields, id: 'd', time: '09:11', reviewed: false },
    { ...fields, id: 'e', time: '09:25', visitId: other.id },
    { ...fields, id: 'f', time: '09:35', patientId: 'DOC-0002' },
    { ...fields, id: 'g', time: '10:30', date: '2026-10-25' },
  ];
  const now = at('10:00');
  const byId = Object.fromEntries(alignVisit(state, p, visit, now).map((r) => [r.id, r]));
  assert.equal(byId.eeg.duration, 30);
  assert.equal(byId.eeg.counts.heart, 15);
  assert.equal(byId.a.status, 'point');
  assert.equal(byId.a.duration, null);
  assert.equal(byId.a.counts.heart, 1);
  assert.equal(byId.b.counts.heart, 0);
  assert.equal(byId.c.status, 'unknown');
  assert.equal(byId.d.reviewed, false);
  assert.equal(byId.e, undefined);
  assert.equal(byId.f, undefined);
  assert.equal(byId.g.status, 'outside');
  assert.equal(alignVisit(state, p, other, now).filter((r) => r.type === 'SECONDs').length, 1);
  const result = wearableReport(state, p.id, visit.id, 'en', now);
  assert.doesNotMatch(result.details.join(' '), /09:11/);
  assert.ok(result.details.some((r) => r.includes('15 / 30')));
  assert.ok(result.limitations.length > 1);
});

test('单份记录可使用核对过的起止时间，多份量表不能套用同一个区间', () => {
  const state = initialState(),
    p = state.patients[0],
    v = state.imaging.visits[0],
    date = '2026-11-07',
    now = at('10:00');
  p.collection = {
    [v.id]: {
      rows: {
        SECONDs: {
          start: date + 'T09:10',
          end: date + 'T09:40',
          qc: 'pass',
          plan: 'required',
          raw: true,
        },
      },
    },
  };
  const assessment = {
    id: 'a',
    patientId: p.id,
    visitId: v.id,
    type: 'SECONDs',
    score: 4,
    date,
    reviewed: true,
  };
  state.assessments = [assessment];
  const [entry] = alignVisit(state, p, v, now);
  assert.equal(entry.status, 'interval');
  assert.equal(entry.duration, 30);
  assert.equal(entry.counts.ppg, 15);
  state.assessments.push({ ...assessment, id: 'b', time: '11:00' });
  const next = alignVisit(state, p, v, now);
  assert.equal(next.find((e) => e.id === 'a').status, 'unknown');
  assert.equal(next.find((e) => e.id === 'b').status, 'point');
});

test('中英文同一报告签名，补传使旧报告可检测更新，不写入分钟明细或影响其他患者', () => {
  const state = initialState(),
    p = state.patients[0],
    visit = state.imaging.visits[0],
    now = at('10:00');
  const report = (lang) => wearableReport(state, p.id, visit.id, lang, now);
  const first = report('zh');
  assert.equal(first.signature, report('en').signature);
  assert.equal(first.simulated, true);
  assert.equal(first.available, true);
  assert.match(first.summary, /1348 \/ 1440/);
  const offline = signalDay(state, p, visit.date, now).events.find((e) => e.kind === 'offline');
  assert.equal(restoreGap(state, state.patients[1].id, actor, offline.id, visit.date, now), 'stale');
  assert.equal(restoreGap(state, p.id, actor, offline.id, visit.date, now), '');
  const updated = report('en');
  assert.notEqual(updated.signature, first.signature);
  assert.match(updated.summary, /1388 \/ 1440/);
  assert.equal(updated.details.length, 4);
  assert.deepEqual(Object.keys(p.wearable).sort(), ['assignments', 'gaps', 'history', 'receipts']);
  assert.equal(wearableReport(state, p.id, visit.id, 'en', visit.date + 'T11:00').available, false);
});
