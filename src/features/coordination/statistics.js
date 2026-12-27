import { qualityMetrics } from './quality.js';
import { eligible, timelineStamp, workTime } from '../staff/schedule.js';
import { awaitingReply, isClosed } from './requests.js';
import { taskDeadline } from './overdue.js';

const stampMs = (s) => Date.parse(s + '+08:00');
const ratio = (yes, all) => (all ? Math.round((100 * yes) / all) : null);
// Both the team table and its member details use the same owners and reporting window.
export function workRecords(data, tasks, period, now) {
  const day = now.slice(0, 10),
    span = Number(period);
  const start =
    span > 0
      ? new Date(Date.parse(day + 'T00:00Z') - (span - 1) * 86400000).toISOString().slice(0, 10)
      : '';
  const inPeriod = (value) => {
    const dt = timelineStamp(value);
    return dt ? dt >= start && dt <= now : !start;
  };
  const history = [
    ...new Map((data.handledTasks || []).filter((x) => inPeriod(x.at)).map((r) => [r.id, r])).values(),
  ];
  const pending = tasks.map((task) => {
    const assignment = data.taskAssignments[task.id];
    return {
      task,
      assignment,
      owner: assignment?.staffRef || 'unassigned',
      delegate: task.category === 'contact' ? assignment?.volunteer?.ref : undefined,
      clock: taskDeadline(task, data, now),
    };
  });
  const calls = [];
  for (const p of data.patients) {
    for (const r of p.records || []) {
      if (r.result && inPeriod(r.date))
        calls.push({ patientId: p.id, caller: r.volunteerRef || r.staffRef, record: r });
    }
  }
  return { day, start, inPeriod, history, pending, calls };
}
export function metrics(data, tasks, period = 'all', now = workTime(), onActivity) {
  const { day, start, inPeriod, history, pending, calls } = workRecords(data, tasks, period, now);
  const people = data.patients.filter(
    (p) => eligible(p) && (!p.enrolled || timelineStamp(p.enrolled) <= day),
  );
  const contacts = new Set();
  const workload = new Map();
  const add = (key, name, metric) => {
    const id = key || 'legacy:' + name;
    if (!workload.has(id))
      workload.set(id, { id, name: name || '', open: 0, done: 0, calls: 0, delegated: 0, overdue: 0 });
    workload.get(id)[metric]++;
  };
  let overdue = 0,
    scheduled = 0,
    unassigned = 0,
    handoffs = 0,
    outstandingCalls = 0;
  for (const { task: row, assignment: a, owner, delegate, clock } of pending) {
    const { timing, overdue: late } = clock;
    const due = timing?.at;
    const future = (due && due > now && due.length > 10) || due?.slice(0, 10) > day;
    if (late) overdue++;
    if (future) scheduled++;
    if (row.id.startsWith('FOLLOW-') && !future) outstandingCalls++;
    if (
      a?.handoff ||
      data.serviceRequests.some(
        (q) => q.id === row.id && q.origin === 'volunteer' && !q.acceptedAt && awaitingReply(q),
      )
    )
      handoffs++;
    if (!a?.staffRef) unassigned++;
    if (delegate) add(delegate, a.volunteer.name, 'delegated');
    add(owner, a?.staffRef ? a.operator : '', 'open');
    if (late) add(owner, a?.staffRef ? a.operator : '', 'overdue');
  }
  for (const { caller, record } of calls) add(caller, record.operator, 'calls');
  for (const p of people) {
    const files = p.records || [];
    const reached = files.some(
      (r) =>
        r.result === 'contacted' && (!r.review || r.review.status === 'approved') && inPeriod(r.date),
    );
    if (
      reached ||
      [p.lastFollowup, p.importedFollowupDate].some((d) => !!timelineStamp(d) && inPeriod(d))
    )
      contacts.add(p.id);
  }
  for (const r of history) add(r.actedBy, r.operator || r.owner, 'done');
  const closedCalls = history.filter((r) => r.id.startsWith('FOLLOW-')).length;
  const durations = [];
  for (const question of data.serviceRequests || []) {
    if (!isClosed(question)) continue;
    const opened = timelineStamp(question.createdAt || question.date);
    const ended = timelineStamp(question.history?.at(-1)?.date);
    if (opened.length !== 16 || ended.length !== 16 || !inPeriod(ended) || ended < opened) continue;
    durations.push((stampMs(ended) - stampMs(opened)) / 60000);
  }
  const total = history.length + tasks.length - scheduled;
  return {
    period,
    quality: qualityMetrics(data, inPeriod, onActivity),
    start,
    day,
    total,
    open: tasks.length,
    done: history.length,
    overdue,
    unassigned,
    scheduled,
    handoffs,
    requests: data.serviceRequests.filter(
      (r) => awaitingReply(r) && !data.patients.some((p) => p.id === r.patientId && p.archivedAt),
    ).length,
    rate: ratio(history.length, total),
    calls: calls.length,
    closedCalls,
    callTotal: closedCalls + outstandingCalls,
    callRate: ratio(closedCalls, closedCalls + outstandingCalls),
    covered: contacts.size,
    eligible: people.length,
    coverage: ratio(contacts.size, people.length),
    timed: durations.length,
    meanMinutes: durations.length
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : null,
    workload: [...workload.values()].sort(
      (a, b) => b.open - a.open || b.done - a.done || b.calls - a.calls,
    ),
  };
}
