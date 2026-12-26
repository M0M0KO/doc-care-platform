import { workTime } from '../features/staff/schedule.js';
import { BASE_DATE } from '../core/constants.js';
import { escapeHtml, dialog } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { routeNames, navigate, currentRoute } from '../core/navigation.js';
import { newCareId, companionNow } from '../core/records.js';
import { state } from '../data/store.js';
import { familyResponse, scopeRequirements } from './care.js';
import { heading, pages } from './dashboard.js';
import {
  familyRoutes,
  familyRouteLabels,
  familyRouteIcons,
  familyContext,
  familyHeading,
  familyAlertCard,
} from './portal.js';
import { canonicalReportInput } from '../features/reports/inputs.js';
import { staffContext } from './staff.js';

// One family-facing assistant, with explicit sources and a separate staff queue.
const companionVersion = 'local-workflow-v1';
const careLibrary = [
  {
    id: 'temperature',
    title: '健康监测',
    category: '日常记录',
    description: '测量记录、观察日期与信息来源',
    source: '健脑桥 · 健康监测 / 点滴护理',
    page: 'pages/nursing/nursing.wxml',
    prompt: '日常观察应该怎样记录？',
  },
  {
    id: 'turning',
    title: '翻身与体位照护',
    category: '点滴护理',
    description: '查看个人计划，记录执行与疑问',
    source: '健脑桥 · 点滴护理',
    page: 'pages/nursing-video/nursing-video.js',
    prompt: '我的照护计划在哪里看？',
  },
  {
    id: 'oral',
    title: '口腔护理',
    category: '点滴护理',
    description: '护理资料与操作学习入口',
    source: '健脑桥 · 点滴护理',
    page: 'pages/nursing-video/nursing-video.js',
    prompt: '口腔护理资料在哪里？',
  },
  {
    id: 'feeding',
    title: '营养与管路照护',
    category: '点滴护理',
    description: '带着个人方案向专业人员询问',
    source: '健脑桥 · 鼻饲护理目录',
    page: 'pages/nursing-video/nursing-video.js',
    prompt: '我想咨询营养与管路照护',
  },
  {
    id: 'complications',
    title: '并发症相关知识',
    category: '知识学习',
    description: '查找已审核资料，提交具体疑问',
    source: '健脑桥 · 并发症管理',
    page: 'pages/complications-video/complications-video.js',
    prompt: '我想了解并发症相关资料',
  },
  {
    id: 'rehab',
    title: '康复与护理技巧',
    category: '知识学习',
    description: '康复学习、护理技巧与评估协助',
    source: '健脑桥 · 康复锻炼 / 护理技巧',
    page: 'pages/rehab-video/rehab-video.wxml',
    prompt: '我想咨询康复与评估安排',
  },
];

if (!familyRoutes.includes('care-assistant')) familyRoutes.splice(1, 0, 'care-assistant');
Object.assign(familyRouteLabels, { 'care-assistant': '照护助手' });
Object.assign(familyRouteIcons, { 'care-assistant': '✧' });
Object.assign(routeNames, {
  'care-assistant': '照护助手',
  'care-learning': '照护知识',
  'work-agent-structure': '智能体结构',
});
// Knowledge is a secondary page under the same assistant entry.
if (!familyRoutes.includes('care-learning')) familyRoutes.push('care-learning');
legacyHooks.familyNavHtml = function () {
  return ['care-home', 'care-assistant', 'my-info', 'my-report']
    .map(
      (route) =>
        `<a href="#${route}" data-route="${route}"><span class="nav-icon">${familyRouteIcons[route]}</span>${familyRouteLabels[route]}</a>`,
    )
    .join('');
};

function patientDailyRecords(patientId, visitId = '') {
  return state.dailyCareRecords.filter(
    (row) => row.patientId === patientId && (!visitId || row.visitId === visitId),
  );
}
function patientPlans(patientId) {
  return state.personalCarePlans.filter(
    (plan) => plan.patientId === patientId && plan.date === workTime().slice(0, 10),
  );
}
function familyMessages(patientId) {
  return state.companion.messages.filter((message) => message.patientId === patientId);
}
function normalizeCareQuestion(question) {
  return String(question)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s，。？！?！、,.!]/g, '');
}

