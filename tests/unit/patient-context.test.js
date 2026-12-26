import test from 'node:test';
import assert from 'node:assert/strict';
import { agentDefinitions, agentTask, defaultAgents } from '../../scripts/care-agents.mjs';
import { initialState } from '../../src/data/defaults.js';
import { familySamples } from '../../src/demo/family-records.js';
import { patientContext } from '../../src/features/agents/patient-context.js';
import { containsPrivateData } from '../../src/features/assistant/care-boundary.js';

const allScopes = [
  'clinical',
  'scales',
  'wearable',
  'eeg',
  'structural',
  'functional',
  'diffusion',
  'pet',
  'care',
  'followup',
  'reports',
];
const patientId = 'DOC-0001';
const visitId = 'VIS-DOC-0001-01';
const own = { patientId, visitId, date: '2026-11-08' };
const context = (data, scopes = allScopes, lang = 'zh') =>
  patientContext(data, patientId, visitId, scopes, lang);
const scores = { auditory: 2, visual: 2, motor: 3, oromotor: 1, communication: 0, arousal: 2 };
function sample() {
  const d = initialState();
  d.sampleTasksAdded = true;
  d.dailyCareRecords.push({
    ...own,
    id: 'DAILY-0001',
    source: '家属日常观察',
    detail: familySamples.observation[0],
    temperature: 36.6,
  });
  d.informationDrafts.push({
    ...own,
    source: '院内书面报告',
    clinical: familySamples.clinical[0],
    eeg: familySamples.eeg[0],
    pet: familySamples.pet[0],
    mri: familySamples.mriFull[0],
  });
  d.assessments.push(
    { ...own, type: 'CRS-R', scores, reviewed: true, time: '10:15' },
    {
      ...own,
      type: 'SECONDs',
      score: 4,
      reviewed: true,
      seconds: { items: [{}, {}, {}, { flag: 1, count: '3/4' }] },
    },
  );
  d.serviceRequests.push({ ...own, quickTopic: '请帮我看报告', details: 'private', status: '待处理' });
  return d;
}

