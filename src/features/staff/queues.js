import { guideFeedback } from '../volunteer/guide.js';
import { extraTitle, extraDetail, resolvedDetail } from '../coordination/additional.js';
import { behaviorItems } from '../guidance/review.js';
import { activeDevices } from '../watch/alerts.js';
import { assessmentWhen } from '../assessments/visits.js';
import { createCalendar } from './calendar.js';
import { createTeam } from './team.js';
import { dueBucket, taskTiming, workTime, scheduledTime } from './schedule.js';
import { currentRoute } from '../../core/navigation.js';
import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { companionNow } from '../../core/records.js';
import { state } from '../../data/store.js';
import { staffTasks } from '../../legacy/staff.js';
import { listTools } from './lists.js';
import { watchRows } from './watches.js';
import {
  isLateFilter,
  lateFilters,
  matchesLate,
  taskDeadline,
  waitClock,
  waitLines,
  waitText,
} from '../coordination/overdue.js';

export function registerQueues(ui) {
  const {
    h,
    t,
    staff,
    handlers,
    icon,
    pic,
    tile,
    action,
    btn,
    tag,
    intro,
    empty,
    more,
    register,
    label,
    opt,
  } = ui;
  const { pageBar, search } = listTools(ui);
  const { team, teamBadge, ownerTag, ownerOf, assignmentPanel } = createTeam(ui, view);
  const groups = {
    contact: ['打电话', 'Calls', 'call', 'butter'],
    review: ['核对与跟进', 'Review & follow-up', 'folder', 'mint'],
    service: ['家属求助', 'Requests', 'family', 'peach'],
  };
  function taskModel(task) {
    if (task.careKind)
      return {
        title: extraTitle(task.careKind, t),
        why: extraDetail(task, t),
        do: 'care-task',
        id: task.id,
        art: task.careKind === 'band' ? 'watch' : 'notes',
      };
    if (task.callId) return ui.reviewModel(task);
    const p = state.patients.find((p) => p.id === task.patientId);
    const alert = state.careAlerts.find((a) => a.id === task.id);
    const scale = state.assessments.find((a) => a.id === task.id);
    const request = state.serviceRequests.find((a) => a.id === task.id);
    if (scale)
      return {
        title: t(`核对 ${scale.type}`, `Check ${scale.type}`),
        why: [assessmentWhen(scale), ui.checkPrompt(scale) || label(scale.source)].join(' · '),
        art: 'notes',
        do: 'scale-detail',
        id: scale.id,
      };
    if (request)
      return {
        title: ui.requestTitle(request),
        why: [
          request.needsReply
            ? t('追问待回复', 'Follow-up pending')
            : request.acceptedAt && !request.history?.length
              ? t('已接手', 'Accepted')
              : label(request.status),
          request.needsReply
            ? request.questions?.at(-1)?.notes
            : request.quickTopic
              ? ui.requestDetails(request)
              : request.notes,
          (request.change || request.preferred) && !request.decision
            ? t('期望回拨 ', 'Requested ') + scheduledTime(request.change?.desired || request.preferred)
            : '',
        ]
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
        why: `${signal} · ${alert.elapsed} min${alert.familyResponse ? ` · ${t('家属已反馈', 'Family replied')}` : ''}`,
        art: 'watch',
        do: 'contact',
        id: task.id,
      };
    }
    const result = p.records?.findLast((entry) => entry.result)?.result;
    const lastCall = {
      unreachable: t('上次未接通', 'No answer last time'),
      incomplete: t('待补资料', 'Waiting for records'),
      retry: t('约好回拨', 'Call back arranged'),
    };
    const scheduled = taskTiming(task, state);
    return {
      title:
        scheduled?.kind === 'callback'
          ? t('预约回拨', 'Call back')
          : scheduled?.kind === 'retry'
            ? t('内部重试', 'Internal retry')
            : scheduled?.kind === 'records'
              ? t('补资料随访', 'Follow up on records')
              : t('电话随访', 'Follow-up call'),
      why: [Object.hasOwn(lastCall, result) && lastCall[result], scheduled?.note, label(p.setting)]
        .filter(Boolean)
        .join(' · '),
      art: 'call',
      do: 'follow',
      id: p.id,
    };
  }
  function taskAction(task, model) {
    const [symbol, cn, en] = {
      'read-volunteer': ['notes', '审核记录', 'Review call'],
      follow: ['phone', '记录随访', 'Log call'],
      service: ['chat', '回复家属', 'Reply'],
      contact: ['watch', '核实提醒', 'Check alert'],
      outcome: ['notes', '核实结局', 'Verify outcome'],
      'scale-detail': ['notes', '核对评估', 'Review assessment'],
      feedback: ['chat', '答复反馈', 'Reply'],
      observation: ['notes', '查看观察', 'Review observation'],
      collection: ['folder', '核对资料', 'Check records'],
      care: ['calendar', '复核计划', 'Review plan'],
      band: ['watch', '核实时段', 'Verify gap'],
      phase: ['calendar', '确认结局', 'Check outcome'],
      synthesis: ['chart', '复核变化', 'Review changes'],
    }[task.careKind || model.do] || ['notes', '查看事项', 'Review item'];
    return btn(symbol, t(cn, en), action(model.do, model.id), task.priority === 0 ? 'solid' : 'soft');
  }
  function taskActions(task, model) {
    const general = ['work-today', 'work-patient'].includes(currentRoute());
    const secondary = general
      ? !ownerOf(task.id).ref && ui.signedInStaff()
        ? btn('', t('认领', 'Claim'), action('claim', task.id), 'plain')
        : ''
      : ui.volunteerAction(task);
    return `<div class="v-row task-actions">${taskAction(task, model)}${secondary}</div>`;
  }
  function timingLine(task) {
    const clock = taskDeadline(task, state);
    const time = clock.timing;
    const waiting = waitLines(clock, t);
    if (!time?.at) return waiting;
    const bucket = dueBucket(time.at);
    const caption =
      bucket === 'late'
        ? t('已逾期', 'Overdue')
        : bucket === 'today'
          ? t('今天', 'Today')
          : time.kind === 'callback'
            ? t('已预约', 'Booked')
            : t('计划时间', 'Planned');
    const watchRetry = time.kind === 'retry' && !task.id.startsWith('FOLLOW-');
    return `<p class="task-time ${bucket}">${icon('time', 16)}${caption} · ${watchRetry ? t('内部重试 ', 'Internal retry ') : ''}${h(scheduledTime(time.at))}</p>${waiting}`;
  }
  function taskRows(tasks) {
    const members = ui.staffMembers();
    return tasks
      .map((task) => {
        const m = taskModel(task);
        return `<article class="v-task v-line" data-task-id="${h(task.id)}">${pic(m.art)}
        <div class="v-task-main"><div class="v-row">${currentRoute() === 'work-patient' ? '' : `<strong>${h(ui.patientOption(task.patientId))}</strong>`}${task.priority === 0 ? tag(t('优先', 'Priority'), 'warm') : ''}
          ${ownerTag(task.id, members)}${ui.workTags(task)}</div>
          <h3><button type="button" class="task-detail" ${action('task', task.id)}>${h(m.title)}<span>${t('详情', 'Details')}${icon('arrow', 15)}</span></button></h3>${timingLine(task)}<p class="v-muted">${h(m.why)}</p></div>
        ${taskActions(task, m)}</article>`;
      })
      .join('');
  }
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
      if (patient?.archivedAt) continue;
      if (
        task.careKind &&
        ui.signedInStaff() &&
        patient &&
        !['death-reported', 'deceased-verified'].includes(patient.vitalStatus)
      ) {
        if (state.handledTasks?.some((r) => r.id === id)) continue;
        const note = resolvedDetail(state, patient, task);
        if (note === undefined) continue;
        const actor = ui.signedInStaff();
        (state.handledTasks ??= []).unshift({
          id,
          patientId,
          category,
          careKind: task.careKind,
          at: companionNow(),
          actedBy: actor.ref,
          operator: actor.name,
          owner: state.taskAssignments[id]?.operator || '',
          note,
        });
        continue;
      }
      const reviewed =
        task.callId &&
        patient?.records.find((r) => r.callId === task.callId && r.review?.status === 'approved');
      const call = id.startsWith('FOLLOW-')
        ? patient?.records.findLast((r) => r.taskId === id && r.result === 'contacted')
        : null;
      const outcome =
        id === 'OUTCOME-' + patientId &&
        state.outcomeRecords.findLast((o) => o.patientId === patientId && o.verified);
      if (!request && !scale && !alert && !call && !outcome && !reviewed) continue;
      if (state.handledTasks?.some((r) => r.id === id)) continue;
      const last = request?.history?.at(-1) || alert?.contactRecords?.at(-1) || outcome;
      const entry = {
        id,
        patientId,
        category: reviewed && call ? 'contact' : category,
        volunteerReview: !!reviewed,
        actedBy: ui.signedInStaff()?.ref || '',
        at: companionNow(),
        operator:
          reviewed?.review?.history.at(-1)?.by ||
          scale?.reviewer ||
          last?.operator ||
          call?.operator ||
          call?.volunteerId ||
          ui.signedInStaff()?.name ||
          '',
        owner: state.taskAssignments[id]?.operator || '',
        type: scale?.type || '',
        scaleDate: scale?.date || '',
        topic: request?.quickTopic || request?.type || '',
        question: request?.details || request?.notes || '',
        questions: request?.questions?.map(({ date, notes }) => ({ date, notes })),
        replies: request?.history?.map(({ date, status, notes }) => ({ date, status, notes })),
        note: reviewed?.text || call?.text || last?.notes || '',
        reason: last?.reason || '',
        watch: !!alert,
      };
      (state.handledTasks ??= []).unshift(entry);
    }
  }
  function doneModel(r) {
    if (r.careKind) return { title: extraTitle(r.careKind, t), detail: r.note };
    const title = r.volunteerReview
      ? t('已审核志愿者随访', 'Volunteer call approved')
      : r.topic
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
                (r.questions || [])
                  .map(
                    (x) =>
                      `<p>${h(scheduledTime(x.date))} · ${t('家属追问', 'Follow-up')} · ${h(x.notes)}</p>`,
                  )
                  .join('') +
                r.replies
                  .map(
                    (x) =>
                      `<p>${h(x.date)} · ${h(label(x.status))}</p><p>${h(x.notes)}</p>${guideFeedback(x, t) ? `<small>${h(guideFeedback(x, t))}</small>` : ''}`,
                  )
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
  const pages = {
    'work-today': ['notes', '当前没有待办', 'No open tasks'],
    'work-calls': ['call', '当前没有待随访的电话', 'No follow-up calls due'],
    'work-requests': ['family', '当前没有待处理的家属求助', 'No open family requests'],
    'work-watch': ['watch', '当前没有待核实的手表提醒', 'No open watch alerts'],
    'work-history': ['calendar', '还没有已处理记录', 'No completed tasks yet'],
  };
  const views = new Map();
  function view(route) {
    if (!views.has(route)) {
      // Only the view choice survives refresh. Patient identity stays in the authorized workspace.
      const monitor = route === 'work-watch' && currentRoute() === route && history.state?.watchMonitor;
      views.set(route, {
        filter: monitor ? 'monitor' : 'all',
        scope: 'team',
        when: 'all',
        query: '',
        page: 1,
        size: 10,
      });
    }
    return views.get(route);
  }

  // A future call can already have a handover that needs attention.
  const dueToday = (clock, now) => dueBucket(clock.timing?.at, now) !== 'later' || clock.overdue;
  ui.todayBadge = () => {
    const current = ui.signedInStaff();
    if (!current) return null;
    const now = workTime();
    const rows = staffTasks().filter((task) => dueToday(taskDeadline(task, state, now), now));
    return teamBadge(rows, current);
  };

  // 同一条手表电话任务可以从待办、电话随访或手表监测处理，始终使用原任务 ID。
  function queue(route) {
    if (route === 'work-history') return { rows: historyRows(), bar: '' };
    const now = workTime();
    const alerts = new Set(state.careAlerts.map((a) => a.id));
    const upcoming = [];
    const clocks = new Map();
    const tasks = staffTasks().filter((task) => {
      const clock = taskDeadline(task, state, now);
      clocks.set(task.id, clock);
      if (route === 'work-calls') return task.category === 'contact' || !!task.callId;
      if (route === 'work-requests') return task.category === 'service';
      if (route === 'work-watch') return alerts.has(task.id) || task.careKind === 'band';
      if (dueToday(clock, now)) return true;
      upcoming.push(task);
      return false;
    });
    const order = (task) => {
      const clock = clocks.get(task.id),
        at = clock.timing?.at;
      if (task.priority === 0 && (!at || at <= now)) return '0' + (at || '');
      if (clock.overdue)
        return '1' + (clock.waits.find((w) => w.late)?.since || task.deadline || at || '');
      if (!at) return '4';
      const key = dueBucket(at, now);
      return (key === 'later' ? '5' : at.length === 10 ? '3' : '2') + at;
    };
    tasks.sort((a, b) => order(a).localeCompare(order(b)));
    return { ...team(tasks, route, upcoming), clocks };
  }
  function bucket(route, task) {
    if (route === 'work-calls')
      return task.callId ? 'checks' : task.id.startsWith('FOLLOW-') ? 'regular' : 'watch';
    if (route === 'work-requests') {
      const request = state.serviceRequests.find((r) => r.id === task.id);
      return request?.needsReply ||
        (!request?.history?.length && ['待处理', '待工作人员处理'].includes(request?.status))
        ? 'pending'
        : 'progress';
    }
    return task.category;
  }

  function filters(route, tasks, filter, nLate) {
    const count = (key) => tasks.filter((task) => bucket(route, task) === key).length;
    if (route === 'work-today' || route === 'work-history')
      return `<section class="v-tiles v-filters" aria-label="${t('按工作筛选', 'Filter tasks')}">
        ${Object.entries(groups)
          .map(([key, [cn, en, art, tone]]) =>
            tile(
              art,
              cn,
              en,
              `${action('filter', key)} aria-pressed="${filter === key}"`,
              tone,
              `<span class="v-total">${count(key)}</span>`,
            ),
          )
          .join('')}</section>`;
    const tabs = {
      'work-calls': [
        ['all', '全部电话', 'All calls', tasks.length],
        ['regular', '常规随访', 'Routine calls', count('regular')],
        ['watch', '手表核实', 'Watch checks', count('watch')],
        ['checks', '志愿者审核', 'Call reviews', count('checks')],
      ],
      'work-requests': [
        ['all', '全部求助', 'All open', tasks.length],
        ['pending', '待处理', 'Pending', count('pending')],
        ['progress', '跟进中', 'In progress', count('progress')],
        ['late', '已逾期', 'Overdue', nLate],
      ],
      'work-watch': [
        ['all', '待核实提醒', 'Open alerts', tasks.length],
        ['devices', '全部手表', 'All watches', activeDevices(state).length],
        ...(state.patients.some((p) => !p.archivedAt || ui.admin())
          ? [['monitor', '连续监测', 'Monitoring']]
          : []),
      ],
    };
    return `<div class="v-row queue-tabs" role="group" aria-label="${t('筛选列表', 'Filter list')}">
      ${tabs[route]
        .map(([key, cn, en, total]) =>
          btn(
            '',
            t(cn, en) + (total == null ? '' : ' (' + total + ')'),
            action('filter', key) + ` aria-pressed="${filter === key}"`,
            filter === key ? 'solid' : '',
          ),
        )
        .join('')}</div>`;
  }

  function results(route, tasks) {
    const stateView = view(route);
    const { query, filter, size } = stateView;
    const q = query.trim().toLowerCase();
    const devices = route === 'work-watch' && filter === 'devices';
    const completed = route === 'work-history';
    const rows = devices ? activeDevices(state) : (tasks ?? queue(route).rows);
    const matches = rows.filter((task) => {
      if (isLateFilter(filter)) {
        if (!matchesLate(taskDeadline(task, state), filter)) return false;
      } else if (!devices && filter !== 'all' && bucket(route, task) !== filter) return false;
      if (route === 'work-calls' && filter !== 'checks' && stateView.when !== 'all') {
        const timing = taskTiming(task, state);
        if (
          stateView.when === 'late'
            ? !taskDeadline(task, state).overdue
            : ['callback', 'retry'].includes(stateView.when)
              ? timing?.kind !== stateView.when
              : stateView.when === 'today'
                ? timing?.at?.slice(0, 10) !== workTime().slice(0, 10)
                : dueBucket(timing?.at) !== stateView.when
        )
          return false;
      }
      if (!q || ui.patientMatches(task.patientId, q)) return true;
      if (devices) return task.id.toLowerCase().includes(q);
      const m = completed ? doneModel(task) : taskModel(task);
      const text = completed
        ? [m.title, m.detail, task.operator, task.owner]
        : [m.title, m.why, task.title, ownerOf(task.id).name, taskTiming(task, state)?.at];
      return text.join(' ').toLowerCase().includes(q);
    });
    const page = Math.max(1, Math.min(stateView.page, Math.ceil(matches.length / size)));
    stateView.page = page;
    const visible = matches.slice((page - 1) * size, page * size);
    let html = '';
    if (!matches.length) {
      const [art, cn, en] = pages[route];
      if (q || stateView.when !== 'all' || (filter !== 'all' && !devices)) {
        html = empty(
          'search',
          t('没有匹配的记录', 'No matching records'),
          '',
          btn('search', t('重置筛选', 'Reset filters'), action('clear-tasks')),
        );
      } else if (stateView.scope !== 'team' && !devices) {
        html = empty(
          'notes',
          stateView.scope === 'mine'
            ? t('我没有待办事项', 'No tasks assigned to me')
            : t('没有待分配的任务', 'No unassigned tasks'),
          '',
          btn('staff', t('查看团队待办', 'Show team tasks'), action('task-scope', 'team')),
        );
      } else if (devices) {
        html = empty('watch', t('尚未关联手表', 'No watches linked'));
      } else {
        html = empty(
          art,
          t(cn, en),
          completed
            ? t(
                '随访、资料核对和家属求助完成后，可以在这里查看处理结果。',
                'Completed calls, reviews and requests appear here.',
              )
            : '',
          route === 'work-watch'
            ? btn('watch', t('查看全部手表', 'View all watches'), action('filter', 'devices'))
            : '',
        );
      }
    } else {
      html =
        (devices ? watchRows(visible, ui) : (completed ? doneRows : taskRows)(visible)) +
        pageBar(page, matches.length, 'tasks-page', size);
    }
    const count = t(`共 ${matches.length} 条`, `${matches.length} results`);
    const group = route === 'work-today' || completed ? groups[filter] : null;
    return { html, count: group ? `${t(group[0], group[1])} · ${count}` : count };
  }
  // Only redraw when a date crosses a queue boundary. Leave an open dialog or
  // an active search field alone, including when coming back from another tab.
  let lastMinute = workTime();
  function refreshTimes() {
    const route = currentRoute();
    if (
      document.hidden ||
      dialog.open ||
      ![
        'work-today',
        'work-calls',
        'work-watch',
        'work-requests',
        'work-history',
        'accounts',
        'admin-team',
        'admin-stats',
      ].includes(route) ||
      !(ui.adminActor() || staff())
    )
      return;
    const now = workTime();
    if (
      now === lastMinute ||
      document.querySelector('.family-profile[open], #main input:focus, #main select:focus')
    )
      return;
    const changed =
      lastMinute.slice(0, 10) !== now.slice(0, 10) ||
      staffTasks().some((task) => {
        const clock = taskDeadline(task, state, now);
        const at = clock.timing?.at;
        const before = taskDeadline(task, state, lastMinute);
        return (
          clock.waits.length !== before.waits.length ||
          clock.late.size !== before.late.size ||
          (at && (dueBucket(at, lastMinute) !== dueBucket(at, now) || (at > lastMinute && at <= now)))
        );
      });
    lastMinute = now;
    if (changed) legacyHooks.render();
    else
      document.querySelectorAll('#main .wait-clock').forEach((el) => {
        const w = waitClock(state, el.dataset.wait, el.dataset.since, now);
        if (w) el.textContent = waitText(w, t);
      });
  }
  window.setInterval(refreshTimes, 15000);
  document.addEventListener('visibilitychange', refreshTimes);
  window.addEventListener('focus', refreshTimes);

  const calendar = createCalendar(
    ui,
    () => queue('work-calls').rows,
    () => view('work-calls').scope,
  );
  function renderQueue(route) {
    lastMinute = workTime();
    if (route === 'work-watch') {
      const options = view(route);
      if (options.filter === 'monitor' && !state.patients.some((p) => !p.archivedAt || ui.admin()))
        options.filter = 'all';
      const watchMonitor = options.filter === 'monitor';
      if (Boolean(history.state?.watchMonitor) !== watchMonitor)
        history.replaceState({ ...history.state, watchMonitor }, '');
    }
    const { filter, query, size } = view(route);
    const { rows: tasks, bar, clocks } = queue(route);
    const statuses = clocks ? tasks.map((r) => clocks.get(r.id)) : [];
    const nLate = statuses.filter((s) => s.overdue).length;
    const priority = tasks.filter(
      (task) => task.priority === 0 && dueBucket(taskTiming(task, state)?.at) !== 'later',
    ).length;
    const heading =
      route === 'work-today'
        ? `<div class="v-between"><h1>${t('今日待办', 'Today’s tasks')}</h1>${
            priority
              ? `<span class="v-priority-count">${icon('bell', 20)}${t(`${priority} 条优先处理`, `${priority} priority`)}</span>`
              : ''
          }</div>`
        : intro(
            route,
            pages[route][0],
            route === 'work-calls'
              ? btn('plus', t('安排随访', 'Schedule call'), action('schedule'), 'solid')
              : route === 'work-watch' && activeDevices(state).length
                ? btn('edit', t('记录佩戴', 'Log wear'), action('simulate'), 'soft')
                : '',
          );
    const tabs = filters(route, tasks, filter, nLate);
    if (route === 'work-watch' && filter === 'monitor')
      return heading + tabs + ui.wearablePanel(ui.ctx());
    const { html, count } = results(route, tasks);
    const clear =
      route === 'work-today' || route === 'work-history'
        ? btn(
            'menu',
            route === 'work-history' ? t('全部已处理', 'All handled') : t('全部待办', 'All tasks'),
            action('clear-tasks'),
            filter === 'all' ? 'soft' : '',
          )
        : '';
    const placeholder =
      route === 'work-watch' && filter === 'devices'
        ? t('搜患者姓名、编号或手表编号', 'Search by name, ID or watch')
        : t('搜姓名、编号、任务或负责人', 'Search name, ID, task or staff');
    const timeFilter =
      route === 'work-calls' && filter !== 'checks'
        ? `<label class="queue-size">${t('时间', 'Due')}<select id="call-when">${[
            ['all', '全部时间', 'Any time'],
            ['late', '已逾期', 'Overdue'],
            ['today', '今天', 'Today'],
            ['later', '后续计划', 'Upcoming'],
            ['callback', '预约回拨', 'Booked callbacks'],
            ['retry', '内部重试', 'Internal retries'],
          ]
            .map(([k, cn, en]) => opt(k, t(cn, en), view(route).when))
            .join('')}</select></label>`
        : '';
    const overdue =
      route === 'work-today'
        ? btn(
            'time',
            t('已逾期', 'Overdue') + ' (' + nLate + ')',
            action('filter', 'late') + ` aria-pressed="${filter === 'late'}"`,
            filter === 'late' ? 'solid' : 'wait-button',
          )
        : '';
    return `${heading}${ui.staffCoordination(route)}${bar}${route === 'work-calls' ? calendar(tasks) : ''}${tabs}
      <section class="v-box v-stack">
        <div class="v-between v-tools">
          ${clear}${overdue}${timeFilter}<span role="status" id="v-count">${count}</span>
          <label class="queue-size">${t('每页', 'Per page')}<select id="task-size">${[5, 10, 20].map((n) => opt(n, n, size)).join('')}</select></label>
          ${search('v-task-search', query, placeholder)}
        </div>
        ${lateFilters(ui, 'filter', filter, statuses)}
        <div class="v-stack" id="v-results">${html}</div>
      </section>${route === 'work-today' ? ui.collectionRequests(view(route).scope) + ui.behaviorQueue('', view(route).scope) : ''}`;
  }
  for (const route of Object.keys(pages)) register(route, () => renderQueue(route));

  ui.openQueue = (route, filter = 'all', scope = view(route).scope) => {
    if (!ui.signedInStaff() || !Object.hasOwn(pages, route)) return;
    Object.assign(view(route), { scope, filter, when: 'all', query: '', page: 1 });
    ui.show(route);
  };
  handlers['work-overdue'] = () => ui.openQueue('work-today', 'late');
  ui.openReviews = () => ui.openQueue('work-calls', 'checks', 'team');
  ui.selectMonitor = () => {
    Object.assign(view('work-watch'), { filter: 'monitor', page: 1, query: '' });
  };
  function updateTasks() {
    const el = document.getElementById('v-results');
    if (!el) return;
    const { html, count } = results(currentRoute());
    el.innerHTML = html;
    document.getElementById('v-count').textContent = count;
  }
  handlers.filter = (key) => {
    const current = view(currentRoute());
    if (currentRoute() === 'work-watch' && key !== current.filter) current.query = '';
    current.filter =
      current.filter === key && ['work-today', 'work-history'].includes(currentRoute()) ? 'all' : key;
    if (key === 'checks') current.when = 'all';
    current.page = 1;
    legacyHooks.render();
  };
  handlers['clear-tasks'] = () => {
    const current = view(currentRoute());
    current.query = '';
    if (current.filter !== 'devices') current.filter = 'all';
    current.when = 'all';
    current.page = 1;
    legacyHooks.render();
  };
  handlers['tasks-page'] = (val) => {
    view(currentRoute()).page = Number(val);
    updateTasks();
    document.getElementById('v-task-search')?.scrollIntoView({ block: 'nearest' });
  };
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'v-task-search') return;
    Object.assign(view(currentRoute()), { query: e.target.value, page: 1 });
    updateTasks();
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'call-when') {
      Object.assign(view('work-calls'), { when: e.target.value, page: 1 });
      updateTasks();
      return;
    }
    if (e.target.id !== 'task-size' || ![5, 10, 20].includes(+e.target.value)) return;
    Object.assign(view(currentRoute()), { size: +e.target.value, page: 1 });
    updateTasks();
  });
  handlers['care-task'] = (id) => {
    if (!ui.signedInStaff()) return;
    const task = staffTasks().find((r) => r.careKind && r.id === id);
    if (!task) return;
    if (dialog.open) dialog.close();
    const { careKind, ref, patientId, visitId } = task;
    if (careKind === 'collection')
      return handlers['collection-open'](ref, { dataset: { patient: patientId, visit: visitId } });
    if (careKind === 'band') return ui.openBandCheck(ref);
    if (careKind === 'phase') return handlers['phase-open'](ref);
    const opened = () => {
      if (
        state.staffWorkspace.patientId !== patientId ||
        currentRoute() !== 'work-patient' ||
        !ui.signedInStaff()
      )
        return;
      if (careKind === 'synthesis') return ui.revealInsights();
      if (careKind === 'feedback') return handlers['care-review'](ref);
      if (careKind === 'care') return handlers['care-decision'](ref);
      const item = behaviorItems(state, patientId).find((r) => r.key === ref);
      const section = document.getElementById('behavior-queue');
      if (section) {
        section.open = true;
        section.scrollIntoView({ block: 'start' });
      }
      if (item?.owner === ui.signedInStaff().ref)
        handlers['behavior-process'](ref, {
          dataset: { patient: patientId, version: String(item.revision) },
        });
    };
    const same = currentRoute() === 'work-patient';
    if (!same) window.addEventListener('hashchange', opened, { once: true });
    ui.openFile(patientId, careKind === 'synthesis' ? 'overview' : 'care');
    if (same) opened();
  };
  handlers.task = (id) => {
    if (!staff()) return;
    const task = staffTasks().find((x) => x.id === id);
    if (!task) return;
    const m = taskModel(task);
    legacyHooks.openDialog(
      h(ui.patientOption(task.patientId)),
      `<div class="v-area v-stack">
      <section class="v-task-lead">${pic(m.art)}<div><h2>${h(m.title)}</h2>${timingLine(task)}<p>${h(m.why)}</p></div></section>
      <div class="v-row">${taskAction(task, m)}${btn('folder', t('看档案', 'Open file'), action('patient', task.patientId))}${btn('time', t('时间轴', 'Timeline'), action('timeline-open', task.patientId), 'soft')}</div>
      ${m.do === 'follow' ? btn('calendar', t('安排或修改随访', 'Schedule or reschedule'), action('schedule', task.patientId), 'soft') : ''}
      ${ui.taskTools(task)}${assignmentPanel(task)}</div>`,
    );
    dialog.querySelector('.dialog-header button').setAttribute('aria-label', t('关闭', 'Close'));
  };
  return { taskRows, trackHandled, ownerOf, resetQueues: () => views.clear() };
}
