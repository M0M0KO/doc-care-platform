import { scheduledTime, timelineStamp } from '../staff/schedule.js';
import { taskDeadline } from './overdue.js';

export const callOutcomes = (t) => ({
  contacted: t('已接通', 'Answered'),
  retry: t('已约回拨', 'Callback booked'),
  unreachable: t('未接通', 'Unanswered'),
  incomplete: t('待补资料', 'Missing records'),
});

function list(ui, title, rows, memberLink) {
  if (!rows.length) return '';
  const { t, h, tag, reviewButton, patientOption } = ui;
  const items = rows.map(({ patientId, status, warn, description, at, from, to }) => {
    const patient = patientOption(patientId);
    const text = memberLink ? `<span>${memberLink(from)} → ${memberLink(to)}</span>` : h(description);
    return `<li>${reviewButton('file', patientId, patient, patient, 'folder')}
      ${tag(status, warn ? 'warm' : 'quiet')}
      <span>${text}<small>${h(scheduledTime(at))}</small></span></li>`;
  });
  return `<section class="stats-activity"><div class="v-between"><h3>${title}</h3>
    ${ui.btn('notes', t('查看操作记录', 'Activity log'), ui.action('admin-view', 'log'), 'plain')}</div><ul>${items.join('')}</ul></section>`;
}

// The metric calculation emits only events actually counted by the selected period.
export function activityList(ui, events) {
  const { t } = ui;
  const names = {
    ...callOutcomes(t),
    reply: t('首次回复', 'First reply'),
    approved: t('首次审核通过', 'Passed on first review'),
    returned: t('退回补充', 'Returned for edits'),
  };
  const rows = events
    .sort((a, b) => timelineStamp(b.at).localeCompare(timelineStamp(a.at)))
    .map((event) => {
      const { type, actor, minutes, hit } = event;
      const parts = [actor];
      if (typeof hit === 'boolean') {
        const hours = Math.floor(minutes / 60),
          rest = minutes % 60;
        const delay = [hours && hours + t(' 小时', ' h'), (rest || !hours) && rest + t(' 分钟', ' min')]
          .filter(Boolean)
          .join(' ');
        parts.push(t('用时 ', 'Elapsed ') + delay, hit ? t('按时', 'On time') : t('超时', 'Late'));
      }
      return {
        ...event,
        status: names[type],
        warn: hit === false || ['unreachable', 'returned'].includes(type),
        description: parts.filter(Boolean).join(' · '),
      };
    });
  return list(ui, t('通话、回复与首次审核明细', 'Calls, replies and first reviews'), rows);
}

export function assignmentList(ui, data, tasks, memberLink) {
  const { t } = ui;
  const rows = [];
  for (const task of tasks) {
    const a = data.taskAssignments[task.id];
    const from = { id: a?.staffRef, name: a?.operator || t('待分配', 'Unassigned') };
    if (a?.handoff) {
      const late = taskDeadline(task, data).late.has('handover');
      rows.push({
        patientId: task.patientId,
        status: late ? t('接手超时', 'Handover overdue') : t('待接手', 'Handover offered'),
        warn: late,
        from,
        to: { id: a.handoff.toRef, name: a.handoff.to },
        at: a.handoff.at,
      });
    }
    if (a?.volunteer?.ref && task.category === 'contact') {
      const at = a.history?.findLast((e) => e.event === 'delegate')?.at;
      rows.push({
        patientId: task.patientId,
        status: t('受派电话', 'Delegated call'),
        from,
        to: { id: a.volunteer.ref, name: a.volunteer.name },
        at,
      });
    }
  }
  return list(ui, t('待接手与受派电话', 'Handovers and delegated calls'), rows, memberLink);
}
