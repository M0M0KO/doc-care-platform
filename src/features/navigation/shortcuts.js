import { currentRoute, currentPanel, panelPath } from '../../core/navigation.js';
import { state } from '../../data/store.js';

import { familyPanels, staffPanels } from '../../config/panels.js';
import { patientSections, staffSection, titles } from '../../config/routes.js';
import { agentDefinitions } from '../../../scripts/care-agents.mjs';

const assistantRoles = [
  ['staff', '工作人员', 'Staff', 'staff'],
  ['family', '家属', 'Family', 'family'],
  ['volunteer', '志愿者', 'Volunteers', 'phone'],
].map(([role, ...labels]) => [
  role,
  ...labels,
  Object.values(agentDefinitions).filter((agent) => agent.role === role).length,
]);

// Both the rail and the compact switcher resolve the same permitted destinations.
function pageLinks(ui, role) {
  const route = currentRoute();
  const isStaff = role === 'staff';
  const patientId = state.staffWorkspace?.patientId;
  const hasPatient = !isStaff || state.patients.some((p) => !p.archivedAt);
  const entries = Object.entries(isStaff ? staffPanels : familyPanels);
  const links = {};
  for (const [parent, items] of entries) {
    if (!hasPatient && ['work-records', 'work-reports'].includes(parent)) continue;
    links[parent] = items
      .filter(([id]) => {
        if (id === 'ask') return ui.role() === 'staff' && ui.canAskAboutPatient(patientId);
        return id !== 'stats' || ui.role() === 'staff';
      })
      .map(([id, zh, en, symbol, standalone]) => {
        const target = standalone || panelPath(parent, id);
        const here = standalone ? route === standalone : route === parent && currentPanel() === id;
        return [
          id,
          zh,
          en,
          symbol,
          () => {
            if (!here) ui.show(target);
          },
          here,
        ];
      });
  }
  return links;
}

export function installPageSwitcher(ui) {
  const { t, action, btn, h } = ui;
  const group = () => {
    const route = currentRoute();
    const parent = route === 'care-learning' ? 'care-assistant' : staffSection(route);
    const role = ui.staff() ? 'staff' : 'family';
    return { parent, role };
  };
  ui.handlers.panel = (id) => {
    const { parent, role } = group();
    if (ui.role() !== role && ui.role() !== 'admin') return;
    pageLinks(ui, role)[parent]?.find((entry) => entry[0] === id)?.[4]();
  };
  // Keep the live form in place when the rail is collapsed or a phone rotates.
  return (main, railVisible) => {
    const { parent, role } = group();
    const container = main.querySelector('.v-area.v-' + currentRoute());
    if (!container) return '';
    const items = pageLinks(ui, role)[parent];
    if (!items || items.length < 2) return '';
    const selected = items.find((item) => item[5]);
    const existing = container.querySelector(':scope > .page-switcher');
    if (railVisible) existing?.remove();
    else if (!existing) {
      const label = h(t(...titles[parent]));
      const controls = items.map(([id, zh, en, symbol, , here]) =>
        btn(
          symbol,
          t(zh, en),
          action('panel', id) + (here ? ' aria-current="page"' : ''),
          here ? 'solid' : 'soft',
        ),
      );
      const nav =
        '<nav class="page-switcher v-row" aria-label="' + label + '">' + controls.join('') + '</nav>';
      const first = container.firstElementChild;
      if (first?.matches('h1') || first?.querySelector('h1')) first.insertAdjacentHTML('afterend', nav);
      else container.insertAdjacentHTML('afterbegin', nav);
    }
    return selected ? t(selected[1], selected[2]) : '';
  };
}

// Once the list or a file is open, its live tabs move into this branch.
function patientLinks(choose) {
  if (['admin-patients', 'work-patients', 'work-patient'].includes(currentRoute())) return [];
  return patientSections.map(([key, zh, en, symbol]) => [key, zh, en, symbol, () => choose(key), false]);
}

function adminLinks(ui) {
  const here = currentPanel();
  const links = (group, items) =>
    items
      .filter(Boolean)
      .map(([id, zh, en, symbol, count]) => [
        id,
        zh,
        en,
        symbol,
        () => ui.show(panelPath('admin-' + group, id)),
        here === id,
        count,
      ]);
  return {
    manage: ui.accountRoleLinks(),
    patients: patientLinks(ui.chooseFileSection),
    team: links('team', [
      ['members', '成员与分工', 'Team members', 'team'],
      ['assign', '任务分配', 'Task assignment', 'notes'],
    ]),
    stats: links('stats', [
      ['quality', '任务完成与响应', 'Tasks & response', 'chart'],
      ['current', '待跟进清单', 'Follow-up list', 'notes'],
      ['workload', '团队工作量', 'Team workload', 'team'],
    ]),
    research: links('research', [
      ['overview', '采集概览', 'Overview', 'chart'],
      ['sites', '中心分配', 'Sites', 'database'],
      ['cohort', '科研队列', 'Cohorts', 'team'],
      ['activity', '授权与记录', 'Activity', 'notes'],
    ]),
    assistants: links('assistants', assistantRoles),
    settings: links('settings', [
      ['reminders', '照护提醒', 'Care reminders', 'bell'],
      ['limits', '随访与时限', 'Follow-up rules', 'time'],
      ui.hasModelSettings() && ['api', '模型与 API Key', 'Model & API key', 'settings'],
      ui.hasSyncSettings() && ['sync', '模拟库同步', 'Demo sync', 'database'],
    ]),
  };
}

export function installAdminPanels(ui) {
  ui.openAdminPanel = (group, id) => {
    if (!ui.adminActor()) return;
    const entries = adminLinks(ui)[group];
    entries?.find((entry) => entry[0] === id)?.[4]();
  };
  ui.adminTabs = (group) => {
    const { t, action, btn } = ui;
    const tabs = adminLinks(ui)[group].map(([id, zh, en, symbol, , selected, count]) =>
      btn(
        symbol,
        t(zh, en) + (count === undefined ? '' : ' (' + count + ')'),
        action('admin-view', group + ':' + id) + ' aria-pressed="' + selected + '"',
        selected ? 'solid' : 'soft',
      ),
    );
    return '<div class="v-row admin-tabs admin-tabs-' + group + '">' + tabs.join('') + '</div>';
  };
}

// A family preview may navigate through pages but it never receives write actions.
export function shortcuts(ui, role) {
  if (role === 'family' && ui.role() === 'admin') return pageLinks(ui, role);
  if (role !== ui.role()) return {};
  if (role === 'admin') return adminLinks(ui);
  if (role === 'staff' && ui.signedInStaff())
    return { ...pageLinks(ui, role), 'work-patients': patientLinks(ui.chooseStaffSection) };
  if (role === 'family') return pageLinks(ui, role);
  return {};
}
