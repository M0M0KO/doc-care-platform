import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { checkCall, offer, respond } from '../../src/features/coordination/work.js';
import { followId } from '../../src/features/staff/schedule.js';
import { saveMilestone, recoverySummary } from '../../src/features/recovery/model.js';
import {
  phaseRows,
  savePhasePlan,
  monthTarget,
  callKey,
  stageWindows,
} from '../../src/features/recovery/phases.js';

const actor = { ref: 'team-lin', name: '林晓' };
const now = '2026-12-26T11:00';
const params = {
  revision: 0,
  owner: actor.ref,
  anchor: 'custom',
  base: '2026-11-26',
  window: 7,
  periods: ['month1', 'month3'],
};
function setup() {
  const data = initialState();
  const p = data.patients[0];
  const save = (change = {}) => savePhasePlan(data, p.id, actor, { ...params, ...change }, [actor], now);
  const rows = (when = now) => phaseRows(data, when, p.id);
  return { data, p, save, rows };
}
const reached = (p, callId, date = now) => ({
  callId,
  patientId: p.id,
  staffRef: actor.ref,
  taskId: followId(p),
  result: 'contacted',
  date,
  notes: 'internal',
});
const values = (row) => ({
  count: 0,
  phase: row.phase,
  owner: row.owner,
  stageId: row.id,
  revision: row.revision,
  expectedCall: callKey(row.call),
  callId: callKey(row.call),
  source: 'team',
  date: row.call?.date.slice(0, 10) || now.slice(0, 10),
  assistance: 'some',
  note: 'internal',
  confirmed: true,
});

test('基准日按自然月处理月底与闰年，年度跟进从第 2 年开始，窗口首尾两日都纳入', () => {
  assert.equal(monthTarget('2024-01-31', 1), '2024-02-29');
  assert.equal(monthTarget('2024-01-31', 3), '2024-04-30');
  assert.equal(monthTarget('2024-02-29', 12), '2025-02-28');
  assert.equal(monthTarget('2025-02-29', 1), '');
  assert.deepEqual(
    stageWindows({ ...params, base: '2024-02-29', periods: ['month12', 'annual'] }, now).map(
      (x) => x.target,
    ),
    ['2025-02-28', '2026-02-28', '2027-02-28'],
  );
  const { save, rows, p } = setup();
  p.followUp = { id: 'series', at: '2026-12-27T09:00' };
  const before = structuredClone(p.followUp);
  assert.deepEqual(rows(), []);
  assert.equal(save({ window: 15 }), 'invalid');
  assert.equal(save({ base: '2026-12-27' }), 'invalid');
  assert.equal(save({ anchor: 'enrolled' }), 'invalid');
  assert.equal(save({ periods: ['month1', 'month1'] }), 'invalid');
  assert.equal(save({ owner: 'other' }), 'invalid');
  assert.equal(save(), '');
  assert.equal(save(), 'stale');
  assert.equal(rows('2026-12-18')[0].status, 'upcoming');
  assert.equal(rows('2026-12-19')[0].status, 'due');
  assert.equal(rows('2027-01-02')[0].status, 'due');
  assert.equal(rows('2027-01-03')[0].status, 'late');
  assert.deepEqual(p.followUp, before);
  assert.equal(save({ revision: 1, window: 0 }), '');
  assert.equal(rows('2026-12-25')[0].open, false);
  assert.equal(rows()[0].open, true);
  assert.equal(rows('2026-12-27')[0].overdue, true);
  assert.equal(p.phasePlan.history.length, 1);
});

test('只匹配本人的有效接通记录，志愿者待审和退回不入结局，审核后仍需核实及单独分享', () => {
  const { data, p, save, rows } = setup();
  assert.equal(save(), '');
  const volunteer = {
    ...reached(p, 'vol'),
    staffRef: '',
    volunteerRef: 'helper',
    review: { status: 'pending', history: [] },
  };
  p.records.push(
    volunteer,
    reached(data.patients[1], 'other'),
    reached(p, 'ahead', '2026-12-26T12:00'),
    { ...reached(p, 'miss'), result: 'unreachable' },
    reached(p, 'conflict'),
    reached(p, 'conflict'),
  );
  assert.equal(rows()[0].call, null);
  assert.equal(checkCall(p, volunteer, actor, 'returned', 'please add', now), true);
  assert.equal(rows()[0].status, 'due');
  assert.equal(checkCall(p, volunteer, actor, 'approved', '', now), true);
  const row = rows()[0];
  assert.equal(row.status, 'review');
  assert.equal(row.call, volunteer);
  assert.deepEqual(recoverySummary(data, p.id).milestones, []);
  const confirm = (patch = {}) => saveMilestone(data, p.id, actor, { ...values(row), ...patch }, now);
  assert.equal(confirm({ confirmed: false }), 'invalid');
  assert.equal(confirm({ date: '2026-12-25' }), 'stale');
  assert.equal(confirm({ callId: 'other' }), 'stale');
  assert.equal(confirm({ brief: 'family' }), 'invalid');
  assert.equal(confirm({ brief: 'family', share: true }), '');
  assert.equal(confirm({ count: 1 }), 'stale');
  assert.equal(rows()[0].status, 'confirmed');
  assert.equal(rows()[0].inWindow, true);
  assert.equal(p.milestones[0].callId, 'vol');
  assert.deepEqual(recoverySummary(data, p.id, true).milestones, [
    { phase: 'month1', date: '2026-12-26', brief: 'family' },
  ]);
  assert.equal(save({ revision: 1, base: '2026-11-25' }), 'locked');
  assert.equal(save({ revision: 1, periods: ['month3'] }), 'locked');
  assert.equal(save({ revision: 1, periods: ['month1', 'annual'] }), '');
  assert.equal(rows()[0].status, 'confirmed');
});

