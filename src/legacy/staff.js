import { volunteerTasks, waitingContact } from '../features/coordination/work.js';
import { eligible, followId, followStatus } from '../features/staff/schedule.js';
import { imagingKinds } from '../config/imaging.js';
import { BASE_DATE } from '../core/constants.js';
import { escapeHtml, dialog } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { routeNames, navigate, currentRoute } from '../core/navigation.js';
import { state, selection } from '../data/store.js';
import {
  activeCareAlerts,
  latestOutcome,
  vitalLabel,
  wearTimeline,
  assessmentRows,
  scopeRequirements,
} from './care.js';
import { pendingPatients, heading, pages, patientOptions } from './dashboard.js';
import {
  selectedImagingAssets,
  assetReadiness,
  agentsPage,
  imagingSelector,
  metadataFields,
} from './imaging.js';
import { currentInformationDraft, reportDocumentHtml, storeInformationDraft } from './reports.js';

let workTaskFilter = 'all';
let workPatientQuery = '';
let workReportQuery = '';
let workPatientPage = 1;

Object.assign(routeNames, {
  'work-today': '待办',
  'work-patients': '患者',
  'work-patient': '患者档案',
  'work-reports': '报告',
  'work-settings': '系统设置',
  'work-integrations': 'Agent接入设置',
});

legacyHooks.staffNavHtml = function () {
  return '<a href="#work-today" data-route="work-today"><span class="nav-icon">▦</span>待办<span class="nav-count" id="work-task-count"></span></a><a href="#work-patients" data-route="work-patients"><span class="nav-icon">▤</span>患者</a><a href="#work-reports" data-route="work-reports"><span class="nav-icon">▧</span>报告</a><div class="work-settings-entry"><button class="text-button" data-route="work-settings">系统设置</button></div>';
};

import { additionalTasks } from '../features/coordination/additional.js';
function staffTasks() {
  const tasks = volunteerTasks(state).concat(additionalTasks(state));
  const add = (task) => tasks.push(task);
  for (const alert of activeCareAlerts()) {
    add({
      id: alert.id,
      patientId: alert.patientId,
      category: alert.status === 'review' ? 'review' : 'contact',
      title: alert.status === 'review' ? '核实家属报告的结局' : '确认设备佩戴与患者情况',
      detail:
        alert.status === 'review'
          ? '联系来源与事件日期等待核实'
          : `${alert.deviceId} · ${alert.flags.join(' / ')} · ${alert.elapsed}分钟${alert.familyResponse ? ' · 家属已反馈' : ''}`,
      priority: ['call', 'retry', 'review'].includes(alert.status) ? 0 : 1,
      label: ['call', 'retry', 'review'].includes(alert.status) ? '优先处理' : '待联系',
      action:
        alert.status === 'review'
          ? `data-care-action="outcome" data-patient="${alert.patientId}"`
          : `data-care-action="contact" data-id="${escapeHtml(alert.id)}"`,
    });
  }
  for (const patient of pendingPatients()) {
    if (!eligible(patient) || waitingContact(patient)) continue;
    const overdue = followStatus(patient) === 'overdue';
    add({
      id: followId(patient),
      patientId: patient.id,
      category: 'contact',
      title: '完成本轮随访',
      detail: `计划日期 ${patient.due} · ${patient.setting}`,
      priority: overdue ? 1 : 2,
      label: overdue ? '逾期待联系' : '待随访',
      action: `data-action="followup" data-id="${patient.id}"`,
    });
  }
  for (const record of state.assessments.filter((item) => !item.reviewed)) {
    add({
      id: record.id,
      patientId: record.patientId,
      category: 'review',
      title: `核对 ${record.type} 资料`,
      detail: `${record.date} · ${record.source}`,
      priority: 2,
      label: '资料待核对',
      action: `data-care-action="assessment-detail" data-id="${record.id}"`,
    });
  }
  for (const patient of state.patients.filter((item) => item.vitalStatus === 'death-reported')) {
    const covered = activeCareAlerts().some(
      (alert) => alert.patientId === patient.id && alert.status === 'review',
    );
    if (covered) continue;
    add({
      id: `OUTCOME-${patient.id}`,
      patientId: patient.id,
      category: 'review',
      title: '核实结局记录',
      detail: '家属报告与证据来源等待核实',
      priority: 0,
      label: '优先核实',
      action: `data-care-action="outcome" data-patient="${patient.id}"`,
    });
  }
  for (const request of state.serviceRequests.filter((item) => item.status !== '已完成')) {
    add({
      id: request.id,
      patientId: request.patientId,
      category: 'service',
      title: request.type,
      detail: request.notes || request.status,
      priority: 2,
      label: request.status,
      action: `data-care-action="service" data-id="${request.id}"`,
    });
  }
  const archived = new Set(state.patients.filter((p) => p.archivedAt).map((p) => p.id));
  return tasks.filter((task) => !archived.has(task.patientId)).sort((a, b) => a.priority - b.priority);
}

