import test from 'node:test';
import assert from 'node:assert/strict';
import {
  careSources,
  noteOnPlan,
  planVersion,
  reviewPlan,
  scheduleCarePlan,
  sourceKey,
  waitingFeedback,
} from '../../src/features/staff/care-review.js';
import { checklistDays } from '../../src/features/family/checklist.js';
const now = '2026-12-26T08:00',
  date = now.slice(0, 10);
const actor = { ref: 'staff-a', name: '林晓' };
const add = { decision: 'add', basis: 'assessment:checked', date, time: '10:00', title: '整理本周记录' };
function sample() {
  const patient = {
    id: 'A',
    records: [
      { callId: 'passed', date, review: { status: 'approved' } },
      { callId: 'pending', date, review: { status: 'pending' } },
    ],
  };
  const data = {
    patients: [patient],
    dailyCareRecords: [],
    personalCarePlans: [],
    assessments: [
      { id: 'checked', patientId: 'A', type: 'SECONDs', reviewed: true, date, score: 4 },
      { id: 'pending', patientId: 'A', type: 'CRS-R', reviewed: false, date },
      { id: 'other', patientId: 'B', type: 'CRS-R', reviewed: true, date },
    ],
  };
  return { patient, data };
}
test('无报告、量表或手环也能为单个患者新增多项计划，冲突时整组不写入', () => {
  const { patient, data } = sample();
  patient.records = [];
  data.assessments = [];
  const values = {
    decision: 'add',
    basis: 'manual',
    source: '家属确认的安排',
    date,
    repeat: '1',
    until: '2026-12-28',
  };
  const tasks = [
    { title: '整理记录', time: '16:00' },
    { title: '记录清醒时段', time: '10:00' },
  ];
  assert.equal(scheduleCarePlan(data, patient, actor, values, tasks, now), '');
  assert.equal(data.personalCarePlans.length, 6);
  assert.equal(new Set(data.personalCarePlans.map((p) => p.id)).size, 6);
  assert.deepEqual(
    checklistDays(data, patient, '2026-12-27')[0]
      .rows.slice(0, 2)
      .map((r) => r.title),
    ['10:00 · 记录清醒时段', '16:00 · 整理记录'],
  );
  assert.equal(checklistDays(data, { id: 'B' }, date)[0].rows.length, 1);
  const before = structuredClone(data);
  const duplicate = [{ title: '新任务', time: '09:00' }, tasks[1]];
  assert.equal(scheduleCarePlan(data, patient, actor, values, duplicate, now), 'duplicate');
  assert.equal(scheduleCarePlan(data, patient, null, values, tasks, now), 'unavailable');
  assert.deepEqual(data, before);
  patient.archivedAt = now;
  assert.equal(scheduleCarePlan(data, patient, actor, values, tasks, now), 'unavailable');
});

test('只能选用本人已核对量表或已审核随访，来源撤销、患者归档和重复创建均不能写入', () => {
  const { patient: p, data: d } = sample();
  assert.deepEqual(careSources(d, p).map(sourceKey), ['assessment:checked', 'call:passed']);
  for (const basis of ['assessment:other', 'assessment:pending', 'call:pending', 'manual']) {
    assert.equal(reviewPlan(d, p, actor, { ...add, basis }, now), 'basis');
  }
  assert.equal(reviewPlan(d, p, actor, add, now), '');
  assert.equal(reviewPlan(d, p, actor, add, now), 'duplicate');
  assert.equal(d.personalCarePlans.length, 1);
  assert.equal(d.personalCarePlans[0].reviews[0].basis.score, 4);
  d.assessments[0].reviewed = false;
  assert.equal(reviewPlan(d, p, actor, add, now), 'basis');
  p.archivedAt = now;
  assert.equal(reviewPlan(d, p, actor, { ...add, basis: 'call:passed' }, now), 'unavailable');
  assert.equal(d.personalCarePlans.length, 1);
});
test('家属反馈与复核对应，原计划更新时保留前后内容、复核人和反馈，过期表单及重复反馈无效', () => {
  const { patient: p, data: d } = sample();
  reviewPlan(d, p, actor, add, now);
  const plan = d.personalCarePlans[0],
    id = plan.id;
  const initial = planVersion(plan);
  assert.equal(noteOnPlan(d, { id: 'B' }, id, initial, '患者不符', now), false);
  assert.equal(noteOnPlan(d, p, id, initial, '方便下午联系', now), true);
  assert.equal(noteOnPlan(d, p, id, planVersion(plan), '还有一条', now), false);
  const feedback = waitingFeedback(plan);
  const adjust = {
    decision: 'adjust',
    id,
    version: planVersion(plan),
    basis: 'feedback:' + feedback.id,
    title: '准备复诊记录',
    time: '16:00',
    reply: '时间已更新',
  };
  assert.equal(reviewPlan(d, p, actor, { ...adjust, version: initial }, now), 'unavailable');
  assert.equal(reviewPlan(d, p, actor, { ...adjust, reply: '  ' }, now), 'reply');
  assert.equal(reviewPlan(d, p, actor, adjust, now), '');
  assert.equal(reviewPlan(d, p, actor, adjust, now), 'unavailable');
  const review = plan.reviews.at(-1);
  assert.equal(review.feedbackId, feedback.id);
  assert.equal(review.staffRef, actor.ref);
  assert.equal(review.before.title, add.title);
  assert.equal(review.after.time, '16:00');
  assert.equal(waitingFeedback(plan), null);
  assert.equal(noteOnPlan(d, p, id, planVersion(plan), '方便下午联系', now), false);
  assert.equal(d.personalCarePlans.length, 1);
  assert.equal(checklistDays(d, p, date)[0].rows[0].title, '16:00 · 准备复诊记录');
});
test('已完成及过往安排可答复并维持，不重写历史内容，原有清单兼容', () => {
  const { patient: p, data: d } = sample();
  const plan = { patientId: p.id, id: 'old', date, title: '记录', time: '09:00', completed: true };
  d.personalCarePlans.push(plan);
  assert.equal(noteOnPlan(d, p, plan.id, planVersion(plan), '已整理', now), true);
  const next = '2026-12-27T09:00';
  const keep = {
    id: plan.id,
    version: planVersion(plan),
    decision: 'keep',
    basis: 'call:passed',
    reply: '已收到，谢谢。',
  };
  assert.equal(reviewPlan(d, p, actor, { ...keep, decision: 'adjust' }, now), 'locked');
  assert.equal(reviewPlan(d, p, actor, { ...keep, decision: 'adjust' }, next), 'locked');
  assert.equal(reviewPlan(d, p, actor, keep, next), '');
  assert.equal(plan.completed, true);
  assert.deepEqual(plan.reviews[0].before, plan.reviews[0].after);
  assert.equal(waitingFeedback(plan), null);
});
