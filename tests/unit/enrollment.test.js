import test from 'node:test';
import assert from 'node:assert/strict';
import { patientRecord } from '../../src/features/shared/enrollment.js';
import { initialState, applyDefaults } from '../../src/data/defaults.js';

const fields = {
  patientName: '  演示患者  ',
  age: '42',
  sex: '女',
  source: '家属登记',
  setting: '其他 / 待核实',
};
const at = '2026-12-27T09:00';

test('建档沿用患者编号序列，仅初始化当日访视，不包含家属账号或样例记录', () => {
  const state = initialState();
  state.patients[0].archivedAt = at;
  const file = patientRecord(
    state.patients,
    new URLSearchParams({ ...fields, alias: '演示联系人' }),
    at,
  );
  assert.equal(file.id, 'DOC-0025');
  assert.equal(file.name, '演示患者');
  assert.equal(file.enrolled, '2026-12-27');
  assert.equal(file.records.length, 1);
  assert.equal(file.device, '');
  assert.equal(file.alias, undefined);
  assert.equal(state.patients.length, 24);
  state.patients.unshift(file);
  applyDefaults(state);
  assert.equal(state.imaging.visits.find((v) => v.patientId === file.id).date, file.enrolled);
  assert.equal(state.assessments.length, 0);
  assert.equal(state.dailyCareRecords.length, 0);
  const again = patientRecord(state.patients, new URLSearchParams(fields), at);
  assert.equal(again.id, 'DOC-0026');
});

test('新建档案校验年龄、性别、来源与照护地点，不将空值记成 0 岁', () => {
  for (const invalid of [
    { age: '' },
    { age: '121' },
    { age: '1.5' },
    { sex: '' },
    { source: '其他' },
    { setting: '' },
  ]) {
    assert.equal(patientRecord([], new URLSearchParams({ ...fields, ...invalid }), at), null);
  }
  assert.equal(patientRecord([], new URLSearchParams({ ...fields, age: '0' }), at).age, 0);
});
