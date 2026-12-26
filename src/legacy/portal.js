import { escapeHtml, dialog } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { routeNames, currentRoute, navigate } from '../core/navigation.js';
import { enrichPortalState } from '../data/defaults.js';
import { state, selection } from '../data/store.js';
import { activeCareAlerts, familyObservation } from './care.js';
import { heading, pages, pendingPatients } from './dashboard.js';
import { currentInformationDraft, reportDocumentHtml, storeInformationDraft } from './reports.js';

const familyRoutes = [
  'care-home',
  'my-info',
  'my-report',
  'care-note',
  'care-watch',
  'care-help',
  'care-assistant',
  'care-learning',
];
const familyRouteLabels = {
  'care-home': '照护首页',
  'my-info': '资料与评估',
  'my-report': '综合报告',
};
const familyRouteIcons = { 'care-home': '◫', 'my-info': '▤', 'my-report': '▧' };
Object.assign(routeNames, familyRouteLabels);

function familyContext() {
  const patient = state.patients.find((item) => item.id === state.portal.patientId) || state.patients[0];
  state.portal.patientId = patient.id;
  selection.imagingPatientId = patient.id;
  const visits = state.imaging.visits.filter((visit) => visit.patientId === patient.id);
  const visit = visits.find((item) => item.id === state.portal.visitId) || visits.at(-1);
  state.portal.visitId = visit.id;
  selection.imagingVisitId = visit.id;
  const draft = currentInformationDraft();
  const reports = state.informationReports.filter(
    (report) => report.patientId === patient.id && report.visitId === visit.id,
  );
  const signature = legacyHooks.informationInputSignature(patient.id, visit.id, draft);
  const matchingReport = reports.findLast((report) => report.inputSignature === signature);
  const report = matchingReport || reports.at(-1);
  const sources = legacyHooks.informationSources(patient.id, visit.id, draft).sources;
  const device = state.devices.find((item) => item.patientId === patient.id);
  const alerts = activeCareAlerts().filter((alert) => alert.patientId === patient.id);
  const assessments = state.assessments.filter((record) => record.patientId === patient.id);
  return {
    patient,
    visit,
    draft,
    reports,
    report,
    matchingReport,
    sources,
    device,
    alerts,
    assessments,
  };
}

function familyHeading(title, description, actions = '') {
  return heading(title, description, actions);
}

function familyAlertCard(alert) {
  return `<section class="family-notice"><div class="family-notice-symbol">!</div><div><h2>请确认设备佩戴与患者情况</h2><p>${alert.flags.map(escapeHtml).join('、')}，已持续 ${alert.elapsed} 分钟。</p></div><button class="button" data-care-action="family-response" data-id="${alert.id}">反馈当前情况</button></section>`;
}

