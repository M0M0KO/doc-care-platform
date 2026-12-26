import { BASE_DATE } from '../core/constants.js';
import { escapeHtml, dialog, main } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { newCareId, companionNow } from '../core/records.js';
import { state } from '../data/store.js';
import {
  patientPlans,
  dailyPlansHtml,
  patientDailyRecords,
  dailyRecordsHtml,
  companionComposer,
  companionQuickChips,
} from './companion.js';
import { heading, pages } from './dashboard.js';
import { familyContext, familyHeading } from './portal.js';
import { staffTasks, workTaskFilter } from './staff.js';
import { uploadRows, uploadMriKinds, uploadRegistryPanel } from './uploads.js';

// Task-centred presentation over the existing prototype. No clinical or transport services.
const careStageLabels = {
  unknown: '照护阶段待补充',
  inpatient: '住院照护',
  discharge: '准备出院',
  home: '居家随访',
  transfer: '转院或机构照护',
};
const careStageHelp = {
  unknown: '补充目前在哪里照护，首页会显示相应的交接提示。',
  inpatient: '先补充住院资料，照护与设备使用按病区安排。出院时继续沿用这份档案。',
  discharge: '和照护团队确认个人计划、设备安排和随访联系人，再带着同一份档案回家。',
  home: '按已确认的个人计划照护，记录变化，复诊后继续补充报告。',
  transfer: '沿用原档案补充接收机构和近期情况，请工作人员核对后续联系安排。',
};

function careJourney(patientId) {
  return (
    state.careJourneys[patientId] || {
      stage: 'unknown',
      checklist: {},
      notes: '',
      contact: '',
      source: '',
      updatedAt: '',
    }
  );
}
function journeyStrip(context, staff = false) {
  const journey = careJourney(context.patient.id);
  const phase = ['inpatient', 'discharge', 'home'].indexOf(journey.stage);
  return `<section class="ux-journey" aria-label="连续照护阶段"><div class="ux-journey-title"><div><strong>${careStageLabels[journey.stage] || careStageLabels.unknown}</strong><span>${escapeHtml(context.patient.id)}${journey.source ? ` · ${escapeHtml(journey.source)}` : ' · 同一份档案持续使用'}</span></div><button class="text-button" data-ux-action="journey" data-patient="${context.patient.id}">${staff ? '编辑交接信息' : '更新照护阶段'}</button></div><ol class="ux-steps">${['住院照护', '出院交接', '居家随访'].map((title, i) => `<li class="${phase === i ? 'current' : ''}" ${phase === i ? 'aria-current="step"' : ''}><span aria-hidden="true">${phase === i ? '●' : '○'}</span>${title}</li>`).join('')}</ol><p>${careStageHelp[journey.stage] || careStageHelp.unknown}</p>${journey.contact ? `<p class="ux-contact-note">交接联系人：${escapeHtml(journey.contact)}（${escapeHtml(journey.handoverSource || journey.source || '来源待核对')}）</p>` : ''}</section>`;
}
function journeyDialog(patientId) {
  const patient = state.patients.find((item) => item.id === patientId);
  if (!patient) return;
  const journey = careJourney(patientId),
    staff = state.portal.mode === 'staff';
  legacyHooks.openDialog(
    staff ? '照护阶段与出院交接' : '目前在哪里照护？',
    `<p class="subtitle">${escapeHtml(patientId)} · 更新阶段会保留既有资料和报告。</p><form id="ux-journey-form" data-patient="${patientId}" data-role="${staff ? 'staff' : 'family'}"><label class="form-field">当前照护阶段<select name="stage">${Object.entries(
      careStageLabels,
    )
      .map(
        ([id, label]) =>
          `<option value="${id}" ${journey.stage === id ? 'selected' : ''}>${label}</option>`,
      )
      .join('')}</select></label>${
      staff
        ? `<fieldset class="ux-checklist"><legend>出院交接已确认事项</legend>${[
            ['plan', '个人照护计划已交付'],
            ['device', '设备去向、充电及使用已说明'],
            ['training', '家属已完成一次操作演示'],
            ['followup', '随访接收人员与安排已确认'],
          ]
            .map(
              ([id, title]) =>
                `<label class="check-line"><input type="checkbox" name="${id}" ${journey.checklist?.[id] ? 'checked' : ''}>${title}</label>`,
            )
            .join(
              '',
            )}</fieldset><label class="form-field">交接联系人／团队<input class="field" name="contact" maxlength="150" value="${escapeHtml(journey.contact || '')}" placeholder="填写实际确认的团队，未知可留空"></label><label class="form-field section-space">登记人员<input class="field" name="operator" required maxlength="80" placeholder="演示人员"></label>`
        : '<p class="subtle-note">家属补充的阶段会标明来源，出院交接事项仍由工作人员核对。</p>'
    }<label class="form-field section-space">补充说明（可选）<textarea name="notes" maxlength="1000" placeholder="请用虚构信息体验">${escapeHtml(journey.notes || '')}</textarea></label></form>`,
    '<button class="button" data-action="close-dialog">暂不修改</button><button class="button primary" type="submit" form="ux-journey-form">保存阶段信息</button>',
  );
}

