import test from 'node:test';
import assert from 'node:assert/strict';
import { readSurvey, surveyText, validSurvey } from '../../src/features/volunteer/survey.js';
import {
  assignedCaller,
  claimVolunteerCall,
  checkCall,
  delegate,
  recordVolunteerCall,
  returnVolunteerCall,
  volunteerTasks,
} from '../../src/features/coordination/work.js';
import { appointment } from '../../src/features/staff/schedule.js';
import { recurrenceRule } from '../../src/features/staff/recurrence.js';

const zh = (cn) => cn;
const en = (_, english) => english;
const now = '2026-12-26T10:00';
const next = '2026-12-27T13:30';
const caller = { ref: 'c1', name: '示例志愿者', assigned: ['P1'] };
const staff = { ref: 's1', name: '示例员工' };
function setup(result = 'contacted') {
  const p = { id: 'P1', status: 'pending', due: now.slice(0, 10), records: [] };
  const data = { patients: [p], taskAssignments: {} };
  const r = {
    result,
    callId: 'C1',
    patientId: p.id,
    volunteerRef: caller.ref,
    date: now,
    ...(result !== 'contacted' && { nextContact: next }),
  };
  assert.ok(claimVolunteerCall(data, p, caller, now));
  return { data, p, r };
}

test('按通话结果保留适用选项，未问、不知道和没有记录分别处理', () => {
  const values = {
    contact: 'family',
    careSetting: 'unknown',
    change: 'notAsked',
    unreachableReason: 'busy',
    callbackReason: 'absent',
  };
  const get = (key) => values[key];
  const survey = readSurvey('contacted', get);
  assert.deepEqual(survey, {
    version: 1,
    contact: 'family',
    careSetting: 'unknown',
    change: 'notAsked',
  });
  assert.deepEqual(readSurvey('unreachable', get), { version: 1, unreachableReason: 'busy' });
  assert.deepEqual(readSurvey('retry', get), {
    version: 1,
    contact: 'family',
    callbackReason: 'absent',
  });
  assert.equal(
    readSurvey('contacted', () => ''),
    undefined,
  );
  assert.equal(surveyText({ result: 'contacted', notes: '家中' }, zh), '');
  const r = { result: 'contacted', survey };
  assert.match(surveyText(r, zh), /家属.*不知道.*未问/);
  assert.match(surveyText(r, en), /Family member.*Unknown.*Not asked/);
  assert.doesNotMatch(surveyText(r, zh), /主要需求|未接通/);
});

test('拒绝不适用字段、任意文字和错误版本，不修改通话或计划', () => {
  const { data, p, r } = setup('unreachable');
  for (const survey of [
    null,
    {},
    { version: 1 },
    { version: 1, contact: 'family' },
    { version: 1, unreachableReason: '私密内容' },
    { version: 1, unreachableReason: 'busy', name: '额外字段' },
    { version: 2, unreachableReason: 'busy' },
  ]) {
    assert.equal(validSurvey(r.result, survey), false);
    assert.equal(recordVolunteerCall(data, p, { ...r, survey }, caller), false);
  }
  assert.deepEqual(p.records, []);
  assert.equal(p.followUp, undefined);
  assert.equal(volunteerTasks(data).length, 0);
});

test('退回后追加结构化更正，原记录保持不变，审核通过后才生成下一轮', () => {
  const { data, p, r } = setup();
  p.recurrence = recurrenceRule(now, 7, '');
  r.survey = { version: 1, contact: 'family', careSetting: 'unknown', change: 'same' };
  const original = { ...r.survey };
  const update = { version: 1, careSetting: 'home', support: 'report' };
  assert.ok(recordVolunteerCall(data, p, r, caller));
  assert.ok(checkCall(p, r, staff, 'returned', '请确认照护地点', now));
  assert.equal(
    checkCall(p, r, caller, 'resubmit', '', now, { version: 1, callbackReason: 'busy' }),
    false,
  );
  assert.equal(checkCall(p, r, { ...caller, ref: 'other' }, 'resubmit', '', now, update), false);
  assert.ok(checkCall(p, r, caller, 'resubmit', '', now, update));
  assert.deepEqual(r.survey, original);
  assert.deepEqual(r.review.history.at(-1).survey, update);
  assert.match(surveyText(r, zh), /家属.*家中.*没有明显变化.*报告解读/);
  assert.doesNotMatch(surveyText(r, zh), /不知道/);
  assert.equal(p.followUp, undefined);
  assert.equal(checkCall(p, r, staff, 'approved', '', now, update), false);
  assert.ok(checkCall(p, r, staff, 'approved', '', now));
  assert.equal(appointment(p).at, '2027-01-02T10:00');
  assert.notEqual(appointment(p).id, r.taskId);
  assert.equal(volunteerTasks(data).length, 0);
});

test('未接通与约好回拨分别保存，审核不会替换本轮计划', () => {
  for (const [result, answers, kind] of [
    ['unreachable', { unreachableReason: 'noAnswer' }, 'retry'],
    ['retry', { contact: 'carer', callbackReason: 'busy' }, 'callback'],
  ]) {
    const { data, p, r } = setup(result);
    p.recurrence = recurrenceRule(now, 7, '');
    r.survey = { version: 1, ...answers };
    assert.ok(recordVolunteerCall(data, p, r, caller));
    assert.ok(checkCall(p, r, staff, 'approved', '', now));
    assert.equal(appointment(p).kind, kind);
    assert.equal(appointment(p).at, next);
    assert.equal(appointment(p).id, r.taskId);
  }
});

test('归档后隐藏审核任务，阻止认领、派单、提交、退回和审核，原记录不删除', () => {
  const { data, p, r } = setup();
  assert.ok(recordVolunteerCall(data, p, r, caller));
  assert.ok(checkCall(p, r, staff, 'returned', '待补充', now));
  p.archivedAt = now;
  assert.equal(volunteerTasks(data).length, 0);
  assert.equal(checkCall(p, r, caller, 'resubmit', '补充资料', now), false);
  assert.equal(checkCall(p, r, staff, 'approved', '', now), false);
  assert.equal(p.records.length, 1);
  assert.equal(r.review.status, 'returned');
  const fresh = setup();
  fresh.p.archivedAt = now;
  assert.equal(assignedCaller(fresh.data, fresh.p, caller), false);
  assert.equal(returnVolunteerCall(fresh.data, fresh.p, caller, '退回'), false);
  assert.equal(recordVolunteerCall(fresh.data, fresh.p, fresh.r, caller), false);
  fresh.data.taskAssignments = {};
  assert.equal(claimVolunteerCall(fresh.data, fresh.p, caller), false);
  assert.equal(delegate(fresh.data, { id: 'FOLLOW-P1', patientId: 'P1' }, caller, staff), false);
});