legacyHooks.familyHomePage = function () {
  const context = familyContext();
  const { patient, report, matchingReport, sources, device, alerts, assessments } = context;
  let reportDescription = '病程、近期照护变化或已有检查，知道多少就先填写多少。';
  let reportAction = '补充已知情况';
  let reportRoute = 'my-info';
  if (report) {
    reportDescription = matchingReport
      ? `已有第${report.version}版报告，资料未变化时会继续使用这一版。`
      : '已有资料发生变化，可以在综合报告中更新内容。';
    reportAction = matchingReport ? '阅读综合报告' : '查看并更新报告';
    reportRoute = 'my-report';
  } else if (sources.length) {
    reportDescription = '报告会保留资料来源，并注明目前还没有提供的信息。';
    reportAction = '整理综合报告';
    reportRoute = 'my-report';
  }
  const deviceStatus = !device
    ? '尚未关联设备'
    : device.wear.contact === 'removed'
      ? '设备当前停戴'
      : device.wear.missingMinutes
        ? '温度数据待恢复'
        : '设备佩戴中';
  const reportButtonAction =
    reportRoute === 'my-report' ? 'data-portal-action="get-report"' : 'data-route="my-info"';
  return `${familyHeading('照护首页', `当前关联档案 ${escapeHtml(patient.id)}`)}
    ${alerts.map(familyAlertCard).join('')}
    <section class="family-report-hero"><div><span class="family-service-label">信息综合报告</span><h2>${report ? '查看患者信息综合报告' : sources.length ? '已有资料，可以先整理成报告' : '先补充一点已知情况'}</h2><p>${reportDescription}</p><button class="button primary" ${reportButtonAction}>${reportAction}</button></div><div class="family-hero-sheet" aria-hidden="true"><div class="sheet-heading"></div><div class="sheet-line long"></div><div class="sheet-line"></div><div class="sheet-section"></div><div class="sheet-line long"></div><div class="sheet-line"></div><div class="sheet-section"></div><div class="sheet-line long"></div></div></section>
    <section class="family-home-grid"><article class="card family-panel"><div class="family-panel-heading"><h2>设备与照护</h2><span class="status ${device?.wear.missingMinutes ? 'amber' : ''}">${deviceStatus}</span></div>${device ? `<div class="family-reading"><strong>${device.wear.skinTemperature === null ? '等待读数' : `${device.wear.skinTemperature.toFixed(1)}<small> °C</small>`}</strong><span>贴肤温度 · 演示读数</span></div><div class="family-detail-line"><span>最近同步</span><strong>${escapeHtml(device.lastSeen)}</strong></div><div class="family-detail-line"><span>照护提醒</span><strong>按个人照护计划设置</strong></div><button class="text-button" data-portal-action="device-help">设备有问题，联系协助</button>` : '<p class="family-panel-copy">可联系工作人员了解设备领取与接入。</p><button class="button" data-portal-action="device-help">了解设备服务</button>'}</article>
    <article class="card family-panel"><div class="family-panel-heading"><h2>资料与随访</h2></div><div class="family-detail-line"><span>已补充的信息</span><strong>${sources.length ? `${sources.length}条资料来源` : '尚未补充'}</strong></div><div class="family-detail-line"><span>已有量表记录</span><strong>${assessments.length ? `${assessments.length}份` : '可录入已有评估'}</strong></div><div class="family-detail-line"><span>当前随访</span><strong>${patient.status === 'done' ? '本轮资料已核对' : '等待联系或资料核对'}</strong></div><button class="button" data-route="my-info">补充资料与近期情况</button></article></section>`;
};

legacyHooks.familyInformationPage = function () {
  const { patient, draft, sources, assessments } = familyContext();
  const sourceLabels = { clinical: '临床与照护情况', pet: 'PET描述', eeg: 'EEG描述', mri: 'MRI描述' };
  const latestAssessments = assessments.slice().reverse().slice(0, 4);
  return `${familyHeading('资料与评估', '先填写你知道的内容，已有检查和量表可以继续补充。')}
      <section class="card family-panel family-info-main"><div class="family-panel-heading"><h2>目前已知的情况</h2><span class="count-label">填写后自动保存</span></div><form id="family-clinical-form"><label class="form-field"><span class="sr-only">临床与照护情况</span><textarea name="clinical" maxlength="5000" placeholder="可以写病程、当前照护、用药或近期变化，知道多少就先写多少。">${escapeHtml(draft.clinical)}</textarea></label><div class="family-info-form-bottom"><label class="form-field">信息来源<input name="source" class="field" maxlength="150" placeholder="如家属观察、已有专业报告" value="${escapeHtml(draft.source)}"></label><button class="button primary" type="submit">保存并交给照护助手</button></div><div id="family-input-status" class="phone-status" role="status"></div></form></section>
    <section class="family-home-grid"><article class="card family-panel"><div class="family-panel-heading"><h2>已有检查资料</h2><button class="text-button" data-portal-action="add-exam">＋ 补充描述</button></div><p class="family-panel-copy">可填写 PET、EEG、MRI 等已有报告中的描述。</p>${['pet', 'eeg', 'mri'].map((kind) => `<div class="family-exam-row"><button class="family-exam-description" data-portal-action="add-exam" data-kind="${kind}" aria-label="填写${sourceLabels[kind]}">${sourceLabels[kind]}</button><button class="button compact" data-upload-action="open" data-kind="${kind}" aria-label="上传${kind.toUpperCase()}资料">上传资料</button><span class="family-exam-status">${draft[kind] ? '已补充' : '可选填'}</span></div>`).join('')}</article>
    <article class="card family-panel"><div class="family-panel-heading"><h2>已有量表评估</h2></div><p class="family-panel-copy">按已有专业评估记录填写，也可联系工作人员协助。</p><div class="family-scale-buttons"><button class="button" data-care-action="assessment" data-type="CRS-R" data-patient="${patient.id}" data-family="yes">录入 CRS-R</button><button class="button" data-care-action="assessment" data-type="SECONDs" data-patient="${patient.id}" data-family="yes">录入 SECONDs</button></div>${latestAssessments.map((record) => `<button class="family-record-row" data-care-action="assessment-detail" data-id="${record.id}"><span>${record.type} · ${escapeHtml(record.date)}</span><strong>${record.reviewed ? '已核对' : '待核对'}</strong></button>`).join('')}</article></section>
    ${sources.length ? `<details class="card family-source-details"><summary>查看已记录的资料来源（${sources.length}）</summary><div>${sources.map((source) => `<div class="family-source-row"><strong>${escapeHtml(source.title)}</strong><p>${escapeHtml(source.date)} · ${escapeHtml(source.source)}</p></div>`).join('')}</div></details>` : ''}`;
};

