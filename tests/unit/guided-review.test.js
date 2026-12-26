import test from 'node:test';
import assert from 'node:assert/strict';
import {
  guideSummary,
  behaviorFields,
  behaviorItems,
  eligibleAssessments,
  processBehavior,
} from '../../src/features/guidance/review.js';
const t = (cn) => cn;
const at = '2026-12-26T11:45';
const staff = { ref: 'team-lin', name: '林晓' };
const alternate = { ref: 'team-zhou', name: '周岚' };
const members = [staff, alternate];

test('志愿者提纲只整理实际回答，区分未问、未知、内部重试和家属回拨', () => {
  const call = {
    result: 'contacted',
    survey: {
      version: 1,
      contact: 'family',
      careSetting: 'unknown',
      change: 'varies',
      support: 'notAsked',
    },
  };
  const guided = guideSummary(call, t);
  assert.match(guided.summary, /不知道/);
  assert.match(guided.prompt, /变化何时出现/);
  assert.deepEqual(guided.missing, ['主要需求']);
  const updated = guideSummary(
    { ...call, review: { history: [{ status: 'resubmit', survey: { version: 1, support: 'watch' } }] } },
    t,
  );
  assert.match(updated.prompt, /充电/);
  assert.deepEqual(updated.missing, []);
  assert.equal(call.survey.support, 'notAsked');
  const missed = guideSummary({ result: 'unreachable', nextContact: at }, t);
  assert.match(missed.summary, /内部重试/);
  assert.doesNotMatch(missed.summary, /约好回拨/);
  assert.match(guideSummary({ result: 'retry' }, t).missing.join(), /回拨时间/);
  assert.deepEqual(behaviorFields('unreachable', true, '忽略旧输入', ''), {});
  assert.deepEqual(behaviorFields('contacted', false, '详细描述', ''), {});
  assert.equal(behaviorFields('contacted', true, ' ', '', at), null);
  assert.equal(behaviorFields('transfer', true, '一次睁眼', '2026-12-27T12:00', at), null);
  assert.deepEqual(behaviorFields('transfer', true, ' 一次睁眼 ', '', at), {
    requestReview: true,
    behaviorObservation: '一次睁眼',
    observedAt: '',
  });
});

function fixture() {
  const patientId = 'DOC-A';
  const date = '2026-12-26';
  const daily = {
    patientId,
    date,
    time: '10:00',
    id: 'daily',
    observation: '午间有睁眼记录。',
    requestReview: true,
    createdAt: at,
  };
  const a = {
    patientId,
    date,
    visitId: 'a',
    type: 'SECONDs',
    score: 3,
    id: 'linked',
    reviewed: true,
    time: '10:45',
  };
  const call = {
    patientId,
    date: at,
    callId: 'call',
    result: 'contacted',
    volunteerRef: 'v1',
    requestReview: true,
    behaviorObservation: '午间有活动。',
    review: { status: 'pending' },
  };
  const data = {
    patients: [
      { id: patientId, records: [call] },
      { id: 'DOC-B', records: [] },
    ],
    imaging: { visits: [{ id: 'a', patientId, date }] },
    dailyCareRecords: [daily, { ...daily, requestReview: false, id: 'private' }],
    assessments: [
      a,
      { ...a, id: 'other', patientId: 'DOC-B' },
      { ...a, id: 'unchecked', reviewed: false },
      { ...a, id: 'earlier', time: '09:30' },
      { ...a, id: 'wrong', visitId: 'no-visit' },
      { ...a, id: 'duplicate' },
      { ...a, id: 'duplicate', patientId: 'DOC-B' },
    ],
  };
  return { data, daily, call };
}
const accept = { patientId: 'DOC-A', key: 'family:daily', action: 'accept', revision: 0 };
const finish = {
  ...accept,
  action: 'complete',
  revision: 1,
  decision: 'linked',
  assessmentId: 'linked',
  note: '专业记录',
  reply: '已记录回复',
};

test('复评与量表分开。拒绝错误患者、过早、未审核和跨访视记录，防止重复接手和覆盖', () => {
  const { data, daily } = fixture();
  const assessments = structuredClone(data.assessments);
  const process = (input, m = staff) => processBehavior(data, m, members, input, at);
  assert.equal(behaviorItems(data).length, 2);
  assert.equal(behaviorItems(data, 'DOC-B').length, 0);
  const family = behaviorItems(data).find((r) => r.origin === 'family');
  assert.deepEqual(
    eligibleAssessments(data, family, at).map((r) => r.id),
    ['linked'],
  );
  assert.equal(process(accept, { ref: 'volunteer' }), false);
  assert.equal(process({ ...accept, patientId: 'DOC-B' }), false);
  assert.ok(process(accept));
  assert.equal(process(accept), false);
  assert.equal(process(finish, alternate), false);
  assert.equal(process({ ...finish, reply: '' }), false);
  for (const assessmentId of ['other', 'unchecked', 'earlier', 'wrong', 'duplicate'])
    assert.equal(process({ ...finish, assessmentId }), false);
  assert.ok(process(finish));
  assert.equal(process(finish), false);
  assert.equal(daily.behaviorReview.assessmentId, 'linked');
  assert.deepEqual(
    daily.behaviorReview.history.map((e) => e.status),
    ['accepted', 'reviewed'],
  );
  assert.deepEqual(data.assessments, assessments);
});

test('归档暂停，工作人员请假后允许替班接手，志愿者转交与通话审核互不改写', () => {
  const { data, call } = fixture();
  const input = { ...accept, key: 'volunteer:call' };
  const act = (m, changes) => processBehavior(data, m, members, { ...input, ...changes }, at);
  assert.ok(act(staff, {}));
  data.patients[0].archivedAt = at;
  assert.equal(behaviorItems(data).length, 0);
  assert.equal(act(alternate, { revision: 1 }), false);
  delete data.patients[0].archivedAt;
  data.staffLeaves = [{ fromRef: staff.ref, start: '2026-12-25T11:00', end: '2026-12-27T11:00' }];
  assert.equal(act(staff, { revision: 1 }), false);
  assert.ok(act(alternate, { revision: 1 }));
  assert.ok(
    act(alternate, {
      action: 'complete',
      decision: 'documented',
      revision: 2,
      note: '记录核实情况',
      reply: '不应公开',
    }),
  );
  assert.equal(call.behaviorReview.status, 'reviewed');
  assert.equal(call.behaviorReview.reply, '');
  assert.equal(call.review.status, 'pending');
  assert.equal(call.behaviorReview.history.length, 3);
});
