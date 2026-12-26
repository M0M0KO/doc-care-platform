import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { trajectory, recentStart } from '../../src/features/recovery/trajectory.js';

const at = '2026-12-26T11:00',
  id = 'DOC-0001',
  visitId = 'VIS-DOC-0001-01';
const range = { from: '2026-11-05', through: '2026-11-08', at };
const day = (report, date) => report.rows.find((x) => x.date === date);

test('在实际采集日对照影像和量表，不以访视日代替采集时间，未核对量表、其他患者和无效访视排除', () => {
  const data = initialState(),
    p = data.patients[0];
  p.collection = {
    [visitId]: {
      rows: {
        eeg: { start: '2026-11-07T09:00', end: '2026-11-07T09:45', raw: true, qc: 'pass' },
        pet: { date: '2026-11-05', report: true, qc: 'pending' },
        diffusion: { derived: true, qc: 'pass' },
      },
    },
  };
  const scale = {
    patientId: id,
    visitId,
    id: 'crs',
    type: 'CRS-R',
    reviewed: true,
    date: '2026-11-07',
    time: '13:00',
    scores: { auditory: 3, visual: 2, motor: 1, communication: 0, oromotor: 2, arousal: 2 },
  };
  data.assessments.push(
    scale,
    { ...scale, reviewed: false, id: 'unchecked' },
    { ...scale, patientId: 'DOC-0002', id: 'other' },
    { ...scale, visitId: 'VIS-DOC-0002-01', id: 'wrong-visit' },
    {
      patientId: id,
      visitId,
      type: 'SECONDs',
      score: 4,
      reviewed: true,
      date: '2026-11-07',
      time: '11:00',
      seconds: { items: [{ flag: 4 }, { flag: 3 }, { flag: 0 }] },
    },
  );
  const before = structuredClone(data);
  const report = trajectory(data, id, range);
  assert.equal(report.rows.length, 4);
  assert.equal(report.undated.length, 1);
  assert.match(report.undated[0].title, /DWI/);
  const row = day(report, '2026-11-07');
  assert.equal(row.scans.length, 1);
  assert.match(row.scans[0].detail, /09:00.*09:45.*访视 2026-11-08/);
  assert.deepEqual(day(report, '2026-11-08').scans, []);
  assert.deepEqual(
    row.scales.map((x) => x.title),
    ['11:00 · SECONDs 4/8', '13:00 · CRS-R 10/23'],
  );
  assert.match(row.scales[0].detail, /跳过.*未记/);
  assert.match(row.scales[1].detail, /听觉 3.*觉醒 2/);
  assert.equal(day(report, '2026-11-05').scans[0].title, 'PET');
  assert.equal(day(trajectory(data, id, { ...range, family: true }), '2026-11-05').scans.length, 0);
  assert.deepEqual(data, before);
});

test('按角色投影后再分页。家属只见清单、复核回复、签发简报和单独分享的阶段小结', () => {
  const data = initialState(),
    p = data.patients[0];
  const date = '2026-11-06';
  data.dailyCareRecords.push({
    id: 'obs',
    date,
    patientId: id,
    observation: 'private-note',
    requestReview: true,
    behaviorReview: {
      status: 'reviewed',
      reply: '已核实观察',
      note: 'private-review',
      at: date + 'T17:00',
    },
  });
  data.personalCarePlans.push({
    patientId: id,
    date,
    title: '记录活动',
    completed: true,
    source: 'private-source',
  });
  p.reportReleases = [
    {
      patientId: id,
      visitId,
      physician: 'private-md',
      date: '2026-11-08',
      version: 1,
      at: '2026-11-08T10:00',
      brief: '已签发的说明',
      reports: { zh: 'private-scan' },
    },
  ];
  p.milestones = [
    { phase: 'month1', date, note: 'private-summary', brief: '小结已分享' },
    { phase: 'month3', date: '2026-11-05', note: 'private-extra' },
    { patientId: 'DOC-0002', phase: 'month3', date, brief: 'private-wrong' },
  ];
  p.records.push(
    { date: '2026-11-07', result: 'contacted', staffRef: 'staff', notes: 'private-call' },
    {
      date,
      result: 'contacted',
      volunteerRef: 'vol',
      review: { status: 'pending' },
      notes: 'not-yet-reviewed',
    },
  );
  const staff = JSON.stringify(trajectory(data, id, range));
  assert.match(staff, /private-call/);
  assert.match(staff, /private-summary/);
  assert.doesNotMatch(staff, /not-yet-reviewed/);
  const report = trajectory(data, id, { family: true, at, through: '2026-11-08' });
  assert.deepEqual(
    report.rows.map((r) => r.date),
    ['2026-11-08', date],
  );
  const rendered = JSON.stringify(report);
  assert.match(rendered, /已核实观察/);
  assert.match(rendered, /已签发的说明/);
  assert.match(rendered, /清单已完成 2\/2/);
  assert.match(rendered, /小结已分享/);
  assert.doesNotMatch(rendered, /private-|not-yet-reviewed/);
});

test('手环覆盖按历史绑定分钟计算，缺测与零值区分。无手环和检查仍能核对照护记录', () => {
  const data = initialState(),
    p = data.patients[0];
  const noDevice = data.patients.at(-1);
  const date = '2026-12-26';
  assert.equal(recentStart('2024-03-01', 2), '2024-02-29');
  assert.equal(trajectory(data, id, { at, from: '2026-12-27' }), null);
  assert.equal(trajectory(data, id, { at, from: date, through: '2026-12-25' }), null);
  const current = trajectory(data, id, { at, from: date });
  assert.equal(current.rows[0].band.planned, 660);
  const stale = trajectory(data, id, { at, from: '2026-10-31', through: '2026-10-31' });
  assert.equal(stale.rows[0].band, null);
  p.wearable = {
    assignments: [{ id: 'only', deviceId: p.device, start: '2026-12-26T10:00', end: '' }],
    gaps: [{ binding: 'only', start: '2026-12-26T10:00', end: at, kind: 'missing', id: 'outage' }],
    receipts: [],
    history: [],
  };
  const band = trajectory(data, id, { at, from: date }).rows[0].band;
  assert.equal(band.planned, 60);
  assert.equal(band.coverage, 0);
  data.personalCarePlans.push({ patientId: noDevice.id, date, title: '写下今天的观察' });
  const first = trajectory(data, noDevice.id, { at, from: recentStart(date, 7) });
  assert.equal(first.count, 7);
  assert.equal(first.pages, 2);
  assert.equal(first.rows[0].band, null);
  assert.match(first.rows[0].care[0].detail, /今天的观察/);
  assert.equal(
    trajectory(data, noDevice.id, { at, from: recentStart(date, 7), page: 1 }).rows[0].date,
    '2026-12-20',
  );
});
