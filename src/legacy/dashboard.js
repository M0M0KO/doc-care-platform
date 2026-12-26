import { workTime } from '../features/staff/schedule.js';
import { BASE_DATE } from '../core/constants.js';
import { escapeHtml, main, dialog } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { currentRoute, routeNames, navigate } from '../core/navigation.js';
import { initialState } from '../data/defaults.js';
import { state, replaceState } from '../data/store.js';

let patientFilter = 'all';
let followupFilter = 'pending';
let deviceFilter = 'all';
let patientQuery = '';
let patientPage = 1;
let chartPeriod = 'month';
let assistantType = 'summary';
let toastTimer;

legacyHooks.toast = function (message) {
  const element = document.getElementById('toast');
  element.textContent = message;
  element.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('visible'), 3300);
};

function pendingPatients() {
  return state.patients.filter((patient) => patient.status !== 'done');
}
legacyHooks.updateNavCount = function () {
  document.getElementById('followup-count').textContent = pendingPatients().length;
};

function statusLabel(status) {
  if (status === 'done') return '<span class="status">已完成随访</span>';
  if (status === 'overdue') return '<span class="status amber">逾期待联系</span>';
  return '<span class="status blue">待随访</span>';
}
function patientOptions(selected = '') {
  return state.patients
    .map(
      (patient) =>
        `<option value="${escapeHtml(patient.id)}" ${selected === patient.id ? 'selected' : ''}>${escapeHtml(patient.id)} · ${escapeHtml(patient.setting)}</option>`,
    )
    .join('');
}
function heading(title, description, actions = '') {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div><div class="heading-actions">${actions}</div></div>`;
}
function metric(title, value, unit, detail, extra, icon, amber = false) {
  return `<div class="metric"><div class="metric-top">${title}<span class="metric-icon" aria-hidden="true">${icon}</span></div><strong>${value}<small>${unit}</small></strong><div class="metric-bottom"><span>${detail}</span><em class="${amber ? 'amber' : ''}">${extra}</em></div></div>`;
}
function exportData(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  legacyHooks.toast('已导出演示文件');
}

function patientTable(patients, compact = false) {
  if (!patients.length)
    return '<div class="empty"><strong>没有找到匹配的档案</strong>调整筛选条件或搜索患者编号。</div>';
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>患者编号</th>${compact ? '' : '<th>登记来源</th><th>照护场景</th>'}<th>最近随访</th><th>随访状态</th><th>操作</th></tr></thead><tbody>${patients.map((patient) => `<tr><td><div class="patient-cell"><span class="patient-avatar">${escapeHtml(patient.id.slice(-2))}</span><div><button class="text-button patient-id" data-action="patient" data-id="${escapeHtml(patient.id)}">${escapeHtml(patient.id)}</button><small>${escapeHtml(patient.sex)} · ${escapeHtml(patient.age)}岁</small></div></div></td>${compact ? '' : `<td>${escapeHtml(patient.source)}</td><td>${escapeHtml(patient.setting)}</td>`}<td>${escapeHtml(patient.lastFollowup)}</td><td>${statusLabel(patient.status)}</td><td><button class="text-button" data-action="patient" data-id="${escapeHtml(patient.id)}">查看档案</button></td></tr>`).join('')}</tbody></table></div>`;
}

