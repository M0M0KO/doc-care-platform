import assert from 'node:assert/strict';
import test from 'node:test';
import { canAccessRoute, startRoute } from '../../src/features/accounts/routes.js';

const routes = {
  'care-home': true,
  'my-info': true,
  'my-report': true,
  'work-today': true,
  'work-patients': true,
  'work-reports': true,
  'admin-report': true,
  'work-calls': true,
  'work-requests': true,
  'work-records': true,
  'work-history': true,
  'work-watch': true,
  'work-integrations': true,
  'work-database': true,
  'work-agent-structure': true,
  'work-settings': true,
  'work-unknown': true,
  budget: true,
};
const work = [
  'work-today',
  'work-patients',
  'work-calls',
  'work-requests',
  'work-watch',
  'work-records',
  'work-reports',
  'work-history',
  'work-integrations',
  'work-database',
];
const accessible = {
  '': ['login'],
  family: ['care-home', 'my-info', 'my-report'],
  volunteer: ['volunteer-calls'],
  staff: work,
  admin: [
    'accounts',
    'account-settings',
    'care-home',
    'my-info',
    'my-report',
    ...work,
    'admin-settings',
    'admin-assistants',
    'admin-team',
    'admin-patients',
    'admin-stats',
    'admin-research',
    'admin-log',
  ],
};

test('每个角色进入自己的首页，其他页面需符合角色和注册范围', () => {
  const names = new Set([
    ...Object.values(accessible).flat(),
    'admin-reports',
    'admin-report',
    'budget',
    'work-unknown',
    'work-agent-structure',
    'work-settings',
    'care-unknown',
    'constructor',
  ]);
  for (const [role, expected] of Object.entries(accessible)) {
    assert.equal(startRoute(role), expected[0]);
    for (const name of names) {
      assert.equal(canAccessRoute(role, name, routes), expected.includes(name), role + ' / ' + name);
    }
  }
});

test('未知身份不获得工作人员入口', () => {
  assert.equal(startRoute('unknown'), 'login');
  assert.equal(canAccessRoute('unknown', 'work-today', routes), false);
});
