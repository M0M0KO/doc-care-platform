import { adminSections, staffSections, staffSection, titles } from '../config/routes.js';
import { currentRoute } from '../core/navigation.js';
import { headerTools } from '../ui/header-tools.js';
import { icon, logo } from '../ui/illustrations.js';
import { createSidebar } from '../ui/sidebar.js';
import { installAdminPanels, installPageSwitcher } from '../features/navigation/shortcuts.js';

function createNavigation(ui, { reviewing, accountBar }) {
  const { t, h, staff, home, action, btn, go } = ui;
  const { railFrame, prepareRail } = createSidebar(ui);
  const placeSwitcher = installPageSwitcher(ui);
  const volunteerMenu = () => railFrame('volunteer', [], '');
  installAdminPanels(ui);
  const familyActions = [
    ['care-note', 'note', 'butter'],
    ['my-info', 'camera', 'mint'],
    ['my-report', 'report', 'sky'],
    ['care-watch', 'watch', 'aqua'],
    ['care-assistant', 'assistant', 'lilac'],
    ['care-help', 'call', 'peach'],
  ];
  function managementMenu() {
    const active =
      {
        accounts: 'home',
        'account-settings': 'manage',
        'work-reports': 'patients',
        'work-integrations': 'assistants',
        'work-patients': 'patients',
        'work-patient': 'patients',
        'admin-assistants': 'assistants',
        'admin-settings': 'settings',
        'admin-team': 'team',
        'admin-log': 'log',
        'admin-stats': 'stats',
        'admin-research': 'research',
        'admin-patients': 'patients',
      }[currentRoute()] || 'home';
    const links = [['home', '管理首页', 'Home', 'home', ''], ...adminSections];
    const [, cn, en] = links.find(([id]) => id === active);
    const toggle =
      reviewing() && !ui.browsingFiles()
        ? ''
        : `<button type="button" class="staff-menu-toggle v-width" ${action('admin-menu')} aria-expanded="false" aria-controls="family-menu">${icon('menu')}${t('管理菜单', 'Admin menu')}<span>${t(cn, en)}</span>${icon('down', 18)}</button>`;
    return toggle + railFrame('admin', links, active);
  }
  function staffNav(route) {
    if (reviewing()) return '';
    const selected = staffSection(route);
    return `<button type="button" class="staff-menu-toggle v-width" ${action('staff-menu')} aria-expanded="false" aria-controls="family-menu">${icon('menu')}${t('工作菜单', 'Work menu')}<span>${h(t(...titles[selected]))}</span>${icon('down', 18)}</button>${railFrame('staff', staffSections, selected)}`;
  }
  function familyNav(selected) {
    return railFrame(
      'family',
      [
        ['care-home', '首页', 'Home', 'home', ''],
        ...familyActions.map(([route, art, tone]) => [route, ...titles[route], art, tone]),
      ],
      selected,
    );
  }
  function top() {
    const isStaff = staff(),
      current = currentRoute();
    const selected = current === 'care-learning' ? 'care-assistant' : current;

    return `<div class="v-topbar family-top"><div class="v-width v-head">
      <button type="button" class="v-brand" ${go(home())} aria-label="${t('意识障碍照护平台首页', 'Disorders of Consciousness Care Platform home')}">${logo}<span>${t('意识障碍照护平台', 'Disorders of Consciousness Care Platform')}</span></button>
      ${accountBar()}
      <div class="v-right">${btn('speaker', t('听提示', 'Listen'), `${action('listen')} aria-pressed="false"`, 'plain v-listen')}
        ${headerTools(t)}
      </div>
    </div></div>
    ${isStaff ? staffNav(selected) : familyNav(selected)}`;
  }
  return { familyActions, managementMenu, volunteerMenu, top, prepareRail, placeSwitcher };
}
export { createNavigation };
