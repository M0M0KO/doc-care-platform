import assert from 'node:assert/strict';
import test from 'node:test';
import { initialState } from '../../src/data/defaults.js';
import { individualReports } from '../../src/features/agents/individual.js';
import { collectionKeys, saveCollection } from '../../src/features/collection/model.js';

const patientId = 'DOC-0001';
const visitId = 'VIS-DOC-0001-01';
const first = { patientId, visitId, date: '2026-11-08' };
const reports = (d, lang) => individualReports(d, patientId, visitId, lang);
const find = (d, key, lang) => reports(d, lang).find((r) => r.key === key);
const edit = (d, key, patch) =>
  assert.ok(saveCollection(d, patientId, visitId, key, patch, 'staff', '2026-11-20T09:00').ok);
const asset = {
  ...first,
  id: 'A',
  level: '已有专业报告',
  kind: 'eeg',
  permission: 'approved',
  identityChecked: true,
  reference: 'private/record.edf',
  summary: '检查室提供的书面摘要',
  metadata: { sampling: 256, channels: 16, notes: 'private' },
};

test('返回完整双语清单，拒绝错配或不唯一的访视，生成过程不改变输入', () => {
  const d = initialState();
  const before = structuredClone(d);
  const zh = reports(d);
  const en = reports(d, 'en');
  assert.deepEqual(
    zh.map((r) => r.key),
    [...collectionKeys, 'wear'],
  );
  assert.deepEqual(
    zh.map((r) => r.versionKey),
    en.map((r) => r.versionKey),
  );
  assert.equal(zh[0].title, '临床信息');
  assert.equal(en[0].title, 'Clinical history');
  for (const r of zh) {
    assert.ok(r.summary && r.versionKey);
    for (const k of ['findings', 'limits', 'sources', 'dates']) assert.ok(Array.isArray(r[k]));
    if (r.key !== 'wear') assert.equal(r.status, 'missing');
  }
  assert.deepEqual(d, before);
  assert.deepEqual(individualReports(d, 'DOC-0002', visitId), []);
  d.imaging.visits.push({ ...d.imaging.visits[0] });
  assert.deepEqual(reports(d), []);
});

test('文件名不代表已收原件。各模态只读本访视已核对的登记与专业报告，质控失败停止引用', () => {
  const d = initialState();
  d.fileSubmissions.push({ ...first, kind: 'eeg', id: 'file', name: 'private.edf' });
  const file = find(d, 'eeg');
  assert.equal(file.status, 'pending');
  assert.equal(file.mode, 'none');
  assert.match(file.summary, /文件/);
  d.imaging.assets.push(
    structuredClone(asset),
    { ...asset, id: 'B', visitId: 'elsewhere', summary: 'private' },
    { ...asset, id: 'C', patientId: 'DOC-0002', summary: 'private' },
    {
      ...asset,
      id: 'D',
      kind: 'pet',
      level: '原始采集',
      summary: 'private',
      metadata: { tracer: 'FDG' },
    },
  );
  assert.doesNotMatch(JSON.stringify(reports(d)), /private|检查室提供/);
  edit(d, 'eeg', { qc: 'pass', note: 'private' });
  edit(d, 'pet', { qc: 'pass' });
  const eeg = find(d, 'eeg');
  assert.equal(eeg.status, 'ready');
  assert.equal(eeg.mode, 'summary');
  assert.match(eeg.findings.join(' '), /检查室提供的书面摘要/);
  assert.match(eeg.findings.join(' '), /256/);
  assert.match(find(d, 'pet').findings.join(' '), /FDG/);
  assert.doesNotMatch(JSON.stringify(reports(d)), /private/);
  edit(d, 'eeg', { owner: 'another', note: 'private-changed', due: '2026-11-09' });
  assert.equal(find(d, 'eeg', 'en').versionKey, eeg.versionKey);
  d.imaging.assets[0].metadata.channels = 32;
  assert.notEqual(find(d, 'eeg').versionKey, eeg.versionKey);
  d.imaging.assets[0].permission = 'pending';
  assert.equal(find(d, 'eeg').status, 'pending');
  assert.doesNotMatch(JSON.stringify(find(d, 'eeg')), /检查室提供/);
  edit(d, 'eeg', { qc: 'fail', reason: 'private' });
  assert.equal(find(d, 'eeg').status, 'failed');
  assert.equal(find(d, 'eeg').mode, 'none');
  assert.deepEqual(find(d, 'eeg').findings, []);
});