legacyHooks.familyReportPage = function () {
  const { report, matchingReport, reports, sources } = familyContext();
  let action = '整理现有信息';
  if (matchingReport) action = '读取已有报告';
  else if (report) action = '用新增资料更新报告';
  return `${familyHeading('综合报告', '将已提供的情况、检查描述与评估记录放在一起查看。')}
    ${report ? `<section class="family-report-state"><div><strong>${matchingReport ? '当前资料已有对应报告' : '有资料更新，可重新整理'}</strong><p>第${report.version}版 · ${escapeHtml(report.generatedAt || report.generatedDate)}${matchingReport ? ' · 资料未变化时沿用已有结果' : ''}</p></div><div class="filter-group"><button class="button" data-report-action="export" data-id="${report.id}">导出报告</button><button class="button primary" data-portal-action="get-report">${action}</button></div></section><article class="card family-report-reading">${reportDocumentHtml(report)}</article>` : `<section class="card family-report-empty"><span class="family-empty-icon">▧</span><h2>${sources.length ? '已有部分资料，可以先整理报告' : '先补充一点已知情况'}</h2><p>${sources.length ? '现有内容会先汇总，尚未提供的资料会在报告中注明。' : '填写一段临床与照护情况，或补充一项已有检查描述，就可以形成初步报告。'}</p><button class="button primary" ${sources.length ? 'data-portal-action="get-report"' : 'data-route="my-info"'}>${sources.length ? action : '去补充资料'}</button></section>`}
    ${
      reports.length > 1
        ? `<details class="card family-source-details"><summary>历史报告（${reports.length}个版本）</summary><div>${reports
            .slice()
            .reverse()
            .map(
              (item) =>
                `<button class="family-record-row" data-report-action="view" data-id="${item.id}"><span>第${item.version}版 · ${escapeHtml(item.generatedDate)}</span><strong>查看记录</strong></button>`,
            )
            .join('')}</div></details>`
        : ''
    }`;
};

Object.assign(pages, {
  'care-home': legacyHooks.familyHomePage,
  'my-info': legacyHooks.familyInformationPage,
  'my-report': legacyHooks.familyReportPage,
});

legacyHooks.familyNavHtml = function () {
  return familyRoutes
    .map(
      (route) =>
        `<a href="#${route}" data-route="${route}"><span class="nav-icon">${familyRouteIcons[route]}</span>${familyRouteLabels[route]}</a>`,
    )
    .join('');
};

legacyHooks.staffNavHtml = function () {
  const links = [
    ['overview', '◫', '工作总览'],
    ['patients', '▤', '患者档案'],
    ['followup', '▦', '待办随访'],
    ['watch', '◷', '连续照护'],
    ['imaging', '▩', '多模态资料'],
    ['agents', '⌘', '综合报告与Agent'],
    ['devices', '⌁', '设备维护'],
    ['assistant', '✧', '服务请求'],
  ];
  return (
    links
      .map(
        ([route, icon, title]) =>
          `<a href="#${route}" data-route="${route}"><span class="nav-icon">${icon}</span>${title}${route === 'followup' ? '<span class="nav-count" id="followup-count"></span>' : route === 'watch' ? '<span class="nav-count" id="care-alert-count"></span>' : ''}</a>`,
      )
      .join('') +
    '<details class="staff-settings-nav"><summary>平台配置与建设</summary><a href="#scales" data-route="scales">量表记录</a><a href="#outcomes" data-route="outcomes">结局记录</a><a href="#architecture" data-route="architecture">软硬件架构</a><a href="#budget" data-route="budget">资源与预算</a><a href="#scope" data-route="scope">需求与依据</a></details>'
  );
};

