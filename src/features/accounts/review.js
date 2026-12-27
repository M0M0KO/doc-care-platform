import { staffSections, staffSection, patientSections } from '../../config/routes.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentPanel, currentRoute } from '../../core/navigation.js';
import { state, selection, replaceState } from '../../data/store.js';
import { latestDataVisit } from '../coordination/patient-content.js';

// 管理员预览使用独立副本，离开时恢复原记录和上次选择的访视。
export function createReview(
  ui,
  { admin, openAccounts, reviewing, patientExists, patientOption, currentId },
) {
  const { handlers, show, ctx, btn, t, action, staff, tag, opt } = ui;
  let beforeReview = null,
    previousImaging;
  let staffDemo = false;
  // An empty section still belongs to the open file. Never silently change its patient.
  let fileOrder = null;
  const isSection = (key) => patientSections.some(([id]) => id === key);
  const initialSection = currentRoute() === 'admin-patients' && history.state?.fileSection;
  let fileSection = isSection(initialSection) ? initialSection : 'overview';
  ui.pendingFileSection = () => patientSections.find(([key]) => key === fileSection);
  function rememberSection() {
    if (history.state?.fileSection !== fileSection)
      history.replaceState({ ...history.state, fileSection }, '');
  }
  ui.fileListTabs = () => {
    // Sidebar shortcuts may select a section before the list has its own history entry.
    rememberSection();
    return ui.fileTabBar(fileSection);
  };
  ui.chooseFileSection = (key) => {
    if (!admin() || !isSection(key)) return;
    fileSection = key;
    if (currentRoute() !== 'admin-patients') return show('admin-patients');
    // Keep search filters and selections that still belong to the section.
    rememberSection();
    ui.markFileSection(key);
    ui.refreshPatientList();
  };
  // Search terms can contain names. Keep them only in this tab while the preview is open.
  const filterKey = 'care.admin.previewFilters';
  function rememberFilters(filters) {
    try {
      sessionStorage.setItem(filterKey, JSON.stringify(filters));
    } catch {
      // The in-memory list still works when browser storage is full.
      sessionStorage.removeItem(filterKey);
    }
  }
  function restorePreview() {
    const saved = history.state;
    if (!saved) return;
    let filters;
    try {
      filters = JSON.parse(sessionStorage.getItem(filterKey));
    } catch {
      sessionStorage.removeItem(filterKey);
    }
    if (currentRoute() !== 'work-patient' || !saved.file || !Array.isArray(saved.fileOrder)) return;
    const { patientId, visitId, tab } = saved.file;
    const available = new Set(state.patients.map((p) => p.id));
    if (!available.has(patientId) || !isSection(tab)) return;
    fileSection = tab;
    fileOrder = saved.fileOrder.filter((id) => available.has(id));
    if (filters?.patients) ui.restorePatientFilters(filters.patients);
    ui.locateAdminFile(Math.max(0, fileOrder.indexOf(patientId)));
    selectForReview(patientId, visitId, tab);
  }
  function beginReview() {
    if (beforeReview) return;
    beforeReview = state;
    previousImaging = [selection.imagingPatientId, selection.imagingVisitId];
    replaceState(structuredClone(state));
    state.portal.patientId = 'DOC-0001';
    ui.resetFilters();
    restorePreview();
  }
  function endReview() {
    if (!beforeReview) return;
    replaceState(beforeReview);
    beforeReview = null;
    staffDemo = false;
    fileOrder = null;
    sessionStorage.removeItem(filterKey);
    [selection.imagingPatientId, selection.imagingVisitId] = previousImaging;
    ui.resetFilters();
  }
  function selectForReview(id, visit = '', tab = 'overview') {
    if (!patientExists(id)) return;
    // A report row represents the latest saved report, even if the newest visit is empty.
    if (!visit && tab === 'report') visit = ui.patientReportEditions().get(id)?.at(-1)?.visitId || '';
    if (!visit && tab === 'data') visit = latestDataVisit(state, id);
    state.portal.patientId = id;
    state.portal.visitId = visit;
    state.staffWorkspace = { patientId: id, visitId: visit, tab };
  }
  const browsingFiles = () => reviewing() && currentRoute() === 'work-patient' && fileOrder !== null;
  ui.browsingFiles = browsingFiles;
  ui.fileNavigator = (id) => {
    if (!browsingFiles()) return '';
    const { patientId, visitId, tab } = state.staffWorkspace;
    const previous = history.state?.file;
    if (previous?.patientId !== patientId || previous.visitId !== visitId || previous.tab !== tab) {
      history.replaceState({ fileOrder, file: { patientId, visitId, tab } }, '');
    }
    return ui.patientNavigator(fileOrder.indexOf(id), fileOrder.length, 'review-next');
  };
  function browseFile(id) {
    if (!browsingFiles()) return;
    const index = fileOrder.indexOf(id);
    if (index < 0 || !patientExists(id)) return;
    ui.locateAdminFile(index);
    ui.resetFilters();
    selectForReview(id, '', state.staffWorkspace.tab);
    legacyHooks.render();
    const title = document.querySelector('.file-heading h1');
    title?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  handlers['review-next'] = () => {
    if (!browsingFiles()) return;
    const index = fileOrder.indexOf(currentId());
    if (index >= 0) browseFile(fileOrder[index + 1]);
  };
  handlers['admin-view'] = (value) => {
    if (!admin()) return;
    const [view, id] = value.split(':');
    if (view === 'manage') return openAccounts();
    const destination = {
      home: 'accounts',
      assistants: 'admin-assistants',
      settings: 'admin-settings',
      team: 'admin-team',
      stats: 'admin-stats',
      research: 'admin-research',
      patients: 'admin-patients',
      log: 'admin-log',
    };
    if (Object.hasOwn(destination, view)) {
      if (view === 'patients' && !browsingFiles() && currentRoute() !== 'admin-patients')
        fileSection = 'overview';
      if (id && ['settings', 'stats', 'team', 'research', 'assistants'].includes(view))
        ui.openAdminPanel(view, id);
      else show(destination[view]);
      return;
    }
    if (id && !patientExists(id)) return;
    if (view === 'reports') return ui.openPatientReports();
    if (view === 'staff') staffDemo = true;
    else if (view === 'family') staffDemo = false;
    if (view === 'file' && currentRoute() === 'admin-patients') {
      const order = ui.adminFiles();
      if (!order.includes(id)) return;
      fileOrder = order;
      rememberFilters({ patients: ui.patientFilters() });
    }
    beginReview();
    if (id) {
      const visit = view !== 'file' && currentId() === id ? ctx().visit.id : '';
      selectForReview(id, visit, view === 'file' && fileOrder ? fileSection : 'overview');
    }
    show(
      {
        family: 'care-home',
        file: 'work-patient',
        staff: 'work-today',
        analysis: 'work-integrations',
      }[view] || 'accounts',
    );
  };
  const reviewButton = (view, id, cn, en, symbol) =>
    btn(symbol, t(cn, en), action('admin-view', view + (id ? ':' + id : '')), 'soft');
  function patientSelect(id, all) {
    const current = all.some((p) => p.id === id)
      ? ''
      : `<option hidden disabled selected value="${ui.h(id)}">${ui.h(patientOption(id))}</option>`;
    return `<select id="admin-patient" aria-label="${t('选择患者', 'Select patient')}">${current}${all.map((p) => opt(p.id, patientOption(p.id) + (p.archivedAt ? t('（已归档）', ' (archived)') : ''), id)).join('')}</select>`;
  }
  ui.fileIdentity = (patient) => {
    const title = `<h1 tabindex="-1">${ui.h(patientOption(patient.id))}</h1>`;
    if (!browsingFiles()) return title;
    if (fileSection !== state.staffWorkspace.tab) {
      fileSection = state.staffWorkspace.tab;
      fileOrder = ui.adminFiles();
      ui.locateAdminFile(Math.max(0, fileOrder.indexOf(patient.id)));
    }
    const byId = new Map(state.patients.map((p) => [p.id, p]));
    const all = fileOrder.map((id) => byId.get(id)).filter(Boolean);
    const picker = all.length
      ? `<div class="file-picker">${title}${ui.icon('down', 21)}${patientSelect(patient.id, all)}</div>`
      : title;
    return (
      picker +
      tag(t('只读', 'Read only'), 'warm') +
      (patient.archivedAt ? tag(t('已归档', 'Archived'), 'quiet') : '')
    );
  };
  function reviewBar() {
    if (browsingFiles()) return '';
    return `<div class="v-width v-review"><div class="v-row">${reviewButton('home', '', '管理首页', 'Admin home', 'home')}${staffDemo && staff() ? `<select id="review-section" aria-label="${t('预览工作页面', 'Preview workspace')}">${staffSections.map(([route, cn, en]) => opt(route, t(cn, en), staffSection(currentRoute()))).join('')}</select>` : ''}${tag(t('只读', 'Read only'), 'warm')}<b>${staff() ? (staffDemo ? t('工作人员视图', 'Staff view') : currentRoute() === 'work-reports' ? t('综合报告', 'Summary reports') : t('患者档案', 'Patient file')) : t('家属视图', 'Family view')}</b></div>
      <div class="v-row">${patientSelect(currentId(), state.patients)}</div></div>`;
  }
  window.addEventListener(
    'change',
    (e) => {
      if (!reviewing()) return;
      if (e.target.id === 'review-section' && staffDemo && staff()) {
        e.stopImmediatePropagation();
        show(e.target.value);
        return;
      }
      if (e.target.id !== 'admin-patient') return;
      e.stopImmediatePropagation();
      if (browsingFiles()) return browseFile(e.target.value);
      selectForReview(e.target.value);
      if (
        staff() &&
        !(currentRoute() === 'work-watch' && currentPanel() === 'monitor') &&
        !['work-records', 'work-reports', 'work-integrations', 'work-database'].includes(currentRoute())
      )
        show('work-patient');
      else legacyHooks.render();
    },
    true,
  );
  return { beginReview, endReview, reviewButton, reviewBar };
}