test('按实际序列读取 MR 元数据，不自动把未知 MRI 指派给结构像或功能像', () => {
  const d = initialState();
  for (const [kind, key, value] of [
    ['t1', 'sequence', 'MPRAGE'],
    ['t2', 'sequence', 'FLAIR'],
    ['rest', 'condition', 'eyes open'],
    ['task', 'task', 'spoken story'],
    ['diffusion', 'bvec', 'registered'],
    ['asl', 'pld', '1.5'],
    ['other', 'protocol', 'SWI'],
  ]) {
    d.imaging.assets.push({ ...asset, kind, id: kind, metadata: { [key]: value }, level: '原始采集' });
    edit(d, kind, { qc: 'pass' });
    const report = find(d, kind, 'en');
    assert.ok(report.findings.join(' ').includes(value));
    assert.doesNotMatch(report.findings.join(' '), /检查室提供|undefined/);
  }
  assert.equal(find(d, 'mri').status, 'missing');
});

test('评估只取本次访视七天内的有效已核对记录，分项有序，同期未核对评分不予披露', () => {
  const d = initialState();
  const scores = { auditory: 2, visual: 2, motor: 2, oromotor: 1, communication: 0, arousal: 2 };
  const form = {
    ...first,
    type: 'CRS-R',
    reviewed: true,
    scores,
    notes: 'private',
    examiner: 'private',
  };
  d.assessments.push(
    { ...form, id: 'late', time: '14:00', scores: { ...scores, motor: 3 } },
    { ...form, id: 'early', time: '09:05' },
    { ...form, id: 'day1', date: '2026-11-02' },
    { ...form, id: 'private-old', date: '2026-11-01' },
    { ...form, id: 'private-other', visitId: 'other' },
    { ...form, id: 'private-new', date: '2026-11-09' },
    { ...form, id: 'private-incomplete', scores: { auditory: 2 } },
    { ...form, id: 'private-pending', reviewed: false, scores: { ...scores, motor: 6 } },
  );
  const r = find(d, 'CRS-R');
  assert.equal(r.status, 'ready');
  assert.deepEqual(r.dates, ['2026-11-02', '2026-11-08']);
  assert.equal(r.sources.length, 3);
  assert.match(r.findings[0], /09:05 · 9.*14:00 · 10/);
  assert.match(r.findings.join(' '), /运动 · 2 → 2 → 3/);
  assert.match(r.limits.join(' '), /2 份/);
  assert.doesNotMatch(JSON.stringify(r), /private|· 13/);
  d.assessments.at(-1).scores.motor = 4;
  assert.equal(find(d, 'CRS-R').versionKey, r.versionKey);
  d.assessments.at(-1).reviewed = true;
  assert.notEqual(find(d, 'CRS-R').versionKey, r.versionKey);
});

test('SECONDs 分开显示达标与次数，不能据缺项或仅有的总分臆推行为', () => {
  const d = initialState();
  const second = {
    ...first,
    type: 'SECONDs',
    score: 4,
    id: 'S-2',
    reviewed: false,
    seconds: { items: [{ flag: 4, text: 'private' }, {}, {}, { flag: 1, count: '3/4' }] },
  };
  d.assessments.push(second);
  assert.equal(find(d, 'SECONDs').status, 'pending');
  second.reviewed = true;
  d.assessments.push({
    ...second,
    id: 'S-1',
    date: '2026-11-05',
    score: 3,
    seconds: { items: [{}, {}, {}, { flag: 2, count: '0/4' }] },
  });
  const r = find(d, 'SECONDs');
  assert.match(r.findings.join(' '), /视觉追踪 · 未达到 0\/4 → 达到 3\/4/);
  assert.doesNotMatch(JSON.stringify(r), /private|Index|MCS/);
  second.seconds = null;
  assert.match(find(d, 'SECONDs').limits.join(' '), /未从总分推算/);
  assert.notEqual(find(d, 'SECONDs').versionKey, r.versionKey);
});