legacyHooks.workTaskList = function (tasks, compact = false) {
  if (!tasks.length)
    return '<div class="empty"><strong>当前没有待处理事项</strong>新的随访、资料核对和服务请求会在这里出现。</div>';
  return `<div class="work-task-list ${compact ? 'compact-tasks' : ''}">${tasks.map((task) => `<article class="work-task-row"><div class="work-task-mark ${task.priority === 0 ? 'urgent' : ''}">${task.category === 'contact' ? '☎' : task.category === 'review' ? '▤' : '✧'}</div><div class="work-task-main"><div><button class="text-button" data-work-action="patient" data-patient="${task.patientId}">${escapeHtml(task.patientId)}</button><span class="status ${task.priority === 0 ? 'amber' : 'gray'}">${escapeHtml(task.label)}</span></div><h3>${escapeHtml(task.title)}</h3><p>${escapeHtml(task.detail)}</p></div><button class="button ${task.priority === 0 ? 'primary' : ''}" ${task.action}>开始处理</button></article>`).join('')}</div>`;
};

legacyHooks.staffTodayPage = function () {
  const all = staffTasks();
  const tasks = all.filter((task) => workTaskFilter === 'all' || task.category === workTaskFilter);
  const urgent = all.filter((task) => task.priority === 0).length;
  return `${heading('待办工作', `当前 ${all.length} 项待处理${urgent ? `，其中 ${urgent} 项优先联系或核实。` : '。'}`, '<button class="button" data-route="work-patients">查找患者</button>')}<div class="toolbar"><div class="filter-group">${[
    ['all', '全部'],
    ['contact', '联系与随访'],
    ['review', '资料核对'],
    ['service', '家属诉求'],
  ]
    .map(
      ([value, title]) =>
        `<button class="filter ${workTaskFilter === value ? 'active' : ''}" data-work-filter="${value}">${title}</button>`,
    )
    .join('')}</div></div><section class="card">${legacyHooks.workTaskList(tasks)}</section>`;
};

function staffContext() {
  const selected = state.staffWorkspace;
  const patient = state.patients.find((item) => item.id === selected.patientId) || state.patients[0];
  selected.patientId = patient.id;
  const visits = state.imaging.visits.filter((visit) => visit.patientId === patient.id);
  const visit = visits.find((item) => item.id === selected.visitId) || visits.at(-1);
  selected.visitId = visit.id;
  selection.imagingPatientId = patient.id;
  selection.imagingVisitId = visit.id;
  const draft = currentInformationDraft();
  const reports = state.informationReports.filter(
    (report) => report.patientId === patient.id && report.visitId === visit.id,
  );
  const matching = reports.findLast(
    (report) =>
      report.inputSignature === legacyHooks.informationInputSignature(patient.id, visit.id, draft),
  );
  return {
    patient,
    visit,
    visits,
    draft,
    reports,
    report: matching || reports.at(-1),
    matching,
    assets: selectedImagingAssets(),
    assessments: state.assessments.filter((record) => record.patientId === patient.id),
    tasks: staffTasks().filter((task) => task.patientId === patient.id),
    device: state.devices.find((device) => device.patientId === patient.id),
  };
}

function openStaffPatient(patientId, tab = 'overview', visitId = '') {
  const latest = state.informationReports.filter((report) => report.patientId === patientId).at(-1);
  state.staffWorkspace = {
    patientId,
    tab,
    visitId: visitId || (tab === 'report' ? latest?.visitId || '' : ''),
  };
  staffContext();
  legacyHooks.save();
  navigate('work-patient');
  window.scrollTo(0, 0);
}

