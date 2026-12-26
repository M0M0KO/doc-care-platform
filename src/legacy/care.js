import { workTime, validFuture, timelineStamp } from '../features/staff/schedule.js';
import { BASE_DATE } from '../core/constants.js';
import { escapeHtml, dialog } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { routeNames } from '../core/navigation.js';
import { newCareId, companionNow } from '../core/records.js';
import { state } from '../data/store.js';
import { assessmentTotal, CRS_R_FIELDS, completeCrsr } from '../features/assessments/scoring.js';
import { assessmentVisit } from '../features/assessments/visits.js';
import { evaluateCareAlerts } from '../features/watch/alerts.js';
import { pages, heading, metric, patientOptions, pendingPatients } from './dashboard.js';

function activeCareAlerts() {
  return state.careAlerts.filter((alert) => alert.status !== 'closed');
}

function careStatus(status) {
  const labels = {
    family: '待家属响应',
    call: '待电话联系',
    retry: '待回拨',
    review: '结局待复核',
    closed: '已闭环',
  };
  return `<span class="status ${['call', 'retry', 'review'].includes(status) ? 'amber' : status === 'closed' ? '' : 'blue'}">${labels[status] || escapeHtml(status)}</span>`;
}
function vitalLabel(patient) {
  return (
    {
      unknown: '结局待核实',
      alive: '存活 · 有联系记录',
      'death-reported': '家属报告死亡 · 待复核',
      'deceased-verified': '死亡 · 已人工核实',
    }[patient.vitalStatus] || '结局待核实'
  );
}
function latestOutcome(patientId) {
  return state.outcomeRecords.filter((record) => record.patientId === patientId).at(-1);
}

Object.assign(routeNames, {
  watch: '24小时照护',
  scales: '量表评估',
  outcomes: '结局随访',
  scope: '需求与依据',
});
const careNav = document.querySelector('nav');
careNav
  .querySelector('[data-route="devices"]')
  .insertAdjacentHTML(
    'beforebegin',
    '<a href="#watch" data-route="watch"><span class="nav-icon">◷</span>24小时照护<span class="nav-count" id="care-alert-count"></span></a>',
  );
careNav
  .querySelector('[data-route="assistant"]')
  .insertAdjacentHTML(
    'beforebegin',
    '<a href="#scales" data-route="scales"><span class="nav-icon">▧</span>量表评估</a><a href="#outcomes" data-route="outcomes"><span class="nav-icon">◈</span>结局随访</a>',
  );
careNav.insertAdjacentHTML(
  'beforeend',
  '<a href="#scope" data-route="scope"><span class="nav-icon">≡</span>需求与依据</a>',
);
const previousUpdateNavCount = legacyHooks.updateNavCount;
legacyHooks.updateNavCount = function () {
  previousUpdateNavCount();
  const badge = document.getElementById('care-alert-count');
  if (badge) badge.textContent = activeCareAlerts().length;
};

function watchSummary() {
  const devices = state.devices;
  const calls = activeCareAlerts().filter((alert) => ['call', 'retry'].includes(alert.status)).length;
  const wearing = devices.filter((device) => device.wear.contact === 'on').length;
  return `<section class="care-overview-strip"><div><span class="eyebrow">连续佩戴与长期结局</span><h2>异常有提醒，联系有记录，结局有来源</h2><p>连续佩戴 ${wearing} / ${devices.length} 台 · 待电话联系 ${calls} 项 · 量表记录 ${state.assessments.length} 份</p></div><div class="care-strip-actions"><button class="button primary" data-route="watch">进入24小时照护</button><button class="button" data-route="scales">记录量表评估</button></div></section>`;
}
const previousOverview = pages.overview;
pages.overview = function () {
  return previousOverview().replace(
    '<section class="metrics"',
    `${watchSummary()}<section class="metrics"`,
  );
};

function alertCards() {
  const matches = state.careAlerts.slice().reverse();
  if (!matches.length)
    return '<div class="empty"><strong>当前没有佩戴提醒</strong>可在下方选择设备模拟缺测或停戴。</div>';
  return `<div class="care-alert-grid">${matches.map((alert) => `<article class="card care-alert"><div class="follow-card-top"><strong>${escapeHtml(alert.patientId)} · ${escapeHtml(alert.deviceId)}</strong>${careStatus(alert.status)}</div><h3>${alert.flags.map(escapeHtml).join(' / ')}</h3><p>持续 ${alert.elapsed} 分钟 · ${escapeHtml(alert.reminder)}</p><div class="care-alert-meta"><span>${escapeHtml(alert.created)}</span><span>电话记录 ${alert.contactRecords.length} 次</span></div>${alert.nextContact ? `<p class="subtitle">下次联系 ${escapeHtml(alert.nextContact)}</p>` : ''}<button class="button ${alert.status === 'closed' ? '' : 'primary'}" data-care-action="contact" data-id="${escapeHtml(alert.id)}">${alert.status === 'closed' ? '查看闭环记录' : '记录联系与结局'}</button></article>`).join('')}</div>`;
}

function wearTimeline(device) {
  const off = Math.min(1440, Math.max(0, device.wear.removedMinutes));
  const gap = Math.min(1440 - off, Math.max(0, device.wear.missingMinutes - off));
  const worn = Math.max(0, 1440 - off - gap);
  return `<div class="wear-timeline" aria-label="${device.id}过去24小时佩戴演示"><span class="wear-segment" style="flex:${Math.max(worn, 1)}" title="佩戴演示区间"></span>${gap ? `<span class="gap-segment" style="flex:${gap}" title="数据缺测 ${gap} 分钟"></span>` : ''}${off ? `<span class="removed-segment" style="flex:${off}" title="停戴 ${off} 分钟"></span>` : ''}</div><div class="timeline-axis"><span>昨天 09:42</span><span>今天 09:42</span></div>`;
}

