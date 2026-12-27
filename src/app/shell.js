import { additionalTasks, linkOwners } from '../features/coordination/additional.js';
import { onLeave } from '../features/coordination/admin-ops.js';
import { transferRecurringOwners } from '../features/staff/recurrence.js';
import { titles } from '../config/routes.js';
import { dialog, main } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { currentPanel, currentRoute, routeFor } from '../core/navigation.js';
import { demoWorkspace, state } from '../data/store.js';
import { renderWorkspace, saveWorkspace } from '../legacy/index.js';
import { staffTasks } from '../legacy/staff.js';
import { CareCloud } from '../services/demo-cloud.js';
import { icon } from '../ui/illustrations.js';
import { installTextSize } from '../ui/header-tools.js';

function mountShell(ui, access, navigation, seedRecords) {
  const { t, h, focusMain, handlers, forms, staff, home, stopVoice } = ui;
  const {
    admin,
    roleName,
    getRole,
    volunteer,
    currentIssued,
    start,
    demoCalls,
    appendCall,
    reviewing,
    lockView,
    allowed,
    endReview,
    plainHead,
    volunteerView,
    adminView,
    login,
    beginReview,
    isFamilyRoute,
    familyId,
    reviewBar,
  } = access;
  const { managementMenu, volunteerMenu, top, prepareRail, placeSwitcher } = navigation;
  const head = document.createElement('header');
  const wideFamily = window.matchMedia('(min-width: 1100px)');
  let collapsed = false;
  let pageLabel = '';
  function arrangeRail() {
    const rail = head.querySelector('.family-rail'),
      toggle = head.querySelector('.rail-toggle');
    if (!rail || !toggle) return;
    const closed = collapsed,
      focused = document.activeElement === toggle;
    if (wideFamily.matches && !closed) rail.querySelector('.rail-tools').prepend(toggle);
    else rail.before(toggle);
    toggle.querySelector('span').textContent = closed ? t('展开', 'Show') : t('收起', 'Hide');
    rail.classList.toggle('is-closed', closed);
    rail.inert = wideFamily.matches && closed;
    // Tucking the desktop rail away never adds navigation to the reading area.
    const desktop = wideFamily.matches;
    const menuRole = rail.dataset.role;
    if (menuRole === 'volunteer') {
      // Move the same three buttons so counters, selection and focus stay in sync.
      const nav = document.querySelector('.vol-nav');
      if (desktop && nav) rail.querySelector('.rail-body').append(nav);
      else if (nav && rail.contains(nav)) main.querySelector('.vol-hub > header')?.after(nav);
    } else if (reviewing() || menuRole !== 'admin') {
      pageLabel = placeSwitcher(main, desktop && menuRole !== 'admin');
    }
    toggle.setAttribute('aria-expanded', String(!closed));
    toggle.title = closed ? t('展开导航', 'Show menu') : t('收起导航', 'Hide menu');
    toggle.setAttribute('aria-label', toggle.title);
    if (focused) toggle.focus({ preventScroll: true });
  }
  handlers['rail-toggle'] = () => {
    collapsed = !collapsed;
    arrangeRail();
  };
  handlers['staff-menu'] = (_, button) => {
    button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
  };
  handlers['admin-menu'] = handlers['staff-menu'];
  handlers['family-menu'] = handlers['staff-menu'];
  function placeAccount() {
    const account = head.querySelector('.account-bar'),
      right = head.querySelector('.v-right');
    if (!head.querySelector('.family-top') || !account) return;
    if (wideFamily.matches && !account.closest('details')) {
      const menu = document.createElement('details');
      menu.className = 'family-profile';
      menu.innerHTML = `<summary><span>${icon('person', 20)}</span>${h(volunteer(currentIssued()) ? t('志愿者', 'Volunteer') : roleName(getRole()))}<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></summary>`;
      menu.append(account);
      right.append(menu);
    } else if (!wideFamily.matches && account.closest('details')) {
      const menu = account.closest('details');
      right.before(account);
      menu.remove();
    }
    const rail = head.querySelector('.family-rail');
    if (rail) prepareRail(rail, wideFamily.matches);
    arrangeRail();
  }
  document.addEventListener('click', (e) => {
    const menu = head.querySelector('.family-profile[open]');
    if (menu && !menu.contains(e.target)) menu.open = false;
  });
  document.addEventListener('keydown', (e) => {
    const menu = head.querySelector('.family-profile[open]');
    if (menu && e.key === 'Escape') {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
  wideFamily.addEventListener('change', placeAccount);
  head.id = 'v-top';
  installTextSize(head);
  document.querySelector('.app-shell').before(head);
  document.body.classList.add('v-mode');
  const address = new URL(location.href);
  if (/^\d+$/.test(address.searchParams.get('v'))) {
    address.searchParams.delete('v');
    history.replaceState(history.state, '', address);
  }
  if (demoWorkspace) {
    const settingsPage = sessionStorage.getItem('care.openSettings');
    if (admin() && settingsPage) {
      sessionStorage.removeItem('care.openSettings');
      history.replaceState(
        null,
        '',
        settingsPage.startsWith('#') &&
          ['admin-settings', 'admin-assistants'].includes(routeFor(settingsPage.slice(1)))
          ? settingsPage
          : '#admin-settings/sync',
      );
    } else if (sessionStorage.getItem('care.openAdmin')) {
      sessionStorage.removeItem('care.openAdmin');
      history.replaceState(null, '', '#' + start());
    }
    for (const r of CareCloud.active ? [] : demoCalls()) {
      const p = state.patients.find((row) => row.id === r.patientId);
      if (p) appendCall(p, r);
    }
    seedRecords(access.disabledDemoMembers());
  }
  if (demoWorkspace) sessionStorage.setItem(CareCloud.records, JSON.stringify(state));
  ui.resetAudit();
  let previousTasks = staffTasks();
  legacyHooks.save = function () {
    if (admin()) return;
    if (ui.signedInStaff()) transferRecurringOwners(state, ui.signedInStaff(), ui.staffMembers());
    linkOwners(state, ui.staffMembers());
    ui.auditSave();
    const next = staffTasks();
    ui.trackHandled(previousTasks, next);
    previousTasks = next;
    return saveWorkspace();
  };
  new MutationObserver((records) => {
    if (!reviewing()) return;
    for (const record of records) lockView(record.target);
  }).observe(document.body, { childList: true, subtree: true });
  const oldAdminPages = new Map([
    ['work-agent-structure', 'admin-assistants'],
    ['work-settings', 'admin-settings'],
  ]);
  let lastRoute = '';
  const activeLeave = () => {
    const ref = access.activeWorkRef();
    return ref && onLeave(state, ref);
  };
  function refreshLeave() {
    if (document.hidden || !getRole() || reviewing()) return;
    const pausedForLeave = !!document.getElementById('staff-away');
    if (!state.staffLeaves?.length && !pausedForLeave) return;
    const away = !!activeLeave();
    if (dialog.open && !away) return;
    if (ui.syncStaffLeaves() || away !== pausedForLeave) legacyHooks.render();
  }
  window.setInterval(refreshLeave, 30000);
  window.addEventListener('focus', refreshLeave);
  document.addEventListener('visibilitychange', refreshLeave);
  function paused(title, body, id) {
    if (dialog.open) dialog.close();
    head.innerHTML = plainHead();
    placeAccount();
    main.innerHTML = `<section class="v-box v-stack" id="${id}"><h1>${h(title)}</h1><p>${h(body)}</p></section>`;
    document.title = title;
  }
  legacyHooks.render = function () {
    stopVoice();
    document.documentElement.lang = t('zh-CN', 'en');
    document.querySelector('.ux-skip').textContent = t('跳到主要内容', 'Skip to content');
    access.checkSession();
    const role = getRole();
    if (admin() && ['admin-reports', 'admin-report'].includes(currentRoute())) {
      // Old bookmarks open the Reports section of the patient list.
      history.replaceState(null, '', '#admin-patients');
      ui.openPatientReports();
    }
    if (!allowed(currentRoute())) {
      const oldPage = admin() && oldAdminPages.get(currentRoute());
      history.replaceState(null, '', '#' + (oldPage || start()));
    }
    // The read-only preview has neither personal statistics nor model access.
    if (admin() && ['ask', 'stats'].includes(currentPanel())) {
      history.replaceState(null, '', '#' + currentRoute());
    }
    if (role && !reviewing()) {
      endReview();
      if (role === 'staff' || role === 'admin') {
        // A milestone or review can become due at midnight without a save.
        // Retain the prior task until the next save verifies its resolution.
        const rows = additionalTasks(state);
        linkOwners(state, ui.staffMembers(), rows);
        if (role === 'staff') {
          const seen = new Set(previousTasks.map((r) => r.id));
          for (const row of rows) if (!seen.has(row.id)) previousTasks.push(row);
        }
      }
      ui.syncStaffLeaves();
    }
    const away = activeLeave();
    if (away)
      return paused(
        t('请假中', 'On leave'),
        (role === 'volunteer'
          ? away.toRef && !away.substituteDisabled
            ? t('由其他志愿者替班', 'Volunteer cover')
            : t('由工作人员接手', 'Staff cover')
          : t('替班人员', 'Covering staff') + ' · ' + h(away.to)) +
          ' · ' +
          t('结束时间', 'Until') +
          ' ' +
          h(away.end.replace('T', ' ')) +
          ' (UTC+8)',
        'staff-away',
      );
    if (role === 'family' && state.patients.some((p) => p.id === familyId() && p.archivedAt))
      return paused(
        t('档案已归档', 'Record archived'),
        t('如需恢复使用，请联系管理员。', 'Contact an administrator to reopen the record.'),
        'family-archived',
      );
    if (role === 'volunteer') {
      endReview();
      if (dialog.open) dialog.close();
      head.innerHTML = plainHead() + volunteerMenu();
      main.innerHTML = volunteerView();
      placeAccount();
      document.title = main.querySelector('h1')?.textContent || t('我的电话随访', 'My follow-up calls');
      lastRoute = location.hash.slice(1);
      return;
    }
    if (!role || (admin() && !reviewing())) {
      endReview();
      if (dialog.open) dialog.close();
      head.innerHTML = plainHead() + (role ? managementMenu() : '');
      main.innerHTML = role ? adminView() : login();
      placeAccount();
      document.title = role
        ? currentRoute() === 'accounts'
          ? t('管理首页', 'Administration')
          : t(...(titles[currentRoute()] || ['账号管理', 'Account management']))
        : t('意识障碍照护平台', 'Disorders of Consciousness Care Platform');
      lastRoute = start();
      return;
    }
    if (admin()) {
      beginReview();
      state.portal.mode = isFamilyRoute(currentRoute()) ? 'family' : 'staff';
    } else state.portal.mode = role;
    if (role === 'family') state.portal.patientId = familyId();
    if (staff() && !reviewing()) {
      const selected = state.staffWorkspace;
      const available = state.patients.filter((p) => !p.archivedAt);
      if (available.length && !available.some((p) => p.id === selected.patientId)) {
        Object.assign(selected, { patientId: available[0].id, visitId: '', tab: 'overview' });
      }
      if (currentPanel() === 'ask' && !ui.canAskAboutPatient(selected.patientId)) {
        history.replaceState(null, '', '#work-reports');
      }
      if (
        !available.length &&
        ['work-records', 'work-reports', 'work-patient', 'work-database', 'work-integrations'].includes(
          currentRoute(),
        )
      )
        history.replaceState(null, '', '#work-patients');
    }
    renderWorkspace();
    const route = currentRoute();
    head.innerHTML =
      top() + (reviewing() && staff() ? managementMenu() : '') + (reviewing() ? reviewBar() : '');
    placeAccount();

    const thread = document.querySelector('.v-thread');
    if (thread) thread.scrollTop = thread.scrollHeight;
    document.title = `${pageLabel || t(...(titles[route] || titles[home()]))} · ${t('意识障碍照护平台', 'Disorders of Consciousness Care Platform')}`;
    document.querySelector('.ux-skip').textContent = t('跳到主要内容', 'Skip to content');
    const path = location.hash.slice(1);
    if (lastRoute && lastRoute !== path) {
      if (dialog.open) dialog.close();
      focusMain();
    }
    lastRoute = path;
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ui]');
    if (!b || b.disabled) return;
    const fn = handlers[b.dataset.ui];
    if (fn) {
      e.preventDefault();
      fn(b.dataset.val || '', b, e);
    }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (!(f instanceof HTMLFormElement) || !f.dataset.uiForm) return;
    e.preventDefault();
    const data = new FormData(f),
      val = (k) => String(data.get(k) || '').trim();
    forms[f.dataset.uiForm]?.(f, val, data);
  });
  window.addEventListener('hashchange', () => {
    if (dialog.open) dialog.close();
  });
  legacyHooks.render();
  document.body.classList.add('care-ready');
  CareCloud.start(t, () => state);
}

export { mountShell };
