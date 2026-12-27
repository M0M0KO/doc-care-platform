import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBatch,
  applyLeaves,
  batchScope,
  scheduleLeave,
  staffCallPool,
  stopLeave,
} from '../../src/features/coordination/admin-ops.js';
import {
  assignedCaller,
  claimVolunteerCall,
  delegate,
  returnVolunteerCall,
} from '../../src/features/coordination/work.js';

const admin = { ref: 'admin', name: '管理员' };
const staff = { ref: 's', name: '甲' };
const caller = { ref: 'original', name: '乙', assigned: ['A', 'B'] };
const cover = { ref: 'sub', name: '丙', assigned: ['B', 'C'] };
const team = [caller, cover, staff];
const before = '2026-12-26T09:00',
  start = '2026-12-26T10:00',
  end = '2026-12-26T11:00';
const plan = { fromRef: caller.ref, toRef: cover.ref, start, end, reason: '轮休' };
const tasks = ['A', 'B', 'C'].map((id) => ({ id: 'FOLLOW-' + id, patientId: id, category: 'contact' }));
function setup() {
  const patients = tasks.map(({ patientId: id }) => ({ id, records: [] }));
  const data = { patients, taskAssignments: {} };
  for (const row of tasks.slice(0, 2)) {
    assert.equal(delegate(data, row, caller, admin, before), true);
  }
  return data;
}

test('志愿者替班仅接手共同授权的本轮电话，其他交由工作人员，不修改患者授权或审核记录', () => {
  const data = setup();
  const previous = structuredClone(data.patients);
  assert.equal(scheduleLeave(data, team, plan, admin, before), '');
  assert.equal(applyLeaves(data, tasks, before), false);
  assert.equal(applyLeaves(data, tasks, start), true);
  assert.equal(applyLeaves(data, tasks, start), false);
  const [a, b] = data.patients;
  assert.equal(assignedCaller(data, a, caller, start), false);
  assert.equal(data.taskAssignments['FOLLOW-A'].staffOnly, true);
  assert.equal(assignedCaller(data, b, cover, start), true);
  assert.equal(assignedCaller(data, b, cover, end), false);
  assert.equal(data.taskAssignments['FOLLOW-C'], undefined);
  assert.equal(applyLeaves(data, tasks, end), true);
  assert.equal(assignedCaller(data, a, caller, end), true);
  assert.equal(assignedCaller(data, b, caller, end), true);
  assert.deepEqual(
    data.taskAssignments['FOLLOW-B'].history.map((r) => r.event),
    ['delegate', 'coverStart', 'coverEnd'],
  );
  assert.deepEqual(data.patients, previous);
});

test('单名志愿者由工作人员接手，休假期禁止认领、单派和批派，提前结束不覆盖已确认的改派', () => {
  const data = setup();
  const leave = { ...plan, toRef: staffCallPool };
  assert.equal(scheduleLeave(data, [caller, staff], leave, admin, before), '');
  assert.equal(applyLeaves(data, tasks, start), true);
  const [a, b, c] = data.patients;
  assert.equal(assignedCaller(data, b, caller, start), false);
  assert.equal(delegate(data, tasks[1], caller, admin, start), false);
  assert.equal(claimVolunteerCall(data, c, { ...caller, assigned: ['C'] }, start), false);
  const scope = batchScope(data, tasks, 'admin-team', ['FOLLOW-C']);
  assert.equal(
    applyBatch(data, scope, { dispatch: true, volunteer: caller, reason: '临时分配' }, admin, start),
    null,
  );
  assert.equal(delegate(data, tasks[1], cover, admin, start), true);
  assert.equal(stopLeave(data.staffLeaves[0], '返岗', admin, start), true);
  applyLeaves(data, tasks, start);
  assert.equal(assignedCaller(data, a, caller, start), true);
  assert.equal(assignedCaller(data, b, cover, start), true);
});

test('替班不会覆盖已提交、被退回或授权撤销的电话，拒绝冲突及跨角色代班', () => {
  const data = setup();
  const tryPlan = (values) => scheduleLeave(data, team, { ...plan, ...values }, admin, before);
  assert.equal(tryPlan({ toRef: 's' }), 'invalid');
  assert.equal(tryPlan({ fromRef: 's' }), 'invalid');
  assert.equal(
    scheduleLeave(data, [caller, { ...cover, assigned: ['C'] }], plan, admin, before),
    'scope',
  );
  assert.equal(tryPlan({}), '');
  assert.equal(tryPlan({ fromRef: 'sub', toRef: staffCallPool }), 'overlap');
  const [a, b] = data.patients;
  a.records.push({ result: 'contacted', review: { status: 'pending' } });
  applyLeaves(data, tasks, start);
  assert.equal(data.taskAssignments['FOLLOW-A'].volunteer.ref, caller.ref);
  assert.equal(returnVolunteerCall(data, b, cover, '交由团队处理', start), true);
  applyLeaves(data, tasks, end);
  assert.equal(data.taskAssignments['FOLLOW-B'].staffOnly, true);
  assert.equal(assignedCaller(data, b, caller, end), false);
  const changed = setup();
  scheduleLeave(changed, team, plan, admin, before);
  changed.patients[1].volunteerScope = { sub: false };
  applyLeaves(changed, tasks, start);
  assert.equal(changed.taskAssignments['FOLLOW-B'].staffOnly, true);
});