function watchPage() {
  const onlineWear = state.devices.filter((device) => device.wear.contact === 'on').length;
  return `${heading('24小时照护', '连续佩戴与缺测发现，连接家属提醒、电话联系和结局核实。', '<button class="button" data-care-action="care-rules">设置演示规则</button><button class="button primary" data-care-action="simulate-wear">模拟佩戴事件</button>')}
    <div class="info-banner">当前为模拟时钟与模拟消息。缺测、停戴、电话升级时长均为可修改的演示参数。贴肤温度需按实际设备标定，测量位置与临床体温分别记录。</div>
    <div class="care-flow"><span>连续佩戴采集</span><b>›</b><span>持续缺测／停戴</span><b>›</b><span>家属端提醒</span><b>›</b><span>电话核实</span><b>›</b><span>结局记录与复评</span></div>
    <section class="metrics">${metric('当前佩戴', onlineWear, `/ ${state.devices.length} 台`, '接触状态演示', '24小时观察窗', '◷')}${metric('待处理佩戴提醒', activeCareAlerts().length, '项', `缺测 ${state.careRules.missingMinutes} 分钟提醒`, `停戴 ${state.careRules.removedMinutes} 分钟提醒`, '⌁', true)}${metric('待电话联系', activeCareAlerts().filter((a) => ['call', 'retry'].includes(a.status)).length, '项', `持续 ${state.careRules.callMinutes} 分钟升级`, '人工核实', '☎', true)}${metric('结局待复核', state.patients.filter((p) => p.vitalStatus === 'death-reported').length, '人', '记录报告人和日期', '保留证据来源', '◈')}</section>
    <section class="section-space"><div class="care-section-heading"><h2>提醒与电话任务</h2><span class="count-label">同一设备事件自动去重</span></div>${alertCards()}</section>
    <section class="card section-space"><div class="card-table-header"><div><h2>连续佩戴概况</h2><p>24小时时间条为演示区间，完整采集明细在正式接口接入后保留。</p></div></div><div class="table-wrap"><table class="data-table wear-table"><thead><tr><th>患者 / 设备</th><th>24小时观察窗</th><th>贴肤温度</th><th>佩戴 / 数据状态</th><th>核实后的结局</th></tr></thead><tbody>${state.devices
      .map((device) => {
        const patient = state.patients.find((p) => p.id === device.patientId);
        return `<tr><td><button class="text-button" data-action="patient" data-id="${escapeHtml(patient.id)}">${escapeHtml(patient.id)}</button><small class="block-meta">${escapeHtml(device.id)}</small></td><td>${wearTimeline(device)}</td><td>${device.wear.skinTemperature === null ? '<span class="status amber">暂无读数</span>' : `${device.wear.skinTemperature.toFixed(1)} °C`}</td><td>${device.wear.contact === 'removed' ? `停戴 ${device.wear.removedMinutes} 分钟` : '接触状态：佩戴'}<small class="block-meta">${device.wear.missingMinutes ? `缺测 ${device.wear.missingMinutes} 分钟` : '本时点有温度读数'}</small></td><td>${vitalLabel(patient)}</td></tr>`;
      })
      .join('')}</tbody></table></div></section>`;
}

function openCareRules() {
  legacyHooks.openDialog(
    '连续佩戴提醒规则',
    `<form id="care-rules-form"><div class="form-grid">${[
      ['missingMinutes', '温度缺测提醒（分钟）'],
      ['removedMinutes', '持续停戴提醒（分钟）'],
      ['callMinutes', '未响应时电话升级（分钟）'],
      ['careIntervalMinutes', '照护提醒间隔（分钟）'],
    ]
      .map(
        ([key, label]) =>
          `<label class="form-field">${label}<input name="${key}" class="field" type="number" min="1" max="10080" step="1" required value="${state.careRules[key]}"></label>`,
      )
      .join(
        '',
      )}</div><p class="subtle-note">照护提醒间隔为演示配置，正式使用按个体照护计划设置。时间规则可在试用后调整。</p></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="care-rules-form">保存并重新评估任务</button>',
  );
}

function simulateWear() {
  legacyHooks.openDialog(
    '模拟连续佩戴事件',
    `<form id="simulate-wear-form"><div class="form-grid"><label class="form-field">设备<select name="device">${state.devices.map((device) => `<option value="${escapeHtml(device.id)}">${escapeHtml(device.id)} · ${escapeHtml(device.patientId)}</option>`).join('')}</select></label><label class="form-field">场景<select name="scenario"><option value="missing">持续无温度数据</option><option value="removed">摘下设备 / 停戴</option><option value="recovered">重新佩戴并恢复读数</option></select></label><label class="form-field">持续时间（分钟）<input class="field" name="minutes" type="number" required min="1" max="10080" value="90"></label><label class="form-field">数据或事件来源<select name="source"><option>设备事件模拟</option><option>家属停戴申报模拟</option></select></label></div><p class="subtle-note">每次模拟建立新事件。同一事件反复评估时复用已有任务，恢复读数保留原联系记录。</p></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" form="simulate-wear-form" type="submit">运行演示场景</button>',
  );
}

function contactDialog(id) {
  const alert = state.careAlerts.find((item) => item.id === id);
  if (!alert) return;
  const familyResponse = alert.familyResponse
    ? `<div class="timeline-item"><small>${escapeHtml(alert.familyResponse.date)} · 家属端原始反馈</small>${escapeHtml(alert.familyResponse.notes)}</div>`
    : '';
  const history =
    familyResponse +
    alert.contactRecords
      .map(
        (record) =>
          `<div class="timeline-item"><small>${escapeHtml(record.date)} · ${escapeHtml(record.operator)}</small>${escapeHtml(record.reason)}<br>${escapeHtml(record.notes)}</div>`,
      )
      .join('');
  legacyHooks.openDialog(
    `联系核实 · ${escapeHtml(alert.patientId)}`,
    `${careStatus(alert.status)}<p class="subtitle">${alert.flags.map(escapeHtml).join(' / ')}，持续 ${alert.elapsed} 分钟。</p>${history ? `<div class="timeline">${history}</div>` : ''}${alert.status === 'closed' ? '<p class="subtitle">本次事件已闭环，原提醒与联系记录继续保留。</p>' : `<form id="care-contact-form" data-id="${escapeHtml(id)}"><div class="form-grid"><label class="form-field">联系结果<select name="reason"><option value="removed">暂时摘下 / 洗浴 / 充电</option><option value="fault">设备故障 / 需要更换</option><option value="transfer">住院或转院</option><option value="alive">已联系，患者存活</option><option value="death">家属报告患者已死亡</option><option value="unreachable">未接通 / 待回拨</option></select></label><label class="form-field">联系人员<input name="operator" class="field" required maxlength="60" placeholder="演示工作人员"></label><label class="form-field">联系人 / 信息来源<input name="informant" class="field" required maxlength="80" placeholder="如主要照护家属"></label><label class="form-field">下次联系时间<input name="nextContact" class="field" type="datetime-local" value="2026-12-09T15:00" required></label><label class="form-field full">核实内容 / 待办<textarea name="notes" required maxlength="1000" placeholder="记录摘下原因、设备维护、患者情况或待补证据"></textarea></label></div></form>`}`,
    alert.status === 'closed'
      ? '<button class="button" data-action="close-dialog">关闭</button>'
      : '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="care-contact-form">保存电话记录</button>',
  );
}

