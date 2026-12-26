import { dueBucket, taskTiming, timelineStamp, workTime } from '../staff/schedule.js';
import { awaitingReply } from './requests.js';

// Local demo preferences. Deadlines are derived, never written into patient records.
export const waitRules = [
  ['reply', '回复求助', 'Reply to a request', 24],
  ['review', '审核志愿者随访', 'Review a volunteer call', 24],
  ['handover', '确认接手', 'Accept a handover', 2],
];

export function waitHours(data, key) {
  const hours = data.preferences?.waitHours?.[key];
  return Number.isInteger(hours) && hours >= 1 && hours <= 720
    ? hours
    : waitRules.find(([k]) => k === key)[3];
}

const ms = (at) => Date.parse(at + '+08:00');

export function waitClock(data, kind, value, now) {
  const since = timelineStamp(value);
  // A date on its own may be a historical visit, not a submission at midnight.
  if (since.length !== 16 || since > now) return null;
  const minutes = (ms(now) - ms(since)) / 60000;
  const limit = waitHours(data, kind) * 60;
  return { kind, since, minutes, limit, late: minutes >= limit };
}

// A second message cannot postpone an existing response deadline.
function unansweredSince(request) {
  const opened = request.createdAt || request.date;
  const reply = request.history?.at(-1);
  const questions = request.questions || [];
  const lastQuestion = timelineStamp(questions.at(-1)?.date);
  if (request.needsReply && lastQuestion.length !== 16) return null;
  if (!reply && timelineStamp(opened).length === 16) return opened;
  const first = questions.find(
    (q) =>
      !reply ||
      (q.seq != null && reply.seq != null
        ? q.seq > reply.seq
        : timelineStamp(q.date) > timelineStamp(reply.date)),
  );
  // Older entries have minute precision and no sequence. The pending flag
  // still identifies the latest question if it shares the reply's minute.
  return first?.date || (request.needsReply ? questions.at(-1)?.date : opened);
}

// One task may be waiting on several people. Keep each clock, but report one overdue task.
export function taskDeadline(task, data, now = workTime()) {
  const waits = [];
  function add(kind, value) {
    const clock = waitClock(data, kind, value, now);
    if (clock) waits.push(clock);
  }

  if (task.since) add(task.careKind === 'feedback' ? 'reply' : 'review', task.since);
  const request = task.category === 'service' && data.serviceRequests.find((r) => r.id === task.id);
  if (request && awaitingReply(request)) {
    add('reply', unansweredSince(request));
    if (request.origin === 'volunteer' && !request.acceptedAt && !request.history?.length)
      add('handover', request.createdAt || request.date);
  }
  if (task.callId) {
    const patient = data.patients.find((p) => p.id === task.patientId);
    const call = patient?.records?.find((r) => r.callId === task.callId);
    if (call?.review?.status === 'pending') {
      const latest = call.review.history?.at(-1);
      add('review', latest ? latest.at : call.date);
    }
  }
  const handoff = data.taskAssignments[task.id]?.handoff;
  if (handoff && !waits.some((w) => w.kind === 'handover')) add('handover', handoff.at);

  const timing = taskTiming(task, data);
  const late = new Set();
  if (dueBucket(timing?.at, now) === 'late') late.add('call');
  for (const w of waits) if (w.late) late.add(w.kind);
  if (task.deadline && task.deadline < now.slice(0, 10)) late.add('care');
  return { timing, waits, late, overdue: late.size > 0 };
}

const names = {
  care: ['跟进逾期', 'Overdue follow-up actions'],
  call: ['电话逾期', 'Overdue calls'],
  reply: ['求助超时', 'Reply overdue'],
  review: ['审核超时', 'Review overdue'],
  handover: ['接手超时', 'Handover overdue'],
};
const waiting = {
  reply: ['待回复', 'Awaiting reply'],
  review: ['待审核', 'Awaiting review'],
  handover: ['待接手', 'Awaiting acceptance'],
};

export const isLateFilter = (key) =>
  key === 'late' || (key.startsWith('late-') && Object.hasOwn(names, key.slice(5)));
export const matchesLate = (status, key) =>
  key === 'late' ? status.overdue : status.late.has(key.slice(5));

export function waitText(w, t) {
  const h = Math.floor(w.minutes / 60),
    m = w.minutes % 60;
  const duration = [h && t(h + ' 小时', h + 'h'), (m || !h) && t(m + ' 分钟', m + 'm')]
    .filter(Boolean)
    .join(' ');
  return (
    t(...(w.late ? names : waiting)[w.kind]) +
    ' · ' +
    t('已等待 ' + duration, 'Waiting ' + duration) +
    t('（时限 ' + w.limit / 60 + ' 小时）', ' (limit ' + w.limit / 60 + 'h)')
  );
}

export function waitLines(status, t) {
  return status.waits
    .map(
      (w) =>
        `<p class="wait-clock ${w.late ? 'late' : ''}" data-wait="${w.kind}" data-since="${w.since}">${waitText(w, t)}</p>`,
    )
    .join('');
}

// Narrow overdue work by cause, without adding multiple entries per task.
export function lateFilters(ui, action, active, statuses) {
  if (!isLateFilter(active)) return '';
  const { t, btn } = ui;
  const chips = Object.entries(names)
    .map(([kind, labels]) => {
      const key = 'late-' + kind;
      const count = statuses.filter((s) => s.late.has(kind)).length;
      if (!count && key !== active) return '';
      return btn(
        '',
        t(...labels) + ' (' + count + ')',
        ui.action(action, key) + ` aria-pressed="${key === active}"`,
        key === active ? 'solid' : 'plain',
      );
    })
    .join('');
  return chips
    ? `<div class="v-row wait-filters" role="group" aria-label="${t('按逾期原因筛选', 'Filter by overdue reason')}">${chips}</div>`
    : '';
}
