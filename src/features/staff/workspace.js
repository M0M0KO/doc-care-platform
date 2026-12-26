import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { companionNow } from '../../core/records.js';
import { state } from '../../data/store.js';
import { careJourney } from '../../legacy/journey.js';
import { staffTasks, openStaffPatient, staffContext } from '../../legacy/staff.js';

function registerStaff(ui) {
  const {
    h,
    t,
    staff,
    handlers,
    forms,
    icon,
    pic,
    tile,
    action,
    btn,
    tag,
    opt,
    field,
    input,
    area,
    date,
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
    plans,
    recent,
    reportPanel,
    examCards,
    assessments,
    registry,
    outcomeName,
  } = ui;
  const groups = {
    contact: ['打电话', 'Calls', 'call', 'butter'],
    review: ['核对资料', 'Review', 'folder', 'mint'],
    service: ['家属求助', 'Requests', 'family', 'peach'],
  };
  let filter = 'all',
    query = '',
    page = 1,
    pq = '',
    pp = 1;
  const batch = 6;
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
  function taskModel(task) {
    const p = state.patients.find((p) => p.id === task.patientId);
    const alert = state.careAlerts.find((a) => a.id === task.id);
    const scale = state.assessments.find((a) => a.id === task.id);
    const request = state.serviceRequests.find((a) => a.id === task.id);
    if (scale)
      return {
        title: t(`核对 ${scale.type}`, `Check ${scale.type}`),
        why: [scale.date, ui.checkPrompt(scale) || label(scale.source)].join(' · '),
        art: 'notes',
        do: 'scale-detail',
        id: scale.id,
      };
    if (request)
      return {
        title: label(request.quickTopic || request.type),
        why: [label(request.status), request.quickTopic ? ui.requestDetails(request) : request.notes]
          .filter(Boolean)
          .join(' · '),
        art: 'family',
        do: 'service',
        id: request.id,
      };
    if (task.category === 'review')
      return {
        title: t('核实家属报告', 'Verify family report'),
        why: t('核对来源和事件日期', 'Check the source and event date'),
        art: 'folder',
        do: 'outcome',
        id: p.id,
      };
    if (alert) {
      const signal = alert.flags.includes('持续停戴')
        ? t('手表已摘下', 'Watch removed')
        : t('温度无读数', 'Missing temperature');
      return {
        title: alert.recovered
          ? t('读数已恢复，核对中断原因', 'Readings back · Check reason')
          : t('核实手表情况', 'Check watch use'),
        why: `${signal} · ${alert.elapsed} min${alert.status === 'retry' ? ` · ${t('请回拨', 'Call back')} ${alert.nextContact || ''}` : ''}${alert.familyResponse ? ` · ${t('家属已反馈', 'Family replied')}` : ''}`,
        art: 'watch',
        do: 'contact',
        id: task.id,
      };
    }
    return {
      title: t('电话随访', 'Follow-up call'),
      why: `${p.status === 'overdue' ? t('已过期', 'Overdue') : t('计划日期', 'Due')} · ${p.due} · ${label(p.setting)}`,
      art: 'call',
      do: 'follow',
      id: p.id,
    };
  }
  function pageBar(num, count, actionName, size = batch) {
    const pages = Math.ceil(count / size);
    return pages > 1
      ? `<div class="v-between v-pagination">${btn('', t('上一页', 'Previous'), action(actionName, num - 1) + (num === 1 ? ' disabled' : ''))}<span>${num} / ${pages}</span>${btn('', t('下一页', 'Next'), action(actionName, num + 1) + (num === pages ? ' disabled' : ''))}</div>`
      : '';
  }
  function taskRows(tasks) {
    return tasks
      .map((task) => {
        const m = taskModel(task),
          assignment = state.taskAssignments[task.id];
        return `<article class="v-task v-line">${pic(m.art)}
        <div class="v-task-main"><div class="v-row"><strong>${h(ui.patientOption(task.patientId))}</strong>${task.priority === 0 ? tag(t('优先', 'Priority'), 'warm') : ''}
          ${assignment ? tag(`${t('负责', 'Assigned')} · ${assignment.operator}`, 'quiet') : ''}</div>
          <h3>${h(m.title)}</h3><p class="v-muted">${h(m.why)}</p></div>
        ${btn(task.category === 'contact' ? 'phone' : task.category === 'review' ? 'notes' : 'chat', t('去处理', 'Open'), action('task', task.id), task.priority === 0 ? 'solid' : 'soft')}</article>`;
      })
      .join('');
  }
  let completed = false;
  const historyRows = () => state.handledTasks || [];
  // Snapshot the result only when the corresponding task actually leaves the queue.
  function trackHandled(previous, next) {
    const live = new Set(next.map((task) => task.id));
    for (const task of previous) {
      if (live.has(task.id)) continue;
      const { id, patientId, category } = task;
      const request = state.serviceRequests.find((r) => r.id === id && r.status === '已完成');
      const scale = state.assessments.find((a) => a.id === id && a.reviewed);
      const alert = state.careAlerts.find((a) => a.id === id && a.status === 'closed');
      const patient = state.patients.find((p) => p.id === patientId);
      const call =
        id === 'FOLLOW-' + patientId && patient?.status === 'done' ? patient.records.at(-1) : null;
      const outcome =
        id === 'OUTCOME-' + patientId &&
        state.outcomeRecords.findLast((o) => o.patientId === patientId && o.verified);
      if (!request && !scale && !alert && !call && !outcome) continue;
      const last = request?.history?.at(-1) || alert?.contactRecords?.at(-1) || outcome;
      const entry = {
        id,
        patientId,
        category,
        at: companionNow(),
        operator: scale?.reviewer || last?.operator || call?.volunteerId || '',
        owner: state.taskAssignments[id]?.operator || '',
        type: scale?.type || '',
        scaleDate: scale?.date || '',
        topic: request?.quickTopic || request?.type || '',
        question: request?.details || request?.notes || '',
        replies: request?.history?.map(({ date, status, notes }) => ({ date, status, notes })),
        note: call?.text || last?.notes || '',
        reason: last?.reason || '',
        watch: !!alert,
      };
      (state.handledTasks ??= []).unshift(entry);
    }
  }
  function doneModel(r) {
    const title = r.topic
      ? label(r.topic)
      : r.type
        ? t('已核对 ', 'Reviewed ') + r.type
        : r.watch
          ? t('手表情况已核实', 'Watch checked')
          : r.category === 'review'
            ? t('结局已核实', 'Outcome verified')
            : t('电话随访已完成', 'Follow-up completed');
    const detail = [
      r.scaleDate ? t('评估日期 ', 'Assessment date ') + r.scaleDate : '',
      r.question,
      r.reason && label(r.reason),
      r.note,
    ]
      .filter(Boolean)
      .join(' · ');
    return { title, detail };
  }
  function doneRows(rows) {
    return rows
      .map((r) => {
        const { title, detail } = doneModel(r);
        const name = r.operator || r.owner;
        const meta = [
          r.at,
          name ? (r.operator ? t('处理人 ', 'Handled by ') : t('负责人 ', 'Assigned to ')) + name : '',
        ]
          .filter(Boolean)
          .join(' · ');
        const replies = r.replies?.length
          ? more(
              t('查看问题和回复', 'Question and replies'),
              `<p>${h(r.question)}</p>` +
                r.replies
                  .map((x) => `<p>${h(x.date)} · ${h(label(x.status))}</p><p>${h(x.notes)}</p>`)
                  .join(''),
              false,
              'chat',
            )
          : '';
        return `<article class="v-task v-line">${pic(groups[r.category][2])}<div class="v-task-main v-stack">
        <div class="v-row"><strong>${h(ui.patientOption(r.patientId))}</strong>${tag(t('已处理', 'Handled'))}</div>
        <h3>${h(title)}</h3><p class="v-muted">${h(meta)}</p><p>${h(replies ? r.note : detail)}</p>${replies}</div>
        ${btn('folder', t('看档案', 'Open file'), action('patient', r.patientId), 'soft')}</article>`;
      })
      .join('');
  }
  const taskList = () => (completed ? historyRows() : staffTasks());
  handlers['task-list'] = (id) => {
    completed = id === 'done';
    handlers['clear-tasks']();
  };
  function results() {
    const q = query.trim().toLowerCase();
    const tasks = taskList().filter((task) => {
      if (filter !== 'all' && task.category !== filter) return false;
      if (completed) {
        const m = doneModel(task);
        return (
          !q ||
          ui.patientMatches(task.patientId, q) ||
          [m.title, m.detail, task.operator, task.owner].join(' ').toLowerCase().includes(q)
        );
      }
      const m = taskModel(task);
      return (
        !q ||
        ui.patientMatches(task.patientId, q) ||
        [task.patientId, m.title, m.why, task.title, state.taskAssignments[task.id]?.operator]
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    });
    page = Math.max(1, Math.min(page, Math.ceil(tasks.length / batch)));
    const count = document.getElementById('v-count');
    if (count)
      count.textContent = t(
        `${tasks.length} 条`,
        `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`,
      );
    return `${tasks.length ? (completed ? doneRows : taskRows)(tasks.slice((page - 1) * batch, page * batch)) : empty('calendar', completed ? t('暂无匹配的已处理记录', 'No matching completed tasks') : t('没有匹配的待办', 'No matching tasks'), '', btn('menu', t('查看全部', 'See all'), action('clear-tasks')))}${pageBar(page, tasks.length, 'tasks-page')}`;
  }
  const search = (id, value, title) =>
    `<label class="v-search">${icon('search')}<input type="search" id="${id}" value="${h(value)}" placeholder="${h(title)}" aria-label="${h(title)}"></label>`;
  register('work-today', () => {
    const tasks = taskList(),
      n = tasks.filter((a) => a.priority === 0).length;
    return `<div class="v-between"><h1>${completed ? t('处理记录', 'Work history') : t('今天的工作', 'Today’s tasks')}</h1>
      ${completed ? '' : n ? `<span class="v-priority-count">${icon('bell', 20)}${t(`${n} 条优先处理`, `${n} priority`)}</span>` : tag(t('没有优先事项', 'No priority items'))}</div>
      <div class="v-row" role="group" aria-label="${t('工作记录', 'Work history')}">
        ${btn('notes', t('待处理', 'Pending') + ' (' + staffTasks().length + ')', action('task-list', 'open') + ' aria-pressed="' + !completed + '"', completed ? '' : 'solid')}
        ${btn('time', t('已处理', 'Handled') + ' (' + historyRows().length + ')', action('task-list', 'done') + ' aria-pressed="' + completed + '"', completed ? 'solid' : '')}
      </div>
      <section class="v-tiles v-filters" aria-label="${t('按工作筛选', 'Filter tasks')}">
      ${Object.entries(groups)
        .map(([key, [cn, en, art, tone]]) =>
          tile(
            art,
            cn,
            en,
            `${action('filter', key)} aria-pressed="${filter === key}"`,
            tone,
            `<span class="v-total">${tasks.filter((a) => a.category === key).length}</span>`,
          ),
        )
        .join('')}</section>
      <section class="v-box v-stack">
       <div class="v-between v-tools">${btn('menu', completed ? t('全部已处理', 'All handled') : t('全部待办', 'All tasks'), action('clear-tasks'), filter === 'all' ? 'soft' : '')}
       <span role="status" id="v-count">${filter === 'all' && !query ? `${tasks.length} ${t('条', 'tasks')}` : ''}</span>${search('v-task-search', query, t('搜姓名、编号、任务或负责人', 'Search name, ID, task or staff'))}</div>
       <div class="v-stack" id="v-results">${results()}</div>
      </section>`;
  });
  function updateTasks() {
    const el = document.getElementById('v-results');
    if (el) el.innerHTML = results();
  }
  handlers.filter = (key) => {
    filter = filter === key ? 'all' : key;
    page = 1;
    legacyHooks.render();
    updateTasks();
  };
  handlers['clear-tasks'] = () => {
    query = '';
    filter = 'all';
    page = 1;
    legacyHooks.render();
    updateTasks();
  };
  handlers['tasks-page'] = (val) => {
    page = Number(val);
    updateTasks();
    document.getElementById('v-task-search')?.scrollIntoView({ block: 'nearest' });
  };
  document.addEventListener('input', (e) => {
    if (e.target.id === 'v-task-search') {
      query = e.target.value;
      page = 1;
      updateTasks();
    }
    if (e.target.id === 'v-patient-search') {
      pq = e.target.value;
      pp = 1;
      updatePatients();
    }
  });
  handlers.task = (id) => {
    if (!staff()) return;
    const task = staffTasks().find((x) => x.id === id);
    if (!task) return;
    const m = taskModel(task),
      assignment = state.taskAssignments[id];
    const title =
      task.category === 'contact'
        ? t('记通话结果', 'Log call')
        : task.category === 'review'
          ? t('开始核对', 'Review')
          : t('处理求助', 'Reply');
    legacyHooks.openDialog(
      h(ui.patientOption(task.patientId)),
      `<div class="v-area v-stack">
      <section class="v-task-lead">${pic(m.art)}<div><h2>${h(m.title)}</h2><p>${h(m.why)}</p></div></section>
      <div class="v-row">${btn(task.category === 'contact' ? 'phone' : 'notes', title, action(m.do, m.id), 'solid')}${btn('folder', t('看档案', 'Open file'), action('patient', task.patientId))}</div>
      <form id="v-assign" data-ui-form="assign" data-id="${h(id)}" class="v-stack">
        ${field(t('谁负责？（选填）', 'Who is handling it? (optional)'), input('operator', assignment?.operator, 'required maxlength="80"'))}
        <div class="v-between">${btn('person', t('保存负责人', 'Assign'), action('assign'), 'soft')}<span id="v-assigned" role="status">${assignment ? t('已分配，仍待处理', 'Assigned · Still open') : ''}</span></div>
      </form></div>`,
    );
    dialog.querySelector('.dialog-header button').setAttribute('aria-label', t('关闭', 'Close'));
  };
  handlers.assign = () => document.getElementById('v-assign')?.requestSubmit();
  forms.assign = (f, v) => {
    if (!staff() || !staffTasks().some((a) => a.id === f.dataset.id) || !v('operator')) return;
    state.taskAssignments[f.dataset.id] = { operator: v('operator'), updatedAt: companionNow() };
    legacyHooks.save();
    legacyHooks.render();
    updateTasks();
    document.getElementById('v-assigned').textContent = t('已分配，仍待处理', 'Assigned · Still open');
  };
  function patientRows() {
    const counts = new Map(),
      q = pq.trim().toLowerCase();
    for (const task of staffTasks()) counts.set(task.patientId, (counts.get(task.patientId) || 0) + 1);
    const list = state.patients.filter(
      (p) =>
        (!q || ui.patientMatches(p.id, q)) &&
        (!locationFilter || locationOf(p) === locationFilter) &&
        (!statusFilter || p.status === statusFilter) &&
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
              return `<div class="v-line v-task">${pic('folder')}<div class="v-task-main"><div class="v-row"><strong>${h(ui.patientOption(p.id))}</strong>${count ? tag(t(`${count} 条待办`, `${count} open`), 'warm') : ''}</div>
        <p>${h(label(p.sex))} · ${h(p.age)} ${t('岁', 'years')} · ${h(locationName(locationOf(p)))} · ${h(statuses[p.status] ? t(...statuses[p.status]) : label(p.status))}</p></div>
        ${btn('folder', t('打开档案', 'Open file'), action('patient', p.id), 'soft')}${ui.admin() ? ui.reviewButton('family', p.id, '查看家属端', 'Family view', 'family') : ''}</div>`;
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
  handlers.patient = (id) => {
    if (!staff() || !state.patients.some((p) => p.id === id)) return;
    if (dialog.open) dialog.close();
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
      `<div class="v-row">${btn('phone', t('电话随访', 'Log call'), action('follow', p.id))}${btn('notes', t('记录结局', 'Check outcome'), action('outcome', p.id))}</div>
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
            `<p>${h(r.date)} · ${h(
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
        .map((r) => `<p>${h(r.date)} · ${h(label(r.reason))} · ${h(r.operator)} · ${h(r.notes)}</p>`)
        .join('')}`,
      false,
      'phone',
    );
  }
  register('work-patient', () => {
    const c = staffContext(),
      p = c.patient,
      j = careJourney(p.id);
    const tab = state.staffWorkspace.tab;
    return `${intro('work-patient', 'folder', stageButton(p.id), ui.patientOption(p.id))}
      <div class="v-tabs" role="group" aria-label="${t('档案分区', 'File sections')}">${[
        ['overview', 'person', '概况', 'Overview'],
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
      ${visits(c)}
      ${
        tab === 'data'
          ? `${examCards(c)}${registry(c)}${assessments(c)}${assetViews(c)}${hint(t('请填写检查结果，方便生成报告。', 'Enter findings to include them in the report.'))}`
          : tab === 'report'
            ? `${reportPanel(c)}${btn('edit', t('补充资料', 'Add records'), action('case-tab', 'data'), 'soft')}`
            : `<section class="v-box v-stack"><div class="v-between"><h2>${h(label(p.sex))} · ${p.age} ${t('岁', 'years')} · ${h(label(p.setting))}</h2>${tag(outcomeName(p.vitalStatus), 'quiet')}</div>
          ${j.source ? `<p>${h(stageTitle(j.stage))} · ${h(t(j.source, label(j.source).replace(/^工作人员登记：/, 'Staff · ')))}</p>` : ''}
          ${j.contact ? `<p>${t('交接联系人', 'Handover contact')} · ${h(j.contact)}</p>` : ''}
          ${j.notes ? `<p>${h(j.notes)}</p>` : ''}
          <div class="v-row">${btn('phone', t('电话随访', 'Log call'), action('follow', p.id), 'solid')}${btn('calendar', t('出院交接', 'Handover'), action('journey', p.id))}${btn('plus', t('安排照护', 'Care plan'), action('plan'))}</div></section>
          ${c.tasks.length ? `<div class="v-box v-stack"><h2>${t('待办', 'Tasks')}</h2>${taskRows(c.tasks)}</div>` : ''}
          ${plans(p.id)}${recent(p.id)}${history(c)}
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

  handlers.plan = () => {
    if (!staff()) return;
    modal(
      t('安排照护', 'Add a care task'),
      `<form id="personal-care-plan-form" class="v-stack">
      ${field(t('要做什么？', 'What needs doing?'), input('title'))}
      <div class="v-two">${field(t('日期', 'Date'), date())}${field(t('时间', 'Time'), input('time', '', 'type="time" required'))}</div>
      ${field(t('个人计划来源', 'Plan source'), input('source'))}${field(t('登记人', 'Recorded by'), input('operator'))}
      ${hint(t('当天安排会显示在关联家属首页。', 'The linked family sees tasks on the day they are due.'))}</form>`,
      'personal-care-plan-form',
      t('保存安排', 'Save task'),
    );
  };
  const resetFilters = () => {
    completed = false;
    resetPatients();
    filter = 'all';
    query = '';
    page = 1;
  };
  Object.assign(ui, { trackHandled, settings, updateTasks, resetFilters });
}
export { registerStaff };
