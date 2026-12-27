import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { seedTeamCalls } from '../../src/demo/team-calls.js';
import { metrics } from '../../src/features/coordination/statistics.js';
import {
  canClaimVolunteerCall,
  assignedCaller,
  volunteerSample,
} from '../../src/features/coordination/work.js';
import { defaultStaffRef, secondStaffRef } from '../../src/features/staff/ownership.js';
import { appointment, followId, followStatus, planCall } from '../../src/features/staff/schedule.js';
import { latestSurvey } from '../../src/features/volunteer/survey.js';

const now = '2026-12-27T16:00';
const xu = { ref: volunteerSample, assigned: ['DOC-0001', 'DOC-0002'] };
function demo() {
  const data = initialState();
  data.sampleTasksAdded = true;
  const callback = data.patients[5];
  planCall(callback, {
    now,
    at: '2026-12-28T10:00',
    kind: 'callback',
    note: '家属希望上午联系，确认评估资料。',
    operator: '周岚',
  });
  for (const i of [0, 1, 5]) {
    const p = data.patients[i];
    data.taskAssignments[followId(p)] = {
      patientId: p.id,
      staffRef: i === 0 ? defaultStaffRef : secondStaffRef,
      operator: i === 0 ? '林晓' : '周岚',
      updatedAt: now,
    };
  }
  return data;
}

test('上轮审核及补正写入患者和成员记录，当前受派电话与上轮分开', () => {
  const data = demo();
  const [first, second, , , missed, callback] = data.patients;
  const existing = structuredClone(callback.followUp);
  seedTeamCalls(data, now);
  assert.equal(data.patients.length, 24);
  assert.equal(canClaimVolunteerCall(data, first, xu, now), true);
  assert.equal(assignedCaller(data, second, xu, now), true);
  assert.deepEqual(
    second.records.at(-1).review.history.map((h) => h.status),
    ['returned', 'resubmit', 'approved'],
  );
  assert.equal(latestSurvey(second.records.at(-1)).change, 'same');
  const tasks = [first, second, missed, callback].map((p) => ({
    id: followId(p),
    patientId: p.id,
    category: 'contact',
  }));
  for (const h of data.handledTasks) {
    const p = data.patients.find((row) => row.id === h.patientId);
    const call = p.records.find((r) => r.taskId === h.id);
    assert.equal(call.result, 'contacted');
    assert.equal(data.taskAssignments[h.id].staffRef, h.actedBy);
    assert.equal(
      tasks.some((row) => row.id === h.id),
      false,
    );
    if (call.volunteerRef) assert.equal(data.taskAssignments[h.id].volunteer.ref, call.volunteerRef);
  }
  assert.equal(appointment(missed).kind, 'retry');
  assert.equal(followStatus(missed, now), 'overdue');
  assert.equal(data.taskAssignments[followId(missed)], undefined);
  assert.deepEqual(callback.followUp, existing);
  assert.equal(callback.records[1].nextContact, existing.at);
  const week = metrics(data, tasks, '7', now);
  assert.deepEqual(week.quality.reached, { yes: 5, total: 6 });
  assert.deepEqual(week.quality.review, { yes: 1, total: 2 });
  assert.deepEqual(week.quality.firstPass, { yes: 1, total: 2 });
  assert.equal(week.workload.find((r) => r.id === volunteerSample).delegated, 1);
  assert.equal(week.closedCalls, 4);
  assert.equal(metrics(data, tasks, '30', now).closedCalls, 5);
  const snapshot = structuredClone(data);
  seedTeamCalls(data, '2026-12-28T16:00');
  assert.deepEqual(data, snapshot);
});

test('原有改派、预约、已修改档案和新增记录都不被演示数据覆盖', () => {
  const data = demo();
  const [first, second, , , missed, callback] = data.patients;
  data.taskAssignments[followId(first)].history = [{ event: 'accept' }];
  data.taskAssignments[followId(second)].volunteer = { ref: 'other' };
  missed.records.push({ text: '保留此记录' });
  callback.followUp.note = '已修改的预约';
  data.patients[12].records[0].text = '已修改';
  data.patients[13].archivedAt = now;
  data.patients[14].followTaskId = 'new';
  const snapshot = structuredClone(data);
  seedTeamCalls(data, now);
  assert.deepEqual(data, snapshot);
});
