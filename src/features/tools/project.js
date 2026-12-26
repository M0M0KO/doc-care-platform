import { agentConsole } from '../agents/console.js';
import { legacyHooks } from '../../core/hooks.js';
import { state } from '../../data/store.js';
import { money, budgetSummary } from '../../legacy/dashboard.js';

function registerProject(ui) {
  const { h, t, register, btn, intro, pic, tag, hint, field, input } = ui;
  const project = {
    'admin-assistants': [
      [
        'assistant',
        '照护助手',
        'Care assistant',
        '接收家属记录、回答常见问题，把需要核对的事交给人。',
        'Collects notes, answers common questions and offers a staff handover.',
      ],
      [
        'eeg',
        '专项工具',
        'Specialist tools',
        '分别核对病历、脑电、核磁和 PET 的资料来源和检查日期。',
        'Check sources and dates for clinical, EEG, MRI and PET records.',
      ],
      [
        'report',
        '汇总助手',
        'Summary assistant',
        '同一患者、同一日期的资料有变化才更新报告。未变化时沿用已有版本。',
        'Uses existing records for the selected visit. An unchanged set reuses the saved report.',
      ],
      [
        'folder',
        '人工核对',
        'Staff review',
        '检查报告来源、随访结局和量表记录。',
        'Checks sources, follow-up outcomes and assessments.',
      ],
    ],
    architecture: [
      [
        'family',
        '住院到回家',
        'From hospital to home',
        '家属和团队沿用同一份档案，出院前确认交接。',
        'One file during admission, discharge and home care.',
      ],
      [
        'watch',
        '可穿戴设备',
        'Wearable',
        '拟接入手表。停戴或缺测时联系家属，保留核实记录。',
        'Proposed watch connection. Missing readings prompt a call and a check.',
      ],
      [
        'database',
        '数据和权限',
        'Data and access',
        '服务端计划分开保存资料、时间序列和附件，按角色授权并保留操作记录。',
        'Planned services separate records, time series and files, with role permissions and an audit trail.',
      ],
      [
        'report',
        '信息综合',
        'Summary',
        '按日期、来源和版本整理，不下诊断。',
        'A dated, versioned summary of available records with no diagnosis.',
      ],
    ],
    scope: [
      [
        'calendar',
        '住院建档',
        'Admission',
        '关联患者、登记临床资料、安排照护和交接。',
        'Link a patient, add records and prepare a care plan.',
      ],
      [
        'call',
        '出院随访',
        'Follow-up',
        '查看佩戴提醒、电话核实和家属反馈。',
        'Review a watch alert, a follow-up call and a family reply.',
      ],
      [
        'camera',
        '记录和汇总',
        'Record and summarize',
        '家属登记报告，工作人员补充来源和参数，保留每个版本。',
        'Families list reports. Staff add sources and acquisition details. Versions are kept.',
      ],
      [
        'staff',
        '后续实施',
        'Future work',
        '真实权限、文件传输、设备和数据库、模型、人工审核服务均未接通。',
        'Authentication, uploads, devices, database, models and clinical services are not live.',
      ],
    ],
  };
  for (const [route, rows] of Object.entries(project))
    register(
      route,
      () => `${intro(route, rows[0][0], ui.reviewButton('home', '', '管理首页', 'Admin home', 'home'))}
    ${route === 'admin-assistants' ? agentConsole(ui) : ''}
    <div class="v-two">${rows.map(([art, cn, en, zhBody, enBody]) => `<article class="v-box v-task-lead">${pic(art)}<div><h2>${t(cn, en)}</h2><p>${t(zhBody, enBody)}</p></div></article>`).join('')}</div>
    ${route === 'admin-assistants' ? `${ui.controlSettings(true)}<div class="v-row">${btn('notes', t('查看分析准备情况', 'Check inputs'), ui.action('admin-view', 'analysis'))}${btn('file', t('打开综合报告', 'View reports'), ui.action('admin-view', 'reports'))}</div>` : ''}
    `,
    );
  const costs = {
    software: 'Platform development',
    cloud: 'Application and database',
    storage: 'Storage and backup',
    model: 'Model service',
    prototype: 'Hardware prototype',
    sensor: 'Wearables',
    ops: 'Maintenance',
    messages: 'Notifications',
    'followup-team': 'Follow-up and review',
    replacement: 'Spares and returns',
  };
  const price = (r) =>
    r.qty === 0
      ? t('未选', 'Off')
      : r.price === ''
        ? t('待询价', 'Quote needed')
        : money(r.price * r.qty);
  function totals() {
    const summary = budgetSummary();
    const sum = (flag) =>
      summary.priced.some((r) => r.recurring === flag)
        ? money(flag ? summary.recurring : summary.oneTime)
        : t('待询价', 'Quote needed');
    return `<div class="v-between"><h2>${t('已计价小计', 'Priced subtotal')} · ${summary.priced.length ? money(summary.amount) : '—'}</h2>${tag(`${summary.priced.length} / ${summary.selected.length}`)}</div>
      <div class="v-between"><span>${t('一次性', 'One-time')} · ${sum(false)}</span><span>${t('持续运营', 'Recurring')} · ${sum(true)}</span></div>`;
  }
  register(
    'budget',
    () => `${intro('budget', 'chart', btn('save', t('导出估算', 'Export'), 'data-action="export-budget"'))}
    ${hint(t('数量可改，月费按所填月数计算。空白单价待询价，不计入小计。', 'Adjust quantities and months. Blank prices still need quotes and are omitted from subtotals.'))}
    <section class="v-box v-stack" id="v-totals">${totals()}</section>
    <section class="v-box v-stack">${state.budget
      .map(
        (r) => `<div class="v-line v-cost"><h3>${h(t(r.title, costs[r.id] || r.id))}</h3>
      ${field(r.unit === '月' ? t('月数', 'Months') : t('数量', 'Quantity'), input('qty', r.qty, `data-cost="${h(r.id)}" type="number" min="0" step="1"`))}
      ${field(t('单价（元）', 'Unit price (¥)'), input('price', r.price, `data-cost="${h(r.id)}" type="number" min="0" step=".01"`))}
      <b id="cost-${h(r.id)}">${price(r)}</b></div>`,
      )
      .join('')}</section>`,
  );
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset.cost || !el.validity.valid || !ui.staff()) return;
    const r = state.budget.find((r) => r.id === el.dataset.cost);
    if (!r || !['price', 'qty'].includes(el.name)) return;
    r[el.name] = el.value === '' && el.name === 'price' ? '' : Number(el.value);
    legacyHooks.save();
    document.getElementById('v-totals').innerHTML = totals();
    document.getElementById(`cost-${r.id}`).textContent = price(r);
  });
}
export { registerProject };
