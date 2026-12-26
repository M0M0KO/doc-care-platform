import { assignTask } from '../staff/ownership.js';
import { assessmentTotal } from '../assessments/scoring.js';
import { assessmentVisit, compareAssessments } from '../assessments/visits.js';
import { eligible, timelineStamp, workTime } from '../staff/schedule.js';
import { onLeave } from '../coordination/admin-ops.js';
import { surveyText } from '../volunteer/survey.js';

const missingItems = {
  contacted: [
    ['contact', '接听人', 'who answered'],
    ['careSetting', '照护地点', 'care setting'],
    ['change', '近期变化', 'recent changes'],
    ['support', '主要需求', 'support needed'],
  ],
  retry: [
    ['contact', '接听人', 'who answered'],
    ['callbackReason', '回拨原因', 'callback reason'],
  ],
  unreachable: [['unreachableReason', '未接通原因', 'reason for no answer']],
};

export function guideSummary({ result, survey, nextContact, question, notes, review }, t) {
  const type = result === 'transfer' ? 'contacted' : result;
  const name =
    type === 'contacted'
      ? t('已接通', 'Reached')
      : type === 'retry'
        ? t('约好回拨', 'Callback agreed')
        : type === 'unreachable'
          ? t('未接通', 'No answer')
          : '';
  if (!name)
    return {
      summary: '',
      missing: [],
      prompt: t(
        '先确认对方方便通话，再询问近期照护情况。',
        'Check whether this is a convenient time before asking about recent care.',
      ),
    };
  const answers = { ...survey };
  for (const event of review?.history || [])
    if (event.status === 'resubmit') Object.assign(answers, event.survey);
  const missing = missingItems[type]
    .filter(([k]) => !answers[k] || answers[k] === 'notAsked')
    .map(([, cn, en]) => t(cn, en));
  let prompt = '';
  const parts = [name, surveyText({ result: type, survey, review }, t)];
  if (type !== 'contacted') {
    const retry = type === 'retry';
    prompt = retry
      ? t(
          '请复述双方约定的回拨时间，确认家属方便接听。',
          'Repeat the agreed time and check that the family can take the call.',
        )
      : t(
          '记录未接通原因，安排内部重试。不要代家属确认预约。',
          'Record why the call did not connect. Schedule an internal retry only.',
        );
    const label = retry ? t('约定回拨', 'Agreed callback') : t('内部重试', 'Internal retry');
    if (nextContact) parts.push(label + ' · ' + nextContact.replace('T', ' '));
    else missing.push(label + t('时间', ' time'));
  } else {
    prompt = ['better', 'worse', 'varies'].includes(answers.change)
      ? t(
          '变化何时出现？当时正在做什么？实际看到了什么？是否重复出现？请按原话记录，必要时转交专业复评。',
          'When did it happen? What was happening then? What was seen and did it recur? Record the account and refer for review if needed.',
        )
      : t(
          '最近有无自然出现的新反应？照护中有哪些困难？只记录对方描述的情况。',
          'Ask about spontaneous responses and any difficulties with care. Record what the caller reports.',
        );
    if (answers.support === 'watch')
      prompt += ' ' + t('核实充电、佩戴和断联时段。', 'Check charging, wear and connection gaps.');
    if (['report', 'care', 'staff'].includes(answers.support))
      prompt +=
        ' ' + t('需要工作人员回复时，选择「转交工作人员」。', 'For a reply, choose “Refer to staff”.');
    if (result === 'transfer' && !question) missing.push(t('转交的问题', 'question to refer'));
    if (question) parts.push(t('有家属问题待转交', 'Family question included'));
    if (notes) parts.push(t('有补充记录', 'Notes provided'));
  }
  return { summary: parts.filter(Boolean).join(' · '), missing, prompt };
}

// Preserve the distinction between a missing observation time and the time of the call.
export function behaviorFields(result, requested, description, observedAt, now = workTime()) {
  if (!requested || !['contacted', 'transfer'].includes(result)) return {};
  const detail = description?.trim();
  if (
    !detail ||
    detail.length > 500 ||
    (observedAt &&
      (observedAt.length !== 16 || timelineStamp(observedAt) !== observedAt || observedAt > now))
  )
    return null;
  return { requestReview: true, behaviorObservation: detail, observedAt: observedAt || '' };
}

export function observationState(row) {
  if (row?.requestReview !== true) return '';
  return row.behaviorReview?.status || 'pending';
}