test('演示书面报告严格匹配原文并按模态摘录，手环快照不冒充检查当天的测量', (ctx) => {
  ctx.mock.method(Date, 'now', () => Date.parse('2026-12-26T04:00Z'));
  const d = initialState();
  d.sampleTasksAdded = true;
  d.dailyCareRecords.push({
    ...first,
    id: 'DAILY-0001',
    source: '家属日常观察',
    detail: '上午呼唤时睁眼两次，下午换衣时右手动了一下。',
  });
  d.informationDrafts.push({
    ...first,
    source: '院内书面报告',
    clinical: '脑外伤后第六周，正在住院康复。白天有自发睁眼，持续时间不一。',
    eeg: '脑电图以慢波为主。声音刺激后，部分时段可见短暂的背景节律变化。',
    mri: '结构 MRI 可见双侧额叶损伤后改变。静息态 fMRI 显示前后脑区信号同步性降低，部分片段受头动影响。任务态 fMRI 在听故事时记录到双侧听觉区信号变化。',
  });
  assert.match(find(d, 'clinical').findings.join(' '), /交通事故/);
  assert.equal(find(d, 'eeg').mode, 'sample');
  assert.match(find(d, 'eeg', 'en').findings.join(' '), /slow activity/);
  assert.match(find(d, 'task').findings.join(' '), /听故事/);
  assert.doesNotMatch(find(d, 'task').findings.join(' '), /头动|额叶/);
  assert.equal(find(d, 'rest').status, 'pending');
  assert.equal(find(d, 't1').status, 'missing');
  d.informationDrafts[0].eeg += 'private';
  assert.equal(find(d, 'eeg').status, 'pending');
  assert.doesNotMatch(JSON.stringify(find(d, 'eeg')), /private|慢波/);
  const wear = find(d, 'wear');
  assert.equal(wear.mode, 'sample');
  assert.ok(wear.dates.includes(first.date));
  assert.match(wear.findings.join(' '), /15 \/ 30/);
  assert.doesNotMatch(wear.findings.join(' '), /近 24 小时/);
  // A legacy assignment without timing can only supply a current snapshot.
  d.patients[0].records = [];
  const snapshot = find(d, 'wear');
  assert.deepEqual(snapshot.dates, []);
  assert.match(snapshot.findings.join(' '), /33.1 °C/);
  d.devices[0].wear.skinTemperature = null;
  assert.notEqual(find(d, 'wear').versionKey, snapshot.versionKey);
  assert.match(find(d, 'wear').findings.join(' '), /暂无读数/);
  d.devices[0].patientId = 'DOC-0002';
  assert.equal(find(d, 'wear').status, 'pending');
  d.patients[0].device = '';
  assert.equal(find(d, 'wear').status, 'missing');
});

test('独立仿真 MRI 示例不会在修改记录或登记其他文件后继续给出预置分析', () => {
  const d = initialState();
  d.sampleTasksAdded = true;
  const p = 'DOC-0010',
    v = 'VIS-DOC-0010-01';
  const images = () => individualReports(d, p, v).filter((x) => x.mode === 'sample' && x.key !== 'wear');
  assert.equal(images().length, 5);
  assert.match(
    images()
      .find((x) => x.key === 'diffusion')
      .findings.join(' '),
    /62 个/,
  );
  d.fileSubmissions.push({
    patientId: p,
    visitId: v,
    kind: 'diffusion',
    date: '2026-11-17',
    id: 'other-file',
    name: 'file.nii',
  });
  assert.ok(!images().some((x) => x.key === 'diffusion'));
  assert.ok(
    saveCollection(d, p, v, 't2', { qc: 'fail', reason: '核对时发现错误' }, 'staff', '2026-12-01T10:00')
      .ok,
  );
  assert.ok(!images().some((x) => x.key === 't2'));
  d.sampleTasksAdded = false;
  assert.equal(images().length, 0);
});
