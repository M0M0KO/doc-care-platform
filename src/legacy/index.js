// 原有工具在模块加载时注册页面和表单。保留顺序，所有模块就绪后再启动一次。
import { renderPage } from './dashboard.js';
import './care.js';
import './imaging.js';
import './reports.js';
import { configureInterfaceShell, preparePortal } from './portal.js';
import { resolveStaffRoute, refreshStaffNavigation } from './staff.js';
import { refreshCompanionNavigation } from './companion.js';
import './professional.js';
import './uploads.js';
import { refreshAccessibility } from './journey.js';
import { legacyHooks } from '../core/hooks.js';
import { enrichUsabilityState } from '../data/defaults.js';
import { persistState, state } from '../data/store.js';

export function saveWorkspace() {
  persistState(legacyHooks.toast);
  legacyHooks.updateNavCount();
}

export function initializeWorkspace() {
  configureInterfaceShell();
  refreshAccessibility();
  saveWorkspace();
}

// 登录与权限检查由 app/shell.js 统一处理，通过后才绘制工作区。
export function renderWorkspace() {
  enrichUsabilityState(state);
  resolveStaffRoute();
  preparePortal();
  renderPage();
  refreshStaffNavigation();
  refreshCompanionNavigation();
  refreshAccessibility();
}
