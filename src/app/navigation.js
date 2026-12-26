import { titles } from '../config/routes.js';
import { currentRoute } from '../core/navigation.js';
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
    const route = currentRoute(),
      active =
        route === 'account-settings'
          ? 'manage'
          : route === 'work-reports'
            ? 'reports'
            : route === 'work-patients' || route === 'work-patient'
              ? 'patients'
              : 'staff';
    const links = [
      ['home', 'home', '管理首页', 'Home', ''],
      ['manage', 'family', '账号管理', 'Accounts', 'lilac'],
      ['patients', 'folder', '全部患者', 'All patients', 'mint'],
      ['staff', 'assistant', '工作台', 'Workspace', 'sky'],
      ['reports', 'report', '全部报告', 'Reports', 'butter'],
    ];
    return railFrame(
      `<nav class="v-navigation family-nav management-nav" aria-label="${t('管理功能', 'Administration')}">${links.map(([id, art, cn, en, tone]) => `<button type="button" class="bg-${tone}" ${action('admin-view', id)} ${active === id ? 'aria-current="page"' : ''}>${id === 'home' ? icon('home') : pic(art)}<span>${t(cn, en)}</span></button>`).join('')}</nav>`,
    );
  }
  function staffNav(selected) {
    const items = [
      ['work-today', 'notes', '待办', 'To do', 'butter'],
      ['work-patients', 'folder', '找患者', 'Patients', 'mint', 'folder'],
      ['work-reports', 'file', '报告', 'Reports', 'sky', 'report'],
      ['work-settings', 'menu', '更多', 'Tools', 'lilac'],
    ];
    const active = items.some(([route]) => route === selected) ? selected : 'work-settings';
    const preview = reviewing();
    const buttons = items
      .map(([route, symbol, cn, en, tone, art]) =>
        preview
          ? link(route, symbol, cn, en, route === active)
          : `<button type="button" class="bg-${tone}" ${go(route)} ${route === active ? 'aria-current="page"' : ''}>${art ? pic(art) : icon(symbol)}<span>${t(cn, en)}</span></button>`,
      )
      .join('');
    const nav = `<nav class="v-width v-navigation${preview ? '' : ' family-nav staff-nav'}" aria-label="${t('主要功能', 'Main menu')}">${buttons}</nav>`;
    return preview ? nav : railFrame(nav);
  }
  function familyNav(selected) {
    return `<div class="v-width v-navigation family-nav" role="navigation" aria-label="${t('主要功能', 'Main menu')}">
      ${link('care-home', 'home', '首页', 'Home', selected === 'care-home')}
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
    const selected =
      { 'work-patient': 'work-patients', 'care-learning': 'care-assistant', 'work-database': 'work-reports' }[
        current
      ] || current;

    return `<div class="v-topbar family-top"><div class="v-width v-head">
      <button type="button" class="v-brand" ${go(home())} aria-label="${t('意识障碍照护平台首页', 'Disorders of Consciousness Care Platform home')}">${logo}<span>${t('意识障碍照护平台', 'Disorders of Consciousness Care Platform')}</span></button>
      ${accountBar()}
      <div class="v-right">${btn('speaker', t('听提示', 'Listen'), `${action('listen')} aria-pressed="false"`, 'plain v-listen')}
        <button class="v-lang" type="button" ${action('language')} lang="${t('en', 'zh-CN')}">${icon('globe', 20)}${t('English', '中文')}</button>
      </div>
    </div></div>
    ${isStaff ? staffNav(selected) : isHome ? '' : railFrame(familyNav(selected))}`;
  }
  return { familyActions, managementMenu, top };
}
export { createNavigation };
