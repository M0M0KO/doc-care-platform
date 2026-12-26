import { assignedCaller, waitingContact } from '../coordination/work.js';
import { phaseRows } from '../recovery/phases.js';
import { waitingFeedback } from '../staff/care-review.js';
import { eligible, scheduledTime, timelineStamp, workTime } from '../staff/schedule.js';
import { bandPrompts, replyBandCheck, bandAnswers } from '../wearable/checks.js';
import { latestSurvey } from './survey.js';

const careChoices = {
  resolved: ['已解决', 'Resolved'],
  ongoing: ['仍有困难', 'Still difficult'],
  help: ['需要工作人员协助', 'Staff help requested'],
};
const topics = {
  care: ['日常照护', 'Daily care'],
  watch: ['手环使用', 'Wristband use'],
  staff: ['联系工作人员', 'Reaching staff'],
  report: ['报告咨询', 'Report question'],
  other: ['其他需求', 'Other request'],
};
const options = {
  previous: careChoices,
  care: careChoices,
  reply: {
    received: ['已收到并理解', 'Received and understood'],
    unclear: ['仍有疑问', 'Questions remain'],
    missing: ['没有收到', 'Not received'],
  },
  // Leave/assignment checks also depend on volunteer work. Resolve the shared
  // answer list on use so either feature can be loaded first.
  get band() {
    return bandAnswers;
  },
  phase: {
    same: ['照护安排未变', 'Care arrangements unchanged'],
    changed: ['照护安排有变化', 'Care arrangements changed'],
    help: ['需要工作人员协助', 'Staff help requested'],
  },
};
const unknown = { unknown: ['不清楚', 'Unknown'], notAsked: ['未问', 'Not asked'] };
export const guideChoices = (kind) => ({ ...options[kind], ...unknown });
export const unanswered = (choice) => !choice || choice === 'notAsked';
const lastAnswer = (item) => item?.guideFeedback?.at(-1);
const samePatient = (data, p) =>
  eligible(p) && data.patients.includes(p) && data.patients.filter((q) => q.id === p.id).length === 1;

// Keep source links for staff, but project only a standard question and date to
// the volunteer. No free text, assessment, device identifier or name is copied.
function sources(data, p, at, skip) {
  const rows = [];
  const include = (kind, id, date, source, extra = {}) => {
    const stamp = timelineStamp(date);
    if (id && stamp && stamp <= at) rows.push({ prompt: { kind, id, date: stamp, ...extra }, source });
  };
  const previous = p.records.findLast(
    (r) =>
      r !== skip &&
      r.patientId === p.id &&
      r.callId &&
      r.result === 'contacted' &&
      r.review?.status === 'approved' &&
      !r.transferId &&
      Object.hasOwn(topics, latestSurvey(r).support),
  );
  if (previous && lastAnswer(previous)?.choice !== 'resolved')
    include('previous', previous.callId, previous.date, previous, {
      topic: latestSurvey(previous).support,
    });
  for (const plan of data.personalCarePlans || []) {
    if (plan.patientId !== p.id) continue;
    const fb = waitingFeedback(plan);
    if (fb && lastAnswer(fb)?.choice !== 'resolved') include('care', fb.id, fb.at, fb);
  }
  for (const req of data.serviceRequests || []) {
    if (req.patientId !== p.id || req.needsReply) continue;
    const reply = req.history?.at(-1);
    if (reply?.notes?.trim() && lastAnswer(reply)?.choice !== 'received')
      include('reply', req.id, reply.date, reply, { number: req.history.length });
  }
  if (p.wearable?.checks?.length)
    for (const gap of bandPrompts(data, p.id))
      include('band', gap.id, gap.start, null, { end: gap.end });
  const stage = phaseRows(data, at, p.id)
    .filter((s) => s.start <= at.slice(0, 10))
    .at(-1);
  if (stage?.open && !stage.call)
    include('phase', stage.id, stage.start, null, { months: stage.months });
  // Limit each call to the most recent unresolved item in each category.
  // A band may have several distinct intervals that staff explicitly assigned.
  const sorted = rows.reverse().sort((a, b) => b.prompt.date.localeCompare(a.prompt.date));
  return sorted.filter(
    ({ prompt: q }, i) => q.kind === 'band' || i === sorted.findIndex((x) => x.prompt.kind === q.kind),
  );
}

export function callPrompts(data, p, who, at = workTime()) {
  if (!samePatient(data, p) || !assignedCaller(data, p, who) || waitingContact(p)) return [];
  return sources(data, p, at).map((x) => x.prompt);
}

