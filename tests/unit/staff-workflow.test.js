import test from 'node:test';
import assert from 'node:assert/strict';
import { assignTask, taskOwner, scopeTasks } from '../../src/features/staff/ownership.js';
import {
  workTime,
  timelineStamp,
  validFuture,
  quickTime,
  dueBucket,
  appointment,
  familyAppointment,
  planCall,
  cancelPlan,
  applyCall,
  followStatus,
  taskTiming,
} from '../../src/features/staff/schedule.js';
import { patientEvents, matchingEvents } from '../../src/features/staff/events.js';

const now = '2026-12-31T23:55';
const tomorrow = '2027-01-01T10:00';
const ms = Date.parse('2026-12-31T15:55:44Z');
const fresh = () => ({ id: 'P', status: 'pending', due: '2026-12-30', records: [] });
const first = { ref: 'ref1', name: '林老师' };
const second = { ref: 'ref2', name: '林老师' };
const draft = { at: tomorrow, operator: '小周', note: '核对时间', now };

test('北京时间的跨年、分钟边界、旧日期和无效输入', () => {
  assert.equal(workTime(ms), now);
  assert.equal(quickTime('tomorrow', ms), tomorrow);
  assert.equal(quickTime('hour', ms), '2027-01-01T00:55');
  assert.equal(timelineStamp('2026/1/2 9:05:01'), '2026-01-02T09:05');
  assert.equal(timelineStamp('2026-12-31T16:01:00.000Z'), '2027-01-01T00:01');
  assert.equal(timelineStamp('2026-12-31 20:15'), '2026-12-31T20:15');
  for (const invalid of ['2027-02-29', '2026-12-31T24:00', '尚未联系', null])
    assert.equal(timelineStamp(invalid), '');
  for (const old of [now, '2026-12-31T23:54', '2027-01-01', '2027-03-32T11:22', ''])
    assert.equal(validFuture(old, now), false);
  assert.ok(validFuture(tomorrow, now));
  assert.equal(dueBucket('', now), 'open');
  assert.equal(dueBucket('2026-12-31', now), 'today');
  assert.equal(dueBucket(now, now), 'today');
  assert.equal(dueBucket('2026-12-31T23:54', now), 'late');
  assert.equal(dueBucket(tomorrow, now), 'later');
  assert.equal(dueBucket(tomorrow, '2027-01-01T10:01'), 'late');
});

test('同名人员按独立标识筛选，旧负责人、停用或未知账号不冒认', () => {
  const data = { taskAssignments: { old: { operator: first.name } } };
  const tasks = ['new', 'old', 'other'].map((id) => ({ id, patientId: 'P' }));
  const members = [first, second];
  assert.equal(assignTask(data, tasks[0], first, first, now), true);
  assert.equal(assignTask(data, tasks[0], first, second, now), false);
  assert.equal(assignTask(data, tasks[2], second, first, now), true);
  const owners = new Map(tasks.map((r) => [r.id, taskOwner(data.taskAssignments, r.id, members)]));
  assert.deepEqual(scopeTasks(tasks, 'mine', first, owners), [tasks[0]]);
  assert.deepEqual(scopeTasks(tasks, 'team', first, owners), tasks);
  assert.deepEqual(scopeTasks(tasks, 'unassigned', first, owners), [tasks[1]]);
  assert.ok(owners.get('old').unresolved);
  assert.ok(taskOwner(data.taskAssignments, 'other', [first]).unresolved);
  const admin = { ref: 'admin', name: '管理' };
  const change = { event: 'reassign', reason: '接替晚班' };
  assert.equal(assignTask(data, tasks[0], second, first, now), false);
  assert.equal(assignTask(data, tasks[0], null, second, now), false);
  assert.equal(
    assignTask(data, tasks[0], second, admin, now, { event: 'reassign', reason: ' ' }),
    false,
  );
  assert.equal(assignTask(data, tasks[0], second, admin, now, change), true);
  assert.equal(assignTask(data, tasks[0], null, admin, now, change), true);
  assert.equal(data.taskAssignments.new.history.length, 3);
  assert.deepEqual(taskOwner(data.taskAssignments, 'new', members), {
    ref: '',
    name: '',
    unresolved: false,
  });
});

