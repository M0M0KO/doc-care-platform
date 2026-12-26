import { staffSections } from '../../config/routes.js';

const staffRoutes = new Set([
  ...staffSections.map(([route]) => route),
  'work-patient',
  'work-database',
  'work-integrations',
]);

export function isManagementRoute(route) {
  return [
    'accounts',
    'account-settings',
    'admin-assistants',
    'admin-settings',
    'admin-team',
    'admin-stats',
    'admin-research',
    'admin-log',
    'admin-patients',
  ].includes(route);
}

const startRoutes = {
  volunteer: 'volunteer-calls',
  admin: 'accounts',
  staff: 'work-today',
  family: 'care-home',
};

export function startRoute(role) {
  return Object.hasOwn(startRoutes, role) ? startRoutes[role] : 'login';
}

export function isFamilyRoute(route) {
  return route.startsWith('care-') || ['my-info', 'my-report'].includes(route);
}

// 路由注册与角色范围分开判断，避免新增页面自动向所有角色开放。
export function canAccessRoute(role, route, routes) {
  if (!role || role === 'volunteer') return route === startRoute(role);
  if (isManagementRoute(route)) return role === 'admin';
  if (!Object.hasOwn(routes, route)) return false;
  if (isFamilyRoute(route)) return role === 'family' || role === 'admin';
  return staffRoutes.has(route) && (role === 'staff' || role === 'admin');
}