function overview() {
  const total = state.patients.length;
  const pending = pendingPatients().length;
  const done = total - pending;
  const online = state.devices.filter((device) => device.online).length;
  const offline = state.devices.length - online;
  const rate = total ? Math.round((done / total) * 100) : 0;
  return `${heading('平台总览', '连接临床、家庭与研究，让每一次随访都有迹可循。', '<span class="date-select">▦ &nbsp; 2026年12月09日</span><button class="button primary" data-action="new-patient"><span>＋</span> 登记患者</button>')}
    <section class="welcome"><div><h2>从一次登记，到持续的照护连接</h2><p>患者档案、长期随访与设备数据，在这里汇集。</p><button class="button" data-route="architecture">查看平台建设方案</button></div><div class="welcome-art" aria-hidden="true"><div class="orbit"></div><div class="orbit"></div><div class="orbit"></div><div class="orbit-core"></div><div class="orbit-dot"></div><div class="orbit-dot"></div></div></section>
    <section class="metrics" aria-label="平台演示数据">${metric('已登记患者', total, '人', '已建立连续档案', '演示队列', '▤')}${metric('本轮随访完成', done, `/ ${total} 人`, '按患者计算', `${rate}% 完成率`, '▦')}${metric('在线设备', online, `/ ${state.devices.length} 台`, '温湿度采集终端', `${offline} 台待检查`, '⌁', true)}${metric('待处理随访', pending, '项', '含逾期待联系', `${state.patients.filter((p) => p.status === 'overdue').length} 项逾期`, '◷', true)}</section>
    <section class="grid-main"><article class="card"><div class="card-header"><div><h2>登记与随访趋势</h2><p>演示时间序列 · 按人次统计</p></div><div class="chart-toolbar"><div class="legend"><span><i></i>新增登记</span><span><i class="second"></i>完成随访</span></div><div class="segmented"><button data-period="week" class="${chartPeriod === 'week' ? 'active' : ''}">近7天</button><button data-period="month" class="${chartPeriod === 'month' ? 'active' : ''}">近6周</button></div></div></div><div class="chart-container"><canvas id="trend-chart" role="img" aria-label="演示新增登记与完成随访趋势"></canvas></div><div class="chart-foot"><span>统计基准 2026.12.09</span><span>模拟趋势数据</span></div></article>
    <article class="card"><div class="card-header"><h2>今日工作</h2><button class="text-button" data-route="followup">全部任务</button></div><div class="task-list"><div class="task-item"><span class="task-icon">◷</span><div class="task-content"><strong>联系待随访家属</strong><small>补充本轮照护与评估资料</small></div><button class="text-button" data-route="followup">${pending} 项</button></div><div class="task-item"><span class="task-icon mint">⌁</span><div class="task-content"><strong>检查离线设备</strong><small>确认供电与手机连接</small></div><button class="text-button" data-route="devices">${offline} 台</button></div><div class="task-item"><span class="task-icon mint">✧</span><div class="task-content"><strong>整理患者资料</strong><small>生成待审核的资料摘要</small></div><button class="text-button" data-route="assistant">打开</button></div><div class="progress-block"><div class="progress-block-top"><span class="count-label">本轮随访进度</span><span class="count-label">${done} / ${total}</span></div><div class="mini-progress"><span style="width:${rate}%"></span></div></div></div></article></section>
    <section class="grid-main"><article class="card"><div class="card-table-header"><div><h2>患者档案</h2><p>优先展示待随访患者</p></div><button class="text-button" data-route="patients">查看全部</button></div>${patientTable([...state.patients].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done')).slice(0, 5), true)}<div class="table-bottom"><span>共 ${total} 份演示档案</span><span>资料按登记来源留痕</span></div></article>
    <article class="card"><div class="card-header"><h2>设备连接概况</h2><button class="text-button" data-route="devices">管理设备</button></div><div class="device-summary"><div class="device-meter"><strong>${online}<small> / ${state.devices.length} 台在线</small></strong><span class="status">采集演示</span></div><div class="mini-progress"><span style="width:${state.devices.length ? (online / state.devices.length) * 100 : 0}%"></span></div><div class="device-line"><span>环境温湿度终端</span><strong>${state.devices.length} 台</strong></div><div class="device-line"><span>手机网关</span><strong>蓝牙接入方案</strong></div><div class="device-line"><span>数据同步</span><div class="device-connection"><i class="connection-dot"></i>演示连接</div></div><p class="subtle-note">设备掉线进入维护队列，患者情况通过随访确认。</p></div></article></section>`;
}

function patientsPage() {
  const matches = state.patients.filter(
    (patient) =>
      (patientFilter === 'all' ||
        (patientFilter === 'pending' ? patient.status !== 'done' : patient.status === 'done')) &&
      patient.id.toLowerCase().includes(patientQuery.toLowerCase()),
  );
  const maxPage = Math.max(1, Math.ceil(matches.length / 8));
  patientPage = Math.min(patientPage, maxPage);
  return `${heading('患者档案', '以患者为中心，关联登记、随访、资料与设备记录。', '<button class="button" data-action="export-patients">导出演示数据</button><button class="button primary" data-action="new-patient">＋ 登记患者</button>')}<div class="toolbar"><div class="filter-group">${[
    ['all', '全部档案'],
    ['pending', '待随访'],
    ['done', '随访完成'],
  ]
    .map(
      ([value, label]) =>
        `<button class="filter ${patientFilter === value ? 'active' : ''}" data-patient-filter="${value}">${label}</button>`,
    )
    .join(
      '',
    )}</div><input class="field search" id="patient-search" type="search" placeholder="输入患者编号搜索" aria-label="筛选患者编号" value="${escapeHtml(patientQuery)}"></div><section class="card">${patientTable(matches.slice((patientPage - 1) * 8, patientPage * 8))}<div class="table-bottom"><span>共 ${matches.length} 份档案 · 第 ${patientPage} / ${maxPage} 页</span><div class="filter-group"><button class="button compact" data-action="prev-page" ${patientPage === 1 ? 'disabled' : ''}>上一页</button><button class="button compact" data-action="next-page" ${patientPage === maxPage ? 'disabled' : ''}>下一页</button></div></div></section>`;
}

function followupPage() {
  const matches = state.patients.filter(
    (patient) =>
      followupFilter === 'all' ||
      (followupFilter === 'pending' ? patient.status !== 'done' : patient.status === 'done'),
  );
  return `${heading('随访管理', '安排联系、补齐资料，并保留每一次随访记录。', '<button class="button" data-action="family">家属填报预览</button>')}<div class="toolbar"><div class="filter-group">${[
    ['pending', '待处理'],
    ['done', '已完成'],
    ['all', '全部随访'],
  ]
    .map(
      ([value, label]) =>
        `<button class="filter ${followupFilter === value ? 'active' : ''}" data-followup-filter="${value}">${label}</button>`,
    )
    .join(
      '',
    )}</div><span class="count-label">${matches.length} 项演示随访</span></div><section class="followup-grid">${matches.map((patient) => `<article class="card follow-card"><div class="follow-card-top">${statusLabel(patient.status)}<span class="count-label">常规随访</span></div><h3>${escapeHtml(patient.id)}</h3><p>${escapeHtml(patient.source)} · ${escapeHtml(patient.setting)}<br>照护情况、近期检查与家属反馈</p><div class="follow-meta"><span>计划 ${escapeHtml(patient.due)}</span><span>最近 ${escapeHtml(patient.lastFollowup.slice(5))}</span></div><button class="button ${patient.status !== 'done' ? 'primary' : ''}" data-action="${patient.status !== 'done' ? 'followup' : 'patient'}" data-id="${escapeHtml(patient.id)}">${patient.status !== 'done' ? '记录随访' : '查看记录'}</button></article>`).join('') || '<div class="empty"><strong>本轮待处理随访已完成</strong>可切换至已完成查看记录。</div>'}</section>`;
}

