import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import {
  callPrompts,
  guideAnswers,
  guideText,
  guideFeedback,
} from '../../src/features/volunteer/guide.js';
import {
  claimVolunteerCall,
  checkCall,
  recordVolunteerCall,
} from '../../src/features/coordination/work.js';
import { signalDay, restoreGap } from '../../src/features/wearable/stream.js';
import { openBandChecks, requestBandCheck } from '../../src/features/wearable/checks.js';
import { phaseRows } from '../../src/features/recovery/phases.js';

const now = '2026-12-26T10:00';
const date = '2026-12-22T14:30';
const day = '2026-11-08';
const volunteer = { ref: 'call-xu', name: '许安', assigned: ['DOC-0001'] };
const actor = { ref: 'team-lin', name: '员工' };
const t = (cn) => cn;
const demo = () => {
  const data = initialState(),
    p = data.patients[0];
  const previous = {
    callId: 'prior',
    result: 'contacted',
    patientId: p.id,
    volunteerRef: 'other',
    date: '2026-12-17T10:00',
    notes: '内部上次记录',
    review: { status: 'approved' },
    survey: { version: 1, support: 'care' },
  };
  p.records.push(previous);
  const fb = { id: 'fb', at: date, text: '内部困难' };
  const plan = { patientId: p.id, id: 'care-1', feedback: [fb], reviews: [], title: '不得出现在提纲' };
  data.personalCarePlans.push(plan);
  const reply = { date, notes: '内部答复' };
  const req = { patientId: p.id, id: 'request', history: [reply], status: '已完成' };
  data.serviceRequests.push(req);
  p.phasePlan = {
    id: 'trial',
    anchor: 'custom',
    base: '2026-11-25',
    periods: ['month1'],
    window: 5,
    revision: 1,
    owner: actor.ref,
  };
  const offline = signalDay(data, p, day, now).events.find((x) => x.kind === 'offline');
  assert.equal(
    requestBandCheck(
      data,
      p.id,
      actor,
      [actor],
      {
        day,
        gapId: offline.id,
        due: now.slice(0, 10),
        reason: '内部核实',
        owner: actor.ref,
        share: true,
      },
      now,
    ),
    '',
  );
  const prompts = (who = volunteer) => callPrompts(data, p, who, now);
  const claim = () => assert.ok(claimVolunteerCall(data, p, volunteer, now));
  const make = (values = {}) => {
    const qs = prompts();
    return {
      callId: 'new-call',
      date: now,
      volunteerRef: volunteer.ref,
      patientId: p.id,
      result: 'contacted',
      guide: { version: 1, prompts: qs, answers: qs.map((q) => values[q.kind] || '') },
    };
  };
  const submit = (r) => recordVolunteerCall(data, p, r, volunteer);
  const approve = (r) => checkCall(p, r, actor, 'approved', '', now, undefined, { data });
  return { data, p, previous, fb, plan, reply, req, offline, prompts, claim, make, submit, approve };
};

