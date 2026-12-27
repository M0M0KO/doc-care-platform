import { createNavigation } from './navigation.js';
import { mountShell } from './shell.js';
import { createVoice } from './voice.js';
import { titles } from '../config/routes.js';
import { escapeHtml, main, dialog } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { routeNames, navigate, routeFor } from '../core/navigation.js';
import { state } from '../data/store.js';
import { createScenarios } from '../demo/scenarios.js';
import { seedSeconds } from '../demo/seconds.js';
import { createAccess } from '../features/accounts/access.js';
import { pages } from '../legacy/dashboard.js';
import { familyContext, familyRoutes } from '../legacy/portal.js';
import { staffContext } from '../legacy/staff.js';
import { createComponents } from '../ui/components.js';
import { icon, pic } from '../ui/illustrations.js';

function createUI() {
  const key = 'doc-care-ui-language';
  let english = false;
  try {
    english = localStorage.getItem(key) === 'en';
  } catch {}
  const h = escapeHtml;
  const t = (cn, en) => (english ? en : cn);
  const staff = () => state.portal.mode === 'staff';
  const home = () => (staff() ? 'work-today' : 'care-home');
  const ctx = () => (staff() ? staffContext() : familyContext());
  const routes = {},
    handlers = {},
    forms = {};
  function register(route, view) {
    routes[route] = view;
    routeNames[route] = titles[route][0];
    pages[route] = () => `<div class="v-area v-stack v-${route}">${view()}</div>`;
    if (route.startsWith('care-') && !familyRoutes.includes(route)) familyRoutes.push(route);
  }
  function focusMain() {
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function show(route) {
    if (dialog.open) dialog.close();
    navigate(access.allowed(routeFor(route)) ? route : access.start());
    focusMain();
  }

  const ui = {
    h,
    t,
    staff,
    home,
    ctx,
    routes,
    handlers,
    forms,
    titles,
    icon,
    pic,
    register,
    show,
    focusMain,
  };
  Object.assign(ui, createComponents(ui));
  Object.assign(ui, createVoice(ui));
  const { listen } = ui;
  Object.assign(handlers, {
    go: show,
    language() {
      const notice = document.getElementById('toast');
      notice.classList.remove('visible');
      notice.textContent = '';
      english = !english;
      try {
        localStorage.setItem(key, t('zh', 'en'));
      } catch {}
      legacyHooks.render();
      document.querySelector('.v-lang')?.focus({ preventScroll: true });
    },
    listen,
  });

  const access = createAccess(ui);
  const navigation = createNavigation(ui, access);
  const { seedRecords, checkPrompt, requestDetails } = createScenarios({
    t,
    patientExists: access.patientExists,
    seedSeconds: () => seedSeconds(t),
  });
  const { admin, reviewButton, displayName, accountName, patientOption, patientMatches } = access;
  return Object.assign(ui, {
    admin,
    adminActor: access.adminActor,
    accountHistory: access.accountHistory,
    volunteers: access.volunteers,
    role: access.getRole,
    familyId: access.familyId,
    staffMembers: access.staffMembers,
    signedInStaff: access.signedInStaff,
    reviewButton,
    displayName,
    accountName,
    patientOption,
    patientMatches,
    familyActions: navigation.familyActions,
    checkPrompt,
    requestDetails,
    install: () => mountShell(ui, access, navigation, seedRecords),
  });
}
export { createUI };