const sidebarBottom = document.querySelector('.sidebar-bottom');
sidebarBottom.insertAdjacentHTML(
  'beforeend',
  '<button class="text-button staff-entry" id="staff-entry">工作人员入口</button>',
);
document.body.insertAdjacentHTML(
  'beforeend',
  `<nav class="family-mobile-nav" aria-label="家属服务导航">${legacyHooks.familyNavHtml()}</nav>`,
);
document
  .querySelector('.footer')
  .insertAdjacentHTML(
    'beforeend',
    '<button class="text-button staff-mobile-entry" data-portal-action="enter-staff">工作人员入口</button>',
  );

export function configureInterfaceShell() {
  const isFamily = state.portal.mode === 'family';
  document.body.classList.toggle('family-interface', isFamily);
  document.body.classList.toggle('staff-interface', !isFamily);
  if (selection.displayedInterfaceMode !== state.portal.mode) {
    document.querySelector('.sidebar nav').innerHTML = isFamily
      ? legacyHooks.familyNavHtml()
      : legacyHooks.staffNavHtml();
    document.querySelector('.workspace-label').innerHTML = isFamily
      ? '家属服务 <span>我的照护</span>'
      : '工作人员 <span>管理工作台</span>';
    document.querySelector('.breadcrumb').innerHTML =
      `${isFamily ? '家属服务' : '工作台'} <span>/</span> <strong id="breadcrumb-current"></strong>`;
    document.querySelector('.profile .avatar').textContent = isFamily ? '家' : '研';
    document.querySelector('.profile strong').textContent = isFamily ? '家属服务' : '工作人员工作台';
    document.getElementById('family-preview').textContent = isFamily ? '联系工作人员' : '进入家属端';
    selection.displayedInterfaceMode = state.portal.mode;
  }
  document.querySelector('.profile small').textContent = isFamily
    ? `关联 ${state.portal.patientId}`
    : '演示工作空间';
}

legacyHooks.updateNavCount = function () {
  const followupBadge = document.getElementById('followup-count');
  const alertBadge = document.getElementById('care-alert-count');
  if (followupBadge) followupBadge.textContent = pendingPatients().length;
  if (alertBadge) alertBadge.textContent = activeCareAlerts().length;
};

export function preparePortal() {
  enrichPortalState(state);
  if (state.portal.mode === 'family' && !familyRoutes.includes(currentRoute())) {
    const requested = currentRoute();
    const destination =
      requested === 'agents'
        ? 'my-report'
        : ['imaging', 'scales', 'patients'].includes(requested)
          ? 'my-info'
          : 'care-home';
    location.hash = destination;
  }
  if (state.portal.mode === 'staff' && familyRoutes.includes(currentRoute())) location.hash = 'overview';
  configureInterfaceShell();
}

function switchInterface(mode) {
  if (dialog.open) dialog.close();
  state.portal.mode = mode;
  legacyHooks.save();
  location.hash = mode === 'family' ? 'care-home' : 'overview';
  legacyHooks.render();
  window.scrollTo(0, 0);
}

const previewBeforePortal = legacyHooks.familyPreview;
document.getElementById('family-preview').removeEventListener('click', previewBeforePortal);
legacyHooks.familyPreview = function () {
  switchInterface('family');
};
document.getElementById('family-preview').addEventListener('click', () => {
  if (state.portal.mode === 'family') familyObservation(familyContext().patient.id, true);
  else legacyHooks.familyPreview();
});
document.getElementById('staff-entry').addEventListener('click', () => switchInterface('staff'));

const assessmentBeforePortal = legacyHooks.assessmentDialog;
legacyHooks.assessmentDialog = function (type, patientId = '', fromFamily = false) {
  const isFamily = state.portal.mode === 'family';
  const patient = isFamily
    ? familyContext().patient
    : state.patients.find((item) => item.id === patientId);
  assessmentBeforePortal(type, patient?.id || patientId, isFamily || fromFamily);
  if (isFamily) {
    document.querySelector('#assessment-record-form select[name="patient"]').innerHTML =
      `<option value="${patient.id}">${patient.id}</option>`;
    document.querySelector('#assessment-record-form select[name="source"]').innerHTML =
      '<option>已有专业报告转录</option>';
  }
};