function devicesPage() {
  const matches = state.devices.filter(
    (device) => deviceFilter === 'all' || (deviceFilter === 'online' ? device.online : !device.online),
  );
  return `${heading('设备中心', '让采集终端、手机网关和患者档案保持关联。', '<button class="button primary" data-action="bind-device">＋ 接入设备</button>')}<div class="info-banner">当前展示温湿度采集方案。读数为模拟环境数据，设备数量与连接状态均用于原型演示。</div><div class="toolbar"><div class="filter-group">${[
    ['all', '全部设备'],
    ['online', '在线'],
    ['offline', '离线待检查'],
  ]
    .map(
      ([value, label]) =>
        `<button class="filter ${deviceFilter === value ? 'active' : ''}" data-device-filter="${value}">${label}</button>`,
    )
    .join(
      '',
    )}</div><span class="count-label">共 ${matches.length} 台</span></div><section class="device-grid">${matches.map((device) => `<article class="card device-card"><div class="device-card-top"><strong>${escapeHtml(device.id)}</strong><span class="status ${device.online ? '' : 'amber'}">${device.online ? '在线' : '离线待检查'}</span></div><div class="sensor-visual" aria-hidden="true"></div><h3>${escapeHtml(device.type)}</h3><p class="subtitle">关联 ${escapeHtml(device.patientId)} · 手机蓝牙网关</p><div class="device-line"><span>环境温度 / 湿度</span><strong>${device.online ? `${device.temperature} °C / ${device.humidity}%` : '等待重新同步'}</strong></div><div class="device-line"><span>最后同步</span><strong>${device.lastSeen}</strong></div><div class="device-line"><span>最近上报电量</span><strong>${device.battery}%</strong></div><button class="button" data-action="device" data-id="${escapeHtml(device.id)}">查看设备与维护</button></article>`).join('')}</section>`;
}

function assistantPage() {
  return `${heading('服务助手', '将已登记的资料整理为可核对、可审核的工作草稿。')}<div class="info-banner">原型使用固定模板演示生成流程。正式版本需接入已审核知识库、模型服务与专业审核环节。</div><section class="assistant-layout"><aside class="card assistant-options"><h2>选择工作任务</h2>${[
    ['summary', '患者资料摘要', '汇总登记、随访和设备信息'],
    ['followup', '随访联系提纲', '根据当前缺项整理联系内容'],
    ['device', '设备连接指引', '整理连接与维护检查步骤'],
  ]
    .map(
      ([value, title, description]) =>
        `<button class="assistant-option ${assistantType === value ? 'active' : ''}" data-assistant-type="${value}">${title}<small>${description}</small></button>`,
    )
    .join(
      '',
    )}</aside><article class="card assistant-output"><div id="assistant-result"><div class="output-placeholder"><span class="sparkle" aria-hidden="true">✧</span><h2>从资料到清晰的工作草稿</h2><p>选择患者与任务，预览资料整理和人工审核流程。</p></div></div><form id="assistant-form" class="assistant-form"><select name="patient" aria-label="选择患者">${patientOptions()}</select><button class="button primary" type="submit">生成演示草稿</button></form></article></section>`;
}

