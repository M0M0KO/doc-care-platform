import { currentRoute, currentPanel, panelPath } from '../../core/navigation.js';
import { state } from '../../data/store.js';

import { familyPanels, staffPanels } from '../../config/panels.js';
import { staffSection, titles } from '../../config/routes.js';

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

function adminLinks(ui) {
  const here = currentPanel();
  const links = (group, items) =>
    items
      .filter(Boolean)
      .map(([id, zh, en, symbol]) => [
        id,
        zh,
        en,
        symbol,
        () => ui.show(panelPath('admin-' + group, id)),
        here === id,
      ]);
  return {
    team: links('team', [
      ['members', '成员与分工', 'Team members', 'team'],
      ['assign', '任务分配', 'Task assignment', 'notes'],
    ]),
    stats: links('stats', [
      ['quality', '期间质量', 'Period quality', 'chart'],
      ['current', '当前质量', 'Current quality', 'check'],
      ['workload', '团队工作量', 'Team workload', 'team'],
    ]),
    settings: links('settings', [
      ['reminders', '照护提醒', 'Care reminders', 'bell'],
      ['limits', '随访与时限', 'Follow-up rules', 'time'],
      ui.hasModelSettings() && ['api', '模型与 API', 'Model & API', 'settings'],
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
    const tabs = adminLinks(ui)[group].map(([id, zh, en, symbol, , selected]) =>
      btn(
        symbol,
        t(zh, en),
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
  if (role === 'family' || (role === 'staff' && ui.signedInStaff())) return pageLinks(ui, role);
  return {};
}