const informationSourcesBeforeCompanion = legacyHooks.informationSources;
legacyHooks.informationSources = function (patientId, visitId, draft) {
  const result = informationSourcesBeforeCompanion(patientId, visitId, draft);
  for (const record of patientDailyRecords(patientId, visitId)) {
    result.sources.push({
      id: `资料${String(result.sources.length + 1).padStart(2, '0')}`,
      group: 'clinical',
      title: '家属日常照护记录',
      date: record.date,
      source: `${record.source} · ${record.id}`,
      text: `${record.observation}${record.temperature !== null ? `；手工记录体温 ${record.temperature} °C（独立测量记录）` : ''}`,
      type: '家属观察记录',
      assetId: '',
    });
  }
  return result;
};
const informationSignatureBeforeCompanion = legacyHooks.informationInputSignature;
legacyHooks.informationInputSignature = function (patientId, visitId, draft) {
  const original = informationSignatureBeforeCompanion(patientId, visitId, draft);
  const dailyCare = patientDailyRecords(patientId, visitId).map(
    ({ behaviorReview, ...record }) => record,
  );
  return dailyCare.length ? JSON.stringify({ original, dailyCare }) : original;
};

function addCompanionMessage(patientId, role, text, extra = {}) {
  const message = {
    id: newCareId('CHAT', state.companion.messages),
    patientId,
    role,
    text,
    date: companionNow(),
    ...extra,
  };
  state.companion.messages.push(message);
  return message;
}
function reportAnswer(context, result) {
  if (!result)
    return {
      text: '目前还没有足够的已登记资料。可以先补充一段病程、近期情况，或一份已有检查描述，再整理初步报告。',
      references: [],
      actions: ['info'],
    };
  const report = result.report;
  const summary =
    report.sections.find((section) => section.title === '资料概况')?.paragraphs[0]?.text || '';
  return {
    text: `${result.reused ? '这批资料没有变化，继续使用' : '已按现有资料整理'}第${report.version}版综合报告。\n${summary}\n你可以查看完整报告，也可以继续补充近期变化。`,
    reportId: report.id,
    reusedReport: result.reused,
    references: [
      {
        title: `${context.patient.id} · 综合报告第${report.version}版`,
        date: report.generatedDate,
        reportId: report.id,
      },
    ],
    actions: ['report', 'info'],
  };
}
legacyHooks.completeFamilyIntake = function () {
  const context = familyContext();
  const result = legacyHooks.getInformationReport(context.patient.id, context.visit.id, context.draft);
  const answer = reportAnswer(context, result);
  const signature = legacyHooks.informationInputSignature(
    context.patient.id,
    context.visit.id,
    context.draft,
  );
  const previous = familyMessages(context.patient.id).at(-1);
  if (previous?.intakeSignature !== signature)
    addCompanionMessage(context.patient.id, 'assistant', `已收到你填写的信息。\n${answer.text}`, {
      ...answer,
      text: `已收到你填写的信息。\n${answer.text}`,
      intakeSignature: signature,
      intent: 'intake',
    });
  legacyHooks.save();
  navigate('care-assistant');
};

