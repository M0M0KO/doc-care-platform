import test from 'node:test';
import assert from 'node:assert/strict';
import {
  delegate,
  offer,
  respond,
  checkCall,
  recordVolunteerCall,
  volunteerTasks,
  waitingContact,
} from '../../src/features/coordination/work.js';
import { assignTask } from '../../src/features/staff/ownership.js';
import { planCall } from '../../src/features/staff/schedule.js';
import { metrics } from '../../src/features/coordination/statistics.js';
import { awaitingReply, requestDate, openQuestion } from '../../src/features/coordination/requests.js';

const now = '2026-12-26T13:00';
const caller = { name: '志愿甲', ref: 'call-a', assigned: ['X'] };
const actor = { name: '甲', ref: 'alpha' },
  colleague = { name: '乙', ref: 'beta' };
const task = { id: 'FOLLOW-X', patientId: 'X', category: 'contact' };
const patient = () => ({ id: 'X', records: [], due: '2026-12-25', status: 'pending' });
const make = () => ({ patients: [patient()], taskAssignments: {}, serviceRequests: [], careAlerts: [] });
const record = (result = 'contacted') => ({
  patientId: 'X',
  volunteerRef: caller.ref,
  operator: caller.name,
  callId: 'C1',
  result,
  date: now,
  notes: '原始通话',
});

test('只允许派给已授权者，改派和收回执行人后不再允许原志愿者新增随访', () => {
  const data = make(),
    p = data.patients[0];
  assert.equal(delegate(data, task, { ...caller, assigned: [] }, actor), false);
  assert.equal(recordVolunteerCall(data, null, record(), caller), false);
  assert.equal(recordVolunteerCall(data, p, record(), { ...caller, assigned: [] }), false);
  assert.equal(recordVolunteerCall(data, p, { ...record(), patientId: 'Y' }, caller), false);
  assert.equal(delegate(data, task, caller, actor), true);
  assert.equal(recordVolunteerCall(data, p, { ...record(), volunteerRef: 'other' }, caller), false);
  assert.equal(delegate(data, task, null, actor), true);
  assignTask(data, task, actor, actor);
  assert.equal(recordVolunteerCall(data, p, record(), caller), false);
  assert.equal(delegate(data, task, caller, actor), true);
  p.volunteerScope = { [caller.ref]: false };
  assert.equal(recordVolunteerCall(data, p, record(), caller), false);
  assert.deepEqual(p.records, []);
});

test('审核通过前不完成随访，不能重复拨打或绕过审核安排下一轮', () => {
  const data = make(),
    p = data.patients[0],
    r = record();
  assert.equal(delegate(data, task, caller, actor, now), true);
  assert.equal(recordVolunteerCall(data, p, r, caller), true);
  assert.equal(recordVolunteerCall(data, p, { ...record(), callId: 'C2' }, caller), false);
  assert.equal(waitingContact(p), r);
  assert.equal(volunteerTasks(data)[0].id, task.id);
  assert.equal(planCall(p, { at: '2026-12-28T15:00', operator: '甲', now }), null);
  assert.equal(checkCall(p, r, actor, 'returned', ''), false);
  assert.equal(checkCall(p, r, actor, 'returned', '需补充'), true);
  assert.equal(checkCall(p, r, colleague, 'resubmit', '代填'), false);
  assert.equal(checkCall(p, r, caller, 'resubmit', '补充情况'), true);
  assert.equal(r.notes, '原始通话');
  assert.equal(checkCall(p, r, actor, 'approved', '已核实'), true);
  assert.equal(checkCall(p, r, actor, 'approved', '再次审核'), false);
  assert.equal(p.status, 'done');
  assert.equal(recordVolunteerCall(data, p, { ...record(), callId: 'C2' }, caller), false);
  assert.equal(p.lastFollowup, '2026-12-26');
  assert.equal(volunteerTasks(data).length, 0);
  assert.deepEqual(
    r.review.history.map((h) => h.status),
    ['returned', 'resubmit', 'approved'],
  );
});