function architecturePage() {
  const layers = [
    [
      '服务入口',
      '家属 · 医院 · 研究团队',
      [
        ['家属端', '登记、随访填报、提醒与反馈'],
        ['医院与研究管理端', '档案、任务、资料审核与导出'],
        ['设备与手机网关', '传感采集、缓存、上传与连接维护'],
      ],
    ],
    [
      '平台服务',
      '业务与数据关联',
      [
        ['患者与随访服务', '患者、就诊、评估、随访分别关联'],
        ['设备接入服务', '设备绑定、时间戳、同步与掉线记录'],
        ['资料与智能体服务', '文件来源、知识检索、草稿与审核'],
      ],
    ],
    [
      '数据与存储',
      '按类型保存与备份',
      [
        ['结构化数据库', '登记、授权、任务与历次记录'],
        ['文件存储', '检查资料、视频及报告原文件'],
        ['设备时间序列', '采集时间、设备标识与测量单位'],
      ],
    ],
    [
      '部署与运行',
      '根据试用负载选型',
      [
        ['应用与接口服务器', '承载前后端、任务与设备接口'],
        ['模型服务资源', '按需选择托管调用或私有推理'],
        ['备份与运行监测', '定期备份、恢复验证与操作日志'],
      ],
    ],
  ];
  return `${heading('软硬件架构', '把服务入口、软件后台、设备接入和部署资源连成完整链路。', '<button class="button primary" data-route="budget">配置资源与预算</button>')}<div class="info-banner">建设方案草案 · 优先验证“一位患者完成登记、一次随访返回、一台设备完成同步”的完整流程。</div><section class="architecture">${layers.map(([title, subtitle, nodes], index) => `<article class="architecture-layer ${index === 1 ? 'primary-layer' : ''}"><div><h2>${title}</h2><small>${subtitle}</small></div><div class="layer-nodes">${nodes.map(([name, description]) => `<div class="layer-node"><strong>${name}</strong><span>${description}</span></div>`).join('')}</div></article>`).join('')}</section><div class="architecture-footer"><span class="chip">身份与角色权限</span><span class="chip">资料授权与用途记录</span><span class="chip">操作审计与来源追溯</span><span class="chip">设备离线与人工随访分别记录</span></div><section class="steps"><article class="step"><span class="status">建议建设顺序</span><h3>登记与随访试用</h3><p>完成档案、授权、资料提交、随访填报和管理端处理。验收一条完整服务流程。</p></article><article class="step"><span class="status blue">可并行验证</span><h3>单设备链路验证</h3><p>确定测量场景，完成样机、网关、数据上传与连接提醒。记录供电和断线恢复情况。</p></article><article class="step"><span class="status gray">依赖试用反馈</span><h3>智能体与小批扩展</h3><p>引入已审核知识与草稿审核，再根据试用负载配置模型、存储及设备批量。</p></article></section>`;
}

