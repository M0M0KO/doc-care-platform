import { wristEvents } from './review.js';
import { compose } from '../agents/releases.js';
import { assessmentTotal } from '../assessments/scoring.js';
import { assessmentWhen, compareAssessments } from '../assessments/visits.js';
import { getCollection } from '../collection/model.js';
import { collectionName } from '../collection/labels.js';
import { checklistDays } from '../family/checklist.js';
import { behaviorItems } from '../guidance/review.js';
import { phaseRows } from '../recovery/phases.js';
import { openCareDecisions, waitingFeedback } from '../staff/care-review.js';
import { appointment, dueBucket, scheduledTime, timelineStamp, workTime } from '../staff/schedule.js';
import { openBandChecks } from '../wearable/checks.js';

function comparisons(rows, t) {
  const result = [];
  for (const type of ['CRS-R', 'SECONDs']) {
    const checked = rows
      .filter((r) => r.type === type && r.reviewed && assessmentTotal(r) !== null)
      .sort(compareAssessments);
    if (!checked.length) continue;
    const points = checked.slice(-2);
    const ambiguous =
      points.length === 2 &&
      points[0].date === points[1].date &&
      (!points[0].time || !points[1].time || points[0].time === points[1].time);
    const line = points
      .map((x) => assessmentWhen(x) + ' · ' + assessmentTotal(x) + t(' 分', ' pts'))
      .join(ambiguous ? ' / ' : ' → ');
    result.push(
      type + ' · ' + line + (ambiguous ? t('（同日，先后未定）', ' (same day, order unknown)') : ''),
    );
  }
  return result;
}
// Derived from recorded events. Never infer a diagnosis, equate dates with
// simultaneous acquisition, or apply a professional decision automatically.
export function careSummary(data, p, visitId, t, at = workTime()) {
  const id = p.id,
    today = at.slice(0, 10),
    cards = [];
  const own = (rows) => (rows || []).filter((r) => r.patientId === id);
  const count = (n, zh, en) => (n ? n + ' ' + t(zh, en) : '');
  const card = (key, lines, flags = []) =>
    cards.push({ key, lines: lines.filter(Boolean), flags: flags.filter(Boolean) });
  const day = checklistDays(data, p, today)[0];
  const plans = own(data.personalCarePlans);
  const due = openCareDecisions(p)[0];
  const feedback = plans.filter(waitingFeedback);
  const requests = own(data.serviceRequests).filter((x) => x.status !== '已完成');
  const notes = own(data.dailyCareRecords)
    .filter((r) => timelineStamp(r.date) && r.date <= at)
    .sort((a, b) => b.date.localeCompare(a.date));
  card(
    'care',
    [
      today + t(' · 今日清单完成 ', ' · Checklist ') + day.done + ' / ' + day.rows.length,
      notes.length
        ? t('最近家属记录 ', 'Latest family note ') + notes[0].date
        : t('暂无家属观察记录', 'No family observations yet'),
      due && t('下次照护复核 ', 'Next care review ') + due.nextReview,
    ],
    [
      count(feedback.length, '条清单反馈待回复', 'care responses due'),
      count(requests.length, '条求助待处理', 'open requests'),
      due && due.nextReview <= today && t('照护计划已到复核日', 'Care review due'),
    ],
  );
  const observations = behaviorItems(data, id).filter((x) => x.state !== 'reviewed');
  const scales = own(data.assessments).filter(
    (r) =>
      r.date &&
      r.date <= today &&
      (!r.visitId || data.imaging?.visits?.some((v) => v.patientId === id && v.id === r.visitId)),
  );
  const values = comparisons(scales, t);
  card(
    'scales',
    values.length ? values : [t('没有可对照的已核对分数', 'No reviewed scores available')],
    [
      count(
        scales.filter((r) => !r.reviewed).length,
        '份量表待核对',
        'assessments awaiting verification',
      ),
      count(observations.length, '条行为观察待复评', 'observations awaiting review'),
    ],
  );
  const board = getCollection(data, id, visitId);
  const draft = board && compose(data, id, visitId, t('zh', 'en'));
  const ready = board?.rows.filter((r) => r.status === 'ready') || [];
  const missing = board?.rows.filter((r) => r.status === 'missing') || [];
  const names = (rows) => rows.map((r) => collectionName(r.key, t)).join(' · ');
  const status = draft?.current
    ? t('已签发', 'Released')
    : draft?.latest
      ? t('签发后有变动', 'Changed after sign-off')
      : t('未签发', 'Not released');
  const stamp = board?.visitDate;
  card(
    'records',
    board
      ? [
          stamp + ' · ' + status + (draft.latest ? ' V' + draft.latest.version : ''),
          ready.length
            ? t('已核对 ', 'Reviewed ') + names(ready)
            : t('暂无已通过质控的资料', 'No records through quality checks'),
        ]
      : [t('暂无可对应的访视', 'No matching visit')],
    [
      count(board?.summary.pending, '项待质控', 'pending checks'),
      missing.length ? t('待补采 ', 'Missing ') + names(missing) : '',
      draft?.latest && !draft.current && t('请对照签发版本复核', 'Check against the signed version'),
    ],
  );
  const band = draft?.rows.find((r) => r.key === 'wear');
  const checks = openBandChecks(data, id);
  const event = wristEvents(data, id)
    .filter((r) => timelineStamp(r.date) && timelineStamp(r.date) <= at)
    .reverse()
    .sort((a, b) => timelineStamp(b.date).localeCompare(timelineStamp(a.date)))[0];
  const eventLabel = {
    removed: t('摘下', 'Removed'),
    missing: t('无读数', 'Missing readings'),
    recovered: t('恢复读数', 'Readings restored'),
  };
  const closed = p.wearable?.checks?.filter((r) => r.patientId === id && r.status === 'done').at(-1);
  card(
    'band',
    [
      band?.summary || t('未找到同期手环数据', 'No matching wristband data'),
      event &&
        [
          t('最近佩戴记录', 'Latest wear log'),
          scheduledTime(event.date),
          eventLabel[event.type],
          event.type !== 'recovered' && event.minutes > 0 && event.minutes + t(' 分钟', ' min'),
        ]
          .filter(Boolean)
          .join(' · '),
      closed && t('已核实 ', 'Reviewed ') + scheduledTime(closed.start) + ' · ' + closed.result,
    ],
    [
      checks.length &&
        count(checks.length, '段缺测待核实', 'gaps to verify') + ' · ' + scheduledTime(checks[0].start),
    ],
  );
  const calls = (p.records || []).filter(
    (r) =>
      r.result === 'contacted' &&
      (!r.patientId || r.patientId === id) &&
      timelineStamp(r.date) &&
      timelineStamp(r.date) <= at,
  );
  const contacts = calls
    .filter((r) =>
      r.volunteerRef || r.volunteerId || r.review
        ? r.review?.status === 'approved' && r.patientId === id
        : !!r.staffRef,
    )
    .sort((a, b) => timelineStamp(b.date).localeCompare(timelineStamp(a.date)));
  const stages = phaseRows(data, at, id).filter((r) => r.open);
  const next = appointment(p)?.at;
  const late = dueBucket(next, at) === 'late';
  card(
    'follow',
    [
      contacts.length
        ? t('最近一次有效联系 ', 'Latest verified contact ') + scheduledTime(contacts[0].date)
        : t('暂无已核实通话', 'No verified contact yet'),
      next && !late && t('下次计划 ', 'Next planned contact ') + scheduledTime(next),
      t('已记录阶段结局 ', 'Milestones recorded ') +
        (p.milestones?.filter((r) => !r.patientId || r.patientId === id).length || 0),
    ],
    [
      late && t('联系已逾期 ', 'Overdue contact ') + scheduledTime(next),
      count(
        calls.filter((r) => ['pending', 'returned'].includes(r.review?.status)).length,
        '次通话待审或退回中',
        'calls pending or returned',
      ),
      ...stages.map(
        (s) =>
          s.target +
          ' · ' +
          s.months +
          t(' 个月', ' months') +
          ' · ' +
          (s.call
            ? t('已联系，待确认结局', 'Called, outcome pending')
            : t('阶段联系待跟进', 'Contact due')),
      ),
    ],
  );
  const prompts = [];
  if (feedback.length || observations.length)
    prompts.push(
      t(
        '先核实家属反馈与观察时间，再对照已核对量表，决定是否需要复评或调整清单。',
        'Check family feedback and observation times against reviewed assessments before considering reassessment or checklist changes.',
      ),
    );
  if (checks.length)
    prompts.push(
      t(
        '核对缺测时段和随访答复。未确认的时段不作为行为变化依据。',
        'Check gaps against call feedback. Unverified intervals cannot explain behavior changes.',
      ),
    );
  if ((draft?.latest && !draft.current) || due?.nextReview <= today)
    prompts.push(
      t(
        '对照最近签发版本和现行照护计划，分别确认报告与下一步安排。',
        'Compare the released report with the care plan. Review each decision separately.',
      ),
    );
  if (stages.length)
    prompts.push(
      t(
        '逐一核对阶段窗口和已审核通话。接通电话后仍需确认阶段结局。',
        'Match verified calls to milestone windows. Confirm outcomes separately.',
      ),
    );
  return { cards, prompts, stamp };
}
