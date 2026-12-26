import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { adminQuality } from '../../src/features/coordination/quality67.js';
import { trends } from '../../src/features/wearable/stream.js';

const now = '2026-12-26T10:00';
const day = now.slice(0, 10);
const metric = (r) => [r.count, r.total, r.gaps.length];
const stagePlan = {
  id: 'A',
  base: '2026-11-12',
  periods: ['month1', 'month3'],
  window: 3,
  anchor: 'custom',
};
function demo(n = 1) {
  const data = initialState();
  data.sampleTasksAdded = true;
  data.patients = data.patients.slice(0, n);
  data.devices = data.devices.slice(0, n);
  data.imaging.visits = data.imaging.visits.filter((v) =>
    data.patients.some((p) => p.id === v.patientId),
  );
  data.taskAssignments = {};
  return data;
}

test('在管照护按单项和反馈计数，复核按到期日计，重复和无时间交接不虚增超时', () => {
  const d = demo(3),
    [p, archived, paused] = d.patients;
  archived.archivedAt = now;
  paused.vitalStatus = 'death-reported';
  const patientId = p.id;
  const base = { patientId, date: day, time: '09:00' };
  d.personalCarePlans = [
    { ...base, id: 'past', date: '2026-12-25', completed: true },
    {
      ...base,
      id: 'today',
      feedback: [
        { id: 'first', at: now, text: '患者原文' },
        { id: 'second', at: now },
      ],
      reviews: [{ feedbackId: 'first', reply: '答复原文' }],
    },
    { ...base, id: 'future', time: '10:01' },
    { ...base, patientId: archived.id },
    { ...base, patientId: paused.id },
  ];
  p.careDecisions = [
    { id: 'first', nextReview: day },
    { id: 'second', nextReview: '2026-12-27', previousId: 'first' },
    { id: 'third', nextReview: '2026-12-25' },
  ];
  d.dailyCareRecords = [{ id: 'r', patientId, requestReview: true, observation: '观察原文', date: day }];
  const tasks = ['a', 'b', 'b', 'unknown'].map((id) => ({ patientId, id, category: 'review' }));
  for (const [id, at] of [
    ['a', '2026-12-26T08:00'],
    ['b', '2026-12-26T09:00'],
    ['unknown', day],
  ])
    d.taskAssignments[id] = { handoff: { at } };
  const x = adminQuality(d, tasks, now);
  assert.equal(x.people, 1);
  assert.equal(x.study, null);
  assert.deepEqual(metric(x.care.plans), [1, 2, 1]);
  assert.deepEqual(metric(x.care.feedback), [1, 2, 1]);
  assert.deepEqual(metric(x.care.reviews), [1, 2, 1]);
  assert.deepEqual(metric(x.care.observations), [0, 1, 1]);
  assert.deepEqual(metric(x.care.handovers), [1, 2, 1]);
  assert.doesNotMatch(JSON.stringify(x), /原文/);
});

test('质控失败、到期未采、未来必采和补采任务分开统计，避免把已登记资料视为通过', () => {
  const d = demo(),
    p = d.patients[0],
    visit = d.imaging.visits[0];
  p.collection = {
    [visit.id]: {
      rows: {
        eeg: {
          plan: 'required',
          raw: true,
          qc: 'fail',
          task: true,
          due: '2026-12-23',
          reason: '不公开原因',
        },
        asl: { plan: 'required', qc: 'pending' },
        other: { plan: 'required', plannedAt: '2026-12-26T10:01', qc: 'pending' },
        diffusion: { plan: 'skip', qc: 'pending' },
      },
    },
  };
  const baseline = structuredClone(d);
  const m = adminQuality(d, [], now).collection;
  assert.deepEqual(m.required.gaps.map((r) => r.key).sort(), ['asl', 'eeg']);
  assert.equal(m.failed, 1);
  assert.equal(m.checks.gaps.find((r) => r.key === 'eeg').failed, true);
  assert.equal(m.supplement.length, 1);
  assert.doesNotMatch(JSON.stringify(m), /不公开原因/);
  assert.deepEqual(d, baseline);
});

test('有效覆盖按经过的绑定分钟加权，设备快照与缺测核实状态独立', () => {
  const d = demo(2),
    [a, b] = d.patients;
  b.wearable = {
    assignments: [{ id: 'b', deviceId: b.device, start: '2026-12-26T09:00' }],
    gaps: [],
    receipts: [],
    checks: [
      { id: 'one', patientId: b.id, status: 'open', due: day, replies: [], start: now, askedAt: now },
      { id: 'two', patientId: b.id, status: 'done' },
      { id: 'foreign', patientId: a.id, status: 'done' },
    ],
  };
  const expected = trends(d, a.id, day, 'week', now);
  const q = adminQuality(d, [], now).wearable;
  assert.equal(q.heart.total, expected.planned + 60);
  assert.equal(q.heart.count, expected.groups.heart.n + 60);
  assert.equal(q.worn.count, expected.worn + 60);
  assert.deepEqual(metric(q.checks), [1, 2, 1]);
  d.devices[0].online = false;
  assert.deepEqual(adminQuality(d, [], now).wearable, q);
  d.patients[0].archivedAt = now;
  b.wearable.assignments[0].start = '';
  assert.deepEqual(metric(adminQuality(d, [], now).wearable.heart), [0, 0, 0]);
});

test('阶段质量以已开启窗口为分母，区分审核电话、阶段确认、窗内完成与迟访，不混入自建病例', () => {
  const d = demo(5);
  const [a, b, c, e, f] = d.patients;
  for (const p of d.patients) p.phasePlan = stagePlan;
  const call = { date: '2026-12-12', result: 'contacted', taskId: 'phone', staffRef: 'S' };
  a.records.push({ ...call });
  b.records.push({
    ...call,
    callId: 'v',
    patientId: b.id,
    volunteerRef: 'V',
    review: { status: 'pending' },
  });
  c.milestones = [{ stageId: c.id + '-A-1', date: '2026-12-10' }];
  e.milestones = [{ stageId: e.id + '-A-1', date: '2026-12-16', callId: 'confirmed' }];
  f.records[0].text = '自行新增的患者';
  const x = adminQuality(d, [], now, true);
  assert.equal(x.people, 5);
  assert.equal(x.followUp.total, 5);
  const s = x.study;
  assert.deepEqual([s.people, s.planned, s.total, s.upcoming], [4, 4, 4, 4]);
  assert.deepEqual([s.reached, s.confirmed, s.inWindow, s.overdue], [2, 2, 1, 2]);
  assert.deepEqual(
    s.stages[0].gaps.map((r) => r.patientId),
    [a.id, b.id, e.id],
  );
  assert.equal(s.stages[1].total, 0);
  b.records[1].review.status = 'approved';
  assert.equal(adminQuality(d, [], now, true).study.reached, 3);
  d.sampleTasksAdded = false;
  assert.equal(adminQuality(d, [], now, true).study.people, 0);
});
