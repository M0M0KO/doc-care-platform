import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { saveMilestone, recoverySummary } from '../../src/features/recovery/model.js';
const actor = { ref: 'staff', name: '林晓' };
const info = {
  phase: 'month1',
  assistance: 'some',
  date: '2026-12-15',
  source: 'team',
  note: 'team only',
  brief: 'public note',
  outcomeId: 'check',
  confirmed: true,
  count: 0,
};
const now = '2026-12-26T10:00';
test('分期结局仅允许关联已核实的同人历史记录，不改变生存状态，拒绝过期表单和重复', () => {
  const d = initialState(),
    p = d.patients[0],
    v = p.vitalStatus;
  const save = (patch = {}) => saveMilestone(d, p.id, actor, { ...info, ...patch }, now);
  assert.equal(saveMilestone(d, p.id, null, info, now), 'access');
  assert.equal(save({ date: '2026-02-31' }), 'invalid');
  assert.equal(save({ date: '2026-12-30' }), 'invalid');
  assert.equal(save({ confirmed: false }), 'invalid');
  const r = { id: 'check', patientId: 'DOC-0002', verified: true, date: '2026-12-16' };
  d.outcomeRecords.push(r);
  assert.equal(save(), 'link');
  r.patientId = p.id;
  assert.equal(save(), 'link');
  r.date = info.date;
  r.verified = false;
  assert.equal(save(), 'link');
  r.verified = true;
  assert.equal(save(), '');
  assert.equal(p.vitalStatus, v);
  assert.equal(save(), 'stale');
  assert.equal(save({ count: 1 }), 'duplicate');
  assert.equal(save({ count: 1, date: '2026-12-01', outcomeId: '', brief: '' }), '');
  const panel = recoverySummary(d, p.id, true);
  assert.deepEqual(panel.milestones, [{ date: info.date, phase: info.phase, brief: 'public note' }]);
  assert.deepEqual(panel.outcomes, []);
  assert.equal(recoverySummary(d, p.id).milestones.length, 2);
  assert.equal(recoverySummary(d, 'DOC-0002').milestones.length, 0);
  p.archivedAt = now;
  assert.equal(save({ count: 2 }), 'access');
});
test('长期趋势只使用本患者已核对的量表', () => {
  const d = initialState(),
    p = d.patients[0];
  const row = {
    patientId: p.id,
    type: 'SECONDs',
    date: '2026-12-02',
    score: 4,
    reviewed: true,
    id: '1',
  };
  d.assessments = [row, { ...row, patientId: 'DOC-0002' }, { ...row, reviewed: false }];
  assert.deepEqual(recoverySummary(d, p.id, true).scales, [row]);
});
