import test from 'node:test';
import assert from 'node:assert/strict';
import { workTime } from '../../src/features/staff/schedule.js';
import {
  addCareItem,
  checklistDays,
  removeCareItem,
  setCareItem,
} from '../../src/features/family/checklist.js';

const date = '2026-12-26',
  now = date + 'T23:59';
const first = { patientId: 'A', date };
const plan = { ...first, id: 'P1', title: '整理资料', time: '12:00', completed: false };
const empty = () => ({ personalCarePlans: [], dailyCareRecords: [] });

test('清单按患者和日期合并计划、观察和自定义事项，按计划时间排列且只读时不改写原始数据', () => {
  const p = { id: 'A' };
  const data = {
    personalCarePlans: [
      plan,
      { ...plan, id: 'P2', time: '09:00', completed: true, completionSource: '工作人员记录完成' },
      { ...plan, id: 'P3', patientId: 'B' },
      { ...plan, id: 'P4', date: '2026-12-27' },
    ],
    dailyCareRecords: [
      first,
      first,
      { ...first, date: '2026-12-23' },
      { patientId: 'B', date: '2026-12-24' },
    ],
  };
  const original = structuredClone(data);
  const [day, past, extra] = checklistDays(data, p, date);
  assert.deepEqual(
    day.rows.map((row) => row.key),
    ['plan-P2', 'plan-P1', 'observe'],
  );
  assert.equal(day.done, 2);
  assert.equal(day.rows.at(-1).notes, 2);
  assert.equal(past.date, '2026-12-23');
  assert.equal(past.done, 1);
  assert.equal(extra, undefined);
  assert.equal(setCareItem(data, p, date, 'plan-P2', false, now), false);
  assert.equal(setCareItem(data, p, date, 'plan-P3', true, now), false);
  assert.equal(setCareItem(data, p, date, 'plan-P4', true, now), false);
  assert.equal(setCareItem(data, p, date, 'observe', false, now), false);
  assert.deepEqual(data, original);
  assert.deepEqual(p, { id: 'A' });
});

test('逐项完成及撤销同步原计划，手动勾选观察不会生成虚构日记', () => {
  const p = { id: 'A' };
  const task = { ...plan };
  const data = { ...empty(), personalCarePlans: [task] };
  assert.equal(addCareItem(p, date, ' 复诊问题 ', now), true);
  const key = 'item-' + p.dailyCare[0].items[0].id;
  const change = (key, done) => setCareItem(data, p, date, key, done, now);
  for (const id of ['plan-P1', 'observe', key]) assert.equal(change(id, true), true);
  assert.equal(removeCareItem(p, date, key, now), false);
  assert.equal(task.completedAt, now);
  assert.equal(task.completionSource, '家属记录完成');
  assert.equal(checklistDays(data, p, date)[0].done, 3);
  assert.equal(checklistDays(data, { id: 'B' }, date)[0].rows.length, 1);
  assert.equal(change('item-unknown', true), false);
  for (const id of ['plan-P1', 'observe', key]) assert.equal(change(id, false), true);
  assert.equal(checklistDays(data, p, date)[0].done, 0);
  assert.equal(removeCareItem(p, date, 'plan-P1', now), false);
  assert.equal(removeCareItem(p, date, key, now), true);
  assert.equal(checklistDays(data, p, date)[0].rows.length, 2);
  assert.deepEqual(task, plan);
  assert.deepEqual(data.dailyCareRecords, []);
});

test('北京时间午夜换日，不接受昨日输入或昨日标记，历史记录保留且新一天可以重用名称', () => {
  const p = { id: 'A' },
    data = empty();
  const before = workTime(Date.parse('2026-12-26T15:59:59Z'));
  const after = workTime(Date.parse('2026-12-26T16:00Z'));
  const next = '2026-12-27';
  assert.equal(addCareItem(p, date, '回看记录', before), true);
  assert.equal(addCareItem(p, date, ' 回看记录 ', before), false);
  assert.equal(addCareItem(p, date, ' ', before), false);
  assert.equal(addCareItem(p, date, '字'.repeat(81), before), false);
  assert.equal(addCareItem(p, date, '跨天误录', after), false);
  assert.equal(addCareItem(p, next, '回看记录', after), true);
  const key = 'item-' + p.dailyCare[0].items[0].id;
  assert.equal(setCareItem(data, p, date, key, true, before), true);
  assert.equal(setCareItem(data, p, date, key, false, after), false);
  assert.equal(setCareItem(data, p, next, key, false, after), false);
  assert.deepEqual(
    checklistDays(data, p, next).map((d) => [d.date, d.done]),
    [
      [next, 0],
      [date, 1],
    ],
  );
});

test('归档后可查看原清单，不能添加或变更任务', () => {
  const p = { id: 'A', archivedAt: now };
  const data = { ...empty(), personalCarePlans: [{ ...plan }] };
  assert.equal(addCareItem(p, date, '测试', now), false);
  assert.equal(setCareItem(data, p, date, 'observe', true, now), false);
  assert.equal(setCareItem(data, p, date, 'plan-P1', true, now), false);
  assert.equal(checklistDays(data, p, date)[0].rows.length, 2);
  assert.equal(p.dailyCare, undefined);
});
