import { state } from '../../data/store.js';
import { staffTasks } from '../../legacy/staff.js';
import { workloadCsv, memberHeaders, indicators } from './quality.js';
import { metrics } from './statistics.js';
import { qualityDashboard } from './quality67-view.js';
import { currentPanel, currentRoute } from '../../core/navigation.js';
import { activityList, assignmentList } from './stats-activity.js';
import { workTime } from '../staff/schedule.js';
import { memberWork } from './member-work.js';
import { showMemberWork } from './member-work-view.js';

export function registerStats(ui) {
  const { t, h, tag, btn, action, handlers, register, intro, more, adminActor, signedInStaff } = ui;
  let period = '7';
  const allowed = () =>
    (adminActor() && currentRoute() === 'admin-stats' && currentPanel() !== 'current') ||
    (signedInStaff() && currentRoute() === 'work-history' && currentPanel() === 'stats');
  const periods = [
    ['all', '全部', 'All'],
    ['1', '今天', 'Today'],
    ['7', '近 7 天', '7 days'],
    ['30', '近 30 天', '30 days'],
  ];
  const percent = (value) => (value == null ? '—' : value + '%');
  const roster = () => [...ui.staffMembers(), ...ui.volunteers()];
  const dateLabel = (x) =>
    `${x.start ? (x.start === x.day ? '' : x.start + ' – ') : t('截至 ', 'Through ')}${x.day} · UTC+8`;
  function report(showActivity = false) {
    const tasks = staffTasks();
    const events = [];
    const x = metrics(
      state,
      tasks,
      period,
      workTime(),
      showActivity ? (event) => events.push(event) : undefined,
    );
    const members = roster();
    // A quiet reporting period must not hide a member's current patient list.
    if (adminActor()) {
      for (const { ref, name } of members) {
        if (!x.workload.some((row) => row.id === ref))
          x.workload.push({ id: ref, name, open: 0, done: 0, calls: 0, delegated: 0, overdue: 0 });
      }
    }
    const label = (row) => {
      if (row.id === 'unassigned') return t('待分配', 'Unassigned');
      const name = members.find((m) => m.ref === row.id)?.name || row.name;
      if (!name) return t('未记录', 'Unknown');
      return (
        name +
        (x.workload.filter((w) => w.name === name).length > 1 && row.id && !row.id.startsWith('legacy:')
          ? ' · ' + row.id.slice(-6)
          : '')
      );
    };
    return { x, label, tasks, events, members };
  }
  handlers['stats-member'] = (ref) => {
    if (!adminActor() || currentRoute() !== 'admin-stats' || currentPanel() !== 'workload') return;
    const member = roster().find((m) => m.ref === ref);
    if (!member) return;
    const work = memberWork(state, staffTasks(), member, period);
    showMemberWork(ui, member, work, dateLabel(work));
  };
  handlers['stats-export'] = () => {
    if (!allowed()) return;
    const { x, label } = report();
    const url = URL.createObjectURL(
      new Blob([workloadCsv(x, t, label)], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `care-work-${x.start || 'all'}-${x.day}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  function contents(panel = 'staff') {
    const staff = panel === 'staff';
    const workload = panel === 'workload';
    const { x, label, tasks, events, members } = report(!staff && !workload);
    const title = workload ? t('团队工作量', 'Team workload') : t('任务完成与响应', 'Tasks & response');
    const download = staff
      ? t('导出报表 CSV', 'Export CSV')
      : t('导出完整报表 CSV', 'Export full report CSV');
    const ratio = (title, n, d, rate) =>
      `<article class="metric"><span>${title}</span><div><strong>${percent(rate)}</strong><small>${d ? n + ' / ' + d : t('暂无记录', 'No records')}</small></div>${d ? `<progress value="${n}" max="${d}" aria-label="${title}"></progress>` : ''}</article>`;
    const average =
      x.meanMinutes == null
        ? '—'
        : x.meanMinutes < 60
          ? x.meanMinutes + t(' 分钟', ' min')
          : (x.meanMinutes / 60).toFixed(1) + t(' 小时', ' h');
    const date = dateLabel(x);
    const controls = `${staff ? '' : `<h2>${title}</h2>`}
    <div class="v-between stats-controls"><div class="v-row">${periods.map(([k, cn, en]) => btn('', t(cn, en), action('stats-period', k) + ` aria-pressed="${x.period === k}"`, x.period === k ? 'solid' : '')).join('')}</div>
    <small class="v-muted">${date}</small>${btn('save', download, action('stats-export'), 'soft')}</div>`;
    const overview =
      x.calls || x.done || x.covered
        ? t(
            `已办结 ${x.done} 项任务，拨打 ${x.calls} 次电话，随访覆盖 ${x.covered} 位患者`,
            `${x.done} tasks closed · ${x.calls} calls · ${x.covered} patients reached`,
          )
        : t('所选日期内暂无办结或通话记录', 'No closed tasks or calls during this period');
    const quality = workload
      ? ''
      : `
    <div class="v-between"><h3>${overview}</h3>
    ${!staff && x.overdue ? btn('time', t(`查看 ${x.overdue} 项逾期任务`, `View ${x.overdue} overdue tasks`), action('team-filter', 'late'), 'plain') : ''}</div>
    <div class="coord-metrics">
    ${ratio(t('任务完成率', 'Task completion'), x.done, x.total, x.rate)}
    ${ratio(t('随访完成率', 'Follow-up completion'), x.closedCalls, x.callTotal, x.callRate)}
    ${ratio(t('随访覆盖率', 'Patients reached'), x.covered, x.eligible, x.coverage)}
    <article class="metric"><span>${t('求助平均办结用时', 'Mean resolution time')}</span><div><strong>${average}</strong><small>${x.timed ? x.timed + t(' 条可计时', ' timed') : t('暂无计时记录', 'No timed records')}</small></div></article></div>
    ${
      staff
        ? `<div class="v-row">${tag(t('当前待办 ', 'Open now ') + x.open)}${tag(t('其中逾期 ', 'Overdue ') + x.overdue, 'warm')}${tag(t('待接手 ', 'Handover ') + x.handoffs)}
      ${x.overdue ? btn('time', t('查看逾期任务', 'View overdue tasks'), action('work-overdue'), 'plain') : ''}</div>`
        : ''
    }
    <h3>${staff ? t('工作质量', 'Work quality') : t('接通、回复与审核', 'Calls, replies and reviews')}</h3>
    <div class="coord-metrics" id="quality-metrics">${indicators(x, t)
      .map((row) => ratio(...row))
      .join('')}</div>
    ${staff ? '' : activityList(ui, events)}
    `;
    const headers = memberHeaders(t);
    const columns = [
      ['open', headers[1]],
      ['overdue', headers[2]],
      ['delegated', headers[5]],
      ['done', headers[3]],
      ['calls', headers[4]],
    ];
    const memberLink = (row, primary = false) => {
      const name = h(label(row));
      if (!workload || !members.some((m) => m.ref === row.id)) return name;
      return `<button type="button" class="stats-member-link" ${action('stats-member', row.id)} aria-haspopup="dialog" aria-controls="dialog">${name}${primary ? ui.icon('arrow', 16) : ''}</button>`;
    };
    const memberRow = (row) => {
      const member = workload && members.find((m) => m.ref === row.id);
      const role = member
        ? `<small>${member.assigned ? t('志愿者', 'Volunteer') : t('工作人员', 'Staff')}</small>`
        : '';
      const cells = columns.map(([key, heading]) => {
        const late = key === 'overdue' && row[key] > 0;
        const applies =
          !member || key === 'calls' || (member.assigned ? key === 'delegated' : key !== 'delegated');
        return `<td${late ? ' class="is-overdue"' : ''}><span aria-hidden="true">${heading}</span>${applies ? row[key] : '—'}</td>`;
      });
      return `<tr><th scope="row">${memberLink(row, true)}${role}</th>${cells.join('')}</tr>`;
    };
    const openTasks = () =>
      [
        ['all', t('当前待办', 'Open tasks'), x.open],
        ['none', t('待分配', 'Unassigned'), x.unassigned],
        ['late', t('已逾期', 'Overdue'), x.overdue],
        ['handover', t('待接手', 'Handovers'), x.handoffs],
      ]
        .map(([key, name, count]) => {
          const value = `<span>${name}</span><strong>${count}</strong>`;
          const css = `metric${count ? ' metric-' + key : ''}`;
          return `<button type="button" class="${css}" ${action('team-filter', key)}>${value}${ui.icon('arrow', 18)}</button>`;
        })
        .join('');
    const table =
      staff || workload
        ? `
    ${staff ? `<h3>${t('团队工作量', 'Team workload')}</h3>` : `<div class="coord-metrics stats-open">${openTasks()}</div>`}
    <div class="coord-table stats-members"><table><thead><tr><th scope="col" rowspan="2">${headers[0]}</th><th colspan="3" scope="colgroup">${t('当前分工', 'Current assignments')}</th><th colspan="2" scope="colgroup">${t('所选日期内', 'Selected period')}</th></tr><tr>
    ${columns.map(([, heading]) => `<th scope="col">${heading}</th>`).join('')}</tr></thead>
    <tbody>${x.workload.map(memberRow).join('')}</tbody></table></div>
    ${!x.workload.length ? `<p>${t('暂无工作记录', 'No activity')}</p>` : ''}
    `
        : '';
    const delegated = t(
      '受派电话指当前指定给志愿者的未完成电话，待办仍由工作人员负责。',
      'Delegated calls are open calls assigned to a volunteer. The staff member retains ownership.',
    );
    if (workload)
      return (
        controls +
        table +
        assignmentList(ui, state, tasks, memberLink) +
        `<p class="v-muted">${delegated}</p>`
      );
    return (
      controls +
      quality +
      table +
      more(
        t('这些数字怎么算？', 'How are these calculated?'),
        `<p>${t('待办、逾期和交接显示当前数量。逾期包括已过时间的电话，以及等待回复、审核或接手超时的任务。同一任务只计一次。缺少具体提交时间的旧记录不计算等待时长。日期筛选只影响办结、通话、接通和求助用时。', 'Open, overdue and handovers are current. Overdue includes late calls and overdue replies, reviews or handovers. Each task counts once. Waits require submission timestamps. Dates filter closures, calls, successful contacts and resolution times.')}</p>
    <p>${t('完成率 = 期间办结数 ÷（期间办结数 + 当前已到期或未定时的待办）。随访完成率只看常规电话和回拨，不含手表核实和独立审核。', 'Completion = closures in range divided by those closures plus open tasks already due or undated. Follow-up excludes watch calls and separate review tasks.')}</p>
    <p>${t('覆盖率按期间内成功随访的不同患者数除以当前可随访人数。含档案上已有的随访日期。通话次数包含未接通，志愿者接通记录须审核通过才计入完成。', 'Coverage counts distinct patients reached in range, including dated historical follow-ups, over eligible patients. Calls include missed attempts. Volunteer calls need approval to count as completed.')}</p>
    <p>${t('约好回拨或待补资料也算接通。回复和审核按首次处理日期统计，超过时限才处理的仍计入总数。', 'Agreed callbacks and requests for more records count as answered. First replies and reviews count on their decision date, including late ones.')}</p>
    ${staff ? `<p>${delegated}</p>` : ''}
    <p>${t('求助用时从提交算到办结，只统计起止时间均明确的请求。没有可用分母或时间时显示横线。', 'Resolution time uses submission and completion timestamps only. A dash means no denominator or no valid pair of times.')}</p>`,
        false,
        'info',
      )
    );
  }
  ui.statsBlock = () =>
    allowed()
      ? `<section class="v-box v-stack work-stats"><h2>${t('工作统计', 'Work statistics')}</h2><div class="v-stack" id="work-stats">${contents()}</div></section>`
      : '';
  handlers['stats-period'] = (value) => {
    if (!allowed() || !periods.some((x) => x[0] === value)) return;
    period = value;
    const el = document.getElementById('work-stats');
    if (el) {
      el.innerHTML = contents(adminActor() ? currentPanel() : 'staff');
      el.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }
  };
  function adminStats() {
    const panel = currentPanel();
    return panel === 'current'
      ? qualityDashboard(ui)
      : `<section class="v-box v-stack" id="work-stats">${contents(panel)}</section>`;
  }
  handlers['stats-gap'] = (key) => {
    if (!adminActor() || currentRoute() !== 'admin-stats' || currentPanel() !== 'current') return;
    const row = Array.from(document.querySelectorAll('#quality67 details[data-quality-metric]')).find(
      (el) => el.dataset.qualityMetric === key,
    );
    if (!row) return;
    row.open = true;
    row.querySelector('summary').focus({ preventScroll: true });
    row.scrollIntoView({ block: 'start' });
  };
  register('admin-stats', () =>
    adminActor()
      ? intro('admin-stats', 'chart') +
        ui.adminTabs('stats') +
        `<div class="v-stack" id="stats-board">${adminStats()}</div>`
      : '',
  );
}
