import { staffSections, staffSection } from '../../config/routes.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentRoute } from '../../core/navigation.js';
import { state, selection, replaceState } from '../../data/store.js';

// 管理员预览使用独立副本，离开时恢复原记录和上次选择的访视。
export function createReview(
  ui,
  { admin, reviewing, patientExists, patientOption, currentId, demoEntry, trySample, myAccounts },
) {
  const { handlers, show, ctx, btn, t, action, staff, tag, opt } = ui;
  let beforeReview = null,
    previousImaging;
  function beginReview() {
    if (beforeReview) return;
    beforeReview = state;
    previousImaging = [selection.imagingPatientId, selection.imagingVisitId];
    replaceState(structuredClone(state));
    state.portal.patientId = 'DOC-0001';
    ui.resetFilters();
  }
  function endReview() {
    if (!beforeReview) return;
    replaceState(beforeReview);
    beforeReview = null;
    [selection.imagingPatientId, selection.imagingVisitId] = previousImaging;
    ui.resetFilters();
  }
  function selectForReview(id, visit = '') {
    if (!patientExists(id)) return;
    state.portal.patientId = id;
    state.portal.visitId = visit;
    state.staffWorkspace = { patientId: id, visitId: visit, tab: 'overview' };
  }
  handlers['admin-view'] = (value) => {
    if (!admin()) return;
    const [view, id] = value.split(':');
    const destination = {
      home: 'accounts',
      manage: 'account-settings',
      assistants: 'admin-assistants',
      settings: 'admin-settings',
      team: 'admin-team',
      stats: 'admin-stats',
      research: 'admin-research',
      patients: 'admin-patients',
      log: 'admin-log',
    };
    if (Object.hasOwn(destination, view)) {
      show(destination[view]);
      return;
    }
    beginReview();
    if (id) {
      if (!patientExists(id)) return;
      const visit = currentId() === id ? ctx().visit.id : '';
      selectForReview(id, visit);
    }
    show(
      {
        family: 'care-home',
        file: 'work-patient',
        staff: 'work-today',
        patientPreview: 'work-patients',
        reports: 'work-reports',
        analysis: 'work-integrations',
      }[view] || 'accounts',
    );
  };
  const reviewButton = (view, id, cn, en, symbol) =>
    btn(symbol, t(cn, en), action('admin-view', view + (id ? ':' + id : '')), 'soft');
  function reviewBar() {
    const id = currentId(),
      all = state.patients;
    return `<div class="v-width v-review"><div class="v-row">${reviewButton('home', '', '管理首页', 'Admin home', 'home')}${staff() ? `<select id="review-section" aria-label="${t('预览工作页面', 'Preview workspace')}">${staffSections.map(([route, cn, en]) => opt(route, t(cn, en), staffSection(currentRoute()))).join('')}</select>` : ''}${tag(t('只读', 'Read only'), 'warm')}<b>${staff() ? t('工作人员视图', 'Staff view') : t('家属视图', 'Family view')}</b></div>
      <div class="v-row"><select id="admin-patient" aria-label="${t('选择患者', 'Select patient')}">${all.map((p) => opt(p.id, patientOption(p.id) + (p.archivedAt ? t('（已归档）', ' (archived)') : ''), id)).join('')}</select>
      ${staff() ? reviewButton('family', id, '预览家属端', 'Preview family', 'family') : reviewButton('file', id, '预览档案', 'Preview file', 'folder')}${staff() ? demoEntry('staff', true) : id === 'DOC-0001' ? demoEntry('family', true) : trySample(myAccounts().find((a) => a.sample && a.patient === id))}</div></div>`;
  }
  window.addEventListener(
    'change',
    (e) => {
      if (!reviewing()) return;
      if (e.target.id === 'review-section' && staff()) {
        e.stopImmediatePropagation();
        show(e.target.value);
        return;
      }
      if (e.target.id !== 'admin-patient') return;
      e.stopImmediatePropagation();
      selectForReview(e.target.value);
      if (
        staff() &&
        !['work-records', 'work-reports', 'work-integrations', 'work-database'].includes(currentRoute())
      )
        show('work-patient');
      else legacyHooks.render();
    },
    true,
  );
  return { beginReview, endReview, reviewButton, reviewBar };
}
