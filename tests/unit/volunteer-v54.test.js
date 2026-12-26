import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignedCaller,
  canClaimVolunteerCall,
  claimVolunteerCall,
  returnVolunteerCall,
  volunteerReturn,
  recordVolunteerCall,
  checkCall,
  delegate,
  offer,
  respond,
} from '../../src/features/coordination/work.js';
import { assignTask } from '../../src/features/staff/ownership.js';
import { appointment, followId, planCall } from '../../src/features/staff/schedule.js';

const now = '2026-12-26T10:00';
const later = '2026-12-27T12:30';
const own = { ref: 'team-lin', name: '林晓' };
const other = { ref: 'team-zhou', name: '周一' };
const admin = { ref: 'admin', name: '管理员' };
const xu = { ref: 'call-xu', name: '许安', assigned: ['P1'] };
const second = { ...xu, ref: 'call-li' };
function setup() {
  const p = { id: 'P1', status: 'pending', due: '2026-12-26', records: [] };
  const data = { patients: [p], taskAssignments: {} };
  const task = { id: followId(p), patientId: p.id, category: 'contact' };
  return { p, data, task };
}
const logCall = (who, result = 'contacted') => ({
  callId: 'record-1',
  result,
  date: now,
  patientId: 'P1',
  volunteerRef: who.ref,
  nextContact: result === 'contacted' ? '' : later,
});

test('授权只开放认领，只有本轮执行人能记录或退回，姓名相同的另一个账号也不能操作', () => {
  const { data, p, task } = setup();
  assert.equal(assignedCaller(data, p, xu), false);
  assert.equal(delegate(data, task, second, xu), false);
  assert.equal(recordVolunteerCall(data, p, logCall(xu), xu), false);
  assert.equal(returnVolunteerCall(data, p, xu, '不能完成'), false);
  assert.equal(canClaimVolunteerCall(data, p, second), true);
  assert.equal(claimVolunteerCall(data, p, xu, now), true);
  assert.equal(claimVolunteerCall(data, p, xu, now), false);
  assert.equal(claimVolunteerCall(data, p, second, now), false);
  assert.equal(recordVolunteerCall(data, p, logCall(second), second), false);
  assert.equal(recordVolunteerCall(data, p, logCall(second), xu), false);
  assert.equal(returnVolunteerCall(data, p, second, '别人的任务'), false);
  assert.equal(assignedCaller(data, p, xu), true);
  assert.deepEqual(data.taskAssignments[task.id].volunteer, { ref: xu.ref, name: xu.name });
  assert.deepEqual(
    data.taskAssignments[task.id].history.map((r) => r.event),
    ['volunteerClaim'],
  );
});

test('未获授权、授权撤销、暂停和本轮完成均禁止接单；待审通话只能补充和审核', () => {
  const { data, p, task } = setup();
  assert.equal(claimVolunteerCall(data, p, { ...xu, assigned: [] }), false);
  assert.equal(claimVolunteerCall(data, p, null), false);
  p.vitalStatus = 'death-reported';
  assert.equal(claimVolunteerCall(data, p, xu), false);
  delete p.vitalStatus;
  assert.ok(delegate(data, task, xu, own, now));
  p.volunteerScope = { [xu.ref]: false };
  assert.equal(assignedCaller(data, p, xu), false);
  assert.equal(recordVolunteerCall(data, p, logCall(xu), xu), false);
  assert.equal(returnVolunteerCall(data, p, xu, '已撤销'), false);
  p.volunteerScope[xu.ref] = true;
  const r = logCall(xu);
  assert.ok(recordVolunteerCall(data, p, r, xu));
  assert.equal(returnVolunteerCall(data, p, xu, '待审核'), false);
  assert.equal(delegate(data, task, second, own), false);
  assert.ok(checkCall(p, r, own, 'returned', '请补充', now));
  assert.equal(returnVolunteerCall(data, p, xu, '待补充'), false);
  assert.ok(checkCall(p, r, xu, 'resubmit', '已补充', now));
  assert.ok(checkCall(p, r, own, 'approved', '', now));
  assert.equal(assignedCaller(data, p, xu), false);
  assert.equal(claimVolunteerCall(data, p, second), false);
  assert.equal(delegate(data, task, second, admin), false);
  const another = planCall(p, { at: later, now, operator: own.name });
  assert.notEqual(another, task.id);
  assert.ok(claimVolunteerCall(data, p, second));
});

test('退回保留回拨时间和说明，交接后由新负责人改派，其他工作人员不能撤回或换人', () => {
  const { data, p, task } = setup();
  assert.ok(planCall(p, { at: later, kind: 'callback', operator: own.name, now }));
  const before = appointment(p);
  assert.ok(assignTask(data, task, own, own, now));
  assert.equal(delegate(data, task, xu, other), false);
  assert.ok(delegate(data, task, xu, own, now));
  for (const note of ['   ', 'a'.repeat(501), null]) {
    assert.equal(returnVolunteerCall(data, p, xu, note), false);
  }
  assert.ok(returnVolunteerCall(data, p, xu, '  临时请假  ', now));
  assert.equal(claimVolunteerCall(data, p, xu), false);
  assert.equal(claimVolunteerCall(data, p, second), false);
  assert.ok(offer(data, task, other, own, '换班', now));
  assert.ok(respond(data, task, other, 'accept', '', now));
  const a = data.taskAssignments[task.id];
  assert.equal(a.handoff, undefined);
  assert.equal(volunteerReturn(a).reason, '临时请假');
  assert.equal(delegate(data, task, second, own), false);
  assert.ok(delegate(data, task, second, other, now));
  assert.equal(volunteerReturn(a), null);
  assert.equal(assignedCaller(data, p, second), true);
  assert.equal(delegate(data, task, null, own), false);
  assert.ok(delegate(data, task, null, admin, now));
  assert.equal(assignedCaller(data, p, second), false);
  assert.equal(claimVolunteerCall(data, p, xu), false);
  assert.deepEqual(appointment(p), before);
  assert.deepEqual(
    a.history.filter((r) => r.event === 'volunteerReturn').map((r) => r.reason),
    ['临时请假'],
  );
});

test('退回未接通任务保留内部重试、原记录和审核，工作人员可选择自行跟进', () => {
  const { data, p, task } = setup();
  assert.ok(assignTask(data, task, own, own, now));
  assert.ok(claimVolunteerCall(data, p, xu, now));
  const r = logCall(xu, 'unreachable');
  assert.ok(recordVolunteerCall(data, p, r, xu));
  assert.ok(returnVolunteerCall(data, p, xu, '换班', now));
  assert.equal(appointment(p).kind, 'retry');
  assert.equal(appointment(p).at, later);
  assert.equal(data.taskAssignments['CHECK-' + r.callId].staffRef, own.ref);
  assert.ok(delegate(data, task, null, own, now));
  assert.equal(volunteerReturn(data.taskAssignments[task.id]), null);
  assert.equal(canClaimVolunteerCall(data, p, xu), false);
  assert.equal(r.review.status, 'pending');
  assert.ok(p.records.includes(r));
});