test('多阶段欠访只关联最近阶段，超窗单列，替班或通话变化后必须重开核实', () => {
  const { data, p, save, rows } = setup();
  assert.equal(save({ base: '2026-09-01' }), '');
  const original = values(rows()[1]);
  p.records.push(reached(p, 'late'));
  const first = rows();
  assert.equal(first[0].status, 'late');
  assert.equal(first[0].call, null);
  assert.equal(first[1].call.callId, 'late');
  assert.equal(first[1].overdue, true);
  const stale = values(first[1]);
  const key = 'PHASE-CHECK-' + stale.stageId;
  data.taskAssignments[key] = { staffRef: '' };
  assert.equal(rows()[1].owner, '');
  data.taskAssignments[key].staffRef = 'cover';
  assert.equal(rows()[1].owner, 'cover');
  const confirm = (details) => saveMilestone(data, p.id, actor, details, now);
  assert.equal(confirm(original), 'stale');
  assert.equal(confirm(stale), 'stale');
  const latest = values(rows()[1]);
  assert.equal(confirm(latest), 'access');
  assert.equal(saveMilestone(data, p.id, { ref: 'cover', name: '替班' }, latest, now), '');
  assert.equal(rows()[1].inWindow, false);
  assert.equal(rows()[0].open, true);
  assert.deepEqual(recoverySummary(data, p.id, true).milestones, []);
});

test('明确负责人的阶段待办在接手前后分别授权，单独补记不结清他人任务', () => {
  const { data, p, save, rows } = setup();
  assert.equal(save(), '');
  const other = { ref: 'team-zhou', name: '周岚' };
  const draft = values(rows()[0]);
  const task = { id: 'PHASE-CHECK-' + draft.stageId, patientId: p.id };
  const confirm = (who, info) => saveMilestone(data, p.id, who, info, now);
  assert.equal(confirm(other, draft), 'access');
  data.taskAssignments[task.id] = { staffRef: actor.ref, operator: actor.name, history: [] };
  assert.equal(offer(data, task, other, actor, '换班', now), true);
  assert.equal(confirm(other, draft), 'access');
  assert.equal(confirm(other, { ...draft, owner: other.ref }), 'stale');
  assert.equal(confirm(other, { ...draft, stageId: '', phase: 'other' }), '');
  assert.equal(rows()[0].open, true);
  assert.equal(respond(data, task, other, 'accept', '', now), true);
  const updated = { ...values(rows()[0]), count: 1 };
  assert.equal(confirm(actor, updated), 'access');
  assert.equal(confirm(other, updated), '');
  assert.equal(p.milestones.at(-1).staffRef, other.ref);
});

test('到期未接通不会签发，兼容旧版工作人员电话，归档、死亡待核实、请假及跨患者均受限', () => {
  const { data, p, save, rows } = setup();
  assert.equal(save(), '');
  const stale = values(rows()[0]);
  const call = reached(p, undefined);
  delete call.patientId;
  p.records.push(call);
  assert.equal(callKey(rows()[0].call), followId(p) + '@' + now);
  assert.equal(saveMilestone(data, p.id, actor, stale, now), 'stale');
  const latest = values(rows()[0]);
  assert.equal(saveMilestone(data, data.patients[1].id, actor, latest, now), 'stale');
  data.staffLeaves = [{ fromRef: actor.ref, start: '2026-12-22T10:00', end: '2026-12-27T10:00' }];
  assert.equal(save({ revision: 1 }), 'access');
  assert.equal(saveMilestone(data, p.id, actor, latest, now), 'access');
  data.staffLeaves = [];
  p.archivedAt = now;
  assert.deepEqual(rows(), []);
  delete p.archivedAt;
  p.vitalStatus = 'death-reported';
  assert.deepEqual(rows(), []);
  assert.equal(saveMilestone(data, p.id, actor, latest, now), 'access');
});