function careAnswerSignature(context, question) {
  return JSON.stringify(
    canonicalReportInput({
      patientId: context.patient.id,
      visitId: context.visit.id,
      question: normalizeCareQuestion(question),
      information: legacyHooks.informationInputSignature(
        context.patient.id,
        context.visit.id,
        context.draft,
      ),
      device: context.device,
      alerts: context.alerts,
      records: patientDailyRecords(context.patient.id),
      plans: patientPlans(context.patient.id),
      rules: state.careRules,
      version: companionVersion,
    }),
  );
}
legacyHooks.routeCareQuestion = function (question) {
  if (/呼吸困难|不能呼吸|叫不醒.*突然|大量出血|窒息|紧急|急救/.test(question)) return 'urgent';
  if (
    /药量|加药|减药|停药|诊断|能醒|会醒|多久醒|预后|鼻饲|喂药|管路|营养|并发症|感染|痉挛|肺炎|发烧|发热|康复方案/.test(
      question,
    )
  )
    return 'professional';
  if (/设备|停戴|摘下|没.*温度|温度.*没|缺测|掉线|充电|蓝牙|贴肤/.test(question)) return 'device';
  if (/报告|汇总|综合|资料.*收到|已有.*信息/.test(question)) return 'report';
  if (/记录|体温|观察|今天|照护|护理|翻身|口腔|评估|量表|康复/.test(question)) return 'care';
  return 'question';
};
function buildCareAnswer(context, question) {
  const intent = legacyHooks.routeCareQuestion(question);
  const record = patientDailyRecords(context.patient.id).at(-1);
  if (intent === 'urgent')
    return {
      intent,
      text: '如果患者出现突发紧急变化，请直接联系当地急救或现场医护，不要等待在线问答或工作人员队列。这里可以记录情况，交接给照护团队。',
      references: [{ title: '紧急情况入口提示', date: BASE_DATE }],
      actions: ['handoff'],
    };
  if (intent === 'report')
    return {
      intent,
      ...reportAnswer(
        context,
        legacyHooks.getInformationReport(context.patient.id, context.visit.id, context.draft),
      ),
    };
  if (intent === 'device') {
    const device = context.device;
    return {
      intent,
      text: device
        ? `当前关联设备 ${device.id}，最近同步为${device.lastSeen}。\n${device.wear.skinTemperature === null ? `当前没有贴肤温度读数，已记录缺测${device.wear.missingMinutes}分钟。` : `当前演示贴肤温度为${device.wear.skinTemperature.toFixed(1)} °C。`}\n${context.alerts.length ? `有${context.alerts.length}条待处理佩戴提醒，可先反馈摘下、充电或设备情况。` : '如遇连接或佩戴问题，可以记录问题并联系工作人员。'}设备读数与手工测量体温分别保存，患者情况由联系记录核实。`
        : '当前还没有关联设备，可以联系工作人员了解领取、接入或更换流程。',
      references: [
        {
          title: device ? `${device.id} · 设备演示记录` : '设备服务流程',
          date: device?.lastSeen || BASE_DATE,
        },
      ],
      actions: context.alerts.length ? ['alert', 'handoff'] : ['handoff'],
    };
  }
  if (intent === 'care') {
    const plans = patientPlans(context.patient.id);
    return {
      intent,
      text: `${plans.length ? `今天已登记${plans.length}项个人照护安排，${plans.filter((plan) => plan.completed).length}项已记录完成。具体执行依据由照护团队登记的计划。` : '当前尚未收到照护团队确认的个人照护安排，可以先联系工作人员补充。'}\n${record ? `最近一条家属记录为${record.date}：${record.observation}${record.temperature === null ? '' : `；手工记录体温${record.temperature} °C`}。` : '你可以记录今天观察到的情况、按个人计划已完成的事项，以及遇到的问题。'}\n照护知识区已按健脑桥的小程序目录整理。操作内容和视频需要完成专业审核与授权接入后提供。`,
      references: [
        {
          title: plans.length ? '个人照护安排与家属记录' : '照护记录流程',
          date: record?.date || BASE_DATE,
        },
        { title: '健脑桥 · 护理与知识目录', date: '本次源码核对' },
      ],
      actions: ['daily', 'learning', 'handoff'],
    };
  }
  return {
    intent,
    text:
      intent === 'professional'
        ? '这个问题涉及患者个人方案或专业判断。我可以把你的问题、所引用的资料版本和近期记录交给工作人员核对。你也可以先查找对应的照护知识目录。当前演示助手不据此生成用药、诊断、预后或操作方案。'
        : '我已记录你的问题。当前原型可以读取已有综合报告、查看设备提醒、整理日常记录和查找照护资料目录。这个问题还没有对应的已审核答复，可选择转工作人员继续处理。',
    references: [{ title: '原型问答与人工协作流程', date: BASE_DATE }],
    actions: ['handoff', 'learning', 'report'],
  };
}
function askCareQuestion(question) {
  question = String(question || '')
    .trim()
    .slice(0, 1000);
  if (!question) return null;
  const context = familyContext();
  const key = careAnswerSignature(context, question);
  const cached = state.companion.answers.findLast((answer) => answer.key === key);
  const answer = cached ? cached.answer : buildCareAnswer(context, question);
  if (!cached)
    state.companion.answers.push({ key, patientId: context.patient.id, answer, date: companionNow() });
  addCompanionMessage(context.patient.id, 'user', question, { visitId: context.visit.id });
  const snapshot = {};
  if (answer.intent === 'device') {
    snapshot.wear = context.device?.wear
      ? {
          skinTemperature: context.device.wear.skinTemperature,
          missingMinutes: context.device.wear.missingMinutes,
        }
      : null;
    snapshot.alerts = context.alerts.length;
    snapshot.waiting =
      !!snapshot.alerts && context.alerts.every((a) => a.familyResponse || a.status === 'review');
  }
  if (answer.intent === 'care') {
    const plans = patientPlans(context.patient.id);
    snapshot.total = plans.length;
    snapshot.done = plans.filter((p) => p.completed).length;
  }
  const message = addCompanionMessage(context.patient.id, 'assistant', answer.text, {
    ...answer,
    question,
    snapshot,
    visitId: context.visit.id,
    reusedAnswer: !!cached,
  });
  legacyHooks.save();
  navigate('care-assistant');
  return message;
}

