import assert from 'node:assert/strict';
import test from 'node:test';
import {
  taskDeadline,
  waitHours,
  waitClock,
  waitText,
  matchesLate,
} from '../../src/features/coordination/overdue.js';
import { metrics } from '../../src/features/coordination/statistics.js';

const now = '2026-12-26T10:00',
  before = '2026-12-25T10:00';
const data = () => ({
  patients: [{ id: 'P', status: 'pending', due: '2026-12-26', records: [] }],
  careAlerts: [],
  serviceRequests: [],
  taskAssignments: {},
});
const question = { id: 'R', patientId: 'P', category: 'service' };
const review = { id: 'CHECK-A', patientId: 'P', category: 'review', callId: 'A' };
const call = { id: 'FOLLOW-P', patientId: 'P', category: 'contact' };

test('求助从提交或追问计时，接手不等于回复。时间统一转换为北京时间', () => {
  const d = data();
  const r = { id: 'R', createdAt: '2026-12-25T02:00:00Z', status: '待处理', origin: 'volunteer' };
  d.serviceRequests.push(r);
  const clock = () => taskDeadline(question, d, now);
  assert.deepEqual([...clock().late], ['reply', 'handover']);
  assert.equal(clock().waits[0].minutes, 1440);
  assert.equal(metrics(d, [question], '7', now).overdue, 1);
  r.acceptedAt = '2026-12-25T10:40';
  assert.deepEqual([...clock().late], ['reply']);
  r.history = [{ date: '2026-12-25T13:00' }];
  assert.deepEqual(clock().waits, []);
  r.questions = [{ date: '2026-12-26T08:59' }];
  r.needsReply = true;
  assert.equal(clock().waits[0].minutes, 61);
  assert.equal(clock().overdue, false);
  d.preferences = { waitHours: { reply: 1 } };
  assert.equal(matchesLate(clock(), 'late-reply'), true);
  assert.match(
    waitText(clock().waits[0], (cn) => cn),
    /求助超时.*1 小时 1 分钟/,
  );
  assert.match(
    waitText(clock().waits[0], (_, en) => en),
    /Reply overdue.*1h 1m/,
  );
  r.status = '已完成';
  assert.deepEqual(clock().waits, []);
});

test('连续追问不推迟原时限，回复后同一分钟的新追问单独计时', () => {
  const d = data();
  const r = {
    id: 'R',
    createdAt: before,
    status: '待处理',
    needsReply: true,
    questions: [{ date: '2026-12-26T09:59', seq: 0 }],
  };
  d.serviceRequests.push(r);
  const clock = () => taskDeadline(question, d, now);
  assert.equal(clock().overdue, true);
  r.history = [{ date: '2026-12-26T09:59', seq: 1 }];
  r.questions.push({ date: '2026-12-26T09:59', seq: 2 }, { date: now, seq: 3 });
  assert.equal(clock().waits[0].minutes, 1);
  assert.equal(clock().overdue, false);
});

test('志愿者提交后等待审核，退回时停止计时，重新提交后重新计时', () => {
  const d = data(),
    r = { callId: 'A', date: before, review: { status: 'pending', history: [] } };
  d.patients[0].records.push(r);
  const clock = () => taskDeadline(review, d, now);
  assert.equal(matchesLate(clock(), 'late-review'), true);
  r.review.status = 'returned';
  r.review.history.push({ status: 'returned', at: '2026-12-25T16:00' });
  assert.deepEqual(clock().waits, []);
  r.review.status = 'pending';
  r.review.history.push({ status: 'resubmit', at: '2026-12-26T09:45' });
  assert.equal(clock().waits[0].minutes, 15);
  assert.equal(clock().overdue, false);
  r.review.status = 'approved';
  assert.deepEqual(clock().waits, []);
});

test('交接超时与电话逾期按任务去重，撤回或接手后只看原来的电话期限', () => {
  const d = data(),
    p = d.patients[0];
  const a = (d.taskAssignments[call.id] = {
    staffRef: 'S',
    operator: 'A',
    handoff: { at: '2026-12-26T08:00' },
  });
  p.followUp = { id: call.id, kind: 'retry', at: '2026-12-25T13:00' };
  const clock = () => taskDeadline(call, d, now);
  assert.deepEqual([...clock().late], ['call', 'handover']);
  const stats = metrics(d, [call], '7', now);
  assert.equal(stats.overdue, 1);
  assert.equal(stats.workload[0].overdue, 1);
  p.followUp.at = '2026-12-28T13:00';
  assert.deepEqual([...clock().late], ['handover']);
  delete a.handoff;
  assert.equal(clock().overdue, false);
  p.followUp.at = before;
  assert.deepEqual([...clock().late], ['call']);
  d.careAlerts.push({ id: 'W', status: 'retry', nextContact: '2026-12-26T09:59' });
  assert.equal(taskDeadline({ ...call, id: 'W' }, d, now).overdue, true);
});

test('仅有旧日期、未知或未来时间不补造时刻，本地偏好无效时恢复默认', () => {
  const d = data();
  for (const at of [undefined, '', '2026-10-03', '2026-11-31T09:00', 'bad', '2026-12-27T08:00'])
    assert.equal(waitClock(d, 'reply', at, now), null);
  assert.equal(waitClock(d, 'review', '2026/12/25 10:01:00', now).late, false);
  assert.equal(waitClock(d, 'handover', '2026-12-26T07:59', now).late, true);
  d.preferences = { waitHours: { reply: 0, review: 900, handover: 1.5 } };
  assert.deepEqual(
    ['reply', 'review', 'handover'].map((k) => waitHours(d, k)),
    [24, 24, 2],
  );
  d.serviceRequests.push({
    id: 'R',
    needsReply: true,
    createdAt: before,
    questions: [{ date: '2026-11-12' }],
  });
  assert.equal(taskDeadline(question, d, now).overdue, false);
});
