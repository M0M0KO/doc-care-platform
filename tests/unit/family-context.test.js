import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { buildFamilyContext } from '../../src/features/assistant/family-context.js';

const at = '2026-12-26T16:00';
const today = at.slice(0, 10);
const hidden = '张秘密 15700102222';
function fixture(index = 0) {
  const data = initialState();
  const patient = data.patients[index];
  const visit = data.imaging.visits.find((v) => v.patientId === patient.id);
  const own = { patientId: patient.id, visitId: visit.id };
  Object.assign(data.portal, own);
  return { data, c: { patient, visit }, own };
}

test('只分享同一访视经核对的量表分项、手环摘要和结构化家庭记录，不带出原文、编号和其他患者', () => {
  const { data, c, own } = fixture();
  c.patient.name = hidden;
  const scale = {
    ...own,
    reviewed: true,
    date: c.visit.date,
    type: 'CRS-R',
    scores: { auditory: 2, visual: 2, motor: 3, oromotor: 1, communication: 0, arousal: 2 },
    examiner: hidden,
  };
  const s = {
    ...own,
    reviewed: true,
    date: c.visit.date,
    type: 'SECONDs',
    score: 4,
    seconds: { items: [{}, {}, {}, { flag: 1, text: hidden }] },
  };
  data.assessments.push(
    scale,
    s,
    { ...s, score: 7, reviewed: false },
    { ...s, score: 7, patientId: 'DOC-0002' },
    { ...s, score: 7, visitId: 'another' },
    { ...s, score: 7, date: '2026-11-01' },
    { ...s, score: 7, time: hidden },
  );
  c.report = {
    ...own,
    referenceDate: c.visit.date,
    sources: [{ group: 'eeg', text: hidden }],
    sections: [{ text: hidden }],
  };
  data.dailyCareRecords.push(
    { ...own, date: today, temperature: 36.5, selections: ['手有动作', hidden], detail: hidden },
    { ...own, date: today, temperature: 39.5, visitId: 'another' },
    { ...own, date: today, temperature: 39.5, patientId: 'DOC-0002' },
    { ...own, date: today, time: '16:01', temperature: 39.5 },
  );
  data.personalCarePlans.push(
    { ...own, date: today, time: '08:00', title: '翻身', operator: hidden, completed: true },
    { ...own, date: today, time: '12:00', title: hidden },
  );
  const result = buildFamilyContext(data, c, at);
  assert.match(result.report.join(), /CRS-R 已核对 1 次.*10 分.*运动3/);
  assert.match(result.report.join(), /SECONDs 已核对 1 次.*4 分.*视觉追踪达标/);
  assert.match(result.watch.join(), /贴肤温度 33.1 °C.*平均心率/);
  assert.match(result.care.join(), /完成 2\/3.*08:00 · 翻身已完成.*手有动作.*体温计读数 36.5/);
  assert.doesNotMatch(JSON.stringify(result), /DOC-|VIS-|S-001|张秘密|15700102222|39.5|7 分/);
});

test('演示原始观察和通过质控的书面检查可分享固定摘要，原文变化后不沿用示例', () => {
  const { data, c, own } = fixture();
  data.sampleTasksAdded = true;
  const note = {
    ...own,
    id: 'DAILY-0001',
    date: c.visit.date,
    source: '家属日常观察',
    temperature: 36.6,
    detail: '上午呼唤时睁眼两次，下午换衣时右手动了一下。',
  };
  const draft = {
    ...own,
    source: '院内书面报告',
    clinical: '脑外伤后第六周，正在住院康复。白天有自发睁眼，持续时间不一。',
    eeg: '脑电图以慢波为主。声音刺激后，部分时段可见短暂的背景节律变化。',
  };
  data.dailyCareRecords.push(note);
  data.informationDrafts.push(draft);
  c.report = { ...own, referenceDate: c.visit.date, sources: [{ group: 'eeg', text: draft.eeg }] };
  const result = buildFamilyContext(data, c, at);
  assert.match(result.report.join(), /2026-11-07.*脑电图以慢波为主/);
  assert.match(result.care.join(), /睁眼两次.*右手动了一下.*36.6/);
  draft.eeg += hidden;
  assert.doesNotMatch(buildFamilyContext(data, c, at).report.join(), /慢波|张秘密/);
  note.detail += hidden;
  assert.doesNotMatch(buildFamilyContext(data, c, at).care.join(), /右手|张秘密/);
});

test('缺测不沿用旧温度，归属不清或无手环不提供数据，切换患者不沿用旧快照', () => {
  const { data, c } = fixture(10);
  data.devices[10].wear.skinTemperature = 35.6;
  const missing = buildFamilyContext(data, c, at);
  assert.deepEqual(missing.report, []);
  assert.match(missing.watch.join(), /缺测 45 分钟/);
  assert.doesNotMatch(missing.watch.join(), /35.6 °C/);
  data.devices.push({ ...data.devices[10] });
  assert.deepEqual(buildFamilyContext(data, c, at).watch, []);
  data.portal.patientId = 'DOC-0002';
  assert.deepEqual(buildFamilyContext(data, c, at), { report: [], watch: [], care: [] });
  const unassigned = fixture(12);
  assert.deepEqual(buildFamilyContext(unassigned.data, unassigned.c, at).watch, []);
});

test('大批记录只取近期内容并控制每项长度', () => {
  const { data, c, own } = fixture();
  for (let i = 0; i < 60; i++) {
    const time = '03:' + String(i).padStart(2, '0');
    data.dailyCareRecords.push({ ...own, date: today, time, temperature: 37 });
    data.personalCarePlans.push({ ...own, date: today, time, title: '量体温' });
    data.assessments.push({
      ...own,
      date: c.visit.date,
      time,
      type: 'SECONDs',
      reviewed: true,
      score: 3,
    });
  }
  const result = buildFamilyContext(data, c, at);
  for (const lines of Object.values(result))
    assert.ok(lines.length <= 10 && lines.every((line) => line.length <= 160));
  assert.match(result.care.join(), /03:59/);
  assert.match(result.report.join(), /03:59/);
  assert.doesNotMatch(result.care.join(), /03:10/);
});
