import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessmentHistory,
  assessmentVisit,
  assessmentWhen,
  compareAssessments,
} from '../../src/features/assessments/visits.js';
import { inReportWindow } from '../../src/features/reports/inputs.js';

const a = { id: 'a', patientId: 'p', date: '2026-11-08' };
const b = { ...a, id: 'b' };
const c = { ...a, id: 'c', patientId: 'q' };
const visits = [a, b, c];

test('只按患者和访视纳入评估，同日多访视不猜测旧记录归属', () => {
  const old = { patientId: 'p', type: 'CRS-R', date: a.date };
  assert.equal(assessmentVisit(old, [a, c]), a);
  assert.equal(assessmentVisit(old, visits), undefined);
  assert.equal(inReportWindow(old, a, visits), false);
  assert.equal(inReportWindow(old, a, [a, c]), true);
  const row = { ...old, visitId: a.id, date: '2026-11-02', time: '00:00' };
  assert.equal(assessmentVisit(row, visits), a);
  assert.equal(inReportWindow(row, a, visits), true);
  assert.equal(inReportWindow(row, b, visits), false);
  assert.equal(inReportWindow({ ...row, patientId: 'q' }, a, visits), false);
  assert.equal(assessmentVisit({ ...row, visitId: c.id }, visits), undefined);
  assert.equal(inReportWindow({ ...row, date: '2026-11-01', time: '23:59' }, a, visits), false);
});

test('日期精度保持原样，补录按评估时刻排列，相同时刻沿用录入顺序', () => {
  const dateOnly = { patientId: 'p', date: a.date, id: 'day' };
  const morning = { ...dateOnly, time: '08:25', id: 'morning' };
  const later = { ...dateOnly, time: '16:35', id: 'later' };
  const tied = { ...morning, id: 'tie' };
  const previous = { ...later, date: '2026-11-07', id: 'previous' };
  const rows = [later, morning, tied, previous, dateOnly];
  assert.deepEqual(rows.slice().sort(compareAssessments), [previous, dateOnly, morning, tied, later]);
  assert.equal(assessmentWhen(dateOnly), a.date);
  assert.equal(assessmentWhen(morning), '2026-11-08 08:25');
  const other = { ...dateOnly, patientId: 'q', id: 'other' };
  assert.deepEqual(assessmentHistory([other, ...rows], morning), [previous, dateOnly, morning]);
  assert.equal(rows[0], later);
});
