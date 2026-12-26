import assert from 'node:assert/strict';
import test from 'node:test';
import { initialState } from '../../src/data/defaults.js';
import { saveCollection } from '../../src/features/collection/model.js';
import { cohort, gaps, researchRows, summarize } from '../../src/features/research/model.js';
import { createRelease } from '../../src/features/research/release.js';

const date = '2026-12-01T12:30';
const patient = 'DOC-0001';
const visit = 'VIS-DOC-0001-01';
const seed = () => ({ ...initialState(), sampleTasksAdded: true });
function set(d, key, changes) {
  assert.ok(saveCollection(d, patient, visit, key, changes, 'staff', date).ok);
}
const checked = { plan: 'required', qc: 'pass', raw: true, date: '2026-11-07' };

test('仅纳入内置仿真档案，排除归档、未识别、歧义及自建账号，跨访视患者不重复计数', () => {
  const d = seed();
  assert.equal(researchRows(initialState()).length, 0);
  const old = structuredClone(d);
  assert.equal(researchRows(d).length, 24);
  assert.deepEqual(d, old);
  d.patients[1].archivedAt = date;
  d.patients[2].records = [];
  d.patients.push({ ...d.patients[0], id: 'DOC-7777' }, { ...d.patients[3] });
  d.imaging.visits.push(
    { ...d.imaging.visits[0], id: 'private', patientId: 'DOC-7777' },
    { ...d.imaging.visits[0], id: 'visit2', date: '2026-12-01' },
  );
  const current = researchRows(d, { [patient]: 'C' });
  const totals = summarize(current);
  assert.equal(totals.patients, 21);
  assert.equal(totals.visits, 22);
  const assigned = cohort(current, { center: 'C' });
  assert.equal(assigned.length, 2);
  assert.equal(summarize(assigned).patients, 1);
  assert.equal(summarize(assigned).completion, null);
  assert.equal(totals.done, 5);
  assert.equal(totals.completion, 100);
});

test('到期率与资料核对独立。未到期、选采及跳过不入分母，预约时间、文件名、书面报告日期不能冒充实际采集', () => {
  const d = seed();
  set(d, 'eeg', checked);
  set(d, 't1', { ...checked, plan: 'optional' });
  set(d, 't2', { plan: 'skip', reason: 'private' });
  set(d, 'pet', { plan: 'required', plannedAt: '2026-12-01T12:31' });
  set(d, 'asl', { plan: 'required', qc: 'fail', reason: 'private' });
  set(d, 'rest', { plan: 'required' });
  d.fileSubmissions.push({
    id: 'file',
    patientId: patient,
    visitId: visit,
    kind: 'rest',
    name: 'private.nii',
    date: '2026-11-07',
  });
  d.imaging.assets.push({
    patientId: patient,
    visitId: visit,
    kind: 'diffusion',
    id: 'a',
    level: '已有专业报告',
    date: '2026-11-06',
    permission: 'approved',
    identityChecked: true,
    reference: 'private',
    summary: 'private',
  });
  set(d, 'diffusion', { plan: 'required', qc: 'pass' });
  const rows = researchRows(d, {}, date).filter((r) => r.patientId === patient);
  const x = summarize(rows);
  assert.deepEqual(
    [x.required, x.due, x.done, x.completion, x.raw, x.ready, x.failed, x.missing, x.undated],
    [5, 4, 1, 25, 2, 3, 1, 2, 1],
  );
  assert.equal(rows[0].items.rest.code, 'file_only');
  assert.equal(rows[0].items.diffusion.date, '');
  assert.equal(cohort(rows, { keys: ['eeg', 't1'] }).length, 1);
  assert.equal(cohort(rows, { keys: ['eeg', 'pet'] }).length, 0);
  assert.equal(cohort(rows, { keys: ['asl'], criterion: 'failed' }).length, 1);
  assert.equal(cohort(rows, { keys: ['eeg'], span: 'same_day' }).length, 1);
  assert.equal(cohort(rows, { keys: ['constructor'] }).length, 0);
});

test('同一访视采集间隔只比较已核对并有采集日期的项目，未核不算零天', () => {
  const d = seed();
  set(d, 'eeg', checked);
  set(d, 'pet', { ...checked, date: '2026-11-05' });
  set(d, 't2', { ...checked, qc: 'pending' });
  set(d, 't1', checked);
  const rows = researchRows(d, {}, date);
  const x = gaps(rows, 'pet', 'eeg');
  assert.equal(x.median, 2);
  assert.equal(x.counts.unknown, 23);
  assert.equal(gaps(rows, 'eeg', 't2').median, null);
  assert.equal(gaps(rows, 'eeg', 't1').median, 0);
  assert.equal(gaps(rows, 'eeg', 'eeg').known, 0);
});

test('每次导出都要演示管理员明确授权并落日志。范围或角色改变、重复领取、存储失败都拦截', () => {
  const d = seed();
  set(d, 'eeg', { ...checked, note: '=private' });
  d.patients[0].name = 'private';
  const request = { role: 'staff', demo: true, data: d, assignments: {}, filter: { keys: ['eeg'] } };
  const audit = [];
  const gate = createRelease(
    () => request,
    (...args) => audit.push(args),
  );
  for (const role of ['staff', 'volunteer', 'family', '']) {
    request.role = role;
    assert.equal(gate.authorize(true), false);
  }
  request.role = 'admin';
  request.demo = false;
  assert.equal(gate.authorize(true), false);
  request.demo = true;
  assert.equal(gate.authorize(false), false);
  assert.equal(gate.take(), null);
  assert.ok(gate.authorize(true));
  const result = gate.take();
  assert.deepEqual(audit, [
    ['authorize', 1],
    ['export', 1, 1],
  ]);
  assert.equal(result.version, 1);
  assert.equal(result.csv.trim().split('\n').length, 2);
  assert.doesNotMatch(result.csv, /DOC-|VIS-|private|2026|=|姓名|编号/);
  assert.equal(gate.take(), null);
  assert.ok(gate.authorize(true));
  request.assignments[patient] = 'C';
  assert.equal(gate.take(), null);
  assert.ok(gate.authorize(true));
  request.role = 'family';
  assert.equal(gate.take(), null);
  request.role = 'admin';
  const blocked = createRelease(
    () => request,
    () => false,
  );
  assert.equal(blocked.authorize(true), false);
  assert.equal(blocked.take(), null);
  assert.ok(gate.authorize(true));
  gate.revoke();
  assert.equal(gate.take(), null);
});
