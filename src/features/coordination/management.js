import { state } from '../../data/store.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentPanel, currentRoute } from '../../core/navigation.js';
import { staffTasks } from '../../legacy/staff.js';
import { scheduledTime, workTime, followStatus } from '../staff/schedule.js';
import { taskDeadline, waitLines, isLateFilter, matchesLate, lateFilters } from './overdue.js';
import { taskOwner } from '../staff/ownership.js';
import { taskKind, taskName } from './dispatch.js';
import { awaitingReply } from './requests.js';
import { waitingContact } from './work.js';
import { onLeave } from './admin-ops.js';
import { registerBatch } from './admin-ops-batch.js';
import { registerAdminOps } from './admin-ops-view.js';
import { sectionFilter, sectionList } from './patient-content.js';
import { patientEntry, patientListHeading } from './patient-summary.js';

export function registerManagement(ui) {
  const {
    t,
    h,
    btn,
    action,
    field,
    input,
    opt,
    handlers,
    adminActor,
    register,
    staffMembers,
    volunteers,
    patientOption,
    modal,
    forms,
    error,
    tag,
    intro,
  } = ui;
  const filters = [
    ['none', '未分配', 'Unassigned'],
    ['late', '已逾期', 'Overdue'],
    ['handover', '待接手', 'Handovers'],
    ['reply', '待回复', 'Awaiting reply'],
  ];
  const choices = [
    ['all', '全部任务', 'All tasks'],
    ...filters,
    ['review', '志愿者审核', 'Volunteer reviews'],
    ['calls', '电话随访', 'Calls'],
  ];
  const modes = [
    ['all', '全部在管', 'All active'],
    ['pending', '待随访', 'Pending'],
    ['overdue', '已逾期', 'Overdue'],
    ['review', '待审核', 'Under review'],
    ['done', '本轮完成', 'Completed'],
    ['paused', '已暂停', 'Paused'],
    ['archived', '已归档', 'Archived'],
  ];
  const blank = () => ({
    filter: 'all',
    query: '',
    member: '',
    page: 1,
    size: 10,
    group: '',
    status: 'all',
    selected: new Set(),
  });
  let team = blank(),
    people = blank();
  const current = () => (currentRoute() === 'admin-team' ? team : people);
  const { pick, bar } = registerBatch(ui, current);
  const { leaveList, leaveButton } = registerAdminOps(ui, current);
  function queueRows() {
    const now = workTime();
    const members = staffMembers();
    return staffTasks().map((row) => ({
      id: row.id,
      row,
      a: state.taskAssignments[row.id],
      owner: taskOwner(state.taskAssignments, row.id, members),
      clock: taskDeadline(row, state, now),
    }));
  }
  function taskMatches({ row, a, owner, clock }, filter) {
    if (isLateFilter(filter)) return matchesLate(clock, filter);
    switch (filter) {
      case 'none':
        return !owner.ref;
      case 'handover':
        return (
          !!a?.handoff ||
          state.serviceRequests.some(
            (q) => q.id === row.id && q.origin === 'volunteer' && !q.acceptedAt && awaitingReply(q),
          )
        );
      case 'reply':
        return (
          row.careKind === 'feedback' ||
          state.serviceRequests.some((q) => q.id === row.id && awaitingReply(q))
        );
      case 'review':
        return !!row.callId;
      case 'calls':
        return row.id.startsWith('FOLLOW-');
      default:
        return true;
    }
  }
  // The adjacent text also identifies the task for touch and screen-reader users.
  const taskPicture = ({ art, title }) =>
    `<span class="task-kind" title="${h(title)}" aria-hidden="true">${ui.pic(art)}</span>`;
  function priorityList(rows) {
    const pending = rows
      .filter((item) => item.row.priority === 0 || filters.some(([key]) => taskMatches(item, key)))
      .sort(
        (a, b) =>
          Number(b.row.priority === 0) - Number(a.row.priority === 0) ||
          Number(b.clock.overdue) - Number(a.clock.overdue) ||
          a.row.priority - b.row.priority ||
          Number(!!a.owner.ref) - Number(!!b.owner.ref),
      )
      .slice(0, 3);
    if (!pending.length)
      return `<section class="v-box v-stack admin-priorities"><h2>${t('优先协调', 'Priority tasks')}</h2><p class="v-hint">${ui.icon('check')}${t('暂无需要优先协调的任务。', 'No priority tasks need coordination.')}</p></section>`;
    return `<section class="v-box v-stack admin-priorities"><h2>${t('优先协调', 'Priority tasks')}</h2>
      ${pending
        .map((item) => {
          const { row, owner, clock } = item;
          const reason = ['late', 'handover', 'reply', 'none'].find((key) => taskMatches(item, key));
          const status =
            reason === 'late' && clock.late.has('reply')
              ? t('回复超时', 'Reply overdue')
              : reason === 'late' && clock.late.has('handover')
                ? t('接手超时', 'Handover overdue')
                : reason
                  ? t(...filters.find(([key]) => key === reason).slice(1))
                  : t('优先核实', 'Priority check');
          const kind = taskKind(row, ui);
          const detail = [
            kind.title,
            scheduledTime(clock.timing?.at || row.deadline),
            owner.ref ? owner.name : reason !== 'none' && t('待分配', 'Unassigned'),
            item.a?.handoff && t('待接手人 ', 'Handing over to ') + item.a.handoff.to,
          ]
            .filter(Boolean)
            .join(' · ');
          return `<article class="v-between v-line" data-priority-task="${h(row.id)}">
          <div class="admin-task-info">${taskPicture(kind)}
          <div class="v-row"><strong>${h(patientOption(row.patientId))}</strong>${tag(status, clock.overdue ? 'warm' : '')}</div>
          <div class="admin-task-detail"><p>${h(detail)}</p></div></div>
          ${btn('staff', owner.ref ? t('改派', 'Reassign') : t('分配', 'Assign'), action('team-open', row.id), 'soft')}
        </article>`;
        })
        .join('')}</section>`;
  }
  function memberOverview(rows) {
    const members = [...staffMembers(), ...volunteers()]
      .map((person) => {
        const tasks = rows.filter((item) => involves(item.a, person.ref));
        return { person, total: tasks.length, late: tasks.filter((item) => item.clock.overdue).length };
      })
      .sort((a, b) => b.late - a.late || b.total - a.total);
    const heading = t('成员待办', 'Team workload');
    const group = members
      .slice(0, 4)
      .map(({ person, total, late }) => {
        const role = person.assigned ? t('志愿者', 'Volunteer') : t('工作人员', 'Staff');
        const detail = onLeave(state, person.ref) ? t('请假中', 'On leave') : role;
        return `<button type="button" class="member-load v-line" ${action('team-profile', person.ref)}>
        <span><strong>${h(person.name)}</strong><small>${detail}</small></span>
        <span><b>${t(total + ' 项', total + ' open')}</b>${late ? '<small class="member-late">' + t(late + ' 项逾期', late + ' overdue') + '</small>' : ''}</span>
        ${ui.icon('arrow', 17)}
      </button>`;
      })
      .join('');
    const all =
      members.length > 4
        ? btn('team', t('全部成员', 'All members'), action('team-filter', 'members'), 'plain')
        : '';
    return `<section class="v-box member-overview"><div class="v-between"><h2>${heading}</h2>${all}</div>
      ${group || '<p class="v-muted">' + t('还没有启用的团队成员。', 'No active team members.') + '</p>'}</section>`;
  }
  ui.overview = () => {
    if (!adminActor()) return '';
    const rows = queueRows();
    const patientCount = new Set(rows.map(({ row }) => row.patientId)).size;
    const summary = t(
      `${rows.length} 项待办 · ${patientCount} 位患者`,
      `${rows.length} open · ${patientCount} patients`,
    );
    const unassignedLate = rows.filter(
      (item) => taskMatches(item, 'none') && taskMatches(item, 'late'),
    ).length;
    const note = unassignedLate
      ? t(
          `其中 ${unassignedLate} 项已逾期且尚未分配，计入两栏。`,
          `${unassignedLate} counted as both unassigned and overdue.`,
        )
      : t('同一项待办可能计入多个状态。', 'A task can count toward multiple statuses.');
    return `<section class="coord-overview v-stack"><div class="v-between"><h2>${summary}</h2>${btn('arrow', t('全部任务', 'All tasks'), action('team-filter', 'all'), 'plain')}</div>
     <div class="coord-metrics">${filters
       .map(([k, cn, en]) => {
         const count = rows.filter((item) => taskMatches(item, k)).length;
         return `<button type="button" class="metric${count ? ' metric-' + k : ''}" ${action('team-filter', k)}><span>${t(cn, en)}</span><strong>${count}</strong>${ui.icon('arrow', 18)}</button>`;
       })
       .join('')}</div><small class="v-muted">${note}</small></section>
       <div class="coord-columns">${priorityList(rows)}${memberOverview(rows)}</div>`;
  };
  handlers['team-filter'] = (key) => {
    if (!adminActor() || (key !== 'members' && !isLateFilter(key) && !choices.some((x) => x[0] === key)))
      return;
    if (key === 'members') return ui.show('admin-team');
    const local = currentRoute() === 'admin-team' && currentPanel() === 'assign';
    team = { ...(local ? team : blank()), filter: key, page: 1, selected: new Set() };
    if (local) {
      refresh();
      document
        .querySelector(`#admin-results [data-ui="team-filter"][data-val="${key}"]`)
        ?.focus({ preventScroll: true });
    } else ui.show('admin-team/assign');
  };
  handlers['team-profile'] = (ref) => {
    if (!adminActor()) return;
    team = { ...blank(), member: ref };
    ui.show('admin-team/assign');
  };
  function paged(rows, callback, patientSection) {
    const v = current();
    const last = Math.max(1, Math.ceil(rows.length / v.size));
    v.page = Math.min(last, Math.max(1, v.page));
    const n = (v.page - 1) * v.size;
    const page = rows.slice(n, n + v.size);
    const pagination = last > 1 ? `<span class="page-count">${v.page} / ${last}</span>` : '';
    const head = patientSection
      ? patientListHeading(patientSection, v.page, last, ui)
      : `<div class="v-between" role="status"><b>${t('共 ' + rows.length + ' 条', rows.length + ' results')}</b>${pagination}</div>`;
    return `${head}
    ${bar(page)}
    ${page.map(callback).join('') || `<p>${t('没有符合条件的记录。', 'No matches.')}</p>`}
    ${last > 1 ? `<div class="v-between">${btn('', t('上一页', 'Previous'), action('team-page', 'prev') + (v.page === 1 ? ' disabled' : ''))}${btn('', t('下一页', 'Next'), action('team-page', 'next') + (v.page === last ? ' disabled' : ''))}</div>` : ''}`;
  }
  function status(p) {
    if (p.archivedAt) return 'archived';
    return waitingContact(p) ? 'review' : followStatus(p);
  }
  const responsible = (p) => staffMembers().find((m) => m.ref === p.coordinator?.ref);
  function filteredPatients() {
    const q = people.query.trim().toLowerCase();
    return state.patients.filter(
      (p) =>
        (!q || ui.patientMatches(p.id, q)) &&
        (!people.member || (responsible(p)?.ref || 'none') === people.member) &&
        (people.status === 'all' ? !p.archivedAt : status(p) === people.status) &&
        (!people.group || (p.group || '') === people.group),
    );
  }
  function patientList() {
    return sectionList(state, filteredPatients(), ui.pendingFileSection()[0], ui);
  }
  let listCounts;
  ui.patientCounts = () => (currentRoute() === 'admin-patients' ? listCounts : patientList().counts);
  // The read-only file follows the same list, including matches beyond the current page.
  ui.adminFiles = () => {
    const [section] = ui.pendingFileSection();
    return filteredPatients()
      .filter(sectionFilter(state, section, ui))
      .map((p) => p.id);
  };
  ui.patientFilters = () => {
    const { query, member, group, status, size } = people;
    return { query, member, group, status, size };
  };
  ui.restorePatientFilters = ({ query, member, group, status, size }) => {
    if (![query, member, group].every((value) => typeof value === 'string')) return;
    if (!modes.some(([key]) => key === status) || ![5, 10, 20].includes(size)) return;
    Object.assign(people, { query, member, group, status, size });
  };
  ui.locateAdminFile = (index) => {
    people.page = Math.floor(index / people.size) + 1;
  };
  ui.openPatientReports = () => {
    if (!ui.admin()) return;
    people = blank();
    ui.chooseFileSection('report');
  };
  function patientRows() {
    const list = patientList();
    const { rows } = list;
    listCounts = list.counts;
    if (people.selected.size) {
      const visible = new Set(rows.map((p) => p.id));
      for (const id of people.selected) if (!visible.has(id)) people.selected.delete(id);
    }
    return paged(
      rows,
      (p) => {
        const s = status(p);
        const statusTag = tag(
          t(...modes.find((m) => m[0] === s).slice(1)),
          s === 'overdue' ? 'warm' : p.archivedAt ? 'quiet' : '',
        );
        const covering = !p.archivedAt && onLeave(state, p.coordinator?.ref);
        const details = p.archivedAt
          ? `<p>${h(scheduledTime(p.archivedAt))} · ${h(p.archivedBy)}</p><p>${h(p.archiveReason)}</p>`
          : `<p>${h(p.group || t('未分组', 'Ungrouped'))} · ${t('档案负责人', 'Coordinator')} · ${h(responsible(p)?.name || t('待分配', 'Unassigned'))}</p>`;
        const edit = p.archivedAt
          ? ''
          : btn('edit', t('分组与负责人', 'Group & owner'), action('group-edit', p.id), 'soft');
        const archive = btn(
          '',
          p.archivedAt ? t('恢复档案', 'Restore file') : t('归档', 'Archive'),
          action('patient-archive', p.id),
          p.archivedAt ? 'soft' : 'plain',
        );
        return patientEntry(state, p, list, ui, {
          pick: p.archivedAt ? '' : pick(p.id, patientOption(p.id)),
          badges: statusTag + (covering ? tag(t('替班人 ', 'Cover · ') + covering.to) : ''),
          details,
          actions: edit + archive,
        });
      },
      list,
    );
  }
  function involves(a, ref) {
    return a?.staffRef === ref || a?.volunteer?.ref === ref || a?.handoff?.toRef === ref;
  }
  function taskRows() {
    const q = team.query.trim().toLowerCase();
    const rows = queueRows().filter(({ row: r, a }) => {
      return (
        (!team.member || involves(a, team.member)) &&
        (!q ||
          ui.patientMatches(r.patientId, q) ||
          [taskName(r, ui), a?.operator, a?.volunteer?.name].join(' ').toLowerCase().includes(q))
      );
    });
    const filtered = rows.filter((item) => taskMatches(item, team.filter));
    const active = isLateFilter(team.filter) ? 'late' : team.filter;
    const counts = choices.map(([k, cn, en]) => [
      k,
      t(cn, en) + ' (' + rows.filter((item) => taskMatches(item, k)).length + ')',
    ]);
    const label = t('任务筛选', 'Filter tasks');
    return (
      `<select class="coord-inputs" id="team-status" aria-label="${label}">${counts
        .map(([k, title]) => opt(k, title, active))
        .join('')}</select>
       <div class="v-row team-filters" role="group" aria-label="${label}">${counts
         .map(([k, title]) =>
           btn(
             '',
             title,
             action('team-filter', k) + ` aria-pressed="${active === k}"`,
             active === k ? 'solid' : 'soft',
           ),
         )
         .join('')}</div>` +
      lateFilters(
        ui,
        'team-filter',
        team.filter,
        rows.map((r) => r.clock),
      ) +
      paged(filtered, ({ row, a, owner: o, clock }) => {
        const when = clock.timing?.at;
        const kind = taskKind(row, ui);
        const name = patientOption(row.patientId);
        const detail = [
          kind.title,
          o.ref
            ? o.name
            : o.unresolved
              ? o.name + t(' · 待确认', ' · Check owner')
              : t('待分配', 'Unassigned'),
          scheduledTime(when),
          a?.callCover && row.category === 'contact' && t('电话替班', 'Call cover'),
          a?.volunteer && t('志愿者 ', 'Volunteer ') + a.volunteer.name,
        ]
          .filter(Boolean)
          .join(' · ');
        return `<article class="v-between v-line" data-admin-task="${h(row.id)}">
       <div class="admin-task-info">${pick(row.id, name + ' · ' + kind.title)}${taskPicture(kind)}
       <div class="v-row"><strong>${h(name)}</strong>${row.deadline ? tag(h(row.deadline), clock.late.has('care') ? 'warm' : 'quiet') : ''}${clock.late.has('call') ? tag(t('电话逾期', 'Call overdue'), 'warm') : ''}${a?.cover ? tag(t('替班 · ', 'Covering · ') + a.cover.name) : ''}</div>
       <div class="admin-task-detail"><p>${h(detail)}</p>${waitLines(clock, t)}
       ${a?.handoff ? `<p>${t('待接手', 'Handover to')} · ${h(a.handoff.to)} · ${h(a.handoff.reason)}</p>` : ''}</div></div>
       <div class="v-row">${ui.volunteerAction(row)}${btn('staff', o.ref ? t('改派', 'Reassign') : t('分配', 'Assign'), action('team-open', row.id), 'soft')}</div></article>`;
      })
    );
  }
  const refresh = () => {
    const dest = document.getElementById('admin-results');
    if (!dest || !adminActor()) return;
    dest.innerHTML = current() === team ? taskRows() : patientRows();
    if (current() === people) ui.updatePatientCounts(document.querySelector('.file-tabs'));
  };
  ui.refreshPatientList = () => {
    if (currentRoute() !== 'admin-patients') return;
    refresh();
  };
  document.addEventListener('input', (e) => {
    if (!adminActor() || e.target.form?.id !== 'admin-search' || e.target.name !== 'query') return;
    current().query = e.target.value;
    current().selected.clear();
    current().page = 1;
    refresh();
  });
  document.addEventListener('change', (e) => {
    if (adminActor() && currentRoute() === 'admin-team' && e.target.id === 'team-status') {
      handlers['team-filter'](e.target.value);
      document.getElementById('team-status')?.focus({ preventScroll: true });
      return;
    }
    if (
      !adminActor() ||
      e.target.form?.id !== 'admin-search' ||
      !['size', 'member', 'group', 'status'].includes(e.target.name)
    )
      return;
    current()[e.target.name] = e.target.name === 'size' ? Number(e.target.value) : e.target.value;
    if (e.target.name !== 'size') current().selected.clear();
    current().page = 1;
    refresh();
  });
  handlers['team-page'] = (key) => {
    if (!adminActor()) return;
    current().page += key === 'next' ? 1 : -1;
    refresh();
    document.getElementById('admin-search')?.scrollIntoView({ block: 'center' });
  };
  handlers['team-clear'] = () => {
    if (!adminActor()) return;
    if (current() === team) team = blank();
    else people = blank();
    legacyHooks.render();
  };
  const groups = () => [...new Set(state.patients.map((p) => p.group).filter(Boolean))];
  function search() {
    const v = current(),
      isTeam = v === team;
    const members = [...staffMembers(), ...(isTeam ? volunteers() : [])];
    const select = (name, title, options) =>
      field(
        title,
        `<select name="${name}">${options.map(([k, label]) => opt(k, label, v[name])).join('')}</select>`,
      );
    return `<form id="admin-search" data-ui-form="adminSearch" class="coord-search">
   ${field(t('查找', 'Search'), input('query', v.query, `type="search" placeholder="${isTeam ? t('姓名、编号或任务类型', 'Name, ID or task type') : t('姓名或编号', 'Name or ID')}"`))}
   ${select('member', isTeam ? t('团队成员', 'Team member') : t('负责人', 'Coordinator'), [['', t('全部人员', 'All')], ...(!isTeam ? [['none', t('待分配', 'Unassigned')]] : []), ...members.map((m) => [m.ref, m.name])])}
   ${
     isTeam
       ? ''
       : select('group', t('患者分组', 'Group'), [
           ['', t('全部', 'All')],
           ...groups().map((x) => [x, x]),
         ]) +
         select(
           'status',
           t('随访状态', 'Follow-up'),
           modes.map(([k, cn, en]) => [k, t(cn, en)]),
         )
   }
   ${select(
     'size',
     t('每页', 'Per page'),
     [5, 10, 20].map((n) => [n, n]),
   )}
   ${btn('', t('重置', 'Reset'), action('team-clear'), 'plain')}</form>`;
  }
  handlers['group-edit'] = (id) => {
    const p = state.patients.find((p) => p.id === id);
    if (!adminActor() || !p || p.archivedAt) return;
    modal(
      patientOption(id),
      `<form id="patient-group" data-id="${h(id)}" data-ui-form="patientGroup" class="v-stack">
   ${field(t('分组名称', 'Group name'), input('group', p.group || '', `list="patient-groups" maxlength="40" placeholder="${t('选择已有分组或输入新名称', 'Existing or new group')}"`))}<datalist id="patient-groups">${groups()
     .map((name) => opt(name, name))
     .join('')}</datalist>
   ${field(
     t('档案负责人', 'Care coordinator'),
     `<select name="coordinator">${opt('', t('暂不分配', 'Unassigned'))}${staffMembers()
       .filter((m) => m.ref === p.coordinator?.ref || !onLeave(state, m.ref))
       .map((m, _, members) => opt(m.ref, ui.duties.option(m, members), p.coordinator?.ref))
       .join('')}</select>`,
   )}
   <small>${t('保留现有任务分工。新求助默认交给档案负责人。', 'Existing assignments stay the same. New requests go to this coordinator.')}</small></form>`,
      'patient-group',
      t('保存', 'Save'),
    );
  };
  forms.patientGroup = (form, val) => {
    const actor = adminActor(),
      p = state.patients.find((p) => p.id === form.dataset.id);
    if (!actor || !p || p.archivedAt || currentRoute() !== 'admin-patients') return;
    const person = staffMembers().find((x) => x.ref === val('coordinator')),
      group = val('group').slice(0, 40);
    if (
      (!person && val('coordinator')) ||
      (person?.ref !== p.coordinator?.ref && onLeave(state, person?.ref))
    )
      return error(t('负责人不可用。', 'Coordinator unavailable.'));
    const log = (event, from, to) =>
      (p.adminLog ??= []).push({ event, at: workTime(), by: actor.name, from, to });
    if (group !== (p.group || '')) log('group', p.group, group);
    if (val('coordinator') !== (p.coordinator?.ref || ''))
      log('coordinator', p.coordinator?.name, person?.name);
    p.group = group;
    p.coordinator = person || null;
    if (people.group && !groups().includes(people.group)) people.group = '';
    ui.commitWork(t('已保存分组和负责人', 'Group and coordinator saved'));
  };
  function roster() {
    const rows = staffTasks();
    const members = [...staffMembers(), ...volunteers()];
    return `<section class="v-box v-stack team-roster">${
      members
        .map((person) => {
          const n = rows.filter((x) => involves(state.taskAssignments[x.id], person.ref)).length;
          return `<div class="v-between v-line"><div><b>${h(person.name)} · ${person.assigned ? t('志愿者', 'Volunteer') : t('工作人员', 'Staff')}</b> ${onLeave(state, person.ref) ? tag(t('请假中', 'On leave'), 'warm') : ''}
    ${ui.duties.summary(person.ref)}<p>${person.assigned ? t('获授权患者 ' + person.assigned.length + ' 人', 'Authorised patients ' + person.assigned.length) : t('负责档案 ' + state.patients.filter((p) => !p.archivedAt && p.coordinator?.ref === person.ref).length + ' 份', 'Patient files ' + state.patients.filter((p) => !p.archivedAt && p.coordinator?.ref === person.ref).length)}</p></div>
    <div class="v-row">${ui.duties.button(person.ref)}${btn('notes', t('任务 ', 'Tasks ') + n, action('team-profile', person.ref), 'soft')}${person.assigned ? btn('person', t('患者授权', 'Patient access'), action('volAssign', person.ref), 'soft') : ui.handoverLink(person.ref)}${leaveButton(person.ref)}</div></div>`;
        })
        .join('') || `<p>${t('还没有启用的团队成员。', 'No active team members.')}</p>`
    }</section>`;
  }
  register('admin-patients', () =>
    adminActor()
      ? intro('admin-patients', 'folder') +
        ui.fileListTabs() +
        `<section class="v-box v-stack">${search()}<div class="v-stack" id="admin-results">${patientRows()}</div></section>`
      : '',
  );
  register('admin-team', () => {
    if (!adminActor()) return '';
    const members = currentPanel() === 'members';
    const teamTitle = t('成员与分工', 'Team members');
    const taskTitle = t('任务分配', 'Task assignment');
    const toggle = btn(
      members ? 'notes' : 'team',
      members ? t('任务分配', 'Assign tasks') : teamTitle,
      action('team-filter', members ? 'all' : 'members'),
      'soft team-switch',
    );
    return (
      intro('admin-team', 'team', toggle, members ? teamTitle : taskTitle) +
      (members
        ? roster() + leaveList()
        : `<section class="v-box v-stack">${search()}<div class="v-stack" id="admin-results">${taskRows()}</div></section>`)
    );
  });
}
