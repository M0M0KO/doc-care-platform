import { currentRoute } from '../core/navigation.js';
import { initialState, applyDefaults } from './defaults.js';
import { evaluateCareAlerts } from '../features/watch/alerts.js';
import { CareCloud } from '../services/demo-cloud.js';

// This flag selects synthetic fixtures only. It must never authorize a backend request.
const demoWorkspace = ['demo-admin', 'demo-family', 'demo-staff', 'demo-volunteer'].includes(
  sessionStorage.getItem('care.access.v2'),
);
const STORAGE_KEY = 'consciousness-care-design-v1';

function readState() {
  if (demoWorkspace) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(CareCloud.records));
      return saved ? applyDefaults(saved) : initialState();
    } catch {
      return initialState();
    }
  }
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (
      saved?.version === 1 &&
      Array.isArray(saved.patients) &&
      Array.isArray(saved.devices) &&
      Array.isArray(saved.budget)
    )
      return applyDefaults(saved);
  } catch {
    /* A fresh demonstration remains available when browser storage is unavailable. */
  }
  return initialState();
}

// ESM live binding: admin preview can switch to a clone and restore the prior state.
let state = readState();
function replaceState(next) {
  state = next;
}
const selection = {
  imagingPatientId: '',
  imagingVisitId: '',
  displayedInterfaceMode: '',
  databasePreview: null,
};

function persistState(onError) {
  applyDefaults(state);
  const { imagingVisitId } = selection;
  if (
    state.portal.mode === 'staff' &&
    ['work-patient', 'work-records', 'work-reports', 'work-database', 'work-integrations'].includes(currentRoute()) &&
    state.imaging.visits.some(
      (v) => v.id === imagingVisitId && v.patientId === state.staffWorkspace.patientId,
    )
  ) {
    state.staffWorkspace.visitId = imagingVisitId;
  }
  evaluateCareAlerts(state);

  if (demoWorkspace) {
    sessionStorage.setItem(CareCloud.records, JSON.stringify(state));
    window.dispatchEvent(new Event('care-save'));
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    onError('浏览器存储不可用，本次修改仅在当前页面保留');
  }
}

export { persistState, state, replaceState, selection, demoWorkspace };
