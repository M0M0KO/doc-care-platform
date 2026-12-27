import { state } from '../../data/store.js';
import { staffTasks } from '../../legacy/staff.js';
import { workloadCsv, memberHeaders, indicators } from './quality.js';
import { metrics } from './statistics.js';
import { qualityDashboard } from './quality67-view.js';
import { currentPanel, currentRoute } from '../../core/navigation.js';

export function registerStats(ui) {
  const { t, h, tag, btn, action, handlers, register, intro, more, adminActor, signedInStaff } = ui;
  let period = '7',
    expanded = false;
  const allowed = () =>
    (adminActor() && currentRoute() === 'admin-stats' && currentPanel() !== 'current') ||
    (signedInStaff() && currentRoute() === 'work-history');
  const periods = [
    ['all', '全部', 'All'],
    ['1', '今天', 'Today'],
    ['7', '近 7 天', '7 days'],
    ['30', '近 30 天', '30 days'],
  ];
  const percent = (value) => (value == null ? '—' : value + '%');
  function report() {
    const x = metrics(state, staffTasks(), period);
    const members = [...ui.staffMembers(), ...ui.volunteers()];
    const label = (row) => {
      if (row.id === 'unassigned') return t('待分配', 'Unassigned');
      const name = members.find((m) => m.ref === row.id)?.name || row.name;
      if (!name) return t('未记录', 'Unknown');
      return (
        name +
        (x.workload.filter((w) => w.name === name).length > 1 && !row.id.startsWith('legacy:')
          ? ' · ' + row.id.slice(-6)
          : '')
      );
    };
    return { x, label };
  }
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
    const { x, label } = report();
    const staff = panel === 'staff';
    const workload = panel === 'workload';
    const title = workload ? t('团队工作量', 'Team workload') : t('期间质量', 'Period quality');
    const download = staff
      ? t('导出报表 CSV', 'Export CSV')
      : t('导出完整报表 CSV', 'Export full report CSV');
    const ratio = (title, n, d, rate) =>
      `<article class="metric"><span>${title}</span><div><strong>${percent(rate)}</strong><small>${n} / ${d}</small></div>${d ? `<progress value="${n}" max="${d}" aria-label="${title}"></progress>` : ''}</article>`;
    const average =
      x.meanMinutes == null
        ? '—'
        : x.meanMinutes < 60
          ? x.meanMinutes + ' min'
          : (x.meanMinutes / 60).toFixed(1) + ' h';
    const controls = `${staff ? '' : `<h2>${title}</h2>`}<div class="v-between"><div class="v-row">${periods.map(([k, cn, en]) => btn('', t(cn, en), action('stats-period', k) + ` aria-pressed="${period === k}"`, period === k ? 'solid' : '')).join('')}</div>
    <span class="v-muted">${x.start ? x.start + ' – ' : t('截至 ', 'Through ')}${x.day} · UTC+8</span>${btn('save', download, action('stats-export'), 'soft')}</div>`;
    const quality = workload
      ? ''
      : `
    <div class="coord-metrics">
    ${ratio(t('任务完成率', 'Task completion'), x.done, x.total, x.rate)}
    ${ratio(t('随访完成率', 'Follow-up completion'), x.closedCalls, x.callTotal, x.callRate)}
    ${ratio(t('随访覆盖率', 'Patients reached'), x.covered, x.eligible, x.coverage)}
    <article class="metric"><span>${t('求助平均办结用时', 'Mean resolution time')}</span><div><strong>${average}</strong><small>${x.timed} ${t('条可计时', 'timed')}</small></div></article></div>
    <p class="v-muted">${t('完成率按办结任务计算。覆盖率按联系过的患者去重，含档案中的既往随访。后续预约不计入已到期任务。', 'Completion counts closed tasks. Coverage counts distinct patients reached, including prior follow-up dates. Future appointments are excluded from due work.')}</p>
    <div class="v-row">${tag(t('当前待办 ', 'Open now ') + x.open)}${tag(t('其中逾期 ', 'Overdue ') + x.overdue, 'warm')}${tag(t('待接手 ', 'Handover ') + x.handoffs)}${tag(t('期间通话 ', 'Calls ') + x.calls)}
      ${x.overdue ? btn('time', t('查看逾期任务', 'View overdue tasks'), adminActor() ? action('team-filter', 'late') : action('work-overdue'), 'plain') : ''}</div>
    <h3>${staff ? t('工作质量', 'Work quality') : t('接通、回复与审核', 'Calls, replies and reviews')}</h3>
    <div class="coord-metrics" id="quality-metrics">${indicators(x, t)
      .map((row) => ratio(...row))
      .join('')}</div>
    <p class="v-muted">${t('电话接通包括已核对、已约好回拨和待补资料。求助和志愿者随访按首次回复或审核日期统计，时限按当前设置计算。未处理的任务请查看待办。', 'Answered calls include completed calls, agreed callbacks and requests for more records. Timeliness uses the first reply or review date and current limits. Pending items remain in the queue.')}</p>
    `;
    const table =
      staff || workload
        ? `
    ${staff ? `<h3>${t('团队工作量', 'Team workload')}</h3>` : `<p class="v-muted">${t('办结和通话按所选日期统计，待办、逾期和受派电话显示当前数量。', 'Closures and calls use the selected dates. Open, overdue and delegated calls show current counts.')}</p>`}
    <div class="coord-table"><table><thead><tr>${memberHeaders(t)
      .map((x) => `<th scope="col">${x}</th>`)
      .join('')}</tr></thead>
    <tbody>${x.workload.map((r) => `<tr><th scope="row">${h(label(r))}</th><td>${r.open}</td><td>${r.overdue}</td><td>${r.done}</td><td>${r.calls}</td><td>${r.delegated}</td></tr>`).join('')}</tbody></table></div>
    ${!x.workload.length ? `<p>${t('暂无工作记录', 'No activity')}</p>` : ''}
    `
        : '';
    const delegated = t(
      '受派电话指当前指定给志愿者的未完成电话，待办仍由工作人员负责。',
      'Delegated calls are open calls assigned to a volunteer. The staff member retains ownership.',
    );
    if (workload) return controls + table + `<p class="v-muted">${delegated}</p>`;
    return (
      controls +
      quality +
      table +
      more(
        t('这些数字怎么算？', 'How are these calculated?'),
        `<p>${t('待办、逾期和交接显示当前数量。逾期包括已过时间的电话，以及等待回复、审核或接手超时的任务。同一任务只计一次。缺少具体提交时间的旧记录不计算等待时长。日期筛选只影响办结、通话、接通和求助用时。', 'Open, overdue and handovers are current. Overdue includes late calls and overdue replies, reviews or handovers. Each task counts once. Waits require submission timestamps. Dates filter closures, calls, successful contacts and resolution times.')}</p>
    <p>${t('完成率 = 期间办结数 ÷（期间办结数 + 当前已到期或未定时的待办）。随访完成率只看常规电话和回拨，不含手表核实和独立审核。', 'Completion = closures in range divided by those closures plus open tasks already due or undated. Follow-up excludes watch calls and separate review tasks.')}</p>
    <p>${t('覆盖率按期间内成功随访的不同患者数除以当前可随访人数。含档案上已有的随访日期。通话次数包含未接通，志愿者接通记录须审核通过才计入完成。', 'Coverage counts distinct patients reached in range, including dated historical follow-ups, over eligible patients. Calls include missed attempts. Volunteer calls need approval to count as completed.')}</p>
    ${staff ? `<p>${delegated}</p>` : ''}
    <p>${t('求助用时从提交算到办结，只统计起止时间均明确的请求。没有可用分母或时间时显示横线。', 'Resolution time uses submission and completion timestamps only. A dash means no denominator or no valid pair of times.')}</p>`,
        false,
        'info',
      )
    );
  }
  ui.expandStats = () => {
    expanded = true;
  };
  ui.statsBlock = () =>
    allowed()
      ? `<details class="v-box v-stack work-stats" ${expanded ? 'open' : ''}><summary>${t('工作统计', 'Work statistics')}</summary><div class="v-stack" id="work-stats">${contents()}</div></details>`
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
  register('admin-stats', () =>
    adminActor()
      ? intro('admin-stats', 'chart') +
        ui.adminTabs('stats') +
        (currentPanel() === 'current'
          ? qualityDashboard(ui)
          : `<section class="v-box v-stack" id="work-stats">${contents(currentPanel())}</section>`)
      : '',
  );
}