function staffPatientsPage() {
  const matches = state.patients.filter((patient) =>
    patient.id.toLowerCase().includes(workPatientQuery.toLowerCase()),
  );
  const pagesCount = Math.max(1, Math.ceil(matches.length / 10));
  workPatientPage = Math.min(workPatientPage, pagesCount);
  const rows = matches.slice((workPatientPage - 1) * 10, workPatientPage * 10);
  const tasks = staffTasks();
  return `${heading('患者', '进入同一份档案，完成资料、随访与报告工作。', '<button class="button primary" data-action="new-patient">＋ 登记患者</button>')}<div class="toolbar"><input class="field search" id="work-patient-search" placeholder="搜索患者编号" type="search" aria-label="搜索患者档案" value="${escapeHtml(workPatientQuery)}"><span class="count-label">${matches.length} 份演示档案</span></div><section class="card"><div class="table-wrap"><table class="data-table"><thead><tr><th>患者</th><th>照护场景</th><th>待处理</th><th>综合报告</th><th>操作</th></tr></thead><tbody>${rows
    .map((patient) => {
      const report = state.informationReports.filter((item) => item.patientId === patient.id).at(-1);
      const count = tasks.filter((task) => task.patientId === patient.id).length;
      return `<tr><td><strong>${patient.id}</strong><small class="block-meta">${patient.sex} · ${patient.age}岁</small></td><td>${escapeHtml(patient.setting)}</td><td>${count ? `<span class="status amber">${count}项待处理</span>` : '<span class="count-label">暂无待办</span>'}</td><td>${report ? `第${report.version}版 · ${report.generatedDate}` : '尚未整理'}</td><td><button class="text-button" data-work-action="patient" data-patient="${patient.id}">打开档案</button></td></tr>`;
    })
    .join(
      '',
    )}</tbody></table></div><div class="table-bottom"><span>第${workPatientPage} / ${pagesCount}页</span><div class="filter-group"><button class="button compact" data-work-action="prev-patients" ${workPatientPage === 1 ? 'disabled' : ''}>上一页</button><button class="button compact" data-work-action="next-patients" ${workPatientPage === pagesCount ? 'disabled' : ''}>下一页</button></div></div></section>`;
}

legacyHooks.staffCaseOverview = function (context) {
  const { patient, draft, tasks, device } = context;
  const record = patient.records.at(-1);
  const outcome = latestOutcome(patient.id);
  return `<section class="work-case-grid"><article class="card family-panel"><div class="family-panel-heading"><h2>目前情况</h2><button class="text-button" data-work-tab="data">补充资料</button></div><p class="work-clinical-copy">${escapeHtml(draft.clinical || record?.text || '临床与照护情况等待补充。')}</p><div class="family-detail-line"><span>本轮随访</span><strong>${patient.status === 'done' ? '已完成核对' : '待联系或核对'}</strong></div><div class="family-detail-line"><span>结局记录</span><strong>${vitalLabel(patient)}</strong></div>${outcome ? `<p class="subtle-note">最近来源 ${escapeHtml(outcome.source)} · ${escapeHtml(outcome.date)}</p>` : ''}<div class="work-case-actions"><button class="button" data-action="followup" data-id="${patient.id}">记录随访</button><button class="button" data-care-action="outcome" data-patient="${patient.id}">记录结局联系</button></div></article><article class="card family-panel"><div class="family-panel-heading"><h2>设备与联系</h2></div>${device ? `<div class="family-detail-line"><span>关联设备</span><strong>${device.id}</strong></div><div class="family-detail-line"><span>当前佩戴</span><strong>${device.wear.contact === 'removed' ? '停戴待确认' : '接触状态：佩戴'}</strong></div><div class="family-detail-line"><span>贴肤温度</span><strong>${device.wear.skinTemperature === null ? `暂无读数 · 缺测${device.wear.missingMinutes}分钟` : `${device.wear.skinTemperature.toFixed(1)} °C`}</strong></div><div class="family-detail-line"><span>最近同步</span><strong>${escapeHtml(device.lastSeen)}</strong></div><details class="work-wear-details"><summary>过去24小时佩戴记录</summary>${wearTimeline(device)}</details><button class="text-button" data-action="device" data-id="${device.id}">查看设备与维护</button>` : '<p class="family-panel-copy">尚未关联设备。</p><button class="button" data-action="bind-device">关联设备</button>'}</article></section><section class="card section-space"><div class="card-table-header"><h2>这位患者的待办</h2><span class="count-label">${tasks.length}项</span></div>${legacyHooks.workTaskList(tasks, true)}</section>`;
};