function budgetSummary() {
  const priced = state.budget.filter((row) => row.price !== '' && row.qty > 0);
  const selected = state.budget.filter((row) => row.qty > 0);
  const amount = priced.reduce((sum, row) => sum + Number(row.qty) * Number(row.price), 0);
  const oneTime = priced
    .filter((row) => !row.recurring)
    .reduce((sum, row) => sum + row.qty * row.price, 0);
  const recurring = amount - oneTime;
  return { priced, selected, amount, oneTime, recurring };
}
function money(amount) {
  return `¥${amount.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
}
function budgetTotalsHtml() {
  const { priced, selected, amount, oneTime, recurring } = budgetSummary();
  return `<h2>建设费用汇总</h2><p>${selected.length ? `已填写 ${priced.length} / ${selected.length} 项单价` : '当前未选择建设项目'}</p><div class="total-value">${priced.length ? money(amount) : '待询价'}${priced.length ? '<small>已计价小计</small>' : ''}</div><div class="device-line"><span>一次性费用小计</span><strong>${priced.some((row) => !row.recurring) ? money(oneTime) : '待填写'}</strong></div><div class="device-line"><span>持续服务费用小计</span><strong>${priced.some((row) => row.recurring) ? money(recurring) : '待填写'}</strong></div><p>${priced.length < selected.length ? '尚有未计价项目。填齐所选项目单价后可得到完整合计。' : '已计价项目按数量与单价汇总。'}</p><button class="button primary" data-action="export-budget">导出预算草案</button>`;
}
function budgetPage() {
  return `${heading('资源与预算', '把建设内容换算为人员、设备和持续运行费用。')}<div class="info-banner">数量为可编辑的讨论起点，单价留空待询价。月度服务默认按 12 个月计算，可按实际试用周期调整。</div><section class="budget-layout"><article class="card"><div class="budget-row heading"><span>建设项目</span><span>数量</span><span>单价（元）</span><span>小计</span></div>${state.budget.map((row) => `<div class="budget-row"><div><strong>${row.title}</strong><small>${row.detail} · ${row.unit}</small></div><input class="field" type="number" min="0" max="10000" step="1" data-budget-id="${row.id}" data-budget-field="qty" aria-label="${row.title}数量" value="${row.qty}"><input class="field" type="number" min="0" max="100000000" step="0.01" data-budget-id="${row.id}" data-budget-field="price" aria-label="${row.title}单价" placeholder="待询价" value="${row.price}"><span data-budget-total="${row.id}">${row.qty === 0 ? '未选' : row.price === '' ? '待询价' : money(row.qty * row.price)}</span></div>`).join('')}</article><aside><article class="card budget-total" id="budget-totals">${budgetTotalsHtml()}</article><article class="card pad staffing"><h2>需要落实的协作角色</h2><div class="staff-row"><strong>技术统筹</strong><span>需求与接口验收</span></div><div class="staff-row"><strong>软件开发</strong><span>家属端与管理后台</span></div><div class="staff-row"><strong>硬件开发</strong><span>样机与接入联调</span></div><div class="staff-row"><strong>临床与随访团队</strong><span>内容审核与服务运营</span></div><p class="subtle-note">实际人数和工期在功能范围、复用条件与协作资源明确后估算。</p></article></aside></section>`;
}

const pages = {
  overview,
  patients: patientsPage,
  followup: followupPage,
  devices: devicesPage,
  assistant: assistantPage,
  architecture: architecturePage,
  budget: budgetPage,
};

export function renderPage() {
  const route = pages[currentRoute()] ? currentRoute() : 'overview';
  main.innerHTML = pages[route]();
  document.getElementById('breadcrumb-current').textContent = routeNames[route];
  document.title = `${routeNames[route]} · 意识障碍照护平台`;
  document.querySelectorAll('nav a').forEach((link) => {
    const active = link.dataset.route === route;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  document.getElementById('sidebar').classList.remove('open');
  legacyHooks.updateNavCount();
  if (route === 'overview') requestAnimationFrame(drawChart);
}

function drawChart() {
  const canvas = document.getElementById('trend-chart');
  if (!canvas) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const context = canvas.getContext('2d');
  context.scale(ratio, ratio);
  const labels =
    chartPeriod === 'week'
      ? ['12/03', '12/04', '12/05', '12/06', '12/07', '12/08', '12/09']
      : ['10/29', '11/05', '11/12', '11/19', '11/26', '12/03'];
  const registrations = chartPeriod === 'week' ? [1, 2, 0, 1, 2, 1, 1] : [2, 3, 4, 5, 4, 6];
  const followups = chartPeriod === 'week' ? [2, 1, 3, 2, 4, 3, 3] : [1, 2, 3, 3, 4, 5];
  const top = 15,
    left = 29,
    bottom = height - 31,
    right = width - 15,
    max = chartPeriod === 'week' ? 4 : 8;
  context.font = '10px Segoe UI, Microsoft YaHei, sans-serif';
  context.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const y = top + ((bottom - top) / 4) * tick;
    context.strokeStyle = '#edf2ef';
    context.setLineDash([3, 4]);
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(right, y);
    context.stroke();
    context.fillStyle = '#a0ada5';
    context.textAlign = 'right';
    context.fillText(String(max - (tick * max) / 4), left - 9, y);
  }
  context.setLineDash([]);
  const x = (index) => left + ((right - left) / (labels.length - 1)) * index;
  const y = (value) => bottom - (value / max) * (bottom - top);
  function line(values, color, fill) {
    context.beginPath();
    values.forEach((value, index) => {
      if (index === 0) context.moveTo(x(index), y(value));
      else context.lineTo(x(index), y(value));
    });
    if (fill) {
      context.lineTo(right, bottom);
      context.lineTo(left, bottom);
      context.closePath();
      const gradient = context.createLinearGradient(0, top, 0, bottom);
      gradient.addColorStop(0, '#7da58a2b');
      gradient.addColorStop(1, '#7da58a03');
      context.fillStyle = gradient;
      context.fill();
      context.beginPath();
      values.forEach((value, index) => {
        if (index === 0) context.moveTo(x(index), y(value));
        else context.lineTo(x(index), y(value));
      });
    }
    context.strokeStyle = color;
    context.lineWidth = 2.3;
    context.lineJoin = 'round';
    context.stroke();
    values.forEach((value, index) => {
      context.beginPath();
      context.arc(x(index), y(value), 3, 0, Math.PI * 2);
      context.fillStyle = '#fff';
      context.fill();
      context.strokeStyle = color;
      context.lineWidth = 1.7;
      context.stroke();
    });
  }
  line(followups, '#b8ccbb', false);
  line(registrations, '#52866b', true);
  context.fillStyle = '#96a49c';
  labels.forEach((label, index) => {
    context.textAlign = index === 0 ? 'left' : index === labels.length - 1 ? 'right' : 'center';
    context.fillText(label, x(index), height - 10);
  });
}

legacyHooks.openDialog = function (title, body, actions = '') {
  document.getElementById('dialog-content').innerHTML =
    `<div class="dialog-header"><h2 id="dialog-title">${title}</h2><button class="icon-button" data-action="close-dialog" aria-label="关闭对话框">×</button></div><div class="dialog-body">${body}</div>${actions ? `<div class="dialog-actions">${actions}</div>` : ''}`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
};

legacyHooks.showPatient = function (id) {
  const patient = state.patients.find((item) => item.id === id);
  if (!patient) return;
  legacyHooks.openDialog(
    `${escapeHtml(patient.id)} · 患者档案`,
    `<div class="details-grid">${[
      ['基本信息', `${patient.sex} · ${patient.age}岁`],
      ['登记来源', patient.source],
      ['照护场景', patient.setting],
      ['登记时间', patient.enrolled],
      ['关联设备', patient.device || '暂未绑定'],
      ['最近随访', patient.lastFollowup],
    ]
      .map(
        ([key, value]) =>
          `<div class="detail-item"><span>${key}</span><strong>${escapeHtml(value)}</strong></div>`,
      )
      .join(
        '',
      )}</div><h3 class="detail-heading">随访状态</h3>${statusLabel(patient.status)}<h3 class="detail-heading">资料与记录</h3><div class="timeline">${patient.records
      .slice()
      .reverse()
      .map(
        (record) =>
          `<div class="timeline-item"><small>${escapeHtml(record.date)}</small>${escapeHtml(record.text)}</div>`,
      )
      .join(
        '',
      )}</div><p class="subtle-note">此档案为合成演示。正式版拟按患者、就诊、评估和随访分别关联原始资料与来源。</p>`,
    `<button class="button" data-action="close-dialog">关闭</button><button class="button primary" data-action="followup" data-id="${escapeHtml(id)}">记录随访</button>`,
  );
};

function newPatient() {
  legacyHooks.openDialog(
    '登记演示患者',
    `<form id="new-patient-form"><div class="form-grid"><label class="form-field">年龄<input name="age" class="field" type="number" min="0" max="120" required placeholder="请输入年龄"></label><label class="form-field">性别<select name="sex"><option>男</option><option>女</option><option>未记录</option></select></label><label class="form-field">登记来源<select name="source"><option>合作医院 A</option><option>合作医院 B</option><option>家属登记</option></select></label><label class="form-field">照护场景<select name="setting"><option>居家照护</option><option>机构照护</option></select></label><label class="form-field full">登记备注<textarea name="notes" maxlength="500" placeholder="填写演示说明"></textarea></label></div><p class="subtle-note">请使用虚构信息体验。编号由平台自动生成。</p></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="new-patient-form">保存演示档案</button>',
  );
}

