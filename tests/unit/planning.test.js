import test from 'node:test';
import assert from 'node:assert/strict';
import {
  recurrenceRule,
  projectedDates,
  nextOccurrence,
  scheduleNextRound,
  transferRecurringOwners,
} from '../../src/features/staff/recurrence.js';
import {
  applyCall,
  cancelPlan,
  planCall,
  familyAppointment,
} from '../../src/features/staff/schedule.js';
import { checkCall } from '../../src/features/coordination/work.js';
import { metrics } from '../../src/features/coordination/statistics.js';
import { workloadCsv } from '../../src/features/coordination/quality.js';
const now = '2026-12-26T10:00',
  start = '2026-12-27T09:30';
const actor = { ref: 'team-lin', name: '职员' };
function fresh() {
  const p = { id: 'X', records: [], status: 'pending' };
  planCall(p, { at: start, operator: 'A', now });
  p.recurrence = recurrenceRule(start, 7, '2027-01-10', '记录近况');
  return p;
}

test('周期日历按北京时间跨年展示，预计日期不生成任务，截止当日可执行', () => {
  const p = fresh(),
    copy = structuredClone(p);
  assert.deepEqual(projectedDates(p, '2027-01', now), ['2027-01-03T09:30', '2027-01-10T09:30']);
  assert.deepEqual(p, copy);
  assert.equal(nextOccurrence(p.recurrence, '2027-01-06T08:00'), '2027-01-10T09:30');
  assert.equal(nextOccurrence(p.recurrence, '2027-01-10T09:30'), '');
  for (const n of [0, 1.5, -1, 366, 'hi']) assert.equal(recurrenceRule(start, n, ''), null);
  assert.equal(recurrenceRule(start, 7, '2027-01-02'), null);
  p.recurrence = recurrenceRule('2026-12-31T00:00', 1, '');
  assert.equal(projectedDates(p, '2027-01', now).length, 31);
  p.archivedAt = now;
  assert.deepEqual(projectedDates(p, '2027-01', now), []);
});
test('未接重试不生成新轮，成功后跳过已过期计划，取消后不再重复', () => {
  const p = fresh(),
    id = p.followUp.id;
  applyCall(p, { date: start, result: 'unreachable', nextContact: '2026-12-28T10:00' });
  assert.equal(p.followUp.id, id);
  assert.equal(scheduleNextRound(p, start), null);
  applyCall(p, { date: '2027-01-04T10:00', result: 'contacted' });
  const next = scheduleNextRound(p, '2027-01-04T10:00');
  assert.ok(next && next !== id);
  assert.equal(p.followUp.at, '2027-01-10T09:30');
  assert.equal(familyAppointment(p), null);
  assert.equal(scheduleNextRound(p, '2027-01-04T10:00'), null);
  cancelPlan(p, 'A', now);
  assert.equal(p.recurrence, undefined);
  assert.equal(p.status, 'done');
});
test('志愿者完成随访在审核通过后启动下一轮，仅继承原工作人员', () => {
  const p = fresh(),
    id = p.followUp.id;
  const r = {
    taskId: id,
    callId: 'C',
    volunteerRef: 'V',
    result: 'contacted',
    date: start,
    review: { status: 'pending', history: [] },
  };
  p.records.push(r);
  assert.equal(checkCall(p, r, actor, 'approved', '', start), true);
  assert.notEqual(p.followUp.id, id);
  assert.equal(p.followUp.at, '2027-01-03T09:30');
  const data = {
    patients: [p],
    taskAssignments: { [id]: { staffRef: 'cover', volunteer: { ref: 'V' }, cover: actor } },
  };
  transferRecurringOwners(data, { ref: 'cover', name: '替班' }, [actor]);
  assert.equal(data.taskAssignments[p.followUp.id].staffRef, actor.ref);
  assert.ok(!data.taskAssignments[p.followUp.id].volunteer);
});
test('质量报表按首次决定计时，重审不覆盖退回，缺失时刻排除，导出不含个案原文', () => {
  const at = '2026-12-26T09:30';
  const data = {
    patients: [
      {
        id: 'secret',
        records: [
          {
            date: '2026-12-25T09:29',
            result: 'contacted',
            notes: 'private',
            review: {
              status: 'approved',
              history: [
                { status: 'returned', at },
                { status: 'approved', at: now },
              ],
            },
          },
          {
            date: at,
            result: 'unreachable',
            review: { status: 'approved', history: [{ status: 'approved', at: now }] },
          },
          { date: now, result: 'retry' },
        ],
      },
    ],
    serviceRequests: [
      { createdAt: '2026-12-25T09:30', history: [{ date: at, notes: 'hidden' }, { date: now }] },
      { createdAt: '2026-12-24', history: [{ date: now }] },
    ],
    handledTasks: [],
    taskAssignments: {},
  };
  const x = metrics(data, [], '1', now);
  assert.deepEqual(x.quality, {
    reached: { yes: 1, total: 2 },
    reply: { yes: 1, total: 1 },
    review: { yes: 1, total: 2 },
    firstPass: { yes: 1, total: 2 },
    replyHours: 24,
    reviewHours: 24,
  });
  const csv = workloadCsv(
    x,
    (cn) => cn,
    () => '=alias',
  );
  assert.match(csv, /电话接通率.*50%/);
  assert.match(csv, /'=alias/);
  assert.doesNotMatch(csv, /private|secret|hidden/);
});