function saveContact(alert, values) {
  const patient = state.patients.find((item) => item.id === alert.patientId);
  const device = state.devices.find((item) => item.id === alert.deviceId);
  const reasons = {
    removed: '暂时摘下 / 洗浴 / 充电',
    fault: '设备故障 / 待更换',
    transfer: '住院或转院',
    alive: '已联系，患者存活',
    death: '家属报告死亡',
    unreachable: '未接通',
  };
  const record = {
    date: workTime(),
    nextContact: values.reason === 'unreachable' ? values.nextContact : '',
    operator: values.operator,
    informant: values.informant,
    reason: reasons[values.reason],
    notes: values.notes,
  };
  alert.contactRecords.push(record);
  alert.nextContact = record.nextContact.replace('T', ' ');
  alert.outcome = values.reason;
  if (values.reason === 'unreachable') {
    alert.status = 'retry';
    return;
  }
  if (device) device.wear.responded = true;
  if (values.reason === 'death') {
    alert.status = 'review';
    if (patient.vitalStatus !== 'deceased-verified') patient.vitalStatus = 'death-reported';
    state.outcomeRecords.push({
      id: newCareId('OUT', state.outcomeRecords),
      patientId: patient.id,
      date: record.date.slice(0, 10),
      eventDate: '',
      vital: 'death-reported',
      setting: patient.setting,
      awareness: '未核实',
      source: `${values.informant} · 电话报告`,
      operator: values.operator,
      notes: values.notes,
      verified: false,
      alertId: alert.id,
    });
    return;
  }
  alert.status = 'closed';
  // A device-maintenance response alone does not establish the patient's vital status.
  if (values.reason === 'transfer') patient.setting = '住院 / 转院';
  if (values.reason === 'alive') {
    if (patient.vitalStatus !== 'deceased-verified') patient.vitalStatus = 'alive';
    state.outcomeRecords.push({
      id: newCareId('OUT', state.outcomeRecords),
      patientId: patient.id,
      date: record.date.slice(0, 10),
      eventDate: record.date.slice(0, 10),
      vital: 'alive',
      setting: patient.setting,
      awareness: '未核实',
      source: `${values.informant} · 电话核实`,
      operator: values.operator,
      notes: values.notes,
      verified: true,
      alertId: alert.id,
    });
  }
  if (values.reason === 'fault')
    state.serviceRequests.push({
      id: newCareId('SRV', state.serviceRequests),
      patientId: patient.id,
      deviceId: device.id,
      type: '设备检修 / 寄回更换',
      createdAt: record.date,
      status: '待处理',
      notes: values.notes,
    });
}

