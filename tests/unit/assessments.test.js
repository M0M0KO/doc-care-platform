import assert from 'node:assert/strict';
import test from 'node:test';
import { registerCharts } from '../../src/features/assessments/charts.js';
import { assessmentTotal, CRS_R_FIELDS } from '../../src/features/assessments/scoring.js';
import { canonicalReportInput, inReportWindow } from '../../src/features/reports/inputs.js';

test('CRS-R 只有六个分项均有效时才汇总，保留零分', () => {
  const total = (scores) => assessmentTotal({ type: 'CRS-R', scores });
  const zeros = Object.fromEntries(CRS_R_FIELDS.map(([key]) => [key, 0]));
  const full = Object.fromEntries(CRS_R_FIELDS.map(([key, , max]) => [key, max]));
  assert.equal(total(zeros), 0);
  assert.equal(total(full), 23);
  assert.equal(total(undefined), null);
  for (const [key, , max] of CRS_R_FIELDS) {
    for (const invalid of [undefined, null, '', '1', 1.5, -1, max + 1]) {
      assert.equal(total({ ...zeros, [key]: invalid }), null);
    }
  }
});

test('SECONDs 接受 0 到 8 的整数，缺失值不显示为 0', () => {
  const total = (score) => assessmentTotal({ type: 'SECONDs', score });
  for (let i = 0; i <= 8; i++) assert.equal(total(i), i);
  for (const invalid of [null, undefined, '4', -1, 3.5, 9]) assert.equal(total(invalid), null);
});

test('报告只纳入同一访视的近七天量表，普通资料限当天', () => {
  const visit = { id: 'V1', date: '2026-11-08' };
  const inWindow = (date, type, visitId) => inReportWindow({ date, type, visitId }, visit);
  for (const type of ['CRS-R', 'SECONDs']) {
    assert.ok(inWindow('2026-11-08', type, undefined));
    assert.ok(inWindow('2026-11-02', type, 'V1'));
    assert.ok(!inWindow('2026-11-01', type, 'V1'));
    assert.ok(!inWindow('2026-11-09', type, 'V1'));
    assert.ok(!inWindow('2026-11-08', type, 'V2'));
    assert.ok(!inWindow('2026-11-07', type, undefined));
  }
  assert.ok(!inWindow('2026-11-07', 'EEG', 'V1'));
  assert.ok(inWindow('2026-11-08', 'EEG', 'V1'));
  assert.ok(!inReportWindow({ date: visit.date }, null));
});

test('报告输入不受字段次序影响，历史记录顺序仍影响版本', () => {
  const signature = (value) => JSON.stringify(canonicalReportInput(value));
  const first = { id: 'V1', rows: [{ b: 2, a: 1 }, { c: 3 }] };
  assert.equal(signature(first), signature({ rows: [{ a: 1, b: 2 }, { c: 3 }], id: 'V1' }));
  assert.notEqual(signature(first), signature({ ...first, rows: [...first.rows].reverse() }));
  assert.deepEqual(Object.keys(first.rows[0]), ['b', 'a']);
});

test('趋势图按日期排列，缺项时断开折线且保留其他分项零分', () => {
  const ui = { t: (cn) => cn, h: String, more: () => '' };
  registerCharts(ui);
  const scores = { auditory: 1, visual: 2, motor: 3, oromotor: 0, communication: 0, arousal: 1 };
  const rows = [3, 1, 2].map((day) => ({
    type: 'CRS-R',
    reviewed: true,
    date: '2026-11-0' + day,
    scores: day === 2 ? { ...scores, visual: null } : scores,
  }));
  const html = ui.crsTrend(rows);
  const total = html.split('</article>')[0];
  assert.match(total, /2026-11-01 7 .*2026-11-02 缺项.*2026-11-03 7/);
  assert.match(total, /<path d="M[^"L]+M[^"L]+" fill="none"/);
  assert.equal(html.match(/class="crs-gap"/g).length, 2);
  assert.match(html, /交流 · 2026-11-01 0/);
});
