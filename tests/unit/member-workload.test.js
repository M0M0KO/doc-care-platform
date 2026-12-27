import test from 'node:test';
import assert from 'node:assert/strict';
import { memberWork } from '../../src/features/coordination/member-work.js';
import { metrics } from '../../src/features/coordination/statistics.js';
import { respond } from '../../src/features/coordination/work.js';

const now = '2026-12-27T17:00';
const first = { ref: 'team-1', name: '同名' };
const second = { ref: 'team-2', name: '同名' };
const caller = { ref: 'call-1', name: '志愿者', assigned: ['a', 'b', 'c', 'd'] };
const task = { id: 'FOLLOW-a', patientId: 'a', category: 'contact' };
function sample() {
  return {
    patients: [
      { id: 'a', due: '2026-12-26', records: [] },
      { id: 'b', coordinator: first, records: [] },
      { id: 'c', coordinator: first, archivedAt: now, records: [] },
      { id: 'd', coordinator: second, volunteerScope: { [caller.ref]: false }, records: [] },
    ],
    serviceRequests: [],
    handledTasks: [],
    taskAssignments: {
      [task.id]: {
        patientId: 'a',
        operator: first.name,
        staffRef: first.ref,
        handoff: {
          from: first.name,
          to: second.name,
          toRef: second.ref,
          reason: '轮班',
          at: '2026-12-27T14:00',
        },
      },
    },
  };
}
test('同名成员按账号区分，交接确认后才转移患者和待办，归档患者不计入当前负责', () => {
  const data = sample();
  const rows = (member) => memberWork(data, [task], member, '1', now);
  const owner = rows(first);
  assert.deepEqual(owner.patients, [
    { patientId: 'a', status: 'following' },
    { patientId: 'b', status: 'coordinator' },
  ]);
  assert.equal(owner.open.length, 1);
  assert.equal(owner.open[0].overdue, true);
  assert.equal(rows(second).open.length, 0);
  assert.equal(rows(second).incoming[0].late, true);
  assert.equal(respond(data, task, second, 'accept', '', now), true);
  assert.equal(rows(first).open.length, 0);
  assert.deepEqual(
    rows(first).patients.map((p) => p.patientId),
    ['b'],
  );
  assert.equal(rows(second).open.length, 1);
  assert.equal(rows(second).incoming.length, 0);
});
test('办结按实际经办人和任务去重，通话按拨打人计入北京时间所选日期，汇总与明细一致', () => {
  const data = sample();
  const entry = { id: 'r', patientId: 'c', at: '2026-12-26T16:01Z', actedBy: first.ref };
  data.handledTasks.push(
    entry,
    { ...entry },
    { ...entry, id: 'old', at: '2026-12-26T15:59Z' },
    { ...entry, id: 'other', actedBy: second.ref },
  );
  data.patients[0].records.push(
    {
      result: 'contacted',
      staffRef: first.ref,
      volunteerRef: caller.ref,
      date: now,
      review: { status: 'approved', history: [] },
    },
    { result: 'unreachable', staffRef: first.ref, date: now },
    { result: 'retry', staffRef: first.ref, date: '2026-12-27T17:05' },
  );
  const summary = metrics(data, [task], '1', now).workload;
  for (const who of [first, second, caller]) {
    const details = memberWork(data, [task], who, '1', now);
    const aggregate = summary.find((r) => r.id === who.ref);
    assert.equal(details.calls.length, aggregate.calls);
    assert.equal(details.done.length, aggregate.done);
    assert.equal(details.open.length, aggregate.open);
    assert.equal(details.open.filter((r) => r.overdue).length, aggregate.overdue);
  }
  const staff = memberWork(data, [task], first, '1', now);
  assert.deepEqual(
    staff.done.map((r) => r.id),
    ['r'],
  );
  assert.deepEqual(
    staff.calls.map((c) => c.result),
    ['unreachable'],
  );
  assert.equal(memberWork(data, [task], first, '7', now).done.length, 2);
});
test('志愿者只显示有效授权范围，退回补充跨日期留在待办，待审核与可认领不计入待办', () => {
  const data = sample();
  const call = {
    volunteerRef: caller.ref,
    result: 'contacted',
    date: '2026-12-20',
    review: { status: 'returned', history: [] },
  };
  data.patients[0].records.push(call);
  data.patients[3].records.push({ ...call, review: { ...call.review } });
  const details = () => memberWork(data, [{ ...task, category: 'review' }], caller, '1', now);
  data.taskAssignments[task.id].volunteer = caller;
  assert.deepEqual(details().patients, [
    { patientId: 'a', status: 'returned' },
    { patientId: 'b', status: 'available' },
  ]);
  assert.equal(details().calls.length, 0);
  assert.deepEqual(
    details().open.map((r) => r.patientId),
    ['a'],
  );
  call.review.status = 'pending';
  assert.equal(details().open.length, 0);
  assert.equal(details().patients[0].status, 'pending');
});
