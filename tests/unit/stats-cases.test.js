import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { seedTeamActivity } from '../../src/demo/team-activity.js';
import { metrics } from '../../src/features/coordination/statistics.js';
import { adminQuality } from '../../src/features/coordination/quality67.js';
import { phaseRows } from '../../src/features/recovery/phases.js';
import { respond } from '../../src/features/coordination/work.js';

const now = '2026-12-27T17:00';
function workspace() {
  const data = initialState();
  data.sampleTasksAdded = true;
  const tasks = ['DOC-0005', 'DOC-0007'].map((patientId) => ({
    id: 'SCALE-' + patientId,
    patientId,
    sampleCheck: true,
    reviewed: false,
    category: 'review',
  }));
  data.assessments.push(...tasks);
  return { data, tasks };
}

test('沿用 24 位患者，日、周、月报从同一组办理记录取数，交接处理即时生效', () => {
  const { data, tasks } = workspace();
  const before = data.patients.map((p) => p.id);
  seedTeamActivity(data, now);
  assert.equal(data.patients.length, 24);
  assert.deepEqual(
    data.patients.map((p) => p.id),
    before,
  );
  const events = [];
  const week = metrics(data, tasks, '7', now, (event) => events.push(event));
  for (const k of ['reply', 'review', 'firstPass'])
    assert.deepEqual(week.quality[k], { yes: 1, total: 2 });
  assert.deepEqual([week.timed, week.meanMinutes, week.handoffs], [2, 810, 2]);
  assert.deepEqual(
    events.filter((e) => e.type === 'reply').map((e) => [e.patientId, e.actor, e.hit]),
    [
      ['DOC-0003', '林晓', true],
      ['DOC-0005', '周岚', false],
    ],
  );
  assert.equal(events.length, week.calls + week.quality.reply.total + week.quality.firstPass.total);
  for (const key of ['calls', 'done', 'open', 'overdue'])
    assert.equal(
      week.workload.reduce((sum, row) => sum + row[key], 0),
      week[key],
    );
  const today = metrics(data, tasks, '1', now),
    month = metrics(data, tasks, '30', now);
  assert.ok(today.calls < week.calls && week.calls < month.calls);
  const quality = adminQuality(data, tasks, now, true);
  assert.deepEqual([quality.care.handovers.count, quality.care.handovers.total], [1, 2]);
  assert.deepEqual([quality.followUp.count, quality.followUp.total], [2, 6]);
  const phases = phaseRows(data, now).filter((r) => r.status !== 'upcoming');
  assert.equal(phases.filter((r) => r.inWindow).length, 1);
  assert.equal(phases.find((r) => r.status === 'review').patientId, 'DOC-0015');
  for (const r of phases.filter((r) => r.milestone)) {
    const p = data.patients.find((p) => p.id === r.patientId);
    assert.equal(p.records.find((c) => c.callId === r.milestone.callId).staffRef, r.milestone.staffRef);
  }
  assert.ok(respond(data, tasks[0], { ref: 'team-zhou', name: '周岚' }, 'accept', '', now));
  assert.equal(metrics(data, tasks, '7', now).handoffs, 1);
  const saved = structuredClone(data);
  seedTeamActivity(data, '2027-01-05T18:00');
  assert.deepEqual(data, saved);
});

test('已有演示工作区中停用的成员不再接收新安排', () => {
  const { data } = workspace();
  seedTeamActivity(data, now, new Set(['team-zhou', 'call-xu']));
  assert.ok(data.handledTasks.length > 0);
  assert.ok(data.handledTasks.every((r) => r.actedBy === 'team-lin'));
  assert.ok(
    Object.values(data.taskAssignments).every(
      (r) => !r.handoff && !r.volunteer && r.staffRef !== 'team-zhou',
    ),
  );
  assert.ok(
    data.patients.every(
      (p) => p.phasePlan?.owner !== 'team-zhou' && !p.records.some((r) => r.volunteerRef),
    ),
  );
});

test('普通工作区不插入演示记录，升级演示不覆盖原排班、已处理求助和阶段计划', () => {
  const data = initialState();
  const before = structuredClone(data);
  seedTeamActivity(data, now);
  assert.deepEqual(data, before);
  data.sampleTasksAdded = true;
  data.taskAssignments['FOLLOW-DOC-0002'] = {
    patientId: 'DOC-0002',
    staffRef: 'team-lin',
    operator: '林晓',
  };
  data.serviceRequests.push({ patientId: 'DOC-0003', status: '已完成', history: [] });
  data.patients[15].phasePlan = { id: 'old' };
  seedTeamActivity(data, now);
  assert.equal(data.patients[1].records.length, 1);
  assert.equal(data.taskAssignments['FOLLOW-DOC-0002'].volunteer, undefined);
  assert.equal(data.serviceRequests.filter((r) => r.patientId === 'DOC-0003').length, 1);
  assert.deepEqual(data.patients[15].phasePlan, { id: 'old' });
});
