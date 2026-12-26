import assert from 'node:assert/strict';
import test from 'node:test';
import { applyDefaults, initialState } from '../../src/data/defaults.js';
import { evaluateCareAlerts } from '../../src/features/watch/alerts.js';

test('每次启动创建独立的演示记录，各设备与访视关联已有档案', () => {
  const a = initialState();
  const b = initialState();
  assert.equal(a.patients.length, 24);
  assert.equal(a.devices.length, 12);
  const ids = new Set(a.patients.map((p) => p.id));
  assert.equal(ids.size, a.patients.length);
  for (const row of [...a.devices, ...a.imaging.visits]) assert.ok(ids.has(row.patientId));
  a.patients[0].records.push({ text: '测试' });
  a.imaging.visits[0].date = '2026-12-12';
  assert.notDeepEqual(a.patients, b.patients);
  assert.notDeepEqual(a.imaging.visits, b.imaging.visits);
});

test('旧记录升级只补齐缺项，保留用户输入，重复升级结果不变', () => {
  const data = initialState();
  delete data.careJourneys;
  delete data.taskAssignments;
  delete data.fileSubmissions;
  data.patients[0].notes = '保留已有备注';
  data.dailyCareRecords.push({ id: 'DAILY-001', detail: '已有观察' });
  data.careRules.missingMinutes = 37;
  const records = data.dailyCareRecords;
  applyDefaults(data);
  assert.deepEqual(data.careJourneys, {});
  assert.deepEqual(data.taskAssignments, {});
  assert.deepEqual(data.fileSubmissions, []);
  assert.equal(data.dailyCareRecords, records);
  assert.equal(data.dailyCareRecords.at(-1).detail, '已有观察');
  assert.equal(data.patients[0].notes, '保留已有备注');
  assert.equal(data.careRules.missingMinutes, 37);
  const copy = structuredClone(data);
  assert.deepEqual(applyDefaults(data), copy);
});

test('反复保存不会重复生成同一次手表提醒，超过阈值沿用原记录', () => {
  const data = initialState();
  evaluateCareAlerts(data);
  assert.deepEqual(
    data.careAlerts.map((item) => item.status),
    ['family', 'call'],
  );
  const alert = data.careAlerts[0];
  const device = data.devices.find((row) => row.id === alert.deviceId);
  device.wear.missingMinutes = data.careRules.callMinutes;
  evaluateCareAlerts(data);
  evaluateCareAlerts(data);
  assert.equal(data.careAlerts.length, 2);
  assert.equal(alert.status, 'call');
  assert.equal(alert.elapsed, data.careRules.callMinutes);
});
