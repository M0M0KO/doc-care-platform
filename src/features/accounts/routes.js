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
  if (role === 'admin' && ['accounts', 'account-settings'].includes(route)) return true;
  if (!Object.hasOwn(routes, route)) return false;
  if (isFamilyRoute(route)) return role === 'family' || role === 'admin';
  return route.startsWith('work-') && (role === 'staff' || role === 'admin');
}