export function behaviorItems(data, patientId = '') {
  const patients = new Map(
    data.patients.filter((p) => eligible(p) && (!patientId || patientId === p.id)).map((p) => [p.id, p]),
  );
  const list = [];
  function add(row, id, origin, observedAt, detail) {
    if (!id || !observationState(row) || !detail?.trim()) return;
    const state = row.behaviorReview;
    const assignment = data.taskAssignments?.['OBS-' + origin + ':' + id];
    const active = state?.status !== 'reviewed' && assignment;
    list.push({
      key: origin + ':' + id,
      patientId: row.patientId,
      origin,
      detail,
      observedAt,
      loggedAt: row.createdAt || row.date,
      state: active ? (assignment.staffRef ? 'accepted' : 'pending') : observationState(row),
      owner: active ? assignment.staffRef : state?.owner || '',
      revision: state?.history?.length || 0,
      row,
    });
  }
  for (const r of data.dailyCareRecords || []) {
    if (!patients.has(r.patientId)) continue;
    add(
      r,
      r.id,
      'family',
      timelineStamp(r.time ? r.date + 'T' + r.time : r.date),
      r.observation || r.detail,
    );
  }
  for (const patient of patients.values())
    for (const r of patient.records || []) {
      if (r.patientId !== patient.id || r.result !== 'contacted' || !r.volunteerRef) continue;
      add(r, r.callId, 'volunteer', timelineStamp(r.observedAt), r.behaviorObservation);
    }
  return list.sort((a, b) => timelineStamp(b.loggedAt).localeCompare(timelineStamp(a.loggedAt)));
}

export function eligibleAssessments(data, item, now = workTime()) {
  const start = item.observedAt || timelineStamp(item.loggedAt);
  // Both the existing detail viewer and the care plan use a single record ID.
  const rows = data.assessments || [];
  const counts = new Map();
  for (const r of rows) counts.set(r.id, (counts.get(r.id) || 0) + 1);
  return rows
    .filter((r) => {
      if (
        !r.id ||
        counts.get(r.id) !== 1 ||
        r.reviewed !== true ||
        r.patientId !== item.patientId ||
        !['CRS-R', 'SECONDs'].includes(r.type) ||
        assessmentTotal(r) === null ||
        !assessmentVisit(r, data.imaging.visits)
      )
        return false;
      const date = timelineStamp(r.time ? r.date + 'T' + r.time : r.date);
      if (!date || date > now || !start) return false;
      // Only compare clock times where both records contain them.
      return date.length === 16 && start.length === 16
        ? date >= start
        : date.slice(0, 10) >= start.slice(0, 10);
    })
    .sort(compareAssessments)
    .reverse();
}

export function staffForReview(data, members, ref, at = workTime()) {
  return members.find((m) => m.ref === ref && !onLeave(data, ref, at));
}

// A referral runs independently of call approval and never creates a professional score.
export function processBehavior(data, member, members, input, at = workTime()) {
  if (!member?.ref || !staffForReview(data, members, member.ref, at)) return false;
  const matches = behaviorItems(data, input.patientId).filter((i) => i.key === input.key);
  if (matches.length !== 1) return false;
  const item = matches[0];
  if (
    item.patientId !== input.patientId ||
    !['pending', 'accepted'].includes(item.state) ||
    item.revision !== input.revision
  )
    return false;
  const previous = item.row.behaviorReview;
  const assigned = staffForReview(data, members, item.owner, at);
  const event = { owner: member.ref, by: member.name, at };
  if (input.action === 'accept') {
    if (assigned) return false;
    const task = { id: 'OBS-' + item.key, patientId: item.patientId };
    if (data.taskAssignments && !assignTask(data, task, member, member, at)) return false;
    event.status = 'accepted';
  } else if (input.action === 'complete') {
    if (item.state !== 'accepted' || assigned?.ref !== member.ref) return false;
    const note = input.note?.trim(),
      reply = item.origin === 'family' ? input.reply?.trim() : '';
    if (!note || note.length > 500 || (item.origin === 'family' && (!reply || reply.length > 500)))
      return false;
    if (input.decision === 'linked') {
      const options = eligibleAssessments(data, item, at).filter((a) => a.id === input.assessmentId);
      if (options.length !== 1) return false;
      event.assessmentId = input.assessmentId;
    } else if (input.decision !== 'documented' || input.assessmentId) return false;
    Object.assign(event, { status: 'reviewed', decision: input.decision, note, reply });
  } else return false;
  item.row.behaviorReview = { ...event, history: [...(previous?.history || []), event] };
  return true;
}