test('预约、改期和取消保留原待办，暂停随访的患者不能新约', () => {
  const p = fresh();
  assert.equal(followStatus(p, now), 'overdue');
  assert.equal(planCall(p, { ...draft, at: now }), null);
  assert.deepEqual(p, fresh());
  assert.equal(planCall(p, draft), 'FOLLOW-P');
  assert.equal(followStatus(p, now), 'pending');
  assert.equal(planCall(p, { ...draft, at: '2027-01-02T09:15' }), 'FOLLOW-P');
  assert.equal(p.records.at(-1).previousAt, tomorrow);
  cancelPlan(p, '工作人员', now);
  assert.equal(appointment(p).at, '2026-12-30');
  assert.deepEqual(
    p.records.map((r) => r.action),
    ['add', 'move', 'cancel'],
  );
  for (const status of ['death-reported', 'deceased-verified']) {
    p.vitalStatus = status;
    assert.equal(followStatus(p, now), 'paused');
    assert.equal(planCall(p, draft), null);
    assert.equal(appointment(p), null);
    assert.equal(applyCall(p, { date: now, result: 'contacted' }), null);
  }
  assert.equal(p.records.length, 3);
});

test('只显示约定回拨，兼容旧版自动生成的重试，不改变旧数据或隐藏后来确认的预约', () => {
  const p = fresh();
  for (const kind of ['routine', 'retry', 'records']) {
    planCall(p, { ...draft, kind });
    assert.equal(familyAppointment(p), null);
  }
  applyCall(p, { result: 'unreachable', date: now, nextContact: tomorrow });
  p.followUp.kind = 'callback';
  p.records.at(-1).kind = 'callback';
  const original = structuredClone(p);
  assert.equal(appointment(p).kind, 'retry');
  assert.equal(familyAppointment(p), null);
  assert.deepEqual(p, original);
  planCall(p, { ...draft, kind: 'callback' });
  assert.equal(familyAppointment(p).at, tomorrow);
  delete p.followUp.familyConfirmed;
  assert.equal(familyAppointment(p).at, tomorrow);
  applyCall(p, { result: 'retry', date: now, nextContact: tomorrow });
  assert.equal(familyAppointment(p).at, tomorrow);
  cancelPlan(p, '工作人员', now);
  assert.equal(familyAppointment(p), null);
});

test('未接通沿用原任务，完成并再约产生新任务，下一轮取消回拨不会恢复旧任务', () => {
  const p = fresh();
  const original = planCall(p, draft);
  assert.equal(applyCall(p, { result: 'unreachable', date: now, nextContact: tomorrow }), original);
  assert.equal(appointment(p).kind, 'retry');
  assert.equal(familyAppointment(p), null);
  const result = { result: 'contacted', date: now, nextContact: tomorrow, nextNote: '新一轮' };
  const next = applyCall(p, result);
  assert.equal(result.taskId, original);
  assert.notEqual(next, original);
  assert.equal(appointment(p).note, '新一轮');
  assert.equal(applyCall(p, { result: 'incomplete', date: now, nextContact: tomorrow }), next);
  assert.equal(appointment(p).kind, 'records');
  cancelPlan(p, '小周', now);
  assert.equal(appointment(p).id, next);
  assert.equal(appointment(p).at, now.slice(0, 10));
  applyCall(p, { result: 'contacted', date: now, nextContact: tomorrow });
  cancelPlan(p, '小周', now);
  assert.equal(appointment(p), null);
  assert.equal(p.status, 'done');
  assert.equal(p.records.filter((r) => r.result === 'contacted').length, 2);
});