legacyHooks.staffCaseData = function (context) {
  const { patient, draft, assets, assessments } = context;
  return `<section class="card family-panel"><div class="family-panel-heading"><h2>临床与照护情况</h2></div><form id="staff-clinical-form"><label class="form-field"><span class="sr-only">临床与照护情况</span><textarea name="clinical" maxlength="5000" placeholder="记录目前已知的病程、用药、照护与近期变化">${escapeHtml(draft.clinical)}</textarea></label><div class="family-info-form-bottom"><label class="form-field">信息来源<input name="source" class="field" maxlength="150" value="${escapeHtml(draft.source)}"></label><button class="button primary" type="submit">保存资料</button></div></form></section><section class="card section-space"><div class="card-table-header"><div><h2>检查与已有结果</h2><p>PET、EEG、MRI及其他资料按本时间点归档。</p></div><div class="filter-group"><button class="button compact" data-work-action="add-asset">＋ 登记资料</button><button class="button compact primary" data-upload-action="open">上传多模态资料</button></div></div>${assets.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>资料类型</th><th>日期</th><th>资料情况</th><th>操作</th></tr></thead><tbody>${assets.map((asset) => `<tr><td>${imagingKinds[asset.kind].title}<small class="block-meta">${escapeHtml(asset.reference)}</small></td><td>${asset.date}</td><td>${escapeHtml(asset.level)}<small class="block-meta">${assetReadiness(asset).label}</small></td><td><button class="text-button" data-work-action="edit-asset" data-id="${asset.id}">查看 / 补充</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="work-inline-empty">当前没有检查登记，已有部分临床信息也可先整理报告。</div>'}</section><section class="card section-space"><div class="card-table-header"><div><h2>量表评估</h2><p>${assessments.length}份历次记录</p></div><div class="filter-group"><button class="button compact" data-care-action="assessment" data-type="CRS-R" data-patient="${patient.id}">录入 CRS-R</button><button class="button compact" data-care-action="assessment" data-type="SECONDs" data-patient="${patient.id}">录入 SECONDs</button></div></div>${assessmentRows(patient.id)}</section>`;
};

legacyHooks.staffCaseReport = function (context) {
  const { report, matching, reports } = context;
  return `<section class="work-report-action"><div><strong>${report ? (matching ? '资料未变化，可读取已有报告' : '有资料更新，可整理新版本') : '按现有资料整理初步报告'}</strong><p>${report ? `第${report.version}版 · ${escapeHtml(report.generatedAt || report.generatedDate)}` : '保留已知情况、来源和需要核对的地方。'}</p></div><div class="filter-group">${report ? `<button class="button" data-report-action="export" data-id="${report.id}">导出报告</button>` : ''}<button class="button primary" data-work-action="get-report">${matching ? '读取已有报告' : report ? '更新综合报告' : '整理综合报告'}</button></div></section>${report ? `<article class="card family-report-reading">${reportDocumentHtml(report)}</article>` : '<section class="card work-inline-empty">可先补充一点已知情况，也可根据已有报告与量表整理。</section>'}${
    reports.length > 1
      ? `<details class="card family-source-details"><summary>历史版本（${reports.length}）</summary><div>${reports
          .slice()
          .reverse()
          .map(
            (item) =>
              `<button class="family-record-row" data-report-action="view" data-id="${item.id}"><span>第${item.version}版 · ${item.generatedDate}</span><strong>阅读</strong></button>`,
          )
          .join('')}</div></details>`
      : ''
  }`;
};