const assessmentDetailBeforePortal = legacyHooks.assessmentDetail;
legacyHooks.assessmentDetail = function (id) {
  assessmentDetailBeforePortal(id);
  if (state.portal.mode === 'family') {
    document.getElementById('review-assessment-form')?.remove();
    document.querySelector('#dialog button[form="review-assessment-form"]')?.remove();
  }
};

function saveFamilyClinical(form) {
  const data = new FormData(form);
  const context = familyContext();
  storeInformationDraft({
    ...context.draft,
    clinical: String(data.get('clinical') || '').trim(),
    source: String(data.get('source') || '').trim(),
  });
  legacyHooks.save();
}

let familyExamDraft = null;

document.addEventListener('input', (event) => {
  const form = event.target.closest('#family-clinical-form');
  if (!form) return;
  saveFamilyClinical(form);
  document.getElementById('family-input-status').textContent = '已保存';
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.id === 'family-clinical-form') {
    event.preventDefault();
    saveFamilyClinical(form);
    if (typeof legacyHooks.completeFamilyIntake === 'function') {
      legacyHooks.completeFamilyIntake();
      return;
    }
    const context = familyContext();
    legacyHooks.getInformationReport(context.patient.id, context.visit.id, context.draft);
    legacyHooks.save();
    navigate('my-report');
  }
  if (form.id === 'family-exam-form') {
    event.preventDefault();
    const data = new FormData(form);
    const context = familyContext();
    const kind = String(data.get('kind'));
    const draft = {
      ...context.draft,
      ...familyExamDraft,
      [kind]: String(data.get('description') || '').trim(),
    };
    storeInformationDraft(draft);
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast('检查描述已保存');
  }
});

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-portal-action]');
  if (!target) return;
  if (target.dataset.portalAction === 'enter-staff') {
    switchInterface('staff');
    return;
  }
  const context = familyContext();
  if (target.dataset.portalAction === 'device-help') familyObservation(context.patient.id, true);
  if (target.dataset.portalAction === 'add-exam') {
    const kind = target.dataset.kind || 'pet';
    familyExamDraft = { ...context.draft };
    legacyHooks.openDialog(
      '补充已有检查描述',
      `<form id="family-exam-form" data-active-kind="${kind}"><label class="form-field">检查类型<select name="kind" id="family-exam-kind"><option value="pet" ${kind === 'pet' ? 'selected' : ''}>PET</option><option value="eeg" ${kind === 'eeg' ? 'selected' : ''}>EEG</option><option value="mri" ${kind === 'mri' ? 'selected' : ''}>MRI</option></select></label><label class="form-field section-space">已有报告或检查情况<textarea name="description" id="family-exam-description" required maxlength="5000" placeholder="填写已有报告中的描述，或说明目前掌握的检查情况">${escapeHtml(context.draft[kind])}</textarea></label><p class="subtle-note">演示原型支持文字描述，原始文件接入后可继续补充。</p></form>`,
      '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="family-exam-form">保存描述</button>',
    );
  }
  if (target.dataset.portalAction === 'get-report') {
    const result = legacyHooks.getInformationReport(context.patient.id, context.visit.id, context.draft);
    if (!result) {
      legacyHooks.toast('先补充一点已知情况，即可整理报告');
      navigate('my-info');
      return;
    }
    legacyHooks.save();
    navigate('my-report');
    legacyHooks.toast(result.reused ? '资料未变化，已读取已有报告' : '综合报告已更新');
  }
});

document.addEventListener('change', (event) => {
  if (event.target.id === 'family-exam-kind') {
    const form = document.getElementById('family-exam-form');
    const description = document.getElementById('family-exam-description');
    familyExamDraft[form.dataset.activeKind] = description.value;
    form.dataset.activeKind = event.target.value;
    description.value = familyExamDraft[event.target.value] || '';
  }
});

export {
  familyRoutes,
  familyRouteLabels,
  familyRouteIcons,
  familyContext,
  familyHeading,
  familyAlertCard,
};
