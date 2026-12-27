import { waitHours } from './overdue.js';
import { timelineStamp } from '../staff/schedule.js';

const pair = () => ({ yes: 0, total: 0 });
function measure(pair, success) {
  pair.total++;
  if (success) pair.yes++;
}
function elapsedMinutes(start, end) {
  const from = timelineStamp(start),
    to = timelineStamp(end);
  if (from.length !== 16 || to.length !== 16 || to < from) return null;
  return (Date.parse(to + '+08:00') - Date.parse(from + '+08:00')) / 60000;
}

// Count decisions by their first decision time, not the time of a later correction.
export function qualityMetrics(data, inPeriod, onActivity) {
  const q = {
    reached: pair(),
    reply: pair(),
    review: pair(),
    firstPass: pair(),
    replyHours: waitHours(data, 'reply'),
    reviewHours: waitHours(data, 'review'),
  };
  for (const request of data.serviceRequests || []) {
    const at = request.history?.[0]?.date;
    if (!at || !inPeriod(at)) continue;
    const minutes = elapsedMinutes(request.createdAt || request.date, at);
    if (minutes !== null) {
      const hit = minutes <= q.replyHours * 60;
      measure(q.reply, hit);
      onActivity?.({
        patientId: request.patientId,
        at,
        actor: request.history[0].operator,
        type: 'reply',
        minutes,
        hit,
      });
    }
  }
  for (const p of data.patients) {
    for (const r of p.records || []) {
      if (['contacted', 'unreachable', 'incomplete', 'retry'].includes(r.result) && inPeriod(r.date)) {
        measure(q.reached, r.result !== 'unreachable');
        onActivity?.({ patientId: p.id, at: r.date, actor: r.operator, type: r.result });
      }
      const first = r.review?.history?.find((h) => ['approved', 'returned'].includes(h.status));
      if (!first || !timelineStamp(first.at) || !inPeriod(first.at)) continue;
      measure(q.firstPass, first.status === 'approved');
      const minutes = elapsedMinutes(r.date, first.at);
      const hit = minutes === null ? null : minutes <= q.reviewHours * 60;
      if (hit !== null) measure(q.review, hit);
      onActivity?.({
        patientId: p.id,
        at: first.at,
        actor: first.by,
        type: first.status,
        minutes,
        hit,
      });
    }
  }
  return q;
}
export function indicators(x, t) {
  const q = x.quality;
  return [
    [t('电话接通率', 'Call answer rate'), q.reached],
    [t(`${q.replyHours} 小时内首次回复`, `First reply within ${q.replyHours}h`), q.reply],
    [t(`${q.reviewHours} 小时内首次审核`, `First review within ${q.reviewHours}h`), q.review],
    [t('志愿者随访一次通过率', 'Volunteer first-pass rate'), q.firstPass],
  ].map(([title, { yes, total }]) => [
    title,
    yes,
    total,
    total ? Math.round((100 * yes) / total) : null,
  ]);
}
export const memberHeaders = (t) => [
  t('成员', 'Member'),
  t('待办', 'Open'),
  t('逾期', 'Late'),
  t('办结', 'Closed'),
  t('通话', 'Calls'),
  t('受派电话', 'Delegated calls'),
];

function csvField(value) {
  let text = String(value ?? '').replace(/[\r\n\t]+/g, ' ');
  if (/^\s*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

// Deliberately export an allowlist of aggregate figures and displayed team labels.
export function workloadCsv(x, t, label) {
  const totals = [
    [t('任务完成率', 'Task completion'), x.done, x.total, x.rate],
    [t('随访完成率', 'Follow-up completion'), x.closedCalls, x.callTotal, x.callRate],
    [t('随访覆盖率', 'Patients reached'), x.covered, x.eligible, x.coverage],
    ...indicators(x, t),
  ];
  const rows = [
    [
      t('工作质量报表（演示）', 'Work quality report (demo)'),
      t('北京时间', 'UTC+8'),
      x.start || t('全部', 'All'),
      x.day,
    ],
    [t('指标', 'Measure'), t('分子', 'Numerator'), t('分母', 'Denominator'), t('比例', 'Rate')],
    ...totals.map(([title, n, d, rate]) => [title, n, d, rate == null ? '—' : rate + '%']),
    [],
    [
      t('当前待办', 'Open now'),
      t('逾期', 'Overdue'),
      t('待接手', 'Handovers'),
      t('期间通话', 'Calls in range'),
      t('求助平均办结分钟数', 'Mean resolution (minutes)'),
      t('可计时求助', 'Timed requests'),
    ],
    [x.open, x.overdue, x.handoffs, x.calls, x.meanMinutes ?? '—', x.timed],
    [],
    memberHeaders(t),
    ...x.workload.map((r) => [label(r), r.open, r.overdue, r.done, r.calls, r.delegated]),
    [],
    [
      t(
        '待办、逾期、交接和受派电话为当前值。其余工作量按所选时间统计。',
        'Open tasks, overdue tasks, handovers and delegated calls are current. Other workload uses the selected dates.',
      ),
    ],
    [
      t(
        '时效按当前设置计算，缺少具体时间的记录不计入时效率。',
        'Timeliness uses the current limits and requires complete timestamps.',
      ),
    ],
  ];
  return '\uFEFF' + rows.map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}
