import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBatch,
  applyLeaves,
  batchScope,
  changeArchive,
  onLeave,
  scheduleLeave,
  stopLeave,
} from '../../src/features/coordination/admin-ops.js';
import { assignTask } from '../../src/features/staff/ownership.js';

const admin = { ref: 'admin', name: '管理员' };
const staff = [
  { ref: 'x', name: '甲' },
  { ref: 'y', name: '乙' },
  { ref: 'z', name: '丙' },
];
const [a, b, c] = staff;
const start = '2026-12-26T10:00',
  end = '2026-12-26T15:00',
  now = '2026-12-26T09:00';
const plan = { fromRef: 'x', toRef: 'y', start, end, reason: '调休' };
const volunteer = { ref: 'v', name: '志愿者', assigned: ['A'] };
const tasks = [
  { id: 'FOLLOW-A', category: 'contact', patientId: 'A' },
  { id: 'FOLLOW-B', category: 'contact', patientId: 'B' },
  { id: 'request', category: 'service', patientId: 'A' },
];
function setup() {
  return {
    patients: [
      { id: 'A', records: [] },
      { id: 'B', records: [] },
    ],
    taskAssignments: {
      'FOLLOW-A': { staffRef: 'x', operator: '甲', volunteer: { ref: 'prior', name: '原志愿者' } },
      'FOLLOW-B': { staffRef: 'x', operator: '甲' },
      request: { staffRef: 'x', operator: '甲', handoff: { toRef: 'z', to: '丙' } },
    },
  };
}
test('批量分配可单独设置档案负责人，也可附加本轮电话，保留既有授权、执行人和交接', () => {
  const data = setup();
  data.patients[1].volunteerScope = { prior: true };
  const scope = batchScope(data, tasks, 'admin-patients', ['A', 'B']);
  const change = { owner: b, volunteer, dispatch: true, reason: '轮班' };
  assert.equal(applyBatch(data, scope, change, a, now), null);
  assert.equal(applyBatch(data, scope, { ...change, reason: '  ' }, admin, now), null);
  assert.deepEqual(applyBatch(data, scope, change, admin, now), {
    owners: 2,
    tasks: 0,
    access: 1,
    calls: 1,
    skipped: 1,
  });
  assert.deepEqual(data.patients[1].volunteerScope, { prior: true, v: true });
  assert.equal(data.patients[0].coordinator.ref, 'y');
  assert.equal(data.taskAssignments['FOLLOW-A'].volunteer.ref, 'prior');
  assert.equal(data.taskAssignments['FOLLOW-B'].staffRef, 'x');
  assert.equal(data.taskAssignments['FOLLOW-B'].volunteer.ref, 'v');
  const team = batchScope(data, tasks, 'admin-team', ['FOLLOW-B', 'request']);
  assert.deepEqual(applyBatch(data, team, { owner: c, reason: '分工' }, admin, now), {
    owners: 0,
    tasks: 1,
    access: 0,
    calls: 0,
    skipped: 1,
  });
  assert.equal(data.taskAssignments.request.handoff.toRef, 'z');
  assert.equal(data.taskAssignments['FOLLOW-B'].staffRef, 'z');
  assert.equal(data.taskAssignments['FOLLOW-B'].volunteer.ref, 'v');
  assert.equal(data.patients[1].coordinator.ref, 'y');
  assert.equal(batchScope(data, tasks, 'admin-team', ['missing']), null);
});
test('替班按北京时间生效，保留志愿者，临时接手新增求助，到期不覆盖完成或另行改派的任务', () => {
  const data = setup();
  assert.equal(scheduleLeave(data, staff, plan, admin, now), '');
  assert.equal(onLeave(data, 'x', now), undefined);
  assert.equal(applyLeaves(data, tasks, now), false);
  assert.equal(onLeave(data, 'x', start).toRef, 'y');
  assert.equal(applyLeaves(data, tasks, start), true);
  assert.equal(applyLeaves(data, tasks, start), false);
  assert.equal(data.taskAssignments['FOLLOW-A'].volunteer.ref, 'prior');
  assert.equal(data.taskAssignments.request.handoff, undefined);
  assert.deepEqual(
    data.taskAssignments.request.history.map((e) => e.event),
    ['leaveWithdraw', 'coverStart'],
  );
  const extra = { id: 'new', patientId: 'B', category: 'service' };
  assignTask(data, extra, a, admin, start);
  assert.equal(applyLeaves(data, [extra], start), true);
  assert.equal(data.taskAssignments.new.staffRef, 'y');
  assert.equal(assignTask(data, tasks[1], c, admin, start, { event: 'reassign', reason: '转派' }), true);
  assert.equal(applyLeaves(data, [...tasks.slice(1), extra], end), true);
  assert.equal(data.taskAssignments['FOLLOW-A'].staffRef, 'y');
  assert.equal(data.taskAssignments['FOLLOW-B'].staffRef, 'z');
  assert.equal(data.taskAssignments.request.staffRef, 'x');
  assert.equal(data.taskAssignments.new.staffRef, 'x');
  assert.equal(data.taskAssignments.new.history.at(-1).event, 'coverEnd');
  assert.equal(onLeave(data, 'x', end), undefined);
});
test('拒绝非管理员、无效成员、重叠及循环替班，支持提前结束', () => {
  const data = setup();
  const set = (change) => scheduleLeave(data, staff, { ...plan, ...change }, admin, now);
  assert.equal(scheduleLeave(data, staff, plan, b, now), 'invalid');
  assert.equal(set({ fromRef: 'y' }), 'invalid');
  assert.equal(set({ toRef: 'unknown' }), 'invalid');
  assert.equal(set({ end: now }), 'time');
  assert.equal(set({}), '');
  assert.equal(set({ toRef: 'z' }), 'overlap');
  assert.equal(set({ fromRef: 'y', toRef: 'z' }), 'overlap');
  assert.equal(set({ fromRef: 'z', toRef: 'x' }), 'overlap');
  assert.equal(
    applyBatch(
      data,
      batchScope(data, tasks, 'admin-patients', ['B']),
      { owner: a, reason: '改派' },
      admin,
      start,
    ),
    null,
  );
  const leave = data.staffLeaves[0];
  applyLeaves(data, tasks, start);
  assert.equal(stopLeave(leave, '提前返岗', a, start), false);
  assert.equal(stopLeave(leave, '', admin, start), false);
  assert.equal(stopLeave(leave, '提前返岗', admin, start), true);
  assert.equal(leave.endReason, '提前返岗');
  assert.equal(applyLeaves(data, tasks, start), true);
  assert.equal(data.taskAssignments['FOLLOW-A'].staffRef, 'x');
  assert.equal(set({}), '');
});
test('归档与恢复均要求原因并记录，保留历史，归档中不能批量分配', () => {
  const data = setup();
  const p = data.patients[0];
  p.records.push({ result: 'contacted' });
  assert.equal(changeArchive(p, true, '移交', a, start), false);
  assert.equal(changeArchive(p, true, ' ', admin, start), false);
  assert.equal(changeArchive(p, true, '移交', admin, start), true);
  assert.equal(batchScope(data, tasks, 'admin-patients', ['A', 'B']), null);
  assert.equal(changeArchive(p, false, '', admin, end), false);
  assert.equal(changeArchive(p, false, '重新接收', admin, end), true);
  assert.equal(p.archivedAt, undefined);
  assert.deepEqual(
    p.adminLog.map((r) => r.reason),
    ['移交', '重新接收'],
  );
  assert.deepEqual(p.records, [{ result: 'contacted' }]);
});
