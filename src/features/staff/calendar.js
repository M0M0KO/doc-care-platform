import { workTime, taskTiming, scheduledTime } from './schedule.js';
import { projectedDates } from './recurrence.js';
import { staffTasks } from '../../legacy/staff.js';
import { state } from '../../data/store.js';
import { currentRoute } from '../../core/navigation.js';

export function monthEntries(data, tasks, month, now = workTime()) {
  const entries = [];
  for (const task of tasks) {
    const slot = taskTiming(task, data);
    if (!slot?.at) continue;
    if (slot.at.slice(0, 7) === month) entries.push({ task, at: slot.at, kind: slot.kind });
    if (!task.id.startsWith('FOLLOW-')) continue;
    const p = data.patients.find((p) => p.id === task.patientId);
    for (const at of projectedDates(p, month, now)) entries.push({ task, at, kind: 'projected' });
  }
  return entries.sort((a, b) => a.at.localeCompare(b.at));
}

export function createCalendar(ui, scoped) {
  const { h, t, action, btn, tag, handlers } = ui;
  let selected = workTime().slice(0, 10),
    expanded = false;
  ui.selectCalendarDay = (date) => {
    selected = date;
  };
  const names = {
    routine: ['常规随访', 'Follow-up'],
    callback: ['已约回拨', 'Agreed callback'],
    retry: ['内部重试', 'Internal retry'],
    records: ['补资料', 'Records'],
    projected: ['预计随访', 'Projected'],
  };
  function content(tasks) {
    const month = selected.slice(0, 7),
      today = workTime().slice(0, 10);
    const entries = monthEntries(state, tasks, month);
    const first = new Date(month + '-01T00:00Z');
    const offset = (first.getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const active = entries.filter((e) => e.at.startsWith(selected));
    const actual = entries.filter((e) => e.kind !== 'projected').length;
    const dayButton = (day) => {
      const key = month + '-' + String(day).padStart(2, '0');
      const matches = entries.filter((e) => e.at.startsWith(key));
      const planned = matches.filter((e) => e.kind !== 'projected').length;
      const hint = t(
        `已安排 ${planned}，预计 ${matches.length - planned}`,
        `${planned} scheduled, ${matches.length - planned} projected`,
      );
      return `<button type="button" ${action('calendar-day', key)} aria-label="${key} · ${hint}" aria-pressed="${key === selected}" ${today === key ? 'aria-current="date"' : ''}><span>${day}</span>${matches.length ? `<b class="${planned ? '' : 'projection'}">${matches.length}</b>` : ''}</button>`;
    };
    const rows = active
      .map(({ task, at, kind }) => {
        const forecast = kind === 'projected';
        const owner = state.taskAssignments[task.id]?.operator;
        const purpose = task.id.startsWith('FOLLOW-')
          ? t(...(names[kind] || names.routine))
          : t('手表重试', 'Watch retry');
        return `<article><div class="v-row">${tag(at.length === 16 ? scheduledTime(at).slice(-5) : t('全天', 'All day'), forecast ? 'quiet' : '')}<strong>${h(ui.patientOption(task.patientId))}</strong></div><p>${purpose} · ${h(owner || t('待分配', 'Unassigned'))}</p>${btn('', forecast ? t('查看档案', 'View file') : t('查看任务', 'View task'), action('calendar-view', forecast ? task.patientId : task.id), 'plain')}</article>`;
      })
      .join('');
    return `<div class="month-layout"><div>
        <div class="v-between"><div class="v-row">${btn('', t('上月', 'Prev'), action('calendar-month', '-1'), 'plain')}<strong>${month}</strong>${btn('', t('下月', 'Next'), action('calendar-month', '1'), 'plain')}</div>
        ${btn('', t('今天', 'Today'), action('calendar-day', today), 'soft')}</div>
        <div class="month-grid">${t('一 二 三 四 五 六 日', 'Mo Tu We Th Fr Sa Su')
          .split(' ')
          .map((x) => `<small>${x}</small>`)
          .join(
            '',
          )}${'<span></span>'.repeat(offset)}${Array.from({ length: days }, (_, i) => dayButton(i + 1)).join('')}</div>
        <p>${t('本月已安排 ' + actual + ' 次，预计 ' + (entries.length - actual) + ' 次。', 'This month · ' + actual + ' scheduled, ' + (entries.length - actual) + ' projected.')}</p>
        <small>${t('数字为当天总次数。虚线表示仅有预计随访，完成本轮后才会生成下一轮任务。', 'Counts include projections. Dashed days have projections only. A new task opens after completion.')}</small>
      </div>
      <div class="day-agenda"><h3>${selected} · ${t('北京时间', 'UTC+8')}</h3>
        ${rows || `<p>${t('这一天没有随访安排。', 'No calls scheduled for this day.')}</p>`}
        ${selected >= today && ui.signedInStaff() ? btn('plus', t('安排当天随访', 'Schedule on this day'), action('calendar-add'), 'soft') : ''}
      </div></div>`;
  }
  function redraw() {
    const region = document.getElementById('call-month');
    if (!region || currentRoute() !== 'work-calls') return;
    region.innerHTML = content(scoped());
    region.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }
  handlers['calendar-month'] = (step) => {
    const date = new Date(selected.slice(0, 7) + '-01T00:00Z');
    date.setUTCMonth(date.getUTCMonth() + (step === '1' ? 1 : -1));
    if (date.getUTCFullYear() < 1000 || date.getUTCFullYear() > 9999) return;
    selected = date.toISOString().slice(0, 10);
    redraw();
  };
  handlers['calendar-day'] = (day) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(day)) return;
    selected = day;
    redraw();
  };
  handlers['calendar-view'] = (value) => {
    if (staffTasks().some((task) => task.id === value)) handlers.task(value);
    else handlers.patient(value);
  };
  handlers['calendar-add'] = () => {
    if (!ui.signedInStaff()) return;
    handlers.schedule();
    const form = document.getElementById('schedule-form');
    if (form) form.dataset.day = selected;
  };
  document.addEventListener(
    'toggle',
    (e) => {
      if (e.target.id === 'call-calendar' && e.target.isConnected) expanded = e.target.open;
    },
    true,
  );
  return (tasks) =>
    `<details class="v-box" id="call-calendar" ${expanded ? 'open' : ''}><summary>${ui.icon('calendar', 21)}${t('随访日历', 'Follow-up calendar')}</summary><div id="call-month">${content(tasks)}</div></details>`;
}
