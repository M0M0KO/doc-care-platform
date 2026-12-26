import { adminPreview, adminSections, staffSections, staffSection, titles } from '../config/routes.js';
import { currentRoute } from '../core/navigation.js';
import { headerTools } from '../ui/header-tools.js';
import { icon, pic, logo } from '../ui/illustrations.js';

function createNavigation({ t, h, staff, home, action, btn, go }, { reviewing, accountBar }) {
  const familyActions = [
    ['care-note', 'note', 'butter'],
    ['my-info', 'camera', 'mint'],
    ['my-report', 'report', 'sky'],
    ['care-watch', 'watch', 'aqua'],
    ['care-assistant', 'assistant', 'lilac'],
    ['care-help', 'call', 'peach'],
  ];
  function railFrame(menu) {
    return `<button type="button" class="rail-toggle" ${action('rail-toggle')} aria-controls="family-menu"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span></span></button><aside id="family-menu" class="family-rail">${menu}</aside>`;
  }
  function managementMenu() {
    const active =
      {
        'account-settings': 'manage',
        'work-reports': 'reports',
        'work-integrations': 'reports',
        'work-patients': 'patients',
        'work-patient': 'patients',
        'admin-assistants': 'assistants',
        'admin-settings': 'settings',
        'admin-team': 'team',
        'admin-log': 'log',
        'admin-stats': 'stats',
        'admin-research': 'research',
        'admin-patients': 'patients',
      }[currentRoute()] || 'staff';
    const links = [['home', '管理首页', 'Home', 'home', ''], ...adminSections];
    const [, cn, en] = links.find(([id]) => id === active);
    const toggle = reviewing()
      ? ''
      : `<button type="button" class="staff-menu-toggle v-width" ${action('admin-menu')} aria-expanded="false" aria-controls="family-menu">${icon('menu')}${t('管理菜单', 'Admin menu')}<span>${t(cn, en)}</span>${icon('down', 18)}</button>`;
    return (
      toggle +
      railFrame(
        `<nav class="v-width v-navigation family-nav management-nav" aria-label="${t('管理功能', 'Administration')}">${links.map(([id, cn, en, art, tone]) => `<button type="button" class="bg-${tone}" ${action('admin-view', id)} ${active === id ? 'aria-current="page"' : ''}>${art === 'home' ? icon(art) : pic(art)}<span>${t(cn, en)}${adminPreview(id) ? `<small class="nav-readonly">${t('只读', 'Read only')}</small>` : ''}</span></button>`).join('')}</nav>`,
      )
    );
  }
  function staffNav(route) {
    if (reviewing()) return '';
    const selected = staffSection(route);
    const buttons = staffSections
      .map(
        ([key, cn, en, art, tone]) =>
          `<button type="button" class="bg-${tone}" ${go(key)} ${key === selected ? 'aria-current="page"' : ''}>${pic(art)}<span>${t(cn, en)}</span></button>`,
      )
      .join('');
    const menu = `<nav class="v-width v-navigation family-nav staff-nav" aria-label="${t('工作导航', 'Staff navigation')}">${buttons}</nav>`;
    return `<button type="button" class="staff-menu-toggle v-width" ${action('staff-menu')} aria-expanded="false" aria-controls="family-menu">${icon('menu')}${t('工作菜单', 'Work menu')}<span>${h(t(...titles[selected]))}</span>${icon('down', 18)}</button>${railFrame(menu)}`;
  }
  function familyNav(selected) {
    return `<div class="v-width v-navigation family-nav" role="navigation" aria-label="${t('主要功能', 'Main menu')}">
      ${link('care-home', 'home', '首页', 'Home', selected === 'care-home')}
      <button type="button" class="family-menu-toggle" ${action('family-menu')} aria-expanded="false">${icon('menu')}<span>${t('菜单', 'Menu')}</span>${icon('down', 18)}</button>
      ${familyActions.map(([route, art, tone]) => `<button type="button" class="bg-${tone}" ${go(route)} ${selected === route ? 'aria-current="page"' : ''}>${pic(art)}<span>${t(...titles[route])}</span></button>`).join('')}
    </div>`;
  }
  function link(route, symbol, cn, en, active) {
    return `<button type="button" ${go(route)} ${active ? 'aria-current="page"' : ''}>${icon(symbol)}<span>${h(t(cn, en))}</span></button>`;
  }
  function top() {
    const isStaff = staff(),
      current = currentRoute(),
      isHome = home() === current;
    const selected = current === 'care-learning' ? 'care-assistant' : current;

    return `<div class="v-topbar family-top"><div class="v-width v-head">
      <button type="button" class="v-brand" ${go(home())} aria-label="${t('意识障碍照护平台首页', 'Disorders of Consciousness Care Platform home')}">${logo}<span>${t('意识障碍照护平台', 'Disorders of Consciousness Care Platform')}</span></button>
      ${accountBar()}
      <div class="v-right">${btn('speaker', t('听提示', 'Listen'), `${action('listen')} aria-pressed="false"`, 'plain v-listen')}
        ${headerTools(t)}
      </div>
    </div></div>
    ${isStaff ? staffNav(selected) : isHome ? '' : railFrame(familyNav(selected))}`;
  }
  return { familyActions, managementMenu, top };
}
export { createNavigation };
