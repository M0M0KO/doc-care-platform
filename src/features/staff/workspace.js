import { createTimeline } from './timeline.js';
import { registerFollowups } from './followups.js';
import { registerCareReview } from './care-review-view.js';
import { waitingFeedback } from './care-review.js';
import { eligible, followStatus, scheduledTime } from './schedule.js';
import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { listTools } from './lists.js';
import { registerQueues } from './queues.js';
import { state } from '../../data/store.js';
import { careJourney } from '../../legacy/journey.js';
import { staffTasks, openStaffPatient, staffContext } from '../../legacy/staff.js';

function registerStaff(ui) {
  const {
    h,
    t,
    staff,
    handlers,
    pic,
    action,
    btn,
    go,
    tag,
    opt,
    field,
    input,
    area,
    modal,
    intro,
    empty,
    more,
    hint,
    register,
    label,
    options,
    visits,
    stageTitle,
    stageButton,
    recent,
    reportPanel,
    examCards,
    assessments,
    registry,
    outcomeName,
  } = ui;
  const { timeline, resetTimeline } = createTimeline(ui);
  const careDesk = registerCareReview(ui);
  const queues = registerQueues(ui);
  const { taskRows, trackHandled, resetQueues } = queues;
  registerFollowups(ui, queues);
  const { pageBar, search } = listTools(ui);
  let pq = '',
    pp = 1;
  let perPage = 10,
    locationFilter = '',
    statusFilter = '',
    taskFilter = '';
  const resetPatients = () => {
    pp = 1;
    pq = locationFilter = statusFilter = taskFilter = '';
  };
  const locationOf = (p) => {
    const stage = careJourney(p.id).stage;
    return stage === 'unknown' ? p.setting : stage === 'home' ? '居家照护' : stage;
  };
  const locationName = (key) =>
    ['discharge', 'transfer', 'inpatient'].includes(key) ? stageTitle(key) : label(key);
  const statuses = {
    paused: ['随访暂停', 'On hold'],
    overdue: ['已逾期', 'Overdue'],
    pending: ['待随访', 'Pending'],
    done: ['已随访', 'Completed'],
  };
  function patientFilters() {
    const select = (key, cn, en, values, current) =>
      field(
        t(cn, en),
        `<select id="pf-${key}">${values.map(([v, name]) => opt(v, name, current)).join('')}</select>`,
      );
    const locations = [...new Set(state.patients.map(locationOf))];
    const all = ['', t('全部', 'All')];
    return `<div class="patient-filters">
      ${select('location', '照护地点', 'Care location', [all, ...locations.map((v) => [v, locationName(v)])], locationFilter)}
      ${select('status', '随访状态', 'Follow-up', [all, ...Object.entries(statuses).map(([k, v]) => [k, t(...v)])], statusFilter)}
      ${select('task', '待办情况', 'Tasks', [all, ['yes', t('有待办', 'Open tasks')], ['no', t('无待办', 'No tasks')]], taskFilter)}
      ${select(
        'size',
        '每页人数',
        'Per page',
        [5, 10, 20].map((n) => [n, n]),
        perPage,
      )}
      ${btn('', t('重置筛选', 'Reset'), action('all-patients'), 'soft')}</div>`;
  }
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.matches('.patient-filters select')) return;
    if (el.id === 'pf-location') locationFilter = el.value;
    if (el.id === 'pf-status') statusFilter = el.value;
    if (el.id === 'pf-task') taskFilter = el.value;
    if (el.id === 'pf-size' && [5, 10, 20].includes(+el.value)) perPage = +el.value;
    pp = 1;
    updatePatients();
  });
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'v-patient-search') return;
    pq = e.target.value;
    pp = 1;
    updatePatients();
  });
  function patientRows() {
    const feedback = new Set(
      state.personalCarePlans.filter(waitingFeedback).map((plan) => plan.patientId),
    );
    const counts = new Map(),
      q = pq.trim().toLowerCase();
    for (const task of staffTasks()) counts.set(task.patientId, (counts.get(task.patientId) || 0) + 1);
    const list = state.patients.filter(
      (p) =>
        !p.archivedAt &&
        (!q || ui.patientMatches(p.id, q)) &&
        (!locationFilter || locationOf(p) === locationFilter) &&
        (!statusFilter || followStatus(p) === statusFilter) &&
        (!taskFilter || counts.has(p.id) === (taskFilter === 'yes')),
    );
    pp = Math.max(1, Math.min(pp, Math.ceil(list.length / perPage)));
    const total = `<span role="status" class="v-muted">${t('共 ' + list.length + ' 位患者', list.length + ' patients')}</span>`;
    return (
      total +
      (list.length
        ? list
            .slice((pp - 1) * perPage, pp * perPage)
            .map((p) => {
              const count = counts.get(p.id) || 0;
              return `<div class="v-line v-task">${pic('folder')}<div class="v-task-main"><div class="v-row"><strong>${h(ui.patientOption(p.id))}</strong>${count ? tag(t(`${count} 条待办`, `${count} open`), 'warm') : ''}${feedback.has(p.id) ? tag(t('照护反馈待回复', 'Care feedback pending'), 'warm') : ''}</div>
        <p>${h(label(p.sex))} · ${h(p.age)} ${t('岁', 'years')} · ${h(locationName(locationOf(p)))} · ${h(t(...statuses[followStatus(p)]))}</p></div>
        <div class="v-row task-actions">${btn('folder', t('打开档案', 'Open file'), action('patient', p.id), 'soft')}${btn('time', t('时间轴', 'Timeline'), action('timeline-open', p.id), 'plain')}${ui.admin() ? ui.reviewButton('family', p.id, '查看家属端', 'Family view', 'family') : ''}</div></div>`;
            })
            .join('')
        : empty(
            'search',
            t('未找到患者', 'No matches'),
            '',
            btn('menu', t('查看全部', 'See all'), action('all-patients')),
          )) +
      pageBar(pp, list.length, 'patients-page', perPage)
    );
  }
  function updatePatients() {
    const el = document.getElementById('v-patients');
    if (el) el.innerHTML = patientRows();
  }
  handlers['all-patients'] = () => {
    resetPatients();
    legacyHooks.render();
  };
  handlers['patients-page'] = (val) => {
    pp = Number(val);
    updatePatients();
    document.getElementById('v-patient-search')?.scrollIntoView({ block: 'nearest' });
  };
  for (const op of ['timeline-sign', 'timeline-source'])
    handlers[op] = (key) => {
      if (!staff() || state.staffWorkspace.tab !== 'timeline') return;
      const [visitId, record] = JSON.parse(key),
        id = state.staffWorkspace.patientId;
      if (!state.imaging.visits.some((x) => x.id === visitId && x.patientId === id)) return;
      const signing = op === 'timeline-sign';
      openStaffPatient(id, signing ? 'report' : 'data', visitId);
      if (signing) handlers['agent-edition'](String(record));
      else handlers['collection-edit'](record);
    };
  ui.openCurrentTimeline = () => {
    if (!ui.signedInStaff()) return;
    resetTimeline();
    state.staffWorkspace.tab = 'timeline';
    ui.show('work-patient');
  };
  handlers['timeline-open'] = (id) => {
    if (!staff() || !state.patients.some((p) => p.id === id && !p.archivedAt)) return;
    if (dialog.open) dialog.close();
    resetTimeline();
    openStaffPatient(id, 'timeline');
  };
  handlers.patient = (id) => {
    if (!staff() || !state.patients.some((p) => p.id === id && !p.archivedAt)) return;
    if (dialog.open) dialog.close();
    resetTimeline();
    openStaffPatient(id);
  };
  register(
    'work-patients',
    () => `${intro('work-patients', 'folder', btn('plus', t('新建档案', 'Add patient'), action('new-patient'), 'solid'))}
    <div class="v-box v-stack">${search('v-patient-search', pq, t('输入患者姓名或编号', 'Search by name or patient ID'))}${patientFilters()}<div id="v-patients" class="v-stack">${patientRows()}</div></div>`,
  );
  const settings = ['居家照护', '机构照护', '住院 / 转院', '其他 / 待核实'];
  handlers['new-patient'] = () => {
    if (!staff()) return;
    modal(
      t('新建患者档案', 'New patient'),
      `<form class="v-stack" id="new-patient-form">
      ${hint(t('仅供演示，请使用虚构姓名和资料。', 'Use fictional names and details only.'))}
      ${field(t('患者姓名', 'Patient name'), input('patientName', '', 'maxlength="32" autocomplete="off"'))}
      <div class="v-two">${field(t('年龄', 'Age'), input('age', '', 'type="number" min="0" max="120" required'))}
      ${field(t('性别', 'Sex'), `<select name="sex" required>${opt('', t('请选择', 'Select'))}${options(['女', '男'])}</select>`)}</div>
      ${field(t('来源', 'Source'), `<select name="source" required>${opt('', t('请选择', 'Select'))}${options(['合作医院 A', '合作医院 B', '家属登记'])}</select>`)}
      ${field(t('照护地点', 'Care location'), `<select name="setting">${options(settings, '其他 / 待核实')}</select>`)}
      ${field(t('备注（选填）', 'Notes (optional)'), area('notes'))}</form>`,
      'new-patient-form',
      t('建立档案', 'Create file'),
    );
  };
  function history(c) {
    const p = c.patient;
    return more(
      t('随访和结局', 'Calls and outcomes'),
      `<div class="v-row">${eligible(p) ? btn('phone', t('电话随访', 'Log call'), action('follow', p.id)) : ''}${btn('notes', t('记录结局', 'Check outcome'), action('outcome', p.id))}</div>
      ${state.outcomeRecords
        .filter((o) => o.patientId === p.id)
        .reverse()
        .map(
          (o) =>
            `<div class="v-line"><b>${h(outcomeName(o.vital))}</b><p>${h(o.eventDate || '—')} · ${h(label(o.source))} · ${h(o.operator)}</p><p>${h(o.notes)}</p></div>`,
        )
        .join('')}
      ${p.records
        .slice()
        .reverse()
        .map(
          (r) =>
            `<p>${h(scheduledTime(r.date) || r.date)} · ${h(
              t(
                r.text.replace('演示档案', '档案'),
                label(r.text)
                  .replace(/^已完成资料核对。/, 'Reviewed. ')
                  .replace(/^暂未联系到。/, 'No answer. ')
                  .replace(/^已联系，资料待补充。/, 'Need more details. ')
                  .replace(/^演示档案登记/, 'Patient file created'),
              ),
            )}</p>`,
        )
        .join('')}
      ${state.careAlerts
        .filter((a) => a.patientId === p.id)
        .flatMap((a) => a.contactRecords)
        .map(
          (r) =>
            `<p>${h(scheduledTime(r.date) || r.date)} · ${h(label(r.reason))} · ${h(r.operator)} · ${h(r.notes)}</p>`,
        )
        .join('')}`,
      false,
      'phone',
    );
  }
  function recordPanel(c) {
    return `${ui.collectionBoard(c)}${examCards(c)}${registry(c)}${assessments(c)}${assetViews(c)}
      ${hint(t('保存文字后自动整理。照片和文件只登记信息。', 'Saving text updates the report. Files are listed only.'))}`;
  }
  register('work-records', () => {
    const c = staffContext();
    return `${intro(
      'work-records',
      'camera',
      btn('database', t('导入资料', 'Import records'), go('work-database')) +
        btn('file', t('查看综合报告', 'View report'), go('work-reports'), 'soft'),
    )}
      ${visits(c, true)}${recordPanel(c)}`;
  });
  register('work-patient', () => {
    const c = staffContext(),
      p = c.patient,
      j = careJourney(p.id);
    const tab = state.staffWorkspace.tab;
    return `${intro('work-patient', 'folder', stageButton(p.id), ui.patientOption(p.id))}
      <div class="v-tabs" role="group" aria-label="${t('档案分区', 'File sections')}">${[
        ['overview', 'person', '概况', 'Overview'],
        ['timeline', 'time', '时间轴', 'Timeline'],
        ['data', 'camera', '补资料', 'Records'],
        ['report', 'file', '报告', 'Report'],
      ]
        .map(([key, s, cn, en]) =>
          btn(
            s,
            t(cn, en),
            `${action('case-tab', key)} aria-pressed="${tab === key}"`,
            tab === key ? 'solid' : '',
          ),
        )
        .join('')}</div>
      ${tab === 'timeline' ? '' : visits(c)}
      ${
        tab === 'timeline'
          ? timeline(p)
          : tab === 'data'
            ? recordPanel(c)
            : tab === 'report'
              ? `${ui.agentWorkspace(c)}${reportPanel(c)}${btn('edit', t('补充资料', 'Add records'), action('case-tab', 'data'), 'soft')}`
              : `<section class="v-box v-stack"><div class="v-between"><h2>${h(label(p.sex))} · ${p.age} ${t('岁', 'years')} · ${h(label(p.setting))}</h2>${tag(outcomeName(p.vitalStatus), 'quiet')}</div>
          ${j.source ? `<p>${h(stageTitle(j.stage))} · ${h(t(j.source, label(j.source).replace(/^工作人员登记：/, 'Staff · ')))}</p>` : ''}
          ${j.contact ? `<p>${t('交接联系人', 'Handover contact')} · ${h(j.contact)}</p>` : ''}
          ${j.notes ? `<p>${h(j.notes)}</p>` : ''}
          <div class="v-row">${eligible(p) ? btn('phone', t('电话随访', 'Log call'), action('follow', p.id), 'solid') : ''}${btn('calendar', t('出院交接', 'Handover'), action('journey', p.id))}${eligible(p) && ui.signedInStaff() ? btn('plus', t('安排照护', 'Care plan'), action('plan')) : ''}</div></section>
          ${ui.staffAssistant(c)}${ui.insights(c)}${ui.scheduleSummary(p)}${ui.recovery(p)}${ui.behaviorQueue(p.id)}
          ${c.tasks.length ? `<div class="v-box v-stack"><h2>${t('待办', 'Tasks')}</h2>${taskRows(c.tasks)}</div>` : ''}
          ${careDesk(p)}${recent(p.id)}${history(c)}
          ${c.device ? `<div class="v-box v-between"><div class="v-task-lead">${pic('watch')}<div><b>${h(c.device.id)}</b><p>${c.device.wear.skinTemperature === null ? t('没有读数', 'No reading') : `${t('贴肤温度', 'Skin temperature')} · ${c.device.wear.skinTemperature} °C`}</p></div></div>${btn('watch', t('记录佩戴', 'Log wear'), action('simulate', c.device.id))}</div>` : ''}`
      }`;
  });
  handlers['case-tab'] = (tab) => {
    if (staff()) {
      state.staffWorkspace.tab = tab;
      legacyHooks.save();
      legacyHooks.render();
    }
  };
  function assetViews(c) {
    return more(
      t('详细资料登记', 'Detailed source records'),
      `${c.assets.map((a) => `<section class="v-line"><b>${h(ui.nameOf(a.kind))} · ${h(a.date)}</b><p>${h(a.source)}</p><p>${h(a.summary || '')}</p>${btn('edit', t('补充登记', 'Edit details'), action('advanced-asset', a.id))}</section>`).join('')}
      ${btn('plus', t('登记检查参数', 'Add scan details'), action('advanced-asset'))}`,
      false,
      'folder',
    );
  }

  const resetFilters = () => {
    resetPatients();
    resetQueues();
    resetTimeline();
  };
  Object.assign(ui, { trackHandled, settings, resetFilters });
}
export { registerStaff };
