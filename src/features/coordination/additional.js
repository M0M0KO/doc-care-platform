import { reviewState, topicList } from '../insights/review.js';
import { openBandChecks, bandTaskId } from '../wearable/checks.js';
import { phaseRows } from '../recovery/phases.js';
import { getCollection, openCollectionTasks, collectionTaskId } from '../collection/model.js';
import { behaviorItems } from '../guidance/review.js';
import { openCareDecisions, waitingFeedback } from '../staff/care-review.js';
import { eligible, workTime } from '../staff/schedule.js';
import { collectionName } from '../collection/labels.js';

const types = {
  feedback: ['回复照护反馈', 'Reply to care feedback'],
  observation: ['行为复评', 'Behavior review'],
  collection: ['资料补采', 'Collect missing records'],
  care: ['照护计划复核', 'Revisit care plan'],
  band: ['核实手环缺测', 'Check wristband gap'],
  phase: ['阶段随访确认', 'Confirm follow-up milestone'],
  synthesis: ['跨模块变化复核', 'Review recent changes'],
};
export const extraTitle = (kind, t) => t(...types[kind]);
export function handledTitle(r, { t, label }) {
  if (r.careKind) return extraTitle(r.careKind, t);
  if (r.volunteerReview) return t('已审核志愿者随访', 'Volunteer call approved');
  if (r.topic) return label(r.topic);
  if (r.type) return t('已核对 ', 'Reviewed ') + r.type;
  if (r.watch) return t('手表情况已核实', 'Watch checked');
  if (r.category === 'review') return t('结局已核实', 'Outcome verified');
  return t('电话随访已完成', 'Follow-up completed');
}
export const extraDetail = (r, t) =>
  [
    r.careKind === 'collection' ? collectionName(r.key, t) : '',
    r.careKind === 'observation'
      ? r.origin === 'volunteer'
        ? t('志愿者转交', 'Volunteer referral')
        : t('家属观察', 'Family observation')
      : '',
    r.careKind === 'phase'
      ? r.months +
        t(' 个月', ' months') +
        ' · ' +
        (r.hasCall ? t('已联系，待确认', 'Reached, pending review') : t('待联系', 'Call needed'))
      : '',
    r.careKind === 'synthesis' ? topicList(r.changed, t) : r.detail,
    r.deadline && t('截止 ', 'Due ') + r.deadline,
  ]
    .filter(Boolean)
    .join(' · ');

// Reference the existing work rather than creating a second set of actionable records.
export function additionalTasks(data, now = workTime()) {
  const rows = [];
  const people = new Map(data.patients.filter(eligible).map((p) => [p.id, p]));
  function add(careKind, id, patientId, ref, initialOwner, detail, options = {}) {
    if (!people.has(patientId)) return;
    rows.push({
      careKind,
      id,
      patientId,
      ref,
      initialOwner,
      detail,
      title: types[careKind][0],
      category: 'review',
      priority: 2,
      ...options,
    });
  }
  for (const p of data.personalCarePlans || []) {
    const fb = waitingFeedback(p);
    if (fb)
      add(
        'feedback',
        'FEED-' + p.id + '-' + fb.id,
        p.patientId,
        p.id,
        p.reviews?.at(-1)?.staffRef || p.seriesStaffRef,
        p.title + ' · ' + fb.text,
        { since: fb.at, feedbackId: fb.id },
      );
  }
  for (const r of behaviorItems(data))
    if (r.state !== 'reviewed')
      add('observation', 'OBS-' + r.key, r.patientId, r.key, r.owner, r.detail, {
        origin: r.origin,
        since: r.loggedAt,
      });
  for (const r of openCollectionTasks(data))
    add('collection', collectionTaskId(r.visitId, r), r.patientId, r.key, r.owner, r.reason, {
      deadline: r.due,
      visitId: r.visitId,
      key: r.key,
    });
  for (const p of people.values())
    for (const r of openCareDecisions(p)) {
      if (r.nextReview <= now.slice(0, 10))
        add('care', 'PLAN-CHECK-' + r.id, p.id, r.id, r.owner, r.note, { deadline: r.nextReview });
    }
  for (const r of openBandChecks(data))
    add('band', bandTaskId(r.id), r.patientId, r.id, r.owner, [r.start, r.end, r.reason].join(' · '), {
      deadline: r.due,
    });
  for (const r of phaseRows(data, now))
    if (r.open)
      add('phase', 'PHASE-CHECK-' + r.id, r.patientId, r.id, r.owner, r.target, {
        deadline: r.end,
        months: r.months,
        hasCall: !!r.call,
      });
  for (const p of people.values())
    if (p.insightReviews?.length) {
      const review = reviewState(data, p);
      if (review.taskId)
        add(
          'synthesis',
          review.taskId,
          p.id,
          review.last.id,
          review.owner,
          topicList(review.changed, (zh) => zh),
          { changed: review.changed },
        );
    }
  return rows;
}

// Disappearing from a queue (archive, changed schedule, withdrawn work) is
// not a completion. Require the source record that closed this particular task.
export function resolvedDetail(data, p, task) {
  const { careKind: key, ref, id, visitId, detail } = task;
  let outcome;
  if (key === 'feedback') {
    const plan = data.personalCarePlans.find((x) => x.patientId === p.id && x.id === ref);
    outcome = plan?.reviews?.find((r) => r.feedbackId === task.feedbackId)?.reply;
  } else if (key === 'care') outcome = p.careDecisions?.find((r) => r.previousId === ref)?.note;
  else if (key === 'phase') outcome = p.milestones?.find((r) => r.stageId === ref)?.note;
  else if (key === 'band')
    outcome = p.wearable?.checks?.find(
      (r) => r.id === ref && r.status === 'done' && r.patientId === p.id,
    )?.result;
  else if (key === 'observation') {
    const item = behaviorItems(data, p.id).find((r) => r.key === ref && r.state === 'reviewed');
    outcome = item?.row.behaviorReview?.note;
  } else if (key === 'collection') {
    const row = getCollection(data, p.id, visitId)?.rows.find((r) => r.key === ref);
    if (
      row &&
      !row.task &&
      collectionTaskId(visitId, row) === id &&
      row.history.at(-1)?.event === 'closed'
    )
      outcome = row.history.at(-1).note || '';
  } else if (key === 'synthesis')
    return p.insightReviews?.find((r) => r.patientId === p.id && r.taskId === id)?.note;
  if (outcome != null) return [detail, outcome].filter(Boolean).join(' · ');
}

// Seed only the source owner. A later claim, handoff, leave or explicit unassignment wins.
export function linkOwners(data, members, tasks = additionalTasks(data)) {
  for (const row of tasks) {
    if (!row.initialOwner || data.taskAssignments[row.id]) continue;
    const m = members.find((x) => x.ref === row.initialOwner);
    if (m)
      data.taskAssignments[row.id] = {
        patientId: row.patientId,
        staffRef: m.ref,
        operator: m.name,
        history: [],
      };
  }
}