function assessmentRows(patientId = '') {
  const matches = state.assessments
    .filter((record) => !patientId || record.patientId === patientId)
    .slice()
    .reverse();
  return matches.length
    ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>患者 / 量表</th><th>评估日期</th><th>分数</th><th>来源与完整性</th><th>核对状态</th><th>操作</th></tr></thead><tbody>${matches
        .map((record) => {
          const total = assessmentTotal(record);
          return `<tr><td>${escapeHtml(record.patientId)}<small class="block-meta">${record.type}</small></td><td>${escapeHtml(record.date)}</td><td>${total === null ? '缺项，未计总分' : `${total} / ${record.type === 'CRS-R' ? 23 : 8}`}${record.index !== null && record.index !== undefined ? `<small class="block-meta">SECONDs index ${record.index} / 100</small>` : ''}</td><td>${escapeHtml(record.source)}<small class="block-meta">${escapeHtml(record.examiner)}</small></td><td><span class="status ${record.reviewed ? '' : 'amber'}">${record.reviewed ? (total === null ? '已核对 · 缺项保留' : '已核对来源') : '待专业核对'}</span></td><td><button class="text-button" data-care-action="assessment-detail" data-id="${record.id}">查看记录</button></td></tr>`;
        })
        .join('')}</tbody></table></div>`
    : '<div class="empty"><strong>量表记录等待录入</strong>可从患者端或管理端记录评估，保留原始来源与每次评估日期。</div>';
}
function scalesPage() {
  return `${heading('量表评估', '患者端提交评估资料，管理端核对来源并保留纵向记录。', '<button class="button" data-care-action="assessment" data-type="SECONDs">记录 SECONDs</button><button class="button primary" data-care-action="assessment" data-type="CRS-R">记录 CRS-R</button>')}<div class="two-column"><article class="card pad scale-intro"><span class="status">六个分项 · 原始总分 0–23</span><h2>CRS-R 评估记录</h2><p>记录听觉、视觉、运动、口部运动／言语、交流与觉醒分项。缺项保留空值，完整分项才计算总分。</p><a class="text-button" href="https://www.tbims.org/crs/CRSR_General_Guidelines.pdf" target="_blank" rel="noopener">查看官方施测与评分原则</a></article><article class="card pad scale-intro"><span class="status blue">等级 0–8 · 可选指数 0–100</span><h2>SECONDs 评估记录</h2><p>录入已有专业评估的等级、可选指数和原始来源。量表原文、演示视频与授权版本在正式接入时确认。</p><a class="text-button" href="https://pubmed.ncbi.nlm.nih.gov/32992025/" target="_blank" rel="noopener">查看原始验证论文</a></article></div><div class="info-banner section-space">家属观察、已有评估报告转录和直接标准化评估分别标注。CRS-R 标准评分需按手册直接施测，家属端可记录观察并申请专业评估。</div><section class="card"><div class="card-table-header"><h2>历次量表与核对记录</h2><span class="count-label">${state.assessments.length} 份演示记录</span></div>${assessmentRows()}</section>`;
}

let familyPatientId = '';
legacyHooks.assessmentDialog = function (type, patientId = '', fromFamily = false) {
  const fields =
    type === 'CRS-R'
      ? `<div class="form-grid">${CRS_R_FIELDS.map(([key, label, max]) => `<label class="form-field">${label}（0–${max}）<select name="${key}" data-crsr-score><option value="">未评估 / 无有效分数</option>${Array.from({ length: max + 1 }, (_, score) => `<option value="${score}">${score}</option>`).join('')}</select></label>`).join('')}</div><p class="scale-live-total" id="crsr-live-total">六个分项尚未完整，总分保留为空。</p>`
      : '<div class="form-grid"><label class="form-field">SECONDs 等级（0–8）<select name="score" required><option value="">请选择已有评估等级</option>' +
        Array.from({ length: 9 }, (_, score) => `<option value="${score}">${score}</option>`).join('') +
        '</select></label><label class="form-field">SECONDs index（可选，0–100）<input name="index" class="field" type="number" min="0" max="100" step="1" placeholder="有原始记录时填写"></label></div>';
  legacyHooks.openDialog(
    `记录 ${type} 评估`,
    `<form id="assessment-record-form" data-type="${type}" data-family="${fromFamily ? 'yes' : 'no'}"><div class="form-grid"><label class="form-field">患者<select name="patient">${patientOptions(patientId)}</select></label><label class="form-field">评估日期<input name="date" type="date" class="field" required value="${BASE_DATE}"></label><label class="form-field">资料来源<select name="source"><option>已有专业报告转录</option><option>专业人员直接施测</option></select></label><label class="form-field">原评估者 / 机构<input name="examiner" class="field" required maxlength="100" placeholder="填写原评估者或机构"></label><label class="form-field full">原始报告编号 / 证据定位<input name="evidence" class="field" required maxlength="160" placeholder="演示报告编号，正式版关联受控原文件"></label></div><div class="section-space">${fields}</div><label class="form-field section-space">记录说明 / 缺项原因<textarea name="notes" required maxlength="1200" placeholder="保留原记录条件、缺项原因及需要核对的信息"></textarea></label><p class="subtle-note">本页提供资料录入和流程演示。${type === 'CRS-R' ? '总分由有效的六个分项计算。' : '等级与 index 分别保留原始值。'}专业人员核对后保留审核记录。</p></form>`,
    `<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="assessment-record-form">提交待核对记录</button>`,
  );
};

legacyHooks.assessmentDetail = function (id) {
  const record = state.assessments.find((item) => item.id === id);
  if (!record) return;
  const total = assessmentTotal(record);
  legacyHooks.openDialog(
    `${record.type} · ${escapeHtml(record.patientId)}`,
    `<div class="details-grid">${[
      ['评估日期', record.date],
      ['资料来源', record.source],
      ['原评估者 / 机构', record.examiner],
      ['原始记录', record.evidence],
      ['总分 / 等级', total === null ? '缺项，未计算' : total],
      ['核对人员', record.reviewer || '待核对'],
    ]
      .map(
        ([label, value]) =>
          `<div class="detail-item"><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`,
      )
      .join(
        '',
      )}</div>${record.type === 'CRS-R' ? `<div class="score-grid section-space">${CRS_R_FIELDS.map(([key, label, max]) => `<div><span>${label}</span><strong>${record.scores[key] === null ? '缺项' : `${record.scores[key]} / ${max}`}</strong></div>`).join('')}</div>` : ''}<p class="subtitle section-space">${escapeHtml(record.notes)}</p>${record.reviewed ? '' : `<form id="review-assessment-form" data-id="${record.id}"><label class="form-field">核对人员<input name="reviewer" class="field" required maxlength="60" placeholder="核对原始评估资料的工作人员"></label><label class="check-line"><input type="checkbox" required>已核对原评估来源，缺项与原记录一致</label></form>`}`,
    `<button class="button" data-action="close-dialog">关闭</button>${record.reviewed ? '' : '<button class="button primary" form="review-assessment-form" type="submit">保存资料核对记录</button>'}`,
  );
};

function outcomesPage() {
  const verifiedDeath = state.patients.filter(
    (patient) => patient.vitalStatus === 'deceased-verified',
  ).length;
  const awaiting = state.patients.filter((patient) => patient.vitalStatus === 'death-reported').length;
  return `${heading('结局随访', '持续确认存活、照护去向与意识状态，保留事件日期和核实来源。', '<button class="button primary" data-care-action="outcome">＋ 记录结局联系</button>')}<div class="metrics">${metric('有存活联系记录', state.patients.filter((p) => p.vitalStatus === 'alive').length, '人', '人工联系记录', '可追溯来源', '☎')}${metric('待核实结局', state.patients.filter((p) => p.vitalStatus === 'unknown').length, '人', '待建立联系', '设备事件触发随访', '◷')}${metric('死亡报告待复核', awaiting, '人', '家属或机构报告', '等待补充证据', '◈', true)}${metric('死亡已核实', verifiedDeath, '人', '人工核实与事件日期', '保留历史记录', '▤')}</div><section class="card"><div class="table-wrap"><table class="data-table"><thead><tr><th>患者</th><th>当前结局记录</th><th>最近核实日期</th><th>照护去向 / 意识状态</th><th>来源</th><th>操作</th></tr></thead><tbody>${state.patients
    .map((patient) => {
      const record = latestOutcome(patient.id);
      return `<tr><td>${escapeHtml(patient.id)}</td><td><span class="status ${patient.vitalStatus.includes('reported') ? 'amber' : patient.vitalStatus === 'unknown' ? 'gray' : ''}">${vitalLabel(patient)}</span></td><td>${record ? escapeHtml(record.date) : '待联系'}</td><td>${escapeHtml(record?.setting || patient.setting)}<small class="block-meta">${escapeHtml(record?.awareness || '意识状态待专业核实')}</small></td><td>${escapeHtml(record?.source || '尚无结局核实记录')}</td><td><button class="text-button" data-care-action="outcome" data-patient="${escapeHtml(patient.id)}">记录 / 核实</button></td></tr>`;
    })
    .join(
      '',
    )}</tbody></table></div></section><section class="card pad section-space"><h2>设备维护与寄回更换</h2>${state.serviceRequests.length ? state.serviceRequests.map((request) => `<div class="device-line"><span>${escapeHtml(request.deviceId)} · ${escapeHtml(request.patientId)}</span><strong>${escapeHtml(request.type)} · ${escapeHtml(request.status)}</strong></div>`).join('') : '<p class="subtitle">电话核实选择设备故障后，自动登记维修 / 更换请求。</p>'}</section>`;
}

function outcomeDialog(patientId = '') {
  const selected = patientId || state.patients[0].id;
  const records = state.outcomeRecords
    .filter((record) => record.patientId === selected)
    .slice()
    .reverse();
  legacyHooks.openDialog(
    '记录与核实患者结局',
    `<form id="outcome-record-form"><div class="form-grid"><label class="form-field">患者<select name="patient">${patientOptions(selected)}</select></label><label class="form-field">结局记录<select name="vital"><option value="alive">已联系，确认存活</option><option value="unknown">未联系到，结局待核实</option><option value="death-reported">收到死亡报告，待复核</option><option value="deceased-verified">死亡，完成证据核实</option></select></label><label class="form-field">事件日期<input name="eventDate" class="field" type="date" required value="${BASE_DATE}" max="${BASE_DATE}"></label><label class="form-field">核实日期<input name="date" class="field" type="date" required value="${BASE_DATE}" max="${BASE_DATE}"></label><label class="form-field">照护去向<select name="setting"><option>居家照护</option><option>机构照护</option><option>住院 / 转院</option><option>其他 / 待核实</option></select></label><label class="form-field">意识状态来源<select name="awareness"><option>待专业评估</option><option>专业报告：昏迷</option><option>专业报告：UWS</option><option>专业报告：MCS−</option><option>专业报告：MCS＋</option><option>专业报告：eMCS</option></select></label><label class="form-field">报告人 / 证据来源<input name="source" class="field" required maxlength="160" placeholder="报告人、医院记录或核实依据"></label><label class="form-field">记录 / 核实人员<input name="operator" class="field" required maxlength="60" placeholder="演示随访人员"></label><label class="form-field full">联系与核实说明<textarea name="notes" required maxlength="1200" placeholder="记录电话核实内容、日期依据和资料位置"></textarea></label></div><label class="check-line"><input name="confirmed" type="checkbox">已核对死亡事件日期与来源证据（选择“死亡，完成证据核实”时必选）</label></form>${records.length ? `<h3 class="detail-heading">本患者历史记录</h3><div class="timeline">${records.map((record) => `<div class="timeline-item"><small>${escapeHtml(record.date)} · ${escapeHtml(record.source)}</small>${escapeHtml(record.notes)}<br>${record.verified ? '已核实' : '待核实'}</div>`).join('')}</div>` : ''}`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="outcome-record-form">保存结局记录</button>',
  );
}

function familyHomeContent(patient) {
  const device = state.devices.find((item) => item.patientId === patient.id);
  const alert = activeCareAlerts().find((item) => item.patientId === patient.id);
  return `${alert ? `<div class="phone-card family-alert"><h4>请确认佩戴与患者情况</h4><p>${alert.flags.map(escapeHtml).join(' / ')}，已持续 ${alert.elapsed} 分钟。</p><button class="button" data-care-action="family-response" data-id="${alert.id}">反馈当前情况</button></div>` : ''}<div class="phone-card"><h4>24小时连续佩戴</h4><p>${device ? `设备 ${escapeHtml(device.id)} · ${device.wear.contact === 'on' ? '接触状态显示佩戴' : '当前停戴'}<br>贴肤温度 ${device.wear.skinTemperature === null ? '暂无读数' : `${device.wear.skinTemperature.toFixed(1)} °C`}` : '尚未绑定设备，可联系工作人员申请领取。'}</p><p>照护提醒按个人计划设置，本次演示间隔 ${state.careRules.careIntervalMinutes} 分钟。</p><button class="button" data-care-action="care-ack" data-patient="${escapeHtml(patient.id)}">记录已查看照护提醒</button></div><div class="phone-card"><h4>量表与观察记录</h4><div class="family-scale-buttons"><button class="button primary" data-care-action="assessment" data-type="CRS-R" data-patient="${patient.id}" data-family="yes">CRS-R</button><button class="button" data-care-action="assessment" data-type="SECONDs" data-patient="${patient.id}" data-family="yes">SECONDs</button></div><button class="button section-space" data-care-action="family-observation" data-patient="${patient.id}">记录日常观察 / 申请评估</button><p>支持录入已有专业报告，观察内容交由专业人员核对。</p></div><div class="phone-card"><h4>资料补充与随访</h4><form id="family-form" data-id="${patient.id}"><label>当前照护场景</label><select name="setting" aria-label="家属填报照护场景"><option ${patient.setting === '居家照护' ? 'selected' : ''}>居家照护</option><option ${patient.setting === '机构照护' ? 'selected' : ''}>机构照护</option></select><textarea name="notes" required maxlength="1000" aria-label="家属随访补充" placeholder="使用虚构内容补充本次随访"></textarea><button class="button primary" type="submit">提交演示随访</button><div class="phone-status" id="family-status" role="status"></div></form></div>`;
}

const previousFamilyPreview = legacyHooks.familyPreview;
legacyHooks.familyPreview = function () {
  const patient =
    state.patients.find((item) => item.id === familyPatientId) ||
    pendingPatients()[0] ||
    state.patients[0];
  familyPatientId = patient.id;
  legacyHooks.openDialog(
    '家属端 · 连续照护与量表',
    `<div class="phone"><div class="phone-top"><small>意识障碍照护平台 · 研究与照护</small><h3>照护有连接，变化有记录</h3><select id="family-patient-select" aria-label="切换家属端演示患者">${patientOptions(patient.id)}</select></div><div class="phone-content">${familyHomeContent(patient)}<div class="phone-card"><h4>日常服务</h4><p>照护知识、营养支持问询、量表评估协助和医院服务对接。</p><button class="button" data-care-action="family-service" data-patient="${patient.id}">提交服务诉求</button></div></div></div>`,
  );
};
document.getElementById('family-preview').removeEventListener('click', previousFamilyPreview);
document.getElementById('family-preview').addEventListener('click', legacyHooks.familyPreview);

function familyResponse(id) {
  legacyHooks.openDialog(
    '反馈佩戴与患者情况',
    `<form id="family-response-form" data-id="${escapeHtml(id)}"><label class="form-field">当前情况<select name="reason"><option value="removed">临时摘下 / 正在充电</option><option value="fault">设备异常，需要检修或更换</option><option value="transfer">住院 / 转院，请工作人员联系</option><option value="death">报告患者已去世，请工作人员核实</option><option value="other">其他情况，请联系我</option></select></label><label class="form-field section-space">补充说明<textarea name="notes" required maxlength="1000" placeholder="使用虚构信息体验"></textarea></label><p class="subtle-note">提交后生成工作人员待联系任务，保留家属原始反馈。</p></form>`,
    '<button class="button" data-care-action="family">返回家属端</button><button class="button primary" type="submit" form="family-response-form">提交反馈</button>',
  );
}

function familyObservation(patientId, service = false) {
  legacyHooks.openDialog(
    service ? '家属服务诉求' : '日常观察与专业评估申请',
    `<form id="family-observation-form" data-patient="${escapeHtml(patientId)}"><label class="form-field">诉求类型<select name="type">${(service ? ['照护知识问询', '营养支持问询', '医院服务对接', '量表评估协助', '申请免费试用设备（方案）', '设备寄回更换'] : ['申请专业评估', '补充日常行为观察', '补充已有评估资料']).map((type) => `<option>${type}</option>`).join('')}</select></label><label class="form-field section-space">情况说明<textarea name="notes" required maxlength="1200" placeholder="请使用演示内容描述观察或需求"></textarea></label></form>`,
    '<button class="button" data-care-action="family">返回家属端</button><button class="button primary" type="submit" form="family-observation-form">提交工作人员处理</button>',
  );
}

const previousShowPatient = legacyHooks.showPatient;
legacyHooks.showPatient = function (id) {
  previousShowPatient(id);
  const patient = state.patients.find((item) => item.id === id);
  if (!patient) return;
  const body = document.querySelector('#dialog .dialog-body');
  body.insertAdjacentHTML(
    'beforeend',
    `<h3 class="detail-heading">连续照护与结局</h3><p class="subtitle">${vitalLabel(patient)} · 量表记录 ${state.assessments.filter((record) => record.patientId === id).length} 份 · 佩戴提醒 ${activeCareAlerts().filter((alert) => alert.patientId === id).length} 项</p><div class="filter-group"><button class="button compact" data-care-action="assessment" data-type="CRS-R" data-patient="${escapeHtml(id)}">记录 CRS-R</button><button class="button compact" data-care-action="assessment" data-type="SECONDs" data-patient="${escapeHtml(id)}">记录 SECONDs</button><button class="button compact" data-care-action="outcome" data-patient="${escapeHtml(id)}">核实结局</button></div>`,
  );
};

const scopeRequirements = [
  [
    '05:29–06:22',
    '志愿者、基地医院与大医院连接家属',
    '家属端、登记来源、服务诉求与人工协作',
    '交互演示；机构及志愿者账号待接入',
  ],
  [
    '06:52–11:19',
    '基础服务入口、分类分层、问答与反馈报告',
    '家属端、服务助手、量表、专业资料核对',
    '已展示资料流；知识库与分层规则待确认',
  ],
  [
    '11:19–12:41',
    '低成本可穿戴、温湿度、照护提醒、免费领取设想',
    '设备绑定、连续照护、提醒设置和家属反馈',
    '设备及消息为模拟；发放与批量价格待核价',
  ],
  [
    '13:04–13:14',
    '营养等照护支持、更多传感器与服务延展',
    '家属服务诉求、软硬件架构扩展',
    '服务需求可登记；实际产品与收费方案待决定',
  ],
  [
    '13:29–14:18',
    '持续随访、结局获取、注销与坏机更换',
    '提醒、电话核实、结局记录与维修更换队列',
    '交互流程；原始证据和实际物流待接入',
  ],
  [
    '23:21 / 40:56',
    '人员、开发、服务器、硬件与预算',
    '资源与预算，人员角色和一次性／持续费用',
    '可编辑测算；报价、负载和工期待落实',
  ],
  [
    '本次用户补充',
    '24小时佩戴，缺温度或停戴超时后提示并电话询问',
    '24小时照护规则、事件模拟、家属反馈、电话记录',
    '可配置演示参数；实际终端与后台任务待实施',
  ],
  [
    '本次用户补充',
    '患者端加入 CRS-R 与 SECONDs',
    '家属端双量表入口、记录、历史与专业核对',
    'CRS-R完整项计总分；SECONDs保留原始等级／index',
  ],
  [
    '现有小程序源码',
    '健脑桥已有 CRS-R 分项、结果与评估历史',
    '复用维度名称与录入流程，保留资料来源',
    '已核查源码；原视频、云环境与量表授权需接续核对',
  ],
  [
    '实验室项目材料',
    '分类评估、多模态数据库、临床基地协作',
    '患者、就诊、评估、资料、随访与设备分开关联',
    '设计沿用数据关联原则；真实临床数据未导入',
  ],
  [
    'Notion · 2026-12-06',
    '家属日常问询 Agent 构想',
    '服务助手与家属诉求收集',
    '讨论记录关联；真实模型服务待需求与评价确认',
  ],
];
function scopePage() {
  return `${heading('需求与依据', '查看建设需求、现有功能和仍待验证的项目。')}<div class="info-banner">本页记录网页覆盖范围与实施缺项。交互演示、临床核实、真实设备接入和正式上线分别记录。</div><section class="card"><div class="table-wrap"><table class="data-table scope-table"><thead><tr><th>来源位置</th><th>原始需求</th><th>网页对应功能</th><th>当前覆盖与缺项</th></tr></thead><tbody>${scopeRequirements.map((row) => `<tr>${row.map((value) => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section><section class="two-column section-space"><article class="card pad scale-intro"><h2>已核查的实验室基础</h2><p>杭州师范大学意识与认知研究中心、浙江—比利时意识障碍联合实验室相关材料，以及中比合作项目的分类评估和多模态数据库目标，为本次平台设计提供背景。</p><p>现有健脑桥代码包含 CRS-R 分项录入和历史记录，本页仅继承可核对的流程与维度。</p><p>照护助手可以整理已有资料、回应日常问题，也可以登记转交工作人员的请求。</p></article><article class="card pad scale-intro"><h2>量表来源与待接入项</h2><p>CRS-R 记录六个有效分项，缺项单独保存。SECONDs 分别保留原始等级和可选 index，完整量表文本及视频接入需核对授权版本。</p><p>贴肤测量、佩戴感知、通信、消息送达、电话运营与专业审核需要分别验证。</p><a class="text-button" href="https://www.tbims.org/crs/CRSR_General_Guidelines.pdf" target="_blank" rel="noopener">CRS-R 施测与评分原则</a><br><br><a class="text-button" href="https://pubmed.ncbi.nlm.nih.gov/32992025/" target="_blank" rel="noopener">SECONDs 原始验证论文</a></article></section>`;
}

const previousArchitecture = pages.architecture;
pages.architecture = function () {
  return previousArchitecture()
    .replace('设备与手机网关', '24小时穿戴与手机网关')
    .replace('传感采集、缓存、上传与连接维护', '贴肤温度、佩戴状态、缓存补传与连接维护')
    .replace('设备绑定、时间戳、同步与掉线记录', '设备绑定、缺测停戴事件、提醒去重与电话任务')
    .replace('登记、授权、任务与历次记录', '登记授权、量表、电话核实与结局记录')
    .replace('采集时间、设备标识与测量单位', '采集时间、测量部位、佩戴事件与测量单位')
    .replace('患者、就诊、评估、随访分别关联', '患者、就诊、量表、随访、结局与来源关联')
    .replace('连接提醒', '家属提醒与电话升级')
    .replace('数据上传与连接提醒', '数据上传、家属提醒与电话升级');
};
const previousDevicesPage = pages.devices;
pages.devices = function () {
  return previousDevicesPage().replace(
    '<div class="info-banner">',
    '<div class="care-device-entry"><div><h2>连续佩戴与结局联系</h2><p>查看贴肤温度、停戴区间、缺测提醒及电话核实任务。</p></div><button class="button primary" data-route="watch">打开24小时照护</button></div><div class="info-banner">',
  );
};
const previousAssistantPage = pages.assistant;
pages.assistant = function () {
  return (
    previousAssistantPage() +
    `<section class="card pad section-space"><h2>家属诉求与评估协作</h2>${state.serviceRequests.length ? state.serviceRequests.map((request) => `<div class="device-line"><span>${escapeHtml(request.patientId)} · ${escapeHtml(request.type)}</span><button class="text-button" data-care-action="service" data-id="${request.id}">${escapeHtml(request.status)} · 办理</button></div>`).join('') : '<p class="subtitle">家属端提交的问询、评估协助与设备更换请求会在这里保留。</p>'}</section>`
  );
};
Object.assign(pages, { watch: watchPage, scales: scalesPage, outcomes: outcomesPage, scope: scopePage });

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-care-action]');
  if (!target) return;
  const id = target.dataset.id;
  switch (target.dataset.careAction) {
    case 'care-rules':
      openCareRules();
      break;
    case 'simulate-wear':
      simulateWear();
      break;
    case 'contact':
      contactDialog(id);
      break;
    case 'assessment':
      legacyHooks.assessmentDialog(
        target.dataset.type,
        target.dataset.patient || '',
        target.dataset.family === 'yes',
      );
      break;
    case 'assessment-detail':
      legacyHooks.assessmentDetail(id);
      break;
    case 'outcome':
      outcomeDialog(target.dataset.patient || '');
      break;
    case 'family':
      legacyHooks.familyPreview();
      break;
    case 'family-response':
      familyResponse(id);
      break;
    case 'family-observation':
      familyObservation(target.dataset.patient);
      break;
    case 'family-service':
      familyObservation(target.dataset.patient, true);
      break;
    case 'service': {
      const request = state.serviceRequests.find((item) => item.id === id);
      legacyHooks.openDialog(
        '办理家属服务请求',
        `<p class="subtitle">${escapeHtml(request.patientId)} · ${escapeHtml(request.type)}<br>${escapeHtml(request.notes)}</p><form id="service-request-form" data-id="${id}"><label class="form-field">处理状态<select name="status">${['待处理', '已联系', '待寄回 / 待补资料', '已收到 / 处理中', '已发出 / 待确认', '已完成'].map((status) => `<option ${request.status === status ? 'selected' : ''}>${status}</option>`).join('')}</select></label><label class="form-field section-space">办理人员<input class="field" name="operator" required maxlength="60"></label><label class="form-field section-space">处理记录<textarea name="notes" required maxlength="1000" placeholder="记录评估安排、问询回应或寄回更换情况"></textarea></label></form>`,
        '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="service-request-form">保存办理记录</button>',
      );
      break;
    }
    case 'care-ack':
      state.careEvents.push({
        patientId: target.dataset.patient,
        date: workTime(),
        type: '家属已查看照护提醒',
      });
      legacyHooks.save();
      legacyHooks.toast('已记录本次查看');
      break;
  }
});