test('未接通后立即保留回拨时间，独立审核不覆盖新约，也不计作成功随访', () => {
  const d = make(),
    p = d.patients[0],
    r = record('unreachable');
  assignTask(d, task, actor, actor, now);
  assert.equal(delegate(d, task, caller, actor, now), true);
  assert.equal(recordVolunteerCall(d, p, r, caller), false);
  r.nextContact = '2026-12-26T17:00';
  assert.equal(recordVolunteerCall(d, p, r, caller), true);
  assert.equal(volunteerTasks(d)[0].id, 'CHECK-C1');
  assert.equal(d.taskAssignments['CHECK-C1'].staffRef, actor.ref);
  assert.equal(p.followUp.at, r.nextContact);
  planCall(p, { at: '2026-12-28T15:00', operator: '甲', now });
  assert.equal(checkCall(p, r, actor, 'approved', '', now), true);
  assert.equal(p.followUp.at, '2026-12-28T15:00');
  const summary = metrics(d, [task], '7', now);
  assert.equal(summary.closedCalls, 0);
  assert.equal(summary.covered, 0);
  assert.equal(summary.calls, 1);
  assert.equal(summary.callRate, null);
});
test('提出、撤回、退回、接手和管理改派都有记录，旧的接手动作不能覆盖新负责人', () => {
  const data = make();
  assignTask(data, task, actor, actor);
  const owner = () => data.taskAssignments[task.id];
  assert.equal(offer(data, task, colleague, actor, '晚班'), true);
  assert.equal(owner().staffRef, actor.ref);
  assert.equal(respond(data, task, actor, 'accept'), false);
  assert.equal(respond(data, task, colleague, 'withdraw'), false);
  assert.equal(respond(data, task, colleague, 'decline', '说明原因'), true);
  assert.equal(offer(data, task, colleague, actor, '晚班'), true);
  assert.equal(respond(data, task, actor, 'withdraw'), true);
  offer(data, task, colleague, actor, '晚班');
  assert.equal(respond(data, task, colleague, 'accept'), true);
  assert.equal(owner().staffRef, colleague.ref);
  offer(data, task, actor, colleague, '休假');
  const change = { event: 'reassign', reason: '暂时退回' };
  assert.equal(assignTask(data, task, null, actor, now, change), false);
  assert.equal(assignTask(data, task, actor, colleague, now, { event: 'accept' }), false);
  assert.equal(owner().handoff.toRef, actor.ref);
  assert.equal(assignTask(data, task, null, { ref: 'admin', name: '管理' }, now, change), true);
  assert.equal(respond(data, task, actor, 'accept'), false);
  assert.deepEqual(
    owner()
      .history.slice(1)
      .map((h) => h.event),
    ['offer', 'decline', 'offer', 'withdraw', 'offer', 'accept', 'offer', 'withdraw', 'reassign'],
  );
});
test('按北京时间统计，跨期、未来预约、重复办结和缺失时间不混入分母或平均用时', () => {
  const d = make(),
    p = d.patients[0];
  p.records.push({ ...record(), review: { status: 'pending' } });
  d.patients.push(
    { ...patient(), id: 'Y', lastFollowup: '2026-12-20', due: '2026-12-29' },
    { ...patient(), id: 'Z', vitalStatus: 'deceased-verified', lastFollowup: '2026-12-25' },
  );
  d.handledTasks = [
    { id: 'FOLLOW-OLD', at: '2026-12-19T15:59:00Z' },
    { id: 'FOLLOW-Y-1', at: '2026-12-19T16:00:00Z', actedBy: 'alpha' },
    { id: 'FOLLOW-Y-1', at: '2026-12-20T00:00', actedBy: 'alpha' },
    { id: 'CHECK-C8', at: '2026-12-26T10:30', actedBy: 'alpha' },
  ];
  d.serviceRequests.push(
    {
      id: 'SRV-1',
      status: '已完成',
      createdAt: '2026/12/26 10:00:00',
      history: [{ date: '2026-12-26T10:10' }, { date: '2026-12-26T10:45' }],
    },
    { id: 'SRV-2', status: '已完成', createdAt: '2026-12-23', history: [{ date: '2026-12-26T10:10' }] },
    {
      id: 'SRV-3',
      status: '已完成',
      createdAt: '2026-12-26T12:00',
      history: [{ date: '2026-12-26T10:10' }],
    },
  );
  const request = openQuestion(d, 'X', '求助', '转交', { origin: 'volunteer', createdAt: now });
  assert.equal(awaitingReply(request), true);
  const tasks = [task, { ...task, id: 'FOLLOW-Y', patientId: 'Y' }, { ...request, category: 'service' }];
  const x = metrics(d, tasks, '7', now);
  assert.deepEqual([x.done, x.open, x.total, x.rate, x.overdue, x.scheduled], [2, 3, 4, 50, 1, 1]);
  assert.deepEqual([x.closedCalls, x.callTotal, x.callRate, x.calls], [1, 2, 50, 1]);
  assert.deepEqual([x.covered, x.eligible, x.coverage, x.handoffs, x.requests], [1, 2, 50, 1, 1]);
  assert.deepEqual([x.meanMinutes, x.timed], [45, 1]);
  assert.equal(x.workload.find((r) => r.id === 'alpha').done, 2);
  request.acceptedAt = now;
  request.history = [{ date: '2026-12-26T13:04' }];
  assert.equal(awaitingReply(request), false);
  request.questions = [{ date: '2026-12-27T09:00' }];
  request.needsReply = true;
  assert.equal(awaitingReply(request), true);
  assert.equal(requestDate(request), '2026-12-27T09:00');
  const none = metrics({ patients: [], serviceRequests: [] }, [], '1', now);
  assert.deepEqual(
    [none.rate, none.coverage, none.callRate, none.meanMinutes],
    [null, null, null, null],
  );
});