test('demo summaries follow scope, identity and visit boundaries in both languages', (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-01T08:00Z'));
  const d = sample();
  const clone = structuredClone(d);
  const zh = context(d);
  assert.deepEqual(d, clone);
  assert.deepEqual(Object.keys(zh).sort(), [
    'care',
    'clinical',
    'eeg',
    'followup',
    'functional',
    'pet',
    'scales',
    'wearable',
  ]);
  assert.match(zh.clinical.join(' '), /交通事故/);
  assert.match(zh.eeg[0], /2026-11-07.*慢波/);
  assert.match(zh.functional[0], /任务态 fMRI/);
  assert.doesNotMatch(zh.functional[0], /结构 MRI|静息态/);
  assert.match(zh.care[0], /体温计读数 36\.6/);
  assert.match(zh.wearable.join(' '), /心率.*bpm.*贴肤温度/);
  assert.match(zh.wearable.join(' '), /充电/);
  assert.match(zh.followup[0], /请帮我看报告/);
  assert.deepEqual(context(d, ['pet', 'unrecognized', '__proto__']), { pet: zh.pet });
  assert.deepEqual(context(d, []), {});
  assert.deepEqual(patientContext(d, patientId, 'VIS-DOC-0002-01', allScopes), {});
  const en = context(d, allScopes, 'en');
  assert.match(en.eeg[0], /slow activity/);
  assert.match(en.scales.join(' '), /Pursuit Met 3\/4/);
  for (const result of [zh, en]) {
    assert.equal(containsPrivateData(JSON.stringify(result)), false);
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
  d.imaging.visits.push({ ...d.imaging.visits[0] });
  assert.deepEqual(context(d), {});
});

test('all staff tasks have an accepted demo context in Chinese and English', (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-01T08:00Z'));
  const d = sample(),
    agents = defaultAgents();
  for (const language of ['zh', 'en']) {
    for (const [id, def] of Object.entries(agentDefinitions)) {
      if (def.role !== 'staff') continue;
      const isScan = ['structural', 'diffusion'].includes(id);
      const context = patientContext(
        d,
        isScan ? 'DOC-0010' : patientId,
        isScan ? 'VIS-DOC-0010-01' : visitId,
        def.scopes,
        language,
      );
      assert.ok(agentTask({ id, question: 'demo', language, context }, agents), id);
    }
  }
});

test('unverified and changed source text cannot borrow a sample report or send free text', () => {
  const d = sample();
  const patient = d.patients[0];
  patient.collection = {
    [visitId]: {
      rows: { eeg: { qc: 'fail' }, mri: { qc: 'pass' } },
      clinical: { medication: 'private' },
    },
  };
  patient.setting = 'private';
  d.informationDrafts[0].pet += ' private';
  d.assessments[1].seconds.items[0] = { flag: 1, count: 'private', text: ['private'] };
  d.dailyCareRecords.push({ ...own, selections: ['手有动作', 'private'], detail: 'private' });
  d.assessments[0].notes = 'private';
  d.fileSubmissions.push({ ...own, kind: 'eeg', name: 'private.nii' });
  const a = context(d);
  assert.equal(a.eeg, undefined);
  assert.equal(a.pet, undefined);
  assert.match(a.structural[0], /额叶/);
  assert.doesNotMatch(a.structural[0], /fMRI/);
  assert.doesNotMatch(JSON.stringify(a), /private/);
  d.informationDrafts[0].mri += ' private';
  assert.deepEqual(context(d, ['structural', 'functional']), {});
  d.informationDrafts[0].source = '家属提供';
  assert.deepEqual(context(d, ['clinical']), {});
});

test('a checked preset is clearly identified, isolated by sequence and invalidated on edits', () => {
  const d = sample();
  const id = 'DOC-0010',
    visit = 'VIS-DOC-0010-01';
  const read = () => patientContext(d, id, visit, ['structural', 'diffusion', 'functional']);
  const a = read();
  assert.equal(a.structural.length, 2);
  assert.match(a.diffusion[0], /预置结果.*未分析原始影像.*62 个/);
  assert.match(a.functional[0], /静息态.*282/);
  assert.doesNotMatch(a.diffusion[0], /T1|T2|fMRI/);
  d.fileSubmissions.push({
    patientId: id,
    visitId: visit,
    kind: 'diffusion',
    date: '2026-11-17',
    name: 'private.nii',
  });
  assert.equal(read().diffusion, undefined);
  d.patients[9].collection = { [visit]: { rows: { t1: { note: 'changed' }, rest: { qc: 'fail' } } } };
  assert.equal(read().structural.length, 1);
  assert.equal(read().functional, undefined);
});

test('scales preserve checked longitudinal subscores and exclude future, invalid and unrelated records', () => {
  const d = sample();
  const crs = d.assessments[0];
  d.assessments.push(
    { ...crs, date: '2026-11-04', scores: { ...scores, visual: 1 } },
    { ...crs, date: '2026-11-04', reviewed: false },
    { ...crs, date: '2026-11-05', patientId: 'DOC-0002' },
    { ...crs, date: '2026-11-09' },
    { ...crs, date: '2026-11-06', scores: { ...scores, arousal: 10 } },
    { ...crs, date: '2026-11-06', visitId: 'unknown' },
  );
  const a = context(d, ['scales']).scales;
  assert.equal(a.length, 3);
  assert.match(a[0], /11-04.*CRS-R 9\/23.*视觉 1\/5/);
  assert.match(a[1], /SECONDs 4\/8.*视觉追踪 达到 3\/4/);
  assert.match(a[2], /10:15.*CRS-R 10\/23.*视觉 2\/5/);
  d.patients[0].collection = { [visitId]: { rows: { 'CRS-R': { qc: 'fail' } } } };
  assert.deepEqual(context(d, ['scales']).scales, [a[1]]);
});

test('only reviewed calls, selected care records and signed report counts are projected', () => {
  const d = sample();
  const p = d.patients[0];
  const call = { ...own, result: 'contacted', volunteerRef: 'private', notes: 'private' };
  p.records.push(
    call,
    { ...call, review: { status: 'approved' } },
    { ...call, review: { status: 'approved' }, patientId: 'DOC-0002' },
  );
  d.dailyCareRecords.push(
    { ...own, temperature: 40, date: '2026-11-09' },
    { ...own, temperature: 41, patientId: 'DOC-0002' },
  );
  d.serviceRequests.push({ ...own, createdAt: '2026-11-09T08:45', status: '已完成' });
  const report = {
    ...own,
    version: 1,
    by: 'private',
    at: '2026-11-08T14:20',
    physician: 'private',
    brief: 'private',
    professional: 'private',
    reports: { zh: [{ status: 'ready', text: 'private' }, { status: 'pending' }] },
  };
  p.reportReleases = [
    report,
    { ...report, version: 2, patientId: 'DOC-0002' },
    { ...report, version: 3, visitId: 'unknown' },
    { ...report, version: 4, brief: '' },
  ];
  const a = context(d, ['care', 'followup', 'reports']);
  assert.equal(a.care.length, 1);
  assert.equal(a.followup.length, 2);
  assert.equal(a.reports.length, 1);
  assert.match(a.reports[0], /已签发版本 1.*已核对项目 1/);
  assert.doesNotMatch(JSON.stringify(a), /private/);
});

test('exclude archived, duplicated or non-seed patients', () => {
  for (const modify of [
    (d) => {
      d.patients[0].archivedAt = '2026-11-15';
    },
    (d) => {
      d.patients.push({ ...d.patients[0] });
    },
    (d) => {
      d.patients[0].records = [];
    },
    (d) => {
      d.patients[0].enrolled = '2026-11-09';
    },
  ]) {
    const d = sample();
    modify(d);
    assert.deepEqual(context(d), {});
  }
});

test('bounded context keeps both assessment instruments and recent observations', () => {
  const d = sample();
  for (let i = 0; i < 24; i++) {
    const time = String(i).padStart(2, '0') + ':35';
    d.assessments.push({ ...d.assessments[0], time });
    d.dailyCareRecords.push({ ...d.dailyCareRecords[0], time });
  }
  const a = context(d);
  assert.equal(a.scales.length, 10);
  assert.ok(a.scales.some((r) => r.includes('SECONDs')));
  assert.match(a.care.at(-1), /23:35/);
  assert.ok(new TextEncoder().encode(JSON.stringify(a)).length <= 18000);
  for (const lines of Object.values(a)) {
    assert.ok(lines.length <= 10);
    assert.ok(lines.every((line) => [...line].length <= 350 && !containsPrivateData(line)));
  }
});