document.addEventListener('change', (event) => {
  if (event.target.id === 'family-patient-select') {
    familyPatientId = event.target.value;
    legacyHooks.familyPreview();
  }
  if (event.target.matches('[data-crsr-score]')) {
    const form = document.getElementById('assessment-record-form');
    const values = new FormData(form);
    const scores = Object.fromEntries(
      CRS_R_FIELDS.map(([key]) => [key, values.get(key) === '' ? null : Number(values.get(key))]),
    );
    document.getElementById('crsr-live-total').textContent = completeCrsr(scores)
      ? `分项完整，原始总分 ${CRS_R_FIELDS.reduce((sum, [key]) => sum + scores[key], 0)} / 23。`
      : '存在未评估或无效分项，总分保留为空。';
  }
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || (form.id === 'service-request-form' && form.dataset.uiForm))
    return;
  const ids = [
    'care-rules-form',
    'simulate-wear-form',
    'care-contact-form',
    'assessment-record-form',
    'review-assessment-form',
    'outcome-record-form',
    'family-response-form',
    'family-observation-form',
    'service-request-form',
  ];
  if (!ids.includes(form.id)) return;
  event.preventDefault();
  const data = new FormData(form);
  const value = (key) => String(data.get(key) || '').trim();
  if (form.id === 'care-rules-form') {
    const rules = Object.fromEntries(
      Object.keys(state.careRules).map((key) => [key, Number(data.get(key))]),
    );
    if (rules.callMinutes < Math.max(rules.missingMinutes, rules.removedMinutes)) {
      legacyHooks.toast('电话升级时长需大于或等于两项提醒时长');
      return;
    }
    state.careRules = rules;
    evaluateCareAlerts(state);
  }
  if (form.id === 'simulate-wear-form') {
    const device = state.devices.find((item) => item.id === value('device'));
    const minutes = Number(data.get('minutes'));
    if (value('scenario') === 'recovered') {
      device.wear.contact = 'on';
      device.wear.skinTemperature = 33.8;
      device.wear.missingMinutes = 0;
      device.wear.removedMinutes = 0;
      device.online = true;
      state.careAlerts
        .filter((alert) => alert.deviceId === device.id && alert.status !== 'closed')
        .forEach((alert) => {
          alert.recovered = true;
          alert.reminder = '读数已恢复，待工作人员核对本次事件';
        });
    } else {
      device.wear.episode++;
      device.wear.contact = value('scenario') === 'removed' ? 'removed' : 'on';
      device.wear.skinTemperature = null;
      device.wear.missingMinutes = minutes;
      device.wear.removedMinutes = value('scenario') === 'removed' ? minutes : 0;
      device.wear.responded = false;
      // A simulated removal cannot overlap worn time within the same 24-hour window.
      device.wear.wornMinutes = Math.max(
        0,
        Math.min(device.wear.wornMinutes, 1440 - device.wear.removedMinutes),
      );
      evaluateCareAlerts(state);
    }
    state.careEvents.push({
      date: workTime(),
      patientId: device.patientId,
      episode: device.wear.episode,
      deviceId: device.id,
      type: value('scenario'),
      minutes,
      source: value('source'),
    });
  }
  if (form.id === 'care-contact-form') {
    const alert = state.careAlerts.find((item) => item.id === form.dataset.id);
    if (!alert || alert.status === 'closed') return;
    if (value('reason') === 'unreachable' && !validFuture(value('nextContact'))) {
      form.elements.nextContact.setCustomValidity(
        document.documentElement.lang === 'en'
          ? 'Choose a time in the future.'
          : '请选择晚于当前时间的回拨时间。',
      );
      form.elements.nextContact.reportValidity();
      return;
    }
    saveContact(alert, {
      reason: value('reason'),
      operator: value('operator'),
      informant: value('informant'),
      nextContact: value('nextContact'),
      notes: value('notes'),
    });
  }
  if (form.id === 'assessment-record-form') {
    const type = form.dataset.type;
    const patientId = value('patient'),
      visitId = value('visitId');
    const active = state.portal.mode === 'staff' ? state.staffWorkspace : state.portal;
    const date = value('date'),
      time = value('time');
    const stamp = time ? date + 'T' + time : date;
    if (
      !['CRS-R', 'SECONDs'].includes(type) ||
      !patientId ||
      !visitId ||
      patientId !== active.patientId ||
      visitId !== active.visitId ||
      !assessmentVisit({ patientId, visitId }, state.imaging.visits) ||
      date.length !== 10 ||
      (time && time.length !== 5) ||
      timelineStamp(stamp) !== stamp
    ) {
      legacyHooks.toast(
        document.documentElement.lang === 'en'
          ? 'Check the patient, visit and assessment date and time.'
          : '请确认患者、所属访视及评估日期和时刻。',
      );
      return;
    }
    const scores =
      type === 'CRS-R'
        ? Object.fromEntries(
            CRS_R_FIELDS.map(([key]) => [key, value(key) === '' ? null : Number(value(key))]),
          )
        : {};
    const score = type === 'SECONDs' ? Number(value('score')) : null;
    const id = newCareId('ASSESS', state.assessments);
    form.dataset.id = id;
    state.assessments.push({
      id,
      patientId,
      visitId,
      type,
      date,
      ...(time ? { time } : {}),
      source: state.portal.mode === 'staff' ? value('source') : '已有专业报告转录',
      examiner: value('examiner'),
      evidence: value('evidence'),
      notes: value('notes'),
      scores,
      score,
      ...(type === 'SECONDs'
        ? {
            seconds: {
              state: value('secState'),
              items: Array.from({ length: 8 }, (_, i) => ({
                text: value('obs' + i).slice(0, 240),
                count: value('count' + i).slice(0, 60),
                flag: Number(value('flag' + i)) || 0,
              })),
            },
          }
        : {}),
      index: value('index') === '' ? null : Number(value('index')),
      reviewed: false,
    });
    legacyHooks.save();
    legacyHooks.render();
    if (form.dataset.family === 'yes') legacyHooks.familyPreview();
    else dialog.close();
    legacyHooks.toast('量表已保存，等待专业核对');
    return;
  }
  if (form.id === 'review-assessment-form') {
    const record = state.assessments.find((item) => item.id === form.dataset.id);
    if (state.portal.mode !== 'staff' || !record || record.reviewed || !data.has('confirmed')) return;
    const visit = assessmentVisit(record, state.imaging.visits);
    if (visit) record.visitId = visit.id;
    record.reviewed = true;
    record.reviewer = value('reviewer');
    record.reviewDate = workTime().slice(0, 10);
  }
  if (form.id === 'outcome-record-form') {
    const patient = state.patients.find((item) => item.id === value('patient'));
    const vital = value('vital');
    if (vital === 'deceased-verified' && !data.get('confirmed')) {
      legacyHooks.toast('请核对死亡事件日期与来源证据后勾选确认');
      return;
    }
    if (value('date') < value('eventDate')) {
      legacyHooks.toast('核实日期需晚于或等于事件日期');
      return;
    }
    if (patient.vitalStatus === 'deceased-verified' && vital !== 'deceased-verified') {
      legacyHooks.toast('已核实的死亡记录需要通过专门的更正流程处理');
      return;
    }
    const record = {
      id: newCareId('OUT', state.outcomeRecords),
      patientId: patient.id,
      vital,
      date: value('date'),
      eventDate: value('eventDate'),
      source: value('source'),
      operator: value('operator'),
      setting: value('setting'),
      awareness: value('awareness'),
      notes: value('notes'),
      verified: ['alive', 'deceased-verified'].includes(vital),
    };
    state.outcomeRecords.push(record);
    patient.vitalStatus = vital;
    if (vital === 'alive') patient.setting = value('setting');
    if (vital === 'deceased-verified') {
      state.careAlerts
        .filter((alert) => alert.patientId === patient.id && alert.status !== 'closed')
        .forEach((alert) => {
          alert.status = 'closed';
          alert.contactRecords.push({
            date: record.date,
            operator: record.operator,
            reason: '死亡事件完成核实',
            notes: `${record.source}。${record.notes}`,
          });
        });
    }
  }
  if (form.id === 'family-response-form') {
    const alert = state.careAlerts.find((item) => item.id === form.dataset.id);
    alert.familyResponse = { date: workTime(), reason: value('reason'), notes: value('notes') };
    alert.status = 'call';
    state.devices.find((device) => device.id === alert.deviceId).wear.responded = true;
    if (value('reason') === 'death') {
      const patient = state.patients.find((item) => item.id === alert.patientId);
      if (patient.vitalStatus !== 'deceased-verified') patient.vitalStatus = 'death-reported';
      state.outcomeRecords.push({
        id: newCareId('OUT', state.outcomeRecords),
        patientId: patient.id,
        date: workTime().slice(0, 10),
        eventDate: '',
        vital: 'death-reported',
        source: '家属端主动报告',
        operator: '家属填报',
        setting: patient.setting,
        awareness: '待核实',
        notes: value('notes'),
        verified: false,
        alertId: alert.id,
      });
    }
    legacyHooks.save();
    legacyHooks.render();
    legacyHooks.familyPreview();
    legacyHooks.toast('反馈已提交，等待工作人员联系');
    return;
  }
  if (form.id === 'family-observation-form') {
    state.serviceRequests.push({
      id: newCareId('SRV', state.serviceRequests),
      patientId: form.dataset.patient,
      type: value('type'),
      createdAt: workTime(),
      notes: value('notes'),
      status: '待工作人员处理',
    });
    legacyHooks.save();
    legacyHooks.render();
    legacyHooks.familyPreview();
    legacyHooks.toast('已登记服务诉求');
    return;
  }
  if (form.id === 'service-request-form') {
    const request = state.serviceRequests.find((item) => item.id === form.dataset.id);
    request.status = value('status');
    request.history ||= [];
    request.history.push({
      date: companionNow(),
      operator: value('operator'),
      notes: value('notes'),
      status: request.status,
    });
  }
  legacyHooks.save();
  dialog.close();
  legacyHooks.render();
  legacyHooks.toast('演示记录已保存');
});

export {
  scopeRequirements,
  activeCareAlerts,
  familyObservation,
  latestOutcome,
  vitalLabel,
  wearTimeline,
  assessmentRows,
  familyResponse,
};