test('认领后给出五类脱敏提纲，未分配、已撤销、跨患者和归档不可见', () => {
  const { data, p, claim, prompts } = demo();
  assert.deepEqual(prompts(), []);
  claim();
  assert.deepEqual(
    prompts()
      .map((q) => q.kind)
      .sort(),
    ['band', 'care', 'phase', 'previous', 'reply'],
  );
  assert.doesNotMatch(JSON.stringify(prompts()), /内部|不得出现|许安|员工|林晓|S-001|CRS-R|other/);
  assert.deepEqual(prompts({ ...volunteer, ref: 'other' }), []);
  assert.deepEqual(prompts({ ...volunteer, assigned: [] }), []);
  assert.deepEqual(callPrompts(data, data.patients[1], volunteer, now), []);
  assert.deepEqual(callPrompts(data, { ...p }, volunteer, now), []);
  p.volunteerScope = { [volunteer.ref]: false };
  assert.deepEqual(prompts(), []);
  delete p.volunteerScope;
  p.archivedAt = now;
  assert.deepEqual(prompts(), []);
});
test('拒绝错配、额外字段、自由文本、未接通答复及过期提纲', () => {
  const { claim, submit, make, req, p } = demo();
  claim();
  const before = p.records.length;
  for (const change of [
    (r) => (r.guide.prompts[0].id = 'other'),
    (r) => (r.guide.prompts[0].text = '姓名'),
    (r) => (r.guide.answers[0] = '任意文字'),
    (r) => r.guide.answers.pop(),
    (r) => r.guide.prompts.reverse(),
    (r) => (r.guide.version = 2),
    (r) => Object.assign(r, { result: 'retry', nextContact: '2026-12-28T08:00' }),
  ]) {
    const r = make();
    change(r);
    assert.equal(submit(r), false);
  }
  const stale = make();
  req.needsReply = true;
  assert.equal(submit(stale), false);
  assert.equal(p.records.length, before);
});
test('更正追加且通过后回填，原照护内容、家属已读和手环核实状态均不改变，阶段仅待确认', () => {
  const { data, p, previous, fb, reply, req, claim, make, submit, approve, prompts } = demo();
  claim();
  const r = make({
    previous: 'ongoing',
    care: 'help',
    reply: 'received',
    band: 'worn',
    phase: 'changed',
  });
  assert.ok(submit(r));
  assert.deepEqual(prompts(), []);
  assert.equal(checkCall(p, r, volunteer, 'approved', '', now, undefined, { data }), false);
  assert.ok(checkCall(p, r, actor, 'returned', '请补充', now));
  assert.equal(fb.guideFeedback, undefined);
  assert.equal(reply.guideFeedback, undefined);
  const amend = (answers) => checkCall(p, r, volunteer, 'resubmit', '', now, undefined, { answers });
  assert.equal(amend(['unknown']), false);
  const values = r.guide.prompts.map((q) => (q.kind === 'band' ? 'charging' : ''));
  assert.ok(amend(values));
  assert.ok(r.guide.answers.includes('worn'));
  assert.ok(guideAnswers(r).includes('charging'));
  assert.match(
    guideText(r, (_, en) => en),
    /Charging/,
  );
  assert.deepEqual(openBandChecks(data)[0].replies, []);
  assert.ok(approve(r));
  assert.equal(approve(r), false);
  assert.equal(previous.guideFeedback[0].choice, 'ongoing');
  assert.match(guideFeedback(fb, t), /需要工作人员协助/);
  assert.match(guideFeedback(reply, t), /收到并理解/);
  assert.equal(req.history.length, 1);
  assert.equal(req.status, '已完成');
  assert.equal(reply.readAt, undefined);
  assert.equal(fb.text, '内部困难');
  assert.equal(openBandChecks(data)[0].replies[0].choice, 'charging');
  assert.equal(phaseRows(data, now, p.id)[0].status, 'review');
  assert.equal(p.milestones?.length || 0, 0);
});
test('未问不回填，审核前已答复、已变更或已补传的事项保留本次回答但不改动原事件', () => {
  const { data, p, previous, fb, plan, req, reply, offline, claim, make, submit, approve } = demo();
  claim();
  const r = make({ previous: 'notAsked', care: 'resolved', reply: 'unclear', band: 'offline' });
  assert.ok(submit(r));
  req.history.push({ date: now, notes: '新答复' });
  plan.reviews.push({ feedbackId: fb.id, reply: '已回复' });
  assert.equal(restoreGap(data, p.id, actor, offline.id, day, now), '');
  assert.ok(approve(r));
  for (const source of [previous, fb, reply, req.history.at(-1)])
    assert.equal(source.guideFeedback, undefined);
  assert.equal(openBandChecks(data)[0].replies.length, 0);
  assert.match(guideText(r, t), /已解决/);
});