function staffPatientPage() {
  const context = staffContext();
  const { patient, visit, visits } = context;
  const tab = state.staffWorkspace.tab;
  return `<div class="work-back"><button class="text-button" data-route="work-patients">返回患者列表</button></div>${heading(patient.id, `${patient.sex} · ${patient.age}岁 · ${patient.setting}`, tab === 'report' ? '' : '<button class="button primary" data-work-tab="report">查看综合报告</button>')}<div class="work-case-context"><label>资料时间点<select id="staff-case-visit">${visits.map((item) => `<option value="${item.id}" ${item.id === visit.id ? 'selected' : ''}>${item.date} · ${escapeHtml(item.label)}</option>`).join('')}</select></label><button class="text-button" data-work-action="add-visit">新增时间点</button></div><div class="work-case-tabs" role="tablist" aria-label="患者档案内容">${[
    ['overview', '患者概况'],
    ['data', '资料与评估'],
    ['report', '综合报告'],
  ]
    .map(
      ([value, title]) =>
        `<button role="tab" aria-selected="${tab === value}" class="${tab === value ? 'active' : ''}" data-work-tab="${value}">${title}</button>`,
    )
    .join(
      '',
    )}</div>${tab === 'data' ? legacyHooks.staffCaseData(context) : tab === 'report' ? legacyHooks.staffCaseReport(context) : legacyHooks.staffCaseOverview(context)}`;
}

function staffReportsPage() {
  const latestByPatient = new Map();
  for (const report of state.informationReports) latestByPatient.set(report.patientId, report);
  const reports = [...latestByPatient.values()]
    .reverse()
    .filter((report) => report.patientId.toLowerCase().includes(workReportQuery.toLowerCase()));
  return `${heading('综合报告', '查阅已有结果，或选择患者整理报告。', '<button class="button primary" data-work-action="select-report-patient">选择患者整理报告</button>')}<div class="toolbar"><input class="field search" id="work-report-search" placeholder="按患者编号查找报告" aria-label="查找综合报告" type="search" value="${escapeHtml(workReportQuery)}"><span class="count-label">${reports.length}位患者已有报告</span></div><section class="card">${reports.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>患者</th><th>报告版本</th><th>资料参考日期</th><th>整理日期</th><th>操作</th></tr></thead><tbody>${reports.map((report) => `<tr><td>${report.patientId}</td><td>第${report.version}版</td><td>${report.referenceDate}</td><td>${report.generatedDate}</td><td><button class="text-button" data-work-action="report-patient" data-patient="${report.patientId}" data-visit="${report.visitId}">打开报告</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><strong>综合报告会保存在这里</strong>选择患者后，可按已有部分资料先整理一版。</div>'}</section>`;
}

function staffSettingsPage() {
  return `${heading('系统设置', '技术接入、资源和建设资料集中维护。', '<button class="button" data-route="work-today">返回待办</button>')}<section class="card work-settings-list">${[
    ['care-rules', '照护提醒', '温度缺测、停戴与电话联系时限'],
    ['work-integrations', 'Agent与接口', '模型、分析流程与专科适配器'],
    ['budget', '资源与预算', '服务器、设备和运行费用'],
    ['architecture', '建设方案', '软硬件结构与建设范围'],
    ['scope', '需求与依据', '来源映射和实施缺项'],
  ]
    .map(
      ([route, title, detail]) =>
        `<button ${route === 'care-rules' ? 'data-care-action="care-rules"' : `data-route="${route}"`}><span><strong>${title}</strong><small>${detail}</small></span><span class="work-settings-label">打开</span></button>`,
    )
    .join('')}</section>`;
}

legacyHooks.staffIntegrationsPage = function () {
  const technical = agentsPage();
  return `${heading('Agent与接口设置', '配置服务、模型版本与分析依赖。', '<button class="button" data-route="work-settings">返回设置</button><button class="button primary" data-imaging-action="plan">检查分析依赖</button>')}${imagingSelector()}${technical.slice(technical.indexOf('<div class="info-banner">'))}`;
};

Object.assign(pages, {
  'work-today': legacyHooks.staffTodayPage,
  'work-patients': staffPatientsPage,
  'work-patient': staffPatientPage,
  'work-reports': staffReportsPage,
  'work-settings': staffSettingsPage,
  'work-integrations': legacyHooks.staffIntegrationsPage,
});

