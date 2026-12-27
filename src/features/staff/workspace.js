import { createTimeline } from './timeline.js';
import { registerFollowups } from './followups.js';
import { enrollmentFields, settings } from '../shared/enrollment.js';
import { registerCareReview } from './care-review-view.js';
import { waitingFeedback } from './care-review.js';
import { eligible, followStatus, scheduledTime } from './schedule.js';
import { dialog } from '../../core/dom.js';
import { currentPanel, currentRoute } from '../../core/navigation.js';
import { patientSections } from '../../config/routes.js';
import { legacyHooks } from '../../core/hooks.js';
import { listTools } from './lists.js';
import { latestDataVisit, sectionList } from '../coordination/patient-content.js';
import { patientEntry, patientListHeading } from '../coordination/patient-summary.js';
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
    tag,
    opt,
    field,
    area,
    modal,
    intro,
    empty,
    more,
    hint,
    register,
    label,
    visits,
    stageTitle,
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
  const { pageBar } = listTools(ui);
  const initial = currentRoute() === 'work-patients' && history.state?.fileSection;
  let patientSection = patientSections.some(([id]) => id === initial) ? initial : 'overview',
    listCounts;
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
        `<select id="pf-${key}" name="${key}">${values.map(([v, name]) => opt(v, name, current)).join('')}</select>`,
      );
    const locations = [...new Set(state.patients.map(locationOf))];
    const all = ['', t('全部', 'All')];
    return `<div class="patient-filters coord-search">
      ${field(t('查找', 'Search'), `<input type="search" id="v-patient-search" value="${h(pq)}" placeholder="${t('姓名或编号', 'Name or ID')}">`)}
      ${select('location', '照护地点', 'Care location', [all, ...locations.map((v) => [v, locationName(v)])], locationFilter)}
      ${select('status', '随访状态', 'Follow-up', [all, ...Object.entries(statuses).map(([k, v]) => [k, t(...v)])], statusFilter)}
      ${select('task', '待办情况', 'Tasks', [all, ['yes', t('有待办', 'Open tasks')], ['no', t('无待办', 'No tasks')]], taskFilter)}
      ${select(
        'size',
        '每页',
        'Per page',
        [5, 10, 20].map((n) => [n, n]),
        perPage,
      )}
      ${btn('', t('重置', 'Reset'), action('all-patients'), 'plain')}</div>`;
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
  function patientList() {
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
    return { ...sectionList(state, list, patientSection, ui), tasks: counts };
  }
  ui.staffPatientCounts = () => (currentRoute() === 'work-patients' ? listCounts : patientList().counts);
  function patientRows() {
    const list = patientList();
    const { rows, counts, tasks } = list;
    listCounts = counts;
    const feedback = new Set(
      state.personalCarePlans.filter(waitingFeedback).map((plan) => plan.patientId),
    );
    const owners = new Map(ui.staffMembers().map((m) => [m.ref, m.name]));
    const last = Math.max(1, Math.ceil(rows.length / perPage));
    pp = Math.max(1, Math.min(pp, last));
    const page = rows.slice((pp - 1) * perPage, pp * perPage);
    return (
      patientListHeading(list, pp, last, ui) +
      (page
        .map((p) => {
          const status = followStatus(p);
          const count = tasks.get(p.id) || 0;
          const badges =
            tag(t(...statuses[status]), status === 'overdue' ? 'warm' : '') +
            (count ? tag(t(`${count} 条待办`, `${count} open`), 'quiet') : '') +
            (feedback.has(p.id) ? tag(t('照护反馈待回复', 'Care feedback pending'), 'warm') : '');
          const owner = owners.get(p.coordinator?.ref) || t('待分配', 'Unassigned');
          const details = `<p>${h(p.group || t('未分组', 'Ungrouped'))} · ${t('档案负责人', 'Coordinator')} · ${h(owner)}</p>`;
          const actions =
            btn('folder', t('打开档案', 'Open file'), action('patient', p.id), 'soft') +
            btn('time', t('时间轴', 'Timeline'), action('timeline-open', p.id), 'plain');
          return patientEntry(state, p, list, ui, { staff: true, badges, details, actions });
        })
        .join('') ||
        empty(
          'search',
          t('未找到患者', 'No matches'),
          '',
          btn('menu', t('查看全部', 'See all'), action('all-patients', 'overview')),
        )) +
      pageBar(pp, rows.length, 'patients-page', perPage)
    );
  }
  function updatePatients() {
    const el = document.getElementById('v-patients');
    if (!el) return;
    el.innerHTML = patientRows();
    ui.updatePatientCounts(document.querySelector('.file-tabs'));
  }
  ui.chooseStaffSection = (key) => {
    if (!staff() || !patientSections.some(([id]) => id === key)) return;
    patientSection = key;
    const here = currentRoute() === 'work-patients';
    if (!here) ui.show('work-patients');
    history.replaceState({ ...history.state, fileSection: key }, '');
    if (!here) return;
    ui.markFileSection(key);
    updatePatients();
  };
  handlers['all-patients'] = (destination) => {
    resetPatients();
    if (destination === 'overview') {
      patientSection = 'overview';
      history.replaceState({ ...history.state, fileSection: patientSection }, '');
    }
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
  function openFile(id, tab, visit) {
    if (!staff() || !state.patients.some((p) => p.id === id && (!p.archivedAt || ui.admin()))) return;
    if (dialog.open) dialog.close();
    resetTimeline();
    const selected = state.staffWorkspace;
    openStaffPatient(id, tab, visit || (selected.patientId === id ? selected.visitId : ''));
  }
  handlers['timeline-open'] = (id) => openFile(id, 'timeline');
  handlers['patient-name'] = handlers.patient = (id) => {
    if (currentRoute() !== 'work-patients') return openFile(id, 'overview');
    const visit =
      patientSection === 'report'
        ? ui.patientReportEditions().get(id)?.at(-1)?.visitId
        : patientSection === 'data'
          ? latestDataVisit(state, id)
          : '';
    openFile(id, patientSection, visit);
  };
  ui.openFile = openFile;
  register(
    'work-patients',
    () => `${intro('work-patients', 'folder', btn('plus', t('新建档案', 'Add patient'), action('new-patient'), 'solid'))}
    ${ui.fileTabBar(patientSection)}
    <div class="v-box v-stack">${patientFilters()}<div id="v-patients" class="v-stack">${patientRows()}</div></div>`,
  );
  handlers['new-patient'] = () => {
    if (!staff()) return;
    modal(
      t('新建患者档案', 'New patient'),
      `<form class="v-stack" id="new-patient-form">
      ${hint(t('仅供演示，请使用虚构姓名和资料。', 'Use fictional names and details only.'))}
      ${enrollmentFields(ui)}
      ${field(t('备注（选填）', 'Notes (optional)'), area('notes'))}</form>`,
      'new-patient-form',
      t('建立档案', 'Create file'),
    );
  };
  function followupHistory(c) {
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
      true,
      'phone',
    );
  }
  function recordPanel(c, withCollection = false) {
    return (
      examCards(c) +
      (withCollection ? ui.collectionBoard(c, true) : '') +
      registry(c) +
      assessments(c) +
      assetViews(c)
    );
  }
  register('work-records', () => {
    const c = staffContext();
    const content = currentPanel() === 'collection' ? ui.collectionBoard(c, true) : recordPanel(c);
    return intro('work-records', 'camera') + visits(c, true) + content;
  });
  ui.fileTabBar = (tab) =>
    `<div class="v-tabs file-tabs" role="group" aria-label="${t('档案分区', 'File sections')}">${patientSections
      .map(([key, cn, en, symbol]) =>
        btn(
          symbol,
          t(cn, en),
          `${action('case-tab', key)} aria-pressed="${tab === key}"`,
          tab === key ? 'solid' : 'plain',
        ),
      )
      .join('')}</div>`;
  function fileContent(c, tab) {
    const p = c.patient;
    switch (tab) {
      case 'timeline':
        return timeline(p);
      case 'care':
        return `${careDesk(p) || hint(t('暂无个性化照护计划', 'No care plans yet'))}${ui.behaviorQueue(p.id)}${recent(p.id)}`;
      case 'followup':
        return `${ui.scheduleSummary(p)}${ui.recovery(p)}${followupHistory(c)}`;
      case 'watch':
        return `${c.device ? `<div class="v-box v-between"><div class="v-task-lead">${pic('watch')}<div><b>${h(c.device.id)}</b><p>${c.device.wear.skinTemperature === null ? t('没有读数', 'No reading') : `${t('贴肤温度', 'Skin temperature')} · ${c.device.wear.skinTemperature} °C`}</p></div></div>${btn('watch', t('记录佩戴', 'Log wear'), action('simulate', c.device.id))}</div>` : ''}${ui.wearablePanel(c)}`;
      case 'data':
        return recordPanel(c, true);
      case 'report':
        return ui.agentWorkspace(c) + reportPanel(c);
      default: {
        const j = careJourney(p.id);
        return `<section class="v-box v-stack"><div class="v-between"><h2>${h(label(p.sex))} · ${h(p.age)} ${t('岁', 'years')} · ${h(locationName(locationOf(p)))}</h2>${tag(outcomeName(p.vitalStatus), 'quiet')}</div>
          ${j.source ? `<p>${h(stageTitle(j.stage))} · ${h(t(j.source, label(j.source).replace(/^工作人员登记：/, 'Staff · ')))}</p>` : ''}
          ${j.contact ? `<p>${t('交接联系人', 'Handover contact')} · ${h(j.contact)}</p>` : ''}
          ${j.notes ? `<p>${h(j.notes)}</p>` : ''}
          ${eligible(p) && !c.tasks.some((task) => task.id === 'FOLLOW-' + p.id) ? `<div class="v-row">${btn('phone', t('电话随访', 'Log call'), action('follow', p.id), 'solid')}</div>` : ''}</section>
          ${ui.scheduleSummary(p)}
          ${c.tasks.length ? `<section class="v-box v-stack"><h2>${t('患者待办', 'Patient tasks')} · ${c.tasks.length}</h2>${taskRows(c.tasks)}</section>` : ''}
          ${ui.staffAssistant(c)}${ui.insights(c)}`;
      }
    }
  }
  register('work-patient', () => {
    const c = staffContext();
    const p = c.patient;
    const owner = ui.staffMembers().find((m) => m.ref === p.coordinator?.ref);
    const tab = patientSections.some(([key]) => key === state.staffWorkspace.tab)
      ? state.staffWorkspace.tab
      : 'overview';
    const caption = `<span class="file-owner">${ui.icon('person', 18)}${t('负责人', 'Coordinator')} · ${h(owner?.name || t('待分配', 'Unassigned'))}</span>`;
    const byVisit = ['overview', 'data', 'report'].includes(tab);
    const period =
      byVisit || tab === 'watch'
        ? ''
        : `<span class="file-period">${ui.icon('calendar', 18)}${t('全部日期', 'All dates')}</span>`;
    return `<header class="v-intro file-heading">${pic('folder')}<div><div class="file-title">${ui.fileIdentity(p)}${ui.fileNavigator(p.id)}</div>
      <div class="v-row">${caption}${period}</div></div><div class="v-row">${btn('mark', t('照护地点与出院交接', 'Location and handover'), action('journey', p.id))}</div></header>
      ${ui.fileTabBar(tab)}
      ${byVisit ? `<div class="file-context">${visits(c, false, true)}</div>` : ''}
      ${fileContent(c, tab)}`;
  });
  handlers['case-tab'] = (tab) => {
    if (currentRoute() === 'admin-patients') return ui.chooseFileSection(tab);
    if (currentRoute() === 'work-patients') return ui.chooseStaffSection(tab);
    if (!staff() || currentRoute() !== 'work-patient' || !patientSections.some(([key]) => key === tab))
      return;
    state.staffWorkspace.tab = tab;
    legacyHooks.save();
    legacyHooks.render();
    const current = document.querySelector('.file-tabs [aria-pressed=true]');
    current?.focus({ preventScroll: true });
    if (current?.closest('.family-rail')) window.scrollTo(0, 0);
    else current?.scrollIntoView({ block: 'nearest' });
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
    patientSection = 'overview';
    resetQueues();
    resetTimeline();
  };
  Object.assign(ui, { trackHandled, settings, resetFilters });
}
export { registerStaff };