function uxFamilyVisitDialog() {
  if (state.portal.mode !== 'family') return;
  const context = familyContext();
  legacyHooks.openDialog(
    '新增一次资料记录',
    `<p class="subtitle">${context.patient.id} · 复诊或出现新的情况时，建立新的记录日期，原资料继续保留。</p><form id="ux-family-visit-form" data-patient="${context.patient.id}"><label class="form-field">这次资料的记录日期<input class="field" name="date" type="date" required value="${BASE_DATE}"></label><label class="form-field section-space">记录名称<input class="field" name="label" required maxlength="100" placeholder="如出院记录、复诊或近期变化"></label><p class="subtle-note">演示默认日期为${BASE_DATE}，请按资料实际日期修改。不同日期的资料不会自动合并成同一次评估。</p></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="ux-family-visit-form">建立记录日期</button>',
  );
}

function uxDevicePanel(context) {
  const { device, alerts } = context;
  const needsCheck =
    !!device && (device.wear.contact !== 'on' || device.wear.missingMinutes > 0 || !device.online);
  const label = !device ? '尚未关联设备' : needsCheck ? '有数据需要确认' : '演示设备有读数';
  return `<article class="card ux-panel"><div class="family-panel-heading"><h2>设备与联系</h2><span class="status ${needsCheck ? 'amber' : 'gray'}">${label}</span></div>${device ? `<div class="ux-device-reading"><strong>${device.wear.skinTemperature === null ? '暂无读数' : `${device.wear.skinTemperature.toFixed(1)}<small> °C</small>`}</strong><span>贴肤温度 · 演示数据</span></div><p class="ux-muted">最近同步 ${escapeHtml(device.lastSeen)}。设备读数与手工测量体温分别记录。</p>` : '<p class="ux-muted">没有设备也可以先补资料、记照护和查看报告。</p>'}<div class="ux-button-row">${alerts.length ? `<button class="button" data-care-action="family-response" data-id="${alerts[0].id}">反馈佩戴情况</button>` : '<button class="button" data-companion-question="设备没有温度读数怎么办？">设备使用帮助</button>'}<button class="text-button" data-companion-action="handoff">联系工作人员</button></div></article>`;
}
function uxFamilyNext(context) {
  if (context.alerts.length)
    return {
      label: '有一件事需要确认',
      title: '先反馈设备与患者的当前情况',
      text: '无数据可能与充电、连接或停戴有关。反馈后会保留记录，供工作人员继续核实。',
      button: '反馈当前情况',
      action: `data-care-action="family-response" data-id="${context.alerts[0].id}"`,
      tone: 'attention',
    };
  if (!context.sources.length)
    return {
      label: '从这里开始',
      title: '先补充一点你知道的情况',
      text: '写一段病程或近期变化就可以，检查和量表以后再补。',
      button: '填写患者情况',
      action: 'data-route="my-info"',
      tone: '',
    };
  if (!context.report)
    return {
      label: '资料已备好',
      title: '把已有信息放在一起看',
      text: '不必等检查全部齐全，可以先整理一份初步综合报告。',
      button: '整理已有资料',
      action: 'data-portal-action="get-report"',
      tone: '',
    };
  if (!context.matchingReport)
    return {
      label: '资料有更新',
      title: '为新增资料更新报告',
      text: '保留上一版，只整理发生变化的内容。',
      button: '更新综合报告',
      action: 'data-portal-action="get-report"',
      tone: '',
    };
  return {
    label: '今天可以做',
    title: '记下今天的照护与变化',
    text: '有新观察、已完成事项或疑问，随时记一笔，后续联系时更容易说清楚。',
    button: '记一笔照护情况',
    action: 'data-companion-action="daily"',
    tone: '',
  };
}
legacyHooks.familyHomePage = function () {
  const context = familyContext(),
    next = uxFamilyNext(context);
  const plans = patientPlans(context.patient.id),
    done = plans.filter((item) => item.completed).length;
  const requests = state.serviceRequests.filter((item) => item.patientId === context.patient.id);
  return `${familyHeading('照护首页', '先处理需要确认的事，再完成今天的照护。')}${journeyStrip(context)}<section class="ux-next ${next.tone}"><div><span class="ux-eyebrow">${next.label}</span><h2>${next.title}</h2><p>${next.text}</p>${context.alerts.length > 1 ? `<span class="ux-muted">另有${context.alerts.length - 1}条提醒，反馈后可继续查看。</span>` : ''}</div><button class="button primary" ${next.action}>${next.button}</button></section><section class="ux-home-grid"><article class="card ux-panel"><div class="family-panel-heading"><h2>今日照护</h2><span class="count-label">${plans.length ? `${done} / ${plans.length} 项已记录完成` : '按个人计划安排'}</span></div>${dailyPlansHtml(context.patient.id)}<div class="ux-button-row"><button class="button" data-companion-action="daily">记录观察</button><button class="text-button" data-companion-action="handoff">请工作人员协助</button></div>${patientDailyRecords(context.patient.id).length ? `<details class="ux-details"><summary>查看近期照护记录</summary>${dailyRecordsHtml(context.patient.id)}</details>` : ''}</article>${uxDevicePanel(context)}</section><section class="ux-quick-grid" aria-label="常用操作"><button class="card ux-shortcut" data-route="my-info"><span class="ux-shortcut-icon" aria-hidden="true">▤</span><strong>补资料、传报告</strong><span>临床情况、检查报告与已有量表</span></button><button class="card ux-shortcut" data-route="my-report"><span class="ux-shortcut-icon" aria-hidden="true">▧</span><strong>查看综合报告</strong><span>${context.report ? `第${context.report.version}版 · ${context.matchingReport ? '沿用已有结果' : '有资料更新'}` : '部分资料也可以先整理'}</span></button><button class="card ux-shortcut" data-route="care-assistant"><span class="ux-shortcut-icon" aria-hidden="true">✧</span><strong>问照护助手</strong><span>照护、设备与资料问题，从这里问</span></button></section><section class="card ux-panel ux-ask"><div><h2>有问题，直接说</h2><p class="ux-muted">不清楚该去哪个页面，也可以先在这里问。</p></div>${companionComposer('companion-home-form', true)}${companionQuickChips()}</section>${
    requests.length
      ? `<section class="card ux-panel section-space"><div class="family-panel-heading"><h2>我提交的协助请求</h2><span class="count-label">最近${Math.min(requests.length, 3)}项</span></div>${requests
          .slice(-3)
          .reverse()
          .map(
            (request) =>
              `<div class="ux-request"><strong>${escapeHtml(request.type)}</strong><span class="status gray">${escapeHtml(request.status)}</span><p>${escapeHtml(request.history?.at(-1)?.notes || '已保留你的说明，等待工作人员处理。')}</p></div>`,
          )
          .join('')}<p class="ux-muted">本原型演示本地待办，不发送真实通知。</p></section>`
      : ''
  }`;
};

legacyHooks.familyInformationPage = function () {
  const context = familyContext(),
    { patient, draft, sources, assessments } = context;
  const files = uploadRows(context);
  return `${familyHeading('资料与评估', '先写已知情况，检查和量表有了再补。')}<div class="ux-context"><strong>${escapeHtml(patient.id)}</strong><label class="ux-visit-picker">资料时间点<select id="ux-family-visit">${state.imaging.visits
    .filter((visit) => visit.patientId === patient.id)
    .map(
      (visit) =>
        `<option value="${escapeHtml(visit.id)}" ${visit.id === context.visit.id ? 'selected' : ''}>${escapeHtml(visit.date)} · ${escapeHtml(visit.label)}</option>`,
    )
    .join(
      '',
    )}</select></label><button class="text-button" data-ux-action="family-visit">新增记录日期</button><span>填写的文字保存在本浏览器</span></div><section class="card ux-panel ux-clinical"><div class="family-panel-heading"><h2>先说说目前的情况</h2><span id="ux-save-status" role="status" aria-live="polite">${draft.clinical ? '已有本地草稿' : '可先写一段'}</span></div><p class="ux-muted">比如什么时候受伤、近期有什么变化、正在怎样照护。不知道的内容可以留空。</p><form id="family-clinical-form"><label class="form-field" for="ux-clinical">病程、用药或近期变化<textarea id="ux-clinical" name="clinical" maxlength="5000" placeholder="写下你已经知道的情况……">${escapeHtml(draft.clinical)}</textarea></label><div class="family-info-form-bottom"><label class="form-field">这些信息来自哪里？<input name="source" class="field" maxlength="150" placeholder="如家属观察、出院记录" value="${escapeHtml(draft.source)}"></label><button class="button primary" type="submit">保存并整理已有信息</button></div><div id="family-input-status" class="phone-status" role="status"></div><p id="ux-clinical-error" class="ux-error" role="alert"></p></form></section><section class="card ux-panel section-space"><div class="family-panel-heading"><h2>补充已有检查报告</h2><span class="count-label">可稍后补充</span></div><p class="ux-muted">报告照片、PDF 或文字都可以。不需要准备原始脑电或影像文件。</p><div class="ux-exam-grid">${[
    ['eeg', 'EEG 脑电报告'],
    ['mri', 'MRI 磁共振报告'],
    ['pet', 'PET 检查报告'],
  ]
    .map(([kind, title]) => {
      const count = files.filter((file) =>
        kind === 'mri' ? uploadMriKinds.includes(file.kind) : file.kind === kind,
      ).length;
      return `<article class="ux-exam"><h3>${title}</h3><p>${draft[kind] ? '已补充文字描述' : '暂未补充描述'}${count ? ` · ${count}份文件登记` : ''}</p><button class="button" data-upload-action="open" data-kind="${kind}">选择报告文件</button><button class="text-button" data-portal-action="add-exam" data-kind="${kind}">直接填写报告文字</button></article>`;
    })
    .join(
      '',
    )}</div><p class="ux-muted ux-demo-note">请使用演示文件。此处仅登记文件信息，尚未传输或解析；报告文字需要另行填写。</p></section><section class="card ux-panel section-space"><div class="family-panel-heading"><h2>已有专业评估</h2><span class="count-label">可选填</span></div><p class="ux-muted">照着已有专业评估记录填写。不清楚分项时，可以联系工作人员协助。</p><div class="ux-button-row"><button class="button" data-care-action="assessment" data-type="CRS-R" data-patient="${patient.id}" data-family="yes">录入已有 CRS-R</button><button class="button" data-care-action="assessment" data-type="SECONDs" data-patient="${patient.id}" data-family="yes">录入已有 SECONDs</button><button class="text-button" data-care-action="family-observation" data-patient="${patient.id}">只想记录日常观察</button></div>${assessments
    .slice()
    .reverse()
    .slice(0, 4)
    .map(
      (record) =>
        `<button class="family-record-row" data-care-action="assessment-detail" data-id="${record.id}"><span>${record.type} · ${escapeHtml(record.date)}</span><strong>${record.reviewed ? '已核对' : '待核对'}</strong></button>`,
    )
    .join(
      '',
    )}</section>${uploadRegistryPanel(context)}${sources.length ? `<details class="card ux-source-list section-space"><summary>查看已记录的信息来源（${sources.length}）</summary>${sources.map((source) => `<article><strong>${escapeHtml(source.title)}</strong><p>${escapeHtml(source.date)} · ${escapeHtml(source.source)}</p></article>`).join('')}</details>` : ''}`;
};

function uxReportReading(report) {
  return `<article class="card ux-report"><header><span class="ux-eyebrow">已有信息综合 · 整理草稿</span><h2>${escapeHtml(report.title)}</h2><p>${escapeHtml(report.patientId)} · ${escapeHtml(report.visitLabel)} · 第${report.version}版</p><p class="ux-muted">资料参考日期 ${escapeHtml(report.referenceDate)} · 整理日期 ${escapeHtml(report.generatedDate)}</p></header>${report.sections.map((section, i) => `<details class="ux-report-section" ${i === 0 ? 'open' : ''}><summary>${escapeHtml(section.title)}</summary>${section.paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph.text)}${paragraph.sourceIds.length ? `<span class="report-source-tags">${paragraph.sourceIds.map((id) => `<button class="report-source-tag" data-report-action="source" data-report="${report.id}" data-source="${id}">${escapeHtml(id)}</button>`).join('')}</span>` : ''}</p>`).join('')}</details>`).join('')}<details class="ux-report-section"><summary>资料来源（${report.sources.length}）</summary>${report.sources.map((source) => `<p><strong>${escapeHtml(source.id)} · ${escapeHtml(source.title)}</strong><br>${escapeHtml(source.date)} · ${escapeHtml(source.source)} · ${escapeHtml(source.type)}</p>`).join('') || '<p>量表与随访来源见相应段落。</p>'}</details><p class="ux-report-note">按已提供资料整理，供沟通和核对。此原型使用模板生成，不能替代专业评估。</p></article>`;
}
legacyHooks.familyReportPage = function () {
  const { report, matchingReport, reports, sources } = familyContext();
  if (!report)
    return `${familyHeading('综合报告', '把已有资料汇总，先看清目前知道什么。')}<section class="card ux-empty"><span aria-hidden="true">▧</span><h2>${sources.length ? '已有部分资料，可以先整理' : '先补充一点已知情况'}</h2><p>${sources.length ? '不需要把所有检查都补齐。报告会保留资料来源，并说明缺项。' : '写一段病程或一项已有检查描述，就可以开始。'}</p><button class="button primary" ${sources.length ? 'data-portal-action="get-report"' : 'data-route="my-info"'}>${sources.length ? '整理已有信息' : '去填写患者情况'}</button></section>`;
  return `${familyHeading('综合报告', '先看已有信息，需要时展开细节。')}<section class="ux-report-status ${matchingReport ? '' : 'has-updates'}"><div><strong>${matchingReport ? '资料未变化，继续使用这一版' : '有新资料，可以更新报告'}</strong><p>第${report.version}版 · ${escapeHtml(report.generatedAt || report.generatedDate)}</p></div><div class="ux-button-row">${!matchingReport ? '<button class="button primary" data-portal-action="get-report">更新综合报告</button>' : ''}<button class="button" data-report-action="export" data-id="${report.id}">导出报告</button></div></section><div class="ux-report-facts"><div><strong>${report.sources.length}</strong><span>条报告来源</span></div><div><strong>${reports.length}</strong><span>个历史版本</span></div><div><strong>可追溯</strong><span>点击来源标签核对</span></div></div>${report.update ? `<details class="ux-change"><summary>这版更新了什么？</summary><p>${escapeHtml(report.update.reason || '根据本次提供的信息整理。')}</p></details>` : ''}${uxReportReading(report)}${
    reports.length > 1
      ? `<details class="card ux-source-list section-space"><summary>查看历史版本（${reports.length}）</summary>${reports
          .slice()
          .reverse()
          .map(
            (item) =>
              `<button class="family-record-row" data-report-action="view" data-id="${item.id}"><span>第${item.version}版 · ${escapeHtml(item.generatedDate)}</span><strong>查看</strong></button>`,
          )
          .join('')}</details>`
      : ''
  }<div class="ux-report-followup"><button class="button" data-route="my-info">继续补充资料</button><button class="text-button" data-companion-question="帮我看看已有资料和报告">看不明白，问照护助手</button></div>`;
};

let uxTaskSearch = '',
  uxTaskPage = 1;
function uxTaskFiltered() {
  const query = uxTaskSearch.trim().toLowerCase();
  return staffTasks().filter(
    (task) =>
      (workTaskFilter === 'all' || task.category === workTaskFilter) &&
      (!query || `${task.patientId} ${task.title} ${task.detail}`.toLowerCase().includes(query)),
  );
}
legacyHooks.workTaskList = function (tasks, compact = false) {
  if (!tasks.length)
    return '<div class="empty"><strong>没有符合条件的待办</strong>可以换一个患者编号或任务类型。</div>';
  return `<div class="work-task-list ${compact ? 'compact-tasks' : ''}">${tasks.map((task) => `<article class="work-task-row ux-task-row"><div class="work-task-mark ${task.priority === 0 ? 'urgent' : ''}" aria-hidden="true">${task.category === 'contact' ? '☎' : task.category === 'review' ? '▤' : '✧'}</div><div class="work-task-main"><div><button class="text-button" data-work-action="patient" data-patient="${task.patientId}">${escapeHtml(task.patientId)}</button><span class="status ${task.priority === 0 ? 'amber' : 'gray'}">${escapeHtml(task.label)}</span></div><h3>${escapeHtml(task.title)}</h3><p>${escapeHtml(task.detail)}</p>${state.taskAssignments[task.id] ? `<span class="ux-assignee">承接：${escapeHtml(state.taskAssignments[task.id].operator)}</span>` : ''}</div><button class="button ${task.priority === 0 ? 'primary' : ''}" data-ux-action="task" data-id="${escapeHtml(task.id)}">查看并处理</button></article>`).join('')}</div>`;
};
function uxTaskResults(tasks) {
  const totalPages = Math.max(1, Math.ceil(tasks.length / 8));
  uxTaskPage = Math.min(uxTaskPage, totalPages);
  return `${legacyHooks.workTaskList(tasks.slice((uxTaskPage - 1) * 8, uxTaskPage * 8))}<div class="table-bottom"><span>第${uxTaskPage} / ${totalPages}页</span><div class="ux-button-row"><button class="button compact" data-ux-action="task-prev" ${uxTaskPage === 1 ? 'disabled' : ''}>上一页</button><button class="button compact" data-ux-action="task-next" ${uxTaskPage === totalPages ? 'disabled' : ''}>下一页</button></div></div>`;
}
legacyHooks.staffTodayPage = function () {
  const all = staffTasks(),
    filtered = uxTaskFiltered(),
    totalPages = Math.max(1, Math.ceil(filtered.length / 8));
  uxTaskPage = Math.min(uxTaskPage, totalPages);
  return `${heading('待办工作', '先处理优先联系与核实事项，再完成本轮随访。', '<button class="button" data-route="work-patients">查找患者</button>')}<div class="ux-work-stats">${[
    ['all', '全部待办', all.length],
    ['contact', '联系与随访', all.filter((t) => t.category === 'contact').length],
    ['review', '资料核对', all.filter((t) => t.category === 'review').length],
    ['service', '家属诉求', all.filter((t) => t.category === 'service').length],
  ]
    .map(
      ([id, label, count]) =>
        `<button class="card ${workTaskFilter === id ? 'selected' : ''}" data-work-filter="${id}" aria-pressed="${workTaskFilter === id}"><span>${label}</span><strong>${count}</strong></button>`,
    )
    .join(
      '',
    )}</div><div class="ux-queue-toolbar"><label class="ux-search"><span class="sr-only">搜索患者或任务</span><input class="field" id="ux-task-search" type="search" placeholder="搜索患者编号或待办内容" value="${escapeHtml(uxTaskSearch)}"></label><span class="count-label" id="ux-task-result-count">${filtered.length}项${filtered.some((t) => t.priority === 0) ? ` · ${filtered.filter((t) => t.priority === 0).length}项优先处理` : ''}</span></div><section class="card" id="ux-task-results">${uxTaskResults(filtered)}</section>`;
};
function uxTaskDialog(id) {
  const task = staffTasks().find((item) => item.id === id);
  if (!task) return;
  const assignment = state.taskAssignments[id];
  legacyHooks.openDialog(
    task.title,
    `<div class="ux-task-context"><strong>${escapeHtml(task.patientId)}</strong><span class="status ${task.priority === 0 ? 'amber' : 'gray'}">${escapeHtml(task.label)}</span></div><h3 class="detail-heading">为什么需要处理</h3><p>${escapeHtml(task.detail)}</p><p class="ux-muted">打开原始记录完成联系或核对，处理结果继续保留在患者档案中。</p><form id="ux-assignment-form" data-id="${escapeHtml(id)}"><label class="form-field">本任务承接人员<input class="field" name="operator" required maxlength="80" value="${escapeHtml(assignment?.operator || '')}" placeholder="填写演示人员"></label><button class="text-button" type="submit">保存承接人员</button><div id="ux-assignment-status" role="status">${assignment ? '已记录承接人员；任务尚未完成。' : ''}</div></form>`,
    `<button class="button" data-work-action="patient" data-patient="${task.patientId}">查看患者档案</button><button class="button primary" ${task.action}>${task.category === 'review' ? '打开资料核对' : task.category === 'contact' ? '打开联系记录' : '办理家属诉求'}</button>`,
  );
}
const staffOverviewBeforeUsability = legacyHooks.staffCaseOverview;
legacyHooks.staffCaseOverview = function (context) {
  return journeyStrip(context, true) + staffOverviewBeforeUsability(context);
};

Object.assign(pages, {
  'care-home': legacyHooks.familyHomePage,
  'my-info': legacyHooks.familyInformationPage,
  'my-report': legacyHooks.familyReportPage,
  'work-today': legacyHooks.staffTodayPage,
});

document.addEventListener(
  'click',
  (event) => {
    if (event.target.closest('[data-work-filter]')) uxTaskPage = 1;
    if (dialog.open && event.target.closest('[data-work-action="patient"]')) dialog.close();
  },
  true,
);
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-ux-action]');
  if (!button) return;
  switch (button.dataset.uxAction) {
    case 'journey':
      journeyDialog(button.dataset.patient);
      break;
    case 'task':
      uxTaskDialog(button.dataset.id);
      break;
    case 'task-prev':
      uxTaskPage--;
      legacyHooks.render();
      break;
    case 'task-next':
      uxTaskPage++;
      legacyHooks.render();
      break;
    case 'family-visit':
      uxFamilyVisitDialog();
      break;
  }
});
document.addEventListener('input', (event) => {
  if (event.target.closest('#family-clinical-form')) {
    const badge = document.getElementById('ux-save-status');
    if (badge) badge.textContent = '已保存到本浏览器';
    const error = document.getElementById('ux-clinical-error');
    if (error) error.textContent = '';
  }
  if (event.target.id !== 'ux-task-search') return;
  uxTaskSearch = event.target.value;
  uxTaskPage = 1;
  const filtered = uxTaskFiltered();
  const results = document.getElementById('ux-task-results');
  if (results) results.innerHTML = uxTaskResults(filtered);
  const count = document.getElementById('ux-task-result-count');
  if (count)
    count.textContent = `${filtered.length}项${filtered.some((t) => t.priority === 0) ? ` · ${filtered.filter((t) => t.priority === 0).length}项优先处理` : ''}`;
});
document.addEventListener('change', (event) => {
  if (event.target.id !== 'ux-family-visit' || state.portal.mode !== 'family') return;
  const context = familyContext();
  if (
    !state.imaging.visits.some(
      (visit) => visit.id === event.target.value && visit.patientId === context.patient.id,
    )
  )
    return;
  state.portal.visitId = event.target.value;
  legacyHooks.save();
  legacyHooks.render();
});
document.addEventListener(
  'submit',
  (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (
      form.id === 'family-clinical-form' &&
      !String(new FormData(form).get('clinical') || '').trim() &&
      !familyContext().sources.length
    ) {
      event.preventDefault();
      event.stopPropagation();
      document.getElementById('ux-clinical-error').textContent =
        '先写一点已知情况，或补充一项已有报告文字，再整理信息。';
      document.getElementById('ux-clinical').focus();
    }
  },
  true,
);
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (
    !(form instanceof HTMLFormElement) ||
    !['ux-journey-form', 'ux-assignment-form', 'ux-family-visit-form'].includes(form.id)
  )
    return;
  event.preventDefault();
  const data = new FormData(form);
  if (form.id === 'ux-family-visit-form') {
    if (state.portal.mode !== 'family' || familyContext().patient.id !== form.dataset.patient) return;
    const label = String(data.get('label') || '').trim(),
      date = String(data.get('date') || '');
    if (!label || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const existing = state.imaging.visits.find(
      (visit) =>
        visit.patientId === form.dataset.patient && visit.date === date && visit.label === label,
    );
    const visit = existing || {
      id: newCareId('VISIT', state.imaging.visits),
      patientId: form.dataset.patient,
      date,
      label,
    };
    if (!existing) state.imaging.visits.push(visit);
    state.portal.visitId = visit.id;
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(existing ? '已打开这次记录' : '已建立记录日期，原资料继续保留');
    return;
  }
  if (form.id === 'ux-assignment-form') {
    if (state.portal.mode !== 'staff' || !staffTasks().some((item) => item.id === form.dataset.id))
      return;
    const operator = String(data.get('operator') || '').trim();
    if (!operator) {
      document.getElementById('ux-assignment-status').textContent = '请填写承接人员。';
      return;
    }
    state.taskAssignments[form.dataset.id] = { operator, updatedAt: companionNow() };
    legacyHooks.save();
    legacyHooks.render();
    document.getElementById('ux-assignment-status').textContent = '已记录承接人员；任务尚未完成。';
    legacyHooks.toast('承接人员已保存');
    return;
  }
  const staff = state.portal.mode === 'staff',
    patientId = form.dataset.patient;
  if (
    !state.patients.some((item) => item.id === patientId) ||
    (!staff && patientId !== state.portal.patientId) ||
    form.dataset.role !== (staff ? 'staff' : 'family')
  )
    return;
  const stage = String(data.get('stage') || 'unknown');
  if (!Object.hasOwn(careStageLabels, stage)) return;
  if (staff && !String(data.get('operator') || '').trim()) {
    legacyHooks.toast('请填写登记人员');
    return;
  }
  const previous = careJourney(patientId);
  // Family updates do not overwrite a staff handover or change the recorded clinical setting.
  state.careJourneys[patientId] = {
    ...previous,
    stage,
    notes: String(data.get('notes') || '').trim(),
    updatedAt: companionNow(),
    source: staff ? `工作人员登记：${String(data.get('operator') || '').trim()}` : '家属补充，待核对',
    ...(staff
      ? {
          contact: String(data.get('contact') || '').trim(),
          checklist: Object.fromEntries(
            ['plan', 'device', 'training', 'followup'].map((key) => [key, !!data.get(key)]),
          ),
          handoverSource: `工作人员登记：${String(data.get('operator') || '').trim()}`,
          handoverUpdatedAt: companionNow(),
        }
      : {}),
  };
  state.careJourneys[patientId].history = [
    ...(previous.history || []),
    {
      stage: previous.stage,
      notes: previous.notes,
      source: previous.source,
      updatedAt: previous.updatedAt,
      checklist: previous.checklist,
      contact: previous.contact,
    },
  ];
  legacyHooks.save();
  dialog.close();
  legacyHooks.render();
  legacyHooks.toast('阶段信息已保存，既有资料继续保留');
});

// Predictable keyboard navigation, focus return, and visible save state.
const dialogOpenBeforeUsability = legacyHooks.openDialog;
let uxDialogInvoker = null;
legacyHooks.openDialog = function (...args) {
  if (!dialog.open) uxDialogInvoker = document.activeElement;
  dialogOpenBeforeUsability(...args);
};
dialog.addEventListener('close', () => {
  if (uxDialogInvoker?.isConnected) uxDialogInvoker.focus();
  uxDialogInvoker = null;
});
document.body.insertAdjacentHTML('afterbegin', '<a class="ux-skip" href="#main">跳到主要内容</a>');
document.querySelector('.ux-skip').addEventListener('click', (event) => {
  event.preventDefault();
  main.focus();
  main.scrollIntoView();
});
export function refreshAccessibility() {
  document.body.classList.add('usability-interface');
  const brand = document.querySelector('.brand');
  if (brand) brand.setAttribute('href', state.portal.mode === 'family' ? '#care-home' : '#work-today');
  const search = document.getElementById('ux-task-search');
  if (search) search.setAttribute('aria-label', '搜索患者编号或待办内容');
}

export { careJourney };