const companionActionTitles = {
  report: '查看综合报告',
  info: '补充患者资料',
  daily: '记一笔照护情况',
  learning: '查看照护知识',
  handoff: '转工作人员',
  alert: '反馈设备情况',
};
function companionActions(actions, messageId = '') {
  return `<div class="companion-message-actions">${actions.map((action) => `<button class="button compact" data-companion-action="${action}" data-message="${messageId}">${companionActionTitles[action]}</button>`).join('')}</div>`;
}
function companionMessageHtml(message) {
  return `<article class="companion-message ${message.role === 'user' ? 'from-family' : 'from-assistant'}"><div class="companion-message-author">${message.role === 'user' ? '我' : '照护助手'}<small>${escapeHtml(message.date)}${message.reusedAnswer ? ' · 沿用已有答复' : ''}</small></div><p>${escapeHtml(message.text)}</p>${message.references?.length ? `<div class="companion-references">${message.references.map((reference) => (reference.reportId ? `<button class="text-button" data-report-action="view" data-id="${reference.reportId}">${escapeHtml(reference.title)} · ${escapeHtml(reference.date)}</button>` : `<span>${escapeHtml(reference.title)} · ${escapeHtml(reference.date)}</span>`)).join('')}</div>` : ''}${message.role === 'assistant' ? companionActions(message.actions || [], message.id) : ''}</article>`;
}
function companionComposer(id, compact = false) {
  return `<form id="${id}" class="companion-composer ${compact ? 'compact-composer' : ''}"><label class="sr-only" for="${id}-question">向照护助手提问</label><textarea id="${id}-question" name="question" maxlength="1000" required rows="${compact ? 2 : 3}" placeholder="比如：资料收到后下一步做什么？设备怎么没有读数？"></textarea><button class="button primary" type="submit">发送问题</button></form>`;
}
const companionQuickQuestions = [
  '帮我看看已有资料和报告',
  '我的照护计划在哪里看？',
  '设备没有温度读数怎么办？',
];
function companionQuickChips() {
  return `<div class="companion-quick">${companionQuickQuestions.map((question) => `<button data-companion-question="${question}">${question}</button>`).join('')}</div>`;
}
function dailyPlansHtml(patientId) {
  const plans = patientPlans(patientId);
  return plans.length
    ? plans
        .map(
          (plan) =>
            `<div class="companion-plan"><div><strong>${escapeHtml(plan.title)}</strong><small>${escapeHtml(plan.time || '按个人计划')} · ${escapeHtml(plan.source)}</small></div><button class="button compact" data-companion-action="complete-plan" data-id="${plan.id}" ${plan.completed ? 'disabled' : ''}>${plan.completed ? '已记录完成' : '记录完成'}</button></div>`,
        )
        .join('')
    : '<p class="family-panel-copy">尚未收到照护团队确认的个人计划。可先记下日常观察，或联系工作人员补充安排。</p>';
}
function dailyRecordsHtml(patientId) {
  const records = patientDailyRecords(patientId).slice().reverse();
  return records.length
    ? records
        .slice(0, 5)
        .map(
          (record) =>
            `<div class="companion-record"><strong>${record.date} · ${escapeHtml(record.source)}</strong><p>${escapeHtml(record.observation)}${record.temperature !== null ? ` · 手工记录体温 ${record.temperature} °C` : ''}</p></div>`,
        )
        .join('')
    : '<p class="family-panel-copy">今天有什么变化或疑问，都可以先记录下来。</p>';
}
legacyHooks.familyHomePage = function () {
  const context = familyContext();
  const { patient, device, alerts, report, matchingReport } = context;
  return `${familyHeading('照护首页', `当前关联档案 ${patient.id}`)}${alerts.map(familyAlertCard).join('')}<section class="companion-home-hero"><div class="companion-hero-heading"><span class="companion-mark">✧</span><div><span class="family-service-label">你的照护助手</span><h2>今天有什么想问的？</h2></div><button class="text-button" data-route="care-assistant">查看问答记录</button></div><p>问照护问题、了解已有资料，或把需要协助的事情交给工作人员。</p>${companionComposer('companion-home-form', true)}${companionQuickChips()}</section><section class="family-home-grid"><article class="card family-panel"><div class="family-panel-heading"><h2>今日照护</h2><button class="text-button" data-companion-action="daily">记一笔</button></div>${dailyPlansHtml(patient.id)}<button class="text-button" data-companion-action="handoff">请工作人员补充个人计划</button></article><article class="card family-panel"><div class="family-panel-heading"><h2>设备与提醒</h2><span class="status ${device?.wear.missingMinutes ? 'amber' : ''}">${!device ? '待关联' : device.wear.missingMinutes ? '读数待恢复' : '佩戴演示'}</span></div>${device ? `<div class="family-reading"><strong>${device.wear.skinTemperature === null ? '暂无读数' : `${device.wear.skinTemperature.toFixed(1)}<small> °C</small>`}</strong><span>贴肤温度 · ${escapeHtml(device.lastSeen)}</span></div>` : '<p class="family-panel-copy">可联系工作人员了解设备服务。</p>'}<button class="text-button" data-companion-question="设备没有温度读数怎么办？">询问设备问题</button></article></section><section class="companion-home-links"><button class="card" data-route="my-info"><strong>患者资料与评估</strong><span>补充临床、检查和量表记录</span></button><button class="card" data-route="my-report"><strong>患者信息综合报告</strong><span>${report ? `第${report.version}版 · ${matchingReport ? '可读取已有结果' : '有资料更新'}` : '按已有部分资料先整理'}</span></button><button class="card" data-route="care-learning"><strong>照护知识与视频</strong><span>沿用健脑桥目录，内容待审核接入</span></button></section>`;
};
function careAssistantPage() {
  const context = familyContext();
  const messages = familyMessages(context.patient.id);
  const requests = state.serviceRequests.filter(
    (request) => request.patientId === context.patient.id && request.chatMessageId,
  );
  return `${familyHeading('照护助手', `关联 ${context.patient.id} · 可以继续问，也可以随时补资料。`)}<div class="companion-workspace"><section class="card companion-conversation"><header><span class="companion-mark">✧</span><div><h2>陪你把照护信息理清楚</h2><p>本地流程演示 · 实时模型与已审核知识库待接入</p></div></header><div class="companion-context-bar"><span>${context.sources.length}条资料来源</span><span>${context.report ? `已有第${context.report.version}版报告` : '可先补充部分资料'}</span></div><div class="companion-messages" aria-live="polite">${messages.length ? messages.map(companionMessageHtml).join('') : '<article class="companion-message from-assistant"><div class="companion-message-author">照护助手</div><p>你好。你可以先填写患者情况，我会帮你整理已经提供的信息。日常遇到照护、设备或资料问题，也可以在这里直接问。</p></article>'}</div><div class="companion-compose-area">${companionQuickChips()}${companionComposer('companion-chat-form')}</div></section><aside class="companion-side"><article class="card family-panel"><div class="family-panel-heading"><h2>常用入口</h2></div>${companionActions(['daily', 'learning', 'info', 'report', 'handoff'])}</article><article class="card family-panel"><div class="family-panel-heading"><h2>近期照护记录</h2></div>${dailyRecordsHtml(context.patient.id)}</article>${
    requests.length
      ? `<article class="card family-panel"><h2>工作人员处理进度</h2>${requests
          .slice(-3)
          .reverse()
          .map(
            (request) =>
              `<div class="companion-record"><strong>${request.id} · ${escapeHtml(request.status)}</strong><p>${escapeHtml(request.type)}</p>${request.history?.length ? `<p class="companion-staff-reply">${escapeHtml(request.history.at(-1).operator)}：${escapeHtml(request.history.at(-1).notes)}</p>` : ''}</div>`,
          )
          .join('')}</article>`
      : ''
  }</aside></div>`;
}
function careLearningPage() {
  return `${heading('照护知识', '按健脑桥已有分类查找，具体操作资料完成专业审核与授权接入后展示。', '<button class="button" data-route="care-assistant">返回照护助手</button>')}<div class="companion-learning-grid">${careLibrary.map((topic) => `<button class="card companion-learning-card" data-companion-action="topic" data-topic="${topic.id}"><span class="eyebrow">${topic.category}</span><h2>${topic.title}</h2><p>${topic.description}</p><span class="companion-content-status">查看目录与接入情况</span></button>`).join('')}</div>`;
}
function showCareTopic(topicId) {
  const topic = careLibrary.find((item) => item.id === topicId);
  if (!topic) return;
  legacyHooks.openDialog(
    topic.title,
    `<p class="subtitle">${topic.source}</p><div class="companion-video-placeholder"><span>▧</span><strong>操作内容与视频待接入</strong><p>已对齐现有小程序的目录。当前网页未接入已授权视频或经过专业审核的操作正文。</p></div><p class="subtitle">可以先记录想了解的问题，或向工作人员索取适用于本患者的资料和个人计划。</p>`,
    `<button class="button" data-action="close-dialog">关闭</button><button class="button primary" data-companion-question="${topic.prompt}">向照护助手提问</button>`,
  );
}
function dailyCareDialog() {
  const context = familyContext();
  legacyHooks.openDialog(
    '记一笔照护情况',
    `<p class="subtitle">${context.patient.id} · 家属观察与手工测量分别保留来源</p><form id="daily-care-form"><div class="form-grid"><label class="form-field">记录日期<input type="date" name="date" class="field" required value="${BASE_DATE}"></label><label class="form-field">手工测量体温（可选，°C）<input name="temperature" class="field" type="number" min="20" max="50" step="0.1" placeholder="留空表示未测量"></label></div><label class="form-field section-space">今天的观察、已完成事项或疑问<textarea name="observation" required maxlength="1200" placeholder="请使用虚构信息体验记录"></textarea></label></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="daily-care-form">保存照护记录</button>',
  );
}
function handoffDialog(messageId = '') {
  const context = familyContext();
  const message = familyMessages(context.patient.id).find((item) => item.id === messageId);
  legacyHooks.openDialog(
    '请工作人员协助',
    `<form id="companion-handoff-form" data-message="${messageId}"><label class="form-field">需要协助的事情<textarea name="question" required maxlength="1200" placeholder="如咨询照护、补充个人计划或安排评估">${escapeHtml(message?.question || '')}</textarea></label><label class="check-line"><input name="includeContext" type="checkbox" checked>附上本次对话与资料版本，便于工作人员了解情况</label><p class="subtle-note">提交后进入工作人员待办。本原型不拨打电话或发送真实消息。</p></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="companion-handoff-form">提交协助请求</button>',
  );
}
function personalCarePlanDialog() {
  const context = staffContext();
  legacyHooks.openDialog(
    '登记个人照护安排',
    `<p class="subtitle">${context.patient.id} · 由工作人员记录已确认的个人计划</p><form id="personal-care-plan-form"><div class="form-grid"><label class="form-field">日期<input class="field" type="date" name="date" required value="${BASE_DATE}"></label><label class="form-field">时间 / 执行安排<input class="field" name="time" maxlength="100" placeholder="按已确认计划填写"></label><label class="form-field full">照护事项<input class="field" name="title" required maxlength="150"></label><label class="form-field">计划来源<input class="field" name="source" required maxlength="150" placeholder="机构、专业人员或个人照护方案"></label><label class="form-field">登记人员<input class="field" name="operator" required maxlength="80"></label></div></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="personal-care-plan-form">保存个人安排</button>',
  );
}

const staffOverviewBeforeCompanion = legacyHooks.staffCaseOverview;
legacyHooks.staffCaseOverview = function (context) {
  const requests = state.serviceRequests.filter(
    (item) => item.patientId === context.patient.id && item.chatMessageId,
  );
  return (
    staffOverviewBeforeCompanion(context) +
    `<section class="card family-panel section-space"><div class="family-panel-heading"><h2>家属照护与问询</h2><button class="button compact" data-companion-action="staff-plan">登记个人照护安排</button></div>${dailyPlansHtml(context.patient.id)}<details class="companion-staff-history"><summary>家属近期记录与问询（${patientDailyRecords(context.patient.id).length}条记录 / ${requests.length}项协助请求）</summary>${dailyRecordsHtml(context.patient.id)}${requests
      .slice()
      .reverse()
      .map(
        (request) =>
          `<div class="companion-record"><strong>${request.id} · ${escapeHtml(request.status)}</strong><p>${escapeHtml(request.notes)}</p>${request.contextSnapshot?.messages?.length ? `<details><summary>提交时的对话与资料快照</summary>${request.contextSnapshot.messages.map((message) => `<p><strong>${message.role === 'user' ? '家属' : '助手'}</strong> ${escapeHtml(message.text)}</p>`).join('')}<p>关联报告 ${escapeHtml(request.contextSnapshot.reportId || '尚无报告')} · ${escapeHtml(request.contextSnapshot.date)}</p></details>` : ''}<button class="text-button" data-care-action="service" data-id="${request.id}">办理请求</button></div>`,
      )
      .join('')}</details></section>`
  );
};
const staffIntegrationsBeforeCompanion = legacyHooks.staffIntegrationsPage;
legacyHooks.staffIntegrationsPage = function () {
  return staffIntegrationsBeforeCompanion().replace(
    '<div class="info-banner">',
    '<div class="companion-structure-entry"><button class="button" data-route="work-agent-structure">查看总智能体与照护助手结构</button></div><div class="info-banner">',
  );
};
pages['work-integrations'] = legacyHooks.staffIntegrationsPage;
function companionStructurePage() {
  return `${heading('智能体结构', '家属从一个照护助手进入，后台按问题与数据变化选择处理路径。', '<button class="button" data-route="work-settings">返回系统设置</button>')}<section class="card companion-architecture"><div class="companion-architecture-entry"><strong>家属入口</strong><span>填患者信息 · 日常提问 · 照护记录 · 设备反馈</span></div><div class="companion-architecture-core"><span class="companion-mark">✧</span><h2>总智能体 / 照护助手</h2><p>识别问题、读取关联患者与时间点，检查来源、版本和可用结果，决定调用哪个分支。</p><div class="companion-cache-rule"><strong>先读已有结果</strong><span>同一患者、时间点、输入与流程版本未变时沿用上次分析。问题变了，只回答新问题；资料变了，只更新受影响分支。</span></div></div><div class="companion-branch-grid">${[
    [
      '照护问答分支',
      '检索经过专业审核的知识与个人计划，标明来源和适用范围。',
      '目录与流程已演示；知识库和模型待接入',
    ],
    [
      '信息综合分支',
      '汇总临床、PET、EEG、MRI各序列、量表和随访的已有结果。',
      '部分资料可成报告；本地模板与版本缓存已实现',
    ],
    [
      '连续照护分支',
      '佩戴缺测、停戴事件、家属反馈、提醒去重及电话核实。',
      '浏览器事件演示；真实硬件与消息通道待接入',
    ],
    [
      '人工协作分支',
      '需要专业判断或回答依据不足时，携带对话与资料快照进入工作人员待办。',
      '协助请求、快照和办理进度已联通',
    ],
  ]
    .map(
      ([title, body, status]) =>
        `<article><h3>${title}</h3><p>${body}</p><small>${status}</small></article>`,
    )
    .join(
      '',
    )}</div><div class="companion-specialists"><strong>专科分析服务</strong><p>临床、PET、EEG、MRI结构像、静息 / 任务态功能像、弥散、灌注及其他序列。登记新原始资料后检查分析依赖，已有审核结果可直接参与汇总。</p><button class="button" data-route="work-integrations">查看专科接入配置</button></div><p class="subtle-note">界面和缓存流程已实现。正式总智能体、知识检索、专科分析运行、权限与服务端去重仍需接入。原始采集、已有报告、派生结果和家属观察分别保留来源。</p></section>`;
}
Object.assign(pages, {
  'care-home': legacyHooks.familyHomePage,
  'care-assistant': careAssistantPage,
  'care-learning': careLearningPage,
  'work-agent-structure': companionStructurePage,
});

document.addEventListener('click', (event) => {
  const service = event.target.closest('[data-care-action="service"]');
  if (service && state.portal.mode === 'staff') {
    const request = state.serviceRequests.find((item) => item.id === service.dataset.id);
    if (request?.contextSnapshot) {
      const snapshot = request.contextSnapshot;
      document
        .getElementById('service-request-form')
        ?.insertAdjacentHTML(
          'beforebegin',
          `<details class="companion-staff-history"><summary>提问时的对话与资料版本</summary>${snapshot.messages.map((message) => `<div class="companion-record"><strong>${message.role === 'user' ? '家属' : '照护助手'} · ${escapeHtml(message.date)}</strong><p>${escapeHtml(message.text)}</p></div>`).join('')}<p>关联报告 ${escapeHtml(snapshot.reportId || '尚无对应报告')} · ${escapeHtml(snapshot.date)}</p></details>`,
        );
    }
  }
  const question = event.target.closest('[data-companion-question]');
  if (question) {
    if (dialog.open) dialog.close();
    askCareQuestion(question.dataset.companionQuestion);
    return;
  }
  const target = event.target.closest('[data-companion-action]');
  if (!target) return;
  const context = state.portal.mode === 'family' ? familyContext() : null;
  switch (target.dataset.companionAction) {
    case 'daily':
      if (context) dailyCareDialog();
      break;
    case 'learning':
      navigate('care-learning');
      break;
    case 'info':
      navigate('my-info');
      break;
    case 'report':
      if (context) {
        legacyHooks.getInformationReport(context.patient.id, context.visit.id, context.draft);
        legacyHooks.save();
        navigate('my-report');
      }
      break;
    case 'handoff':
      if (context) handoffDialog(target.dataset.message);
      break;
    case 'alert':
      if (context?.alerts.length) {
        familyResponse(context.alerts[0].id);
      }
      break;
    case 'topic':
      showCareTopic(target.dataset.topic);
      break;
    case 'staff-plan':
      if (state.portal.mode === 'staff') personalCarePlanDialog();
      break;
    case 'complete-plan': {
      const plan = state.personalCarePlans.find(
        (item) =>
          item.id === target.dataset.id &&
          item.patientId === (context?.patient.id || state.staffWorkspace.patientId),
      );
      if (!plan || plan.completed) break;
      plan.completed = true;
      plan.completedAt = companionNow();
      plan.completionSource = context ? '家属记录完成' : '工作人员记录完成';
      legacyHooks.save();
      legacyHooks.render();
      legacyHooks.toast('已记录完成');
      break;
    }
  }
});
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (
    ![
      'companion-home-form',
      'companion-chat-form',
      'daily-care-form',
      'companion-handoff-form',
      'personal-care-plan-form',
    ].includes(form.id)
  )
    return;
  event.preventDefault();
  const data = new FormData(form);
  const value = (key) => String(data.get(key) || '').trim();
  if (['companion-home-form', 'companion-chat-form'].includes(form.id)) {
    if (state.portal.mode === 'family') askCareQuestion(value('question'));
    return;
  }
  if (form.id === 'personal-care-plan-form') {
    if (state.portal.mode !== 'staff') return;
    const context = staffContext();
    state.personalCarePlans.push({
      id: newCareId('PLAN', state.personalCarePlans),
      patientId: context.patient.id,
      date: value('date'),
      time: value('time'),
      title: value('title'),
      source: value('source'),
      operator: value('operator'),
      completed: false,
    });
  } else {
    if (state.portal.mode !== 'family') return;
    const context = familyContext();
    if (form.id === 'daily-care-form') {
      const temperature = value('temperature') === '' ? null : Number(value('temperature'));
      if (
        temperature !== null &&
        (!Number.isFinite(temperature) || temperature < 20 || temperature > 50)
      )
        return;
      const record = {
        id: newCareId('DAILY', state.dailyCareRecords),
        patientId: context.patient.id,
        visitId: context.visit.id,
        date: value('date'),
        observation: value('observation'),
        temperature,
        source: '家属日常观察',
        createdAt: companionNow(),
      };
      state.dailyCareRecords.push(record);
      addCompanionMessage(
        context.patient.id,
        'assistant',
        '这条照护记录已保存，保留了观察日期和来源。可以继续提问，或用新资料更新综合报告。',
        {
          references: [{ title: record.id + ' · 家属记录', date: record.date }],
          actions: ['report', 'handoff'],
        },
      );
    }
    if (form.id === 'companion-handoff-form') {
      const messages = familyMessages(context.patient.id);
      const selectedMessage = messages.find((message) => message.id === form.dataset.message);
      const messageId = selectedMessage?.id || messages.at(-1)?.id || 'general';
      const signature = JSON.stringify([
        context.patient.id,
        messageId,
        value('question'),
        !!data.get('includeContext'),
      ]);
      const existing = state.serviceRequests.find(
        (request) => request.handoffSignature === signature && request.status !== '已完成',
      );
      if (existing) {
        dialog.close();
        legacyHooks.toast(`已在待办中：${existing.id}`);
        return;
      }
      const request = {
        id: newCareId('SRV', state.serviceRequests),
        patientId: context.patient.id,
        type: '照护助手转人工',
        notes: value('question'),
        status: '待工作人员处理',
        chatMessageId: messageId,
        handoffSignature: signature,
        contextSnapshot: data.get('includeContext')
          ? {
              date: companionNow(),
              reportId: context.matchingReport?.id || '',
              visitId: context.visit.id,
              messages: messages
                .slice(-6)
                .map((message) => ({ role: message.role, text: message.text, date: message.date })),
              inputSignature: legacyHooks.informationInputSignature(
                context.patient.id,
                context.visit.id,
                context.draft,
              ),
            }
          : null,
      };
      state.serviceRequests.push(request);
      addCompanionMessage(
        context.patient.id,
        'assistant',
        `已登记协助请求 ${request.id}，当前状态为待工作人员处理。后续办理进度会在这里显示。`,
        { references: [{ title: request.id + ' · 协助请求', date: BASE_DATE }], actions: [] },
      );
    }
  }
  legacyHooks.save();
  dialog.close();
  legacyHooks.render();
  legacyHooks.toast('已保存');
});

export function refreshCompanionNavigation() {
  if (state.portal.mode === 'family' && currentRoute() === 'care-assistant') {
    const messages = document.querySelector('.companion-messages');
    if (messages) messages.scrollTop = messages.scrollHeight;
  }
  if (state.portal.mode === 'family' && currentRoute() === 'care-learning') {
    for (const link of document.querySelectorAll('nav [data-route="care-assistant"]')) {
      link.classList.add('active');
      link.setAttribute('aria-current', 'page');
    }
  }
}
scopeRequirements.push([
  '本次用户补充 / 健脑桥源码核对',
  '填报后的智能体承接、平时问答与照护信息入口',
  '统一照护助手、个人照护安排、日常记录、知识目录、报告复用和转人工快照',
  '本地流程演示；正式知识库、视频授权、模型与个体计划待专业接入',
]);
document.querySelector('.family-mobile-nav').innerHTML = legacyHooks.familyNavHtml();

export {
  patientPlans,
  dailyPlansHtml,
  patientDailyRecords,
  dailyRecordsHtml,
  companionComposer,
  companionQuickChips,
  addCompanionMessage,
  familyMessages,
  askCareQuestion,
};