export function guideQuestion(q, t) {
  const time = scheduledTime(q.date);
  switch (q.kind) {
    case 'previous':
      return (
        (Object.hasOwn(topics, q.topic) ? t(...topics[q.topic]) + ' · ' : '') +
        t('上次随访提到的困难解决了吗？', 'Has the issue from the previous call been resolved?') +
        ' · ' +
        time
      );
    case 'care':
      return (
        t('之前反馈的照护困难还存在吗？', 'Does the reported difficulty with daily care persist?') +
        ' · ' +
        time
      );
    case 'reply':
      return (
        t(
          '家属收到并理解工作人员的回复了吗？',
          'Did the family receive and understand the staff reply?',
        ) +
        ' · ' +
        time
      );
    case 'band':
      return (
        t('这段时间手环戴着吗？', 'Was the band worn during this interval?') +
        ' · ' +
        time +
        ' – ' +
        (q.date.slice(0, 10) === q.end.slice(0, 10) ? q.end.slice(11) : scheduledTime(q.end))
      );
    case 'phase':
      return t(
        '第 ' + q.months + ' 个月随访 · 照护安排有变化吗？',
        'Month ' + q.months + ' follow-up · Have care arrangements changed?',
      );
    default:
      return '';
  }
}

// Answers are positional within an immutable, assignment-checked question set.
// Changed or forged source links cannot be silently matched to a new question.
export function validAnswers(prompts, answers) {
  return (
    Array.isArray(prompts) &&
    Array.isArray(answers) &&
    prompts.length === answers.length &&
    prompts.every(
      (q, i) =>
        Object.hasOwn(options, q?.kind) &&
        !!timelineStamp(q.date) &&
        (q.kind !== 'band' || !!timelineStamp(q.end)) &&
        (q.kind !== 'phase' || Number.isInteger(q.months)) &&
        typeof answers[i] === 'string' &&
        (answers[i] === '' || Object.hasOwn(guideChoices(q.kind), answers[i])),
    )
  );
}
const samePrompt = (a, b) =>
  b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);
export function validCallGuide(data, p, r, who) {
  if (r.guide === undefined) return true;
  const g = r.guide;
  if (
    r.result !== 'contacted' ||
    g?.version !== 1 ||
    Object.keys(g).length !== 3 ||
    !timelineStamp(r.date) ||
    timelineStamp(r.date) !== r.date ||
    r.date.length !== 16
  )
    return false;
  const prompts = callPrompts(data, p, who, r.date);
  return (
    !!prompts.length &&
    validAnswers(prompts, g.answers) &&
    Array.isArray(g.prompts) &&
    prompts.length === g.prompts.length &&
    prompts.every((q, i) => samePrompt(q, g.prompts[i]))
  );
}
export function guideAnswers(r) {
  const g = r?.guide;
  if (!g?.prompts || !validAnswers(g.prompts, g.answers)) return [];
  const values = g.answers.slice();
  for (const x of r.review?.history || [])
    if (x.status === 'resubmit' && validAnswers(g.prompts, x.answers))
      x.answers.forEach((v, i) => {
        if (v) values[i] = v;
      });
  return values;
}
export function guideFeedback(item, t) {
  const a = lastAnswer(item);
  if (!a || !Object.hasOwn(options, a.kind) || !Object.hasOwn(guideChoices(a.kind), a.choice)) return '';
  return (
    t('随访反馈', 'Call feedback') +
    ' · ' +
    scheduledTime(a.at) +
    ' · ' +
    t(...guideChoices(a.kind)[a.choice])
  );
}
export function guideText(r, t) {
  return guideAnswers(r)
    .map((v, i) => {
      const q = r.guide.prompts[i];
      return (
        guideQuestion(q, t) +
        ' · ' +
        (v ? t(...guideChoices(q.kind)[v]) : t('未记录', 'No answer recorded'))
      );
    })
    .join(' / ');
}

// Exclude the call just approved from the previous-call lookup. Superseded
// answers stay on the call itself. Never mark a family message as read.
export function linkReviewedAnswers(data, p, r, at) {
  if (
    !samePatient(data, p) ||
    r.patientId !== p.id ||
    !p.records.includes(r) ||
    r.review?.status !== 'approved' ||
    r.result !== 'contacted' ||
    !r.volunteerRef ||
    r.date > at
  )
    return;
  const answers = guideAnswers(r);
  if (!answers.length) return;
  const open = sources(data, p, at, r);
  answers.forEach((choice, i) => {
    const q = r.guide.prompts[i];
    if (unanswered(choice) || q.kind === 'phase') return;
    const matches = open.filter((x) => samePrompt(x.prompt, q));
    if (matches.length !== 1) return;
    if (q.kind === 'band') {
      replyBandCheck(data, p.id, q.id, r.callId, choice, at);
      return;
    }
    const item = matches[0]?.source;
    if (!item || item === r || item.guideFeedback?.some((x) => x.callId === r.callId)) return;
    (item.guideFeedback ??= []).push({ at, callId: r.callId, kind: q.kind, choice });
  });
}