export function resolveStaffRoute() {
  if (state.portal.mode === 'staff') {
    const aliases = {
      overview: 'work-today',
      patients: 'work-patients',
      followup: 'work-today',
      watch: 'work-today',
      outcomes: 'work-today',
      assistant: 'work-today',
      imaging: 'work-patient',
      scales: 'work-patient',
      devices: 'work-patient',
      agents: 'work-reports',
    };
    const destination = aliases[currentRoute()];
    if (destination) location.hash = destination;
  }
}

export function refreshStaffNavigation() {
  if (state.portal.mode === 'staff' && currentRoute() === 'work-patient') {
    const patientNav = document.querySelector('nav [data-route="work-patients"]');
    if (patientNav) {
      patientNav.classList.add('active');
      patientNav.setAttribute('aria-current', 'page');
    }
  }
  const count = document.getElementById('work-task-count');
  if (count) count.textContent = staffTasks().length;
}

const showPatientBeforeStaff = legacyHooks.showPatient;
legacyHooks.showPatient = function (patientId) {
  if (state.portal.mode === 'staff') openStaffPatient(patientId);
  else showPatientBeforeStaff(patientId);
};

function workAssetDialog(kind = 'pet', assetId = '') {
  const context = staffContext();
  const asset = state.imaging.assets.find((item) => item.id === assetId);
  if (asset) kind = asset.kind;
  legacyHooks.openDialog(
    asset ? '查看与补充检查资料' : '登记检查资料',
    `<p class="subtitle">${context.patient.id} · ${escapeHtml(context.visit.label)} · ${context.visit.date}</p><form id="imaging-asset-form" data-id="${escapeHtml(assetId)}"><div class="form-grid"><label class="form-field">检查类型<select name="kind" id="imaging-kind">${Object.entries(
      imagingKinds,
    )
      .map(
        ([id, type]) => `<option value="${id}" ${id === kind ? 'selected' : ''}>${type.title}</option>`,
      )
      .join(
        '',
      )}</select></label><label class="form-field">检查日期<input type="date" name="date" class="field" value="${asset?.date || BASE_DATE}" required></label><label class="form-field">资料类型<select name="level">${['已有专业报告', '原始采集', '派生结果'].map((level) => `<option ${asset?.level === level ? 'selected' : ''}>${level}</option>`).join('')}</select></label><label class="form-field">来源<select name="source">${['专业人员登记', '医院受控接入', '家属提交已有报告', '合成演示资料'].map((source) => `<option ${asset?.source === source ? 'selected' : ''}>${source}</option>`).join('')}</select></label><label class="form-field full">资料编号 / 来源标识<input class="field" name="reference" required maxlength="180" placeholder="演示报告或文件清单编号" value="${escapeHtml(asset?.reference || '')}"></label></div><label class="form-field section-space">已有结果描述<textarea name="summary" maxlength="5000" placeholder="录入已有专业报告或Agent结果的文字摘要">${escapeHtml(asset?.summary || '')}</textarea></label><div class="form-grid section-space"><label class="form-field">使用授权<select name="permission"><option value="pending" ${asset?.permission === 'pending' ? 'selected' : ''}>待确认授权用途</option><option value="approved" ${asset?.permission === 'approved' ? 'selected' : ''}>已记录授权（演示）</option></select></label></div><label class="check-line"><input type="checkbox" name="identity" ${asset?.identityChecked ? 'checked' : ''}>已核对资料属于本患者及本时间点</label><details class="work-optional-fields"><summary>采集参数和处理信息，需要时补充</summary><div class="form-grid"><label class="form-field">资料格式<input class="field" name="format" maxlength="100" value="${escapeHtml(asset?.format || '')}" placeholder="如DICOM、EDF或专业报告"></label><label class="form-field">流程 / 模型版本<input class="field" name="processingVersion" maxlength="150" value="${escapeHtml(asset?.processingVersion || '')}"></label></div><div class="form-grid section-space" id="imaging-metadata-fields">${metadataFields(kind, asset?.metadata)}</div><label class="form-field section-space">资料说明与原始 / 派生关系<textarea name="notes" maxlength="1200">${escapeHtml(asset?.notes || '')}</textarea></label></details></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="imaging-asset-form">保存检查资料</button>',
  );
}

document.addEventListener('click', (event) => {
  const filter = event.target.closest('[data-work-filter]');
  if (filter) {
    workTaskFilter = filter.dataset.workFilter;
    legacyHooks.render();
    return;
  }
  const tab = event.target.closest('[data-work-tab]');
  if (tab) {
    state.staffWorkspace.tab = tab.dataset.workTab;
    legacyHooks.save();
    legacyHooks.render();
    return;
  }
  const target = event.target.closest('[data-work-action]');
  if (!target) return;
  switch (target.dataset.workAction) {
    case 'patient':
      openStaffPatient(target.dataset.patient);
      break;
    case 'report-patient':
      openStaffPatient(target.dataset.patient, 'report', target.dataset.visit);
      break;
    case 'prev-patients':
      workPatientPage--;
      legacyHooks.render();
      break;
    case 'next-patients':
      workPatientPage++;
      legacyHooks.render();
      break;
    case 'add-asset':
      workAssetDialog();
      break;
    case 'edit-asset':
      workAssetDialog('clinical', target.dataset.id);
      break;
    case 'add-visit':
      legacyHooks.openDialog(
        '新增资料时间点',
        `<form id="imaging-visit-form"><div class="form-grid"><label class="form-field">时间点名称<input class="field" name="label" required maxlength="100" placeholder="如复查、随访或干预后"></label><label class="form-field">日期<input class="field" name="date" type="date" required value="${BASE_DATE}"></label></div></form>`,
        '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="imaging-visit-form">保存时间点</button>',
      );
      break;
    case 'select-report-patient':
      legacyHooks.openDialog(
        '选择患者整理报告',
        `<form id="staff-report-select-form"><label class="form-field">患者<select name="patient">${patientOptions(state.staffWorkspace.patientId)}</select></label></form>`,
        '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="staff-report-select-form">打开患者报告</button>',
      );
      break;
    case 'get-report': {
      const context = staffContext();
      const result = legacyHooks.getInformationReport(
        context.patient.id,
        context.visit.id,
        context.draft,
      );
      if (!result) {
        state.staffWorkspace.tab = 'data';
        legacyHooks.render();
        legacyHooks.toast('先补充一点已知情况，即可整理报告');
        return;
      }
      legacyHooks.save();
      legacyHooks.render();
      legacyHooks.toast(result.reused ? '资料未变化，已读取已有报告' : '综合报告已更新');
      break;
    }
  }
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (!['work-patient-search', 'work-report-search'].includes(target.id)) return;
  const cursor = target.selectionStart;
  if (target.id === 'work-patient-search') {
    workPatientQuery = target.value;
    workPatientPage = 1;
  } else workReportQuery = target.value;
  const id = target.id;
  legacyHooks.render();
  const replacement = document.getElementById(id);
  replacement.focus();
  replacement.setSelectionRange(cursor, cursor);
});

document.addEventListener('change', (event) => {
  if (event.target.id !== 'staff-case-visit') return;
  state.staffWorkspace.visitId = event.target.value;
  selection.imagingVisitId = event.target.value;
  legacyHooks.save();
  legacyHooks.render();
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.id === 'staff-clinical-form') {
    event.preventDefault();
    const data = new FormData(form);
    const context = staffContext();
    storeInformationDraft({
      ...context.draft,
      clinical: String(data.get('clinical') || '').trim(),
      source: String(data.get('source') || '').trim(),
    });
    legacyHooks.save();
    legacyHooks.render();
    legacyHooks.toast('患者资料已保存');
  }
  if (form.id === 'staff-report-select-form') {
    event.preventDefault();
    const data = new FormData(form);
    dialog.close();
    openStaffPatient(String(data.get('patient')), 'report');
  }
});

scopeRequirements.push([
  '本次易用性反馈',
  '工作人员按任务和患者处理业务',
  '待办、患者、报告三个主入口；档案内补资料、随访与整理报告',
  '日常流程已简化，技术接入集中在系统设置',
]);

export { staffContext, staffTasks, workTaskFilter, openStaffPatient };
