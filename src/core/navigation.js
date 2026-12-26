import { legacyHooks } from './hooks.js';

const routeNames = {
  overview: '平台总览',
  patients: '患者档案',
  followup: '随访管理',
  devices: '设备中心',
  assistant: '服务助手',
  architecture: '软硬件架构',
  budget: '资源与预算',
};
function currentRoute() {
  return location.hash.slice(1) || 'overview';
}
function navigate(route) {
  if (currentRoute() === route) legacyHooks.render();
  else location.hash = route;
}

export { currentRoute, routeNames, navigate };