test('同一患者的手表回拨与常规随访各有时间', () => {
  const p = fresh();
  planCall(p, draft);
  const row = { id: 'WEAR-S-1', patientId: 'P', category: 'contact' };
  const alert = { id: row.id, status: 'retry', nextContact: '2027-01-01 08:00' };
  const data = { patients: [p], careAlerts: [alert] };
  assert.equal(taskTiming(row, data).at, '2027-01-01T08:00');
  assert.equal(taskTiming({ ...row, id: 'FOLLOW-P' }, data).at, tomorrow);
  assert.equal(taskTiming({ ...row, category: 'review' }, data), null);
});

test('时间轴按患者跨日期聚合，不从报告快照、手表提醒或已处理副本重复生成事件', () => {
  const p = fresh();
  const own = { patientId: 'P' };
  const other = { patientId: 'Q' };
  const ui = { t: (cn) => cn, label: (v) => v, nameOf: (v) => v, examinerLabel: () => '' };
  const data = {
    patients: [p, fresh()],
    imaging: {
      visits: [
        { ...own, id: 'v1', date: '2026-10-01' },
        { ...own, id: 'v2', date: '2026-11-01' },
      ],
    },
    informationDrafts: [
      { ...own, visitId: 'v1', mri: 'MRI 记录' },
      { ...own, visitId: 'v2', clinical: '新病历' },
      { ...other, visitId: 'v2', clinical: '不要展示' },
    ],
    informationReports: [
      { ...own, generatedAt: '2026/11/1 19:00:03', version: 1, id: 'R', assessments: [{}] },
    ],
    serviceRequests: [
      {
        ...own,
        type: '求助',
        status: '已完成',
        notes: '何时来电',
        history: [{ date: '2026-11-02', status: '已完成', notes: '收到' }],
      },
    ],
    assessments: [
      { ...own, type: 'SECONDs', date: '2026-10-01', score: 0 },
      { ...own, type: 'CRS-R', date: '2026-10-01', scores: { visual: 2 } },
      { ...other, type: 'SECONDs', score: 8 },
    ],
    careAlerts: [
      {
        ...own,
        id: 'WEAR-S-1',
        deviceId: 'S',
        contactRecords: [{ date: '2026-11-03 10:30', notes: '同意回拨' }],
      },
    ],
    careEvents: [
      { ...own, date: '2026-11-03', episode: 1, deviceId: 'S', type: 'removed' },
      { ...other, deviceId: 'S', type: 'recovered' },
    ],
    handledTasks: [{ ...own, note: '不要展示' }],
    taskAssignments: { 'FOLLOW-P': { ...own, history: [{ at: '2026-11-02', by: '林', to: '周' }] } },
  };
  const rows = patientEvents(data, 'P', ui);
  assert.equal(rows.length, 10);
  assert.equal(rows[0].stamp, '2026-11-03T10:30');
  assert.equal(rows.at(-1).stamp, '');
  assert.equal(matchingEvents(rows, { group: 'watch' }).length, 2);
  assert.equal(
    matchingEvents(rows, { group: 'records', start: '2026-11-01', end: '2026-11-01' }).length,
    2,
  );
  assert.equal(matchingEvents(rows, { group: 'records', query: 'mri' })[0].stamp, '2026-10-01');
  assert.equal(matchingEvents(rows, { group: 'team', query: '电话随访' }).length, 1);
  assert.equal(matchingEvents(rows, { query: '不要展示' }).length, 0);
  assert.equal(matchingEvents(rows, { query: '未齐' }).length, 1);
  assert.equal(matchingEvents(rows, { query: '0 / 8' }).length, 1);
  assert.equal(matchingEvents(rows, { group: 'requests', start: '2026-01-01' }).length, 1);
  assert.deepEqual(patientEvents(data, 'missing', ui), []);
});
