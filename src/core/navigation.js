import { legacyHooks } from './hooks.js';
import { workspacePanelIds } from '../config/panels.js';

const routeNames = {
  overview: '平台总览',
  patients: '患者档案',
  followup: '随访管理',
  devices: '设备中心',
  assistant: '服务助手',
  architecture: '软硬件架构',
  budget: '资源与预算',
};
// Only these subpages inherit the parent route's role checks.
const panels = {
  ...workspacePanelIds,
  'volunteer-calls': ['today', 'people', 'history'],
  'admin-stats': ['quality', 'current', 'workload'],
  'admin-research': ['overview', 'sites', 'cohort', 'activity'],
  'admin-assistants': ['staff', 'family', 'volunteer'],
  'admin-settings': ['reminders', 'limits', 'api', 'sync'],
  'admin-team': ['members', 'assign'],
};
function routeFor(path) {
  const [route, panel, extra] = path.split('/');
  return extra === undefined && Object.hasOwn(panels, route) && panels[route].includes(panel)
    ? route
    : path;
}
function currentRoute() {
  return routeFor(location.hash.slice(1) || 'overview');
}
function currentPanel() {
  const route = currentRoute();
  return Object.hasOwn(panels, route) ? location.hash.split('/')[1] || panels[route][0] : '';
}
function panelPath(route, panel) {
  return panel === panels[route][0] ? route : route + '/' + panel;
}
function navigate(route) {
  if ((location.hash.slice(1) || 'overview') === route) legacyHooks.render();
  else location.hash = route;
}

export { currentRoute, routeNames, navigate, routeFor, currentPanel, panelPath };
