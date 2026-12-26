import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { compose, signReport, signedReports } from '../../src/features/agents/releases.js';

test('专业版与家属简报在人工确认后才分别存入对应访视，不能沿用旧草稿覆盖签发版', () => {
  const data = initialState();
  const patient = data.patients[0];
  const visit = data.imaging.visits.find((v) => v.patientId === patient.id);
  const staff = { ref: 'staff' };
  const draft = {
    token: compose(data, patient.id, visit.id).token,
    physician: '林医生',
    brief: '下次复诊请带上随访记录。',
    professional: '  已核对两次检查的采集日期。  ',
    confirmed: true,
  };
  const sign = (extra) => signReport(data, patient.id, visit.id, staff, { ...draft, ...extra });
  assert.equal(sign({ confirmed: false }), 'review');
  assert.equal(sign({ brief: '' }), 'review');
  assert.equal(sign({ professional: {} }), 'review');
  assert.equal(sign({ professional: '字'.repeat(12001) }), 'review');
  assert.equal(signedReports(patient, visit.id).length, 0);
  assert.equal(sign({}), '');
  assert.equal(sign({ brief: '重复提交' }), 'outdated');
  const entries = signedReports(patient, visit.id);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].brief, draft.brief);
  assert.equal(entries[0].professional, draft.professional.trim());
  assert.equal(signedReports(patient, 'another-visit').length, 0);
});
