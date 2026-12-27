import test from 'node:test';
import assert from 'node:assert/strict';
import { sidebarActivity } from '../../src/features/navigation/activity.js';

const today = '2028-03-02';
const empty = [0, 0, 0, 0, 0, 0, 0];

test('家属仅统计绑定患者新增的照护记录，按北京时间跨月和闰日分组', () => {
  const state = {
    dailyCareRecords: [
      { patientId: 'A', date: '2028-02-24' },
      { patientId: 'A', date: '2028-02-25' },
      { patientId: 'A', date: '2028-02-26' },
      { patientId: 'A', date: '2028-01-01', createdAt: '2028-02-29T15:59:00Z' },
      { patientId: 'A', createdAt: '2028-02-29T16:00:00Z' },
      { patientId: 'A', createdAt: '2028/3/1 12:30:00' },
      { patientId: 'A', date: today },
      { patientId: 'A', date: '2028-03-03' },
      { patientId: 'B', date: today },
      { date: today },
    ],
  };
  assert.deepEqual(sidebarActivity(state, 'family', 'A', today), {
    label: ['新增照护记录', 'New care notes'],
    values: [1, 1, 0, 0, 1, 2, 1],
  });
  assert.deepEqual(sidebarActivity(state, 'family', '', today).values, empty);
  assert.deepEqual(sidebarActivity(state, 'family', undefined, today).values, empty);
});

test('工作人员统计团队通话及预约变更，按操作日计入，排除建档和预定日', () => {
  const state = {
    patients: [
      { id: 'A', records: [{ date: today, text: '建档' }, { date: today, result: 'contacted' }] },
      {
        id: 'B',
        records: [
          { date: '2028-02-29', type: 'appointment', scheduledAt: today },
          { date: today, result: 'unreachable' },
        ],
      },
    ],
    serviceRequests: [{ createdAt: today }],
  };
  assert.deepEqual(sidebarActivity(state, 'staff', 'A', today), {
    label: ['随访动态', 'Follow-up activity'],
    values: [0, 0, 0, 0, 1, 0, 2],
  });
});

test('管理员跨年统计新求助，后续回复不会再次计入，异常日期跳过', () => {
  const state = {
    serviceRequests: [
      { createdAt: '2027-12-27', history: [{ date: '2028-01-02' }] },
      { date: '2028-01-01' },
      { date: '2027-12-32' },
      {},
    ],
  };
  assert.deepEqual(sidebarActivity(state, 'admin', '', '2028-01-02'), {
    label: ['新增求助', 'New requests'],
    values: [1, 0, 0, 0, 0, 1, 0],
  });
  assert.deepEqual(sidebarActivity(state, 'admin', '', '2027-12-32').values, empty);
});

test('空工作区和无侧栏权限的身份均返回七天零值', () => {
  for (const role of ['family', 'staff', 'admin']) {
    assert.deepEqual(sidebarActivity({}, role, 'A', today).values, empty);
  }
  const state = {
    serviceRequests: [{ createdAt: today }],
    dailyCareRecords: [{ patientId: 'A', date: today }],
  };
  for (const role of ['volunteer', '', 'constructor']) {
    assert.deepEqual(sidebarActivity(state, role, 'A', today).values, empty);
  }
});