function showFollowup(id) {
  const patient = state.patients.find((item) => item.id === id);
  if (!patient) return;
  legacyHooks.openDialog(
    `记录随访 · ${escapeHtml(id)}`,
    `<form id="followup-form" data-id="${escapeHtml(id)}"><div class="form-grid"><label class="form-field">联系情况<select name="contact"><option value="contacted">已联系并完成资料核对</option><option value="unreachable">暂未联系到</option><option value="incomplete">已联系，资料待补充</option></select></label><label class="form-field">当前照护场景<select name="setting"><option ${patient.setting === '居家照护' ? 'selected' : ''}>居家照护</option><option ${patient.setting === '机构照护' ? 'selected' : ''}>机构照护</option></select></label><label class="form-field full">随访记录<textarea name="notes" required maxlength="1000" placeholder="记录本次核对内容与待补资料"></textarea></label></div><p class="subtle-note">只有“已联系并完成资料核对”会计入已完成，其他情况保留为待处理。</p></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" form="followup-form" type="submit">保存记录</button>',
  );
}

function showDevice(id) {
  const device = state.devices.find((item) => item.id === id);
  if (!device) return;
  legacyHooks.openDialog(
    `${escapeHtml(id)} · 设备信息`,
    `<div class="details-grid"><div class="detail-item"><span>设备类型</span><strong>${escapeHtml(device.type)}</strong></div><div class="detail-item"><span>关联患者</span><strong>${escapeHtml(device.patientId)}</strong></div><div class="detail-item"><span>连接状态</span><strong>${device.online ? '在线 · 模拟连接' : '离线 · 等待检查'}</strong></div><div class="detail-item"><span>最近同步</span><strong>${device.lastSeen}</strong></div></div><h3 class="detail-heading">连接与维护流程</h3><div class="timeline"><div class="timeline-item">检查终端供电和电量<small>保留设备自身的采集时间</small></div><div class="timeline-item">检查手机蓝牙、网关与网络<small>恢复后补传缓存，并按记录标识去重</small></div><div class="timeline-item">持续离线时联系家属检查设备<small>患者情况由随访核实</small></div></div><p class="subtle-note">下方按钮用于演示连接状态变化。</p>`,
    `<button class="button" data-action="close-dialog">关闭</button><button class="button primary" data-action="toggle-device" data-id="${escapeHtml(id)}">${device.online ? '模拟离线' : '模拟恢复连接'}</button>`,
  );
}

function bindDevice() {
  const available = state.patients.filter((patient) => !patient.device);
  legacyHooks.openDialog(
    '接入演示设备',
    available.length
      ? `<form id="bind-device-form"><div class="form-grid"><label class="form-field">关联患者<select name="patient">${available.map((patient) => `<option>${escapeHtml(patient.id)}</option>`).join('')}</select></label><label class="form-field">设备类型<select name="type"><option>温湿度传感器</option></select></label></div><p class="subtle-note">保存后生成演示设备编号。正式接入需完成设备身份和通信协议校验。</p></form>`
      : '<p class="subtitle">所有患者均已绑定演示设备，可先登记新的演示患者。</p>',
    available.length
      ? '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="bind-device-form">创建演示连接</button>'
      : '<button class="button" data-action="close-dialog">关闭</button>',
  );
}

legacyHooks.familyPreview = function () {
  const patient = pendingPatients()[0] || state.patients[0];
  legacyHooks.openDialog(
    '家属端 · 手机网页预览',
    `<div class="phone"><div class="phone-top"><small>意识障碍照护平台</small><h3>照护有记录，随访有回应</h3><p>当前演示档案 ${escapeHtml(patient.id)}</p></div><div class="phone-content"><div class="phone-card"><h4>本次随访</h4><form id="family-form" data-id="${escapeHtml(patient.id)}"><label>目前主要在哪里接受照护？</label><select name="setting" aria-label="家属填报照护场景"><option ${patient.setting === '居家照护' ? 'selected' : ''}>居家照护</option><option ${patient.setting === '机构照护' ? 'selected' : ''}>机构照护</option></select><label>这段时间需要补充的情况</label><textarea name="notes" required maxlength="1000" aria-label="家属随访补充" placeholder="请使用虚构内容体验填报"></textarea><p>提交后，由随访人员联系并核对资料。</p><button class="button primary" type="submit">提交演示随访</button><div class="phone-status" id="family-status" role="status"></div></form></div><div class="phone-card"><h4>我的设备</h4><p>${patient.device ? `已关联 ${escapeHtml(patient.device)}，连接状态可在管理端查看。` : '尚未关联设备，工作人员可协助接入。'}</p></div></div><div class="phone-nav"><span>照护首页</span><span>随访填报</span><span>我的档案</span></div></div>`,
  );
};

function generateDraft(id) {
  const patient = state.patients.find((item) => item.id === id);
  const device = state.devices.find((item) => item.patientId === id);
  const blocks = {
    summary: [
      [
        '登记资料',
        `${patient.id}，${patient.sex}，${patient.age}岁。来源为${patient.source}，目前登记场景为${patient.setting}。`,
      ],
      [
        '随访情况',
        `最近随访记录日期为${patient.lastFollowup}。当前状态为${patient.status === 'done' ? '本轮已完成' : '待联系或核对资料'}，已有${patient.records.length}条演示记录。`,
      ],
      [
        '设备关联',
        device
          ? `${device.id}，${device.online ? '当前模拟在线' : '当前模拟离线'}，最近同步为${device.lastSeen}。`
          : '当前未关联设备。',
      ],
      ['待人工核对', '核对原始检查资料、评估记录、填报人和记录日期，补充当前档案中的缺失项。'],
    ],
    followup: [
      ['联系前准备', `核对${patient.id}的授权与联系方式，查看${patient.lastFollowup}以来的记录。`],
      ['联系内容', '确认当前照护场景、近期检查与评估资料，以及家属希望补充的问题。'],
      ['完成条件', '记录联系情况、资料来源和待补事项。资料核对完成后，将本轮任务标记为已完成。'],
    ],
    device: [
      [
        '设备关联',
        device
          ? `本档案关联${device.id}，最近上报电量为${device.battery}%。`
          : '当前未绑定设备，可在设备中心建立演示关联。',
      ],
      ['连接检查', '依次检查设备供电、手机蓝牙、网关程序与网络连接。'],
      ['恢复与记录', '确认新数据带有采集时间和设备标识，补传记录按标识去重，持续离线进入维护任务。'],
    ],
  };
  document.getElementById('assistant-result').innerHTML =
    `<span class="status amber">模板演示 · 待人工审核</span><h2>${escapeHtml(patient.id)} · ${assistantType === 'summary' ? '资料摘要' : assistantType === 'followup' ? '随访联系提纲' : '设备连接指引'}</h2>${blocks[assistantType].map(([title, text]) => `<div class="report-section"><h3>${title}</h3><p>${escapeHtml(text)}</p></div>`).join('')}<p class="subtle-note">内容来自当前浏览器的合成演示记录，尚未接入模型或临床知识库。</p>`;
}

document.addEventListener('click', (event) => {
  const route = event.target.closest('[data-route]');
  if (route) {
    event.preventDefault();
    navigate(route.dataset.route);
    return;
  }
  const period = event.target.closest('[data-period]');
  if (period) {
    chartPeriod = period.dataset.period;
    legacyHooks.render();
    return;
  }
  const patientFilterButton = event.target.closest('[data-patient-filter]');
  if (patientFilterButton) {
    patientFilter = patientFilterButton.dataset.patientFilter;
    patientPage = 1;
    legacyHooks.render();
    return;
  }
  const followupFilterButton = event.target.closest('[data-followup-filter]');
  if (followupFilterButton) {
    followupFilter = followupFilterButton.dataset.followupFilter;
    legacyHooks.render();
    return;
  }
  const deviceFilterButton = event.target.closest('[data-device-filter]');
  if (deviceFilterButton) {
    deviceFilter = deviceFilterButton.dataset.deviceFilter;
    legacyHooks.render();
    return;
  }
  const assistantButton = event.target.closest('[data-assistant-type]');
  if (assistantButton) {
    assistantType = assistantButton.dataset.assistantType;
    legacyHooks.render();
    return;
  }
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const id = target.dataset.id;
  switch (target.dataset.action) {
    case 'new-patient':
      newPatient();
      break;
    case 'patient':
      legacyHooks.showPatient(id);
      break;
    case 'followup':
      showFollowup(id);
      break;
    case 'family':
      legacyHooks.familyPreview();
      break;
    case 'device':
      showDevice(id);
      break;
    case 'bind-device':
      bindDevice();
      break;
    case 'close-dialog':
      dialog.close();
      break;
    case 'prev-page':
      patientPage--;
      legacyHooks.render();
      break;
    case 'next-page':
      patientPage++;
      legacyHooks.render();
      break;
    case 'toggle-device': {
      const device = state.devices.find((item) => item.id === id);
      device.online = !device.online;
      device.lastSeen = device.online ? '今天 09:42' : device.lastSeen;
      legacyHooks.save();
      dialog.close();
      legacyHooks.render();
      legacyHooks.toast('演示连接状态已更新');
      break;
    }
    case 'export-patients':
      exportData('doc-patients-demo.json', {
        dataType: 'synthetic-demo',
        baselineDate: BASE_DATE,
        patients: state.patients,
      });
      break;
    case 'export-budget':
      exportData('doc-platform-budget-draft.json', {
        dataType: 'design-budget-draft',
        date: BASE_DATE,
        currency: 'CNY',
        rows: state.budget,
        pricedSubtotal: budgetSummary().amount,
        unpricedItems: budgetSummary().selected.length - budgetSummary().priced.length,
      });
      break;
  }
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  const data = new FormData(form);
  if (form.id === 'global-search') {
    patientQuery = document.getElementById('search-input').value.trim();
    patientFilter = 'all';
    patientPage = 1;
    navigate('patients');
    return;
  }
  if (form.id === 'new-patient-form') {
    const now = workTime();
    const nextNumber = Math.max(0, ...state.patients.map((patient) => Number(patient.id.slice(4)))) + 1;
    const id = `DOC-${String(nextNumber).padStart(4, '0')}`;
    const notes = String(data.get('notes')).trim();
    state.patients.unshift({
      id,
      name: String(data.get('patientName') || '')
        .trim()
        .slice(0, 32),
      age: Number(data.get('age')),
      sex: String(data.get('sex')),
      source: String(data.get('source')),
      setting: String(data.get('setting')),
      enrolled: now.slice(0, 10),
      lastFollowup: '尚未随访',
      due: now.slice(0, 10),
      status: 'pending',
      device: '',
      notes,
      records: [{ date: now, text: `演示档案登记${notes ? `，备注：${notes}` : ''}` }],
    });
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(`已登记 ${id}`);
    return;
  }
  if (form.id === 'followup-form' && !form.dataset.uiForm) {
    const patient = state.patients.find((item) => item.id === form.dataset.id);
    const contact = String(data.get('contact'));
    patient.setting = String(data.get('setting'));
    patient.records.push({
      date: BASE_DATE,
      result: contact,
      text: `${contact === 'contacted' ? '已完成资料核对' : contact === 'unreachable' ? '暂未联系到' : '已联系，资料待补充'}。${String(data.get('notes')).trim()}`,
    });
    if (contact === 'contacted') {
      patient.status = 'done';
      patient.lastFollowup = BASE_DATE;
    } else if (patient.status === 'done') patient.status = 'pending';
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast('随访记录已保存');
    return;
  }
  if (form.id === 'bind-device-form') {
    const patient = state.patients.find((item) => item.id === data.get('patient'));
    if (patient.device) {
      legacyHooks.toast('该患者已有设备，请刷新后重试');
      return;
    }
    const id = `S-${String(Math.max(0, ...state.devices.map((device) => Number(device.id.slice(2)))) + 1).padStart(3, '0')}`;
    patient.device = id;
    state.devices.push({
      id,
      patientId: patient.id,
      type: String(data.get('type')),
      online: true,
      battery: 100,
      temperature: '24.5',
      humidity: 45,
      lastSeen: '今天 09:42',
    });
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(`已建立 ${id} 演示连接`);
    return;
  }
  if (form.id === 'family-form') {
    const patient = state.patients.find((item) => item.id === form.dataset.id);
    patient.records.push({
      date: BASE_DATE,
      text: `家属演示填报（待核对），照护场景：${String(data.get('setting'))}。${String(data.get('notes')).trim()}`,
    });
    if (patient.status === 'done') patient.status = 'pending';
    legacyHooks.save();
    legacyHooks.render();
    document.getElementById('family-status').textContent = '已提交演示资料，等待随访人员核对。';
    form.querySelector('button').disabled = true;
    return;
  }
  if (form.id === 'assistant-form') generateDraft(String(data.get('patient')));
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target.id === 'patient-search') {
    const cursor = target.selectionStart;
    patientQuery = target.value;
    patientPage = 1;
    legacyHooks.render();
    const replacement = document.getElementById('patient-search');
    replacement.focus();
    replacement.setSelectionRange(cursor, cursor);
    return;
  }
  if (!target.dataset.budgetId) return;
  const row = state.budget.find((item) => item.id === target.dataset.budgetId);
  const field = target.dataset.budgetField;
  if (!target.validity.valid) return;
  row[field] = target.value === '' ? (field === 'qty' ? 0 : '') : Number(target.value);
  legacyHooks.save();
  document.querySelector(`[data-budget-total="${row.id}"]`).textContent =
    row.qty === 0 ? '未选' : row.price === '' ? '待询价' : money(row.qty * row.price);
  document.getElementById('budget-totals').innerHTML = budgetTotalsHtml();
});

document.getElementById('family-preview').addEventListener('click', legacyHooks.familyPreview);
document
  .getElementById('menu-toggle')
  .addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
document
  .getElementById('reset-demo')
  .addEventListener('click', () =>
    legacyHooks.openDialog(
      '重置演示数据',
      '<p class="subtitle">重置后将恢复初始的合成患者、设备与预算。当前浏览器内新增的演示记录会被清除。</p>',
      '<button class="button" data-action="close-dialog">取消</button><button class="button danger" id="confirm-reset">确认重置</button>',
    ),
  );
document.addEventListener('click', (event) => {
  if (event.target.id === 'confirm-reset') {
    replaceState(initialState());
    patientQuery = '';
    patientPage = 1;
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast('已恢复初始演示');
  }
});
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) {
    const rect = dialog.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      dialog.close();
  }
});
window.addEventListener('hashchange', () => {
  legacyHooks.render();
  window.scrollTo(0, 0);
});
window.addEventListener('resize', () => {
  if (currentRoute() === 'overview') drawChart();
});

export { pages, heading, metric, patientOptions, pendingPatients, exportData, money, budgetSummary };
