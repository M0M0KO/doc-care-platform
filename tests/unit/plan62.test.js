import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import {
  careSources,
  careDecisionOwner,
  openCareDecisions,
  noteOnPlan,
  planVersion,
  sourceKey,
  reviewPlan,
  saveCareDecision,
  seriesDates,
  waitingFeedback,
} from '../../src/features/staff/care-review.js';
import { checklistDays } from '../../src/features/family/checklist.js';

const now = '2026-12-26T10:00',
  today = now.slice(0, 10);
const actor = { ref: 'S', name: '林晓' },
  other = { ref: 'B', name: '周岚' },
  members = [actor, other];
const series = {
  decision: 'add',
  date: today,
  time: '16:00',
  title: '整理观察',
  repeat: '2',
  until: '2027-01-01',
  basis: 'milestone:m',
};
const keep = {
  decision: 'keep',
  confirmed: true,
  owner: actor.ref,
  count: 0,
  nextReview: '2026-12-30',
  note: '团队复核',
  basis: 'release:VIS-DOC-0001-01@1',
};

function setup() {
  const data = initialState(),
    p = data.patients[0],
    visit = data.imaging.visits[0];
  const release = {
    patientId: p.id,
    visitId: visit.id,
    date: visit.date,
    version: 1,
    at: '2026-12-10T16:00',
    physician: '林医生',
    brief: '已签发',
  };
  p.reportReleases = [
    release,
    { ...release, patientId: 'DOC-0002', version: 3 },
    { ...release, visitId: 'OTHER', version: 4 },
  ];
  p.milestones = [
    { id: 'm', phase: 'month1', note: '内部记录', date: '2026-12-24' },
    { id: 'm2', patientId: 'OTHER', date: today, phase: 'annual' },
  ];
  data.taskAssignments = {};
  const save = (v, by = actor) => saveCareDecision(data, p.id, by, members, { ...keep, ...v }, now);
  return { data, p, save };
}

test('来源限定当前患者的签发版、已结束且确有读数的时段和阶段记录，绑定冲突或依据变化禁止复用', () => {
  const { data, p, save } = setup();
  const sources = () => careSources(data, p, null, now);
  assert.deepEqual(sources().map(sourceKey), [
    'milestone:m',
    keep.basis,
    'wearable:VIS-DOC-0001-01@day',
  ]);
  const release = sources().find((r) => r.kind === 'release');
  assert.equal(save({ basis: 'milestone:m2' }), 'basis');
  p.reportReleases[0].physician = '已更改';
  assert.equal(save({ expectedBasis: release }), 'basis');
  data.devices[0].patientId = 'OTHER';
  assert.equal(
    sources().some((x) => x.kind === 'wearable'),
    false,
  );
  assert.equal(save({ basis: 'wearable:VIS-DOC-0001-01@day' }), 'basis');
  p.reportReleases.push({ ...p.reportReleases[0] });
  assert.equal(save({}), 'basis');
  assert.equal(p.careDecisions, undefined);
});

test('每日及隔日安排跨月，起止日与频次校验，冲突不产生半个周期', () => {
  const { data, p } = setup();
  assert.deepEqual(seriesDates('2028-02-28', 1, '2028-03-01'), [
    '2028-02-28',
    '2028-02-29',
    '2028-03-01',
  ]);
  for (const until of ['', '2026-12-27', '2027-02-30', '2027-12-30'])
    assert.equal(reviewPlan(data, p, actor, { ...series, until }, now), 'repeat');
  assert.equal(reviewPlan(data, p, actor, { ...series, repeat: '0', date: '2026-12-30' }, now), '');
  assert.equal(reviewPlan(data, p, actor, series, now), 'duplicate');
  assert.equal(data.personalCarePlans.length, 1);
  data.personalCarePlans = [];
  assert.equal(reviewPlan(data, p, actor, series, now), '');
  const rows = data.personalCarePlans;
  assert.deepEqual(
    rows.map((a) => a.date),
    [today, '2026-12-28', '2026-12-30', '2027-01-01'],
  );
  assert.ok(rows.every((r) => r.seriesId === rows[0].id));
  assert.equal(new Set(rows.map((r) => r.id)).size, 4);
  assert.equal(rows.flatMap((r) => r.reviews).length, 1);
  rows[0].completed = true;
  assert.equal(checklistDays(data, p, today).length, 1);
  assert.equal(checklistDays(data, p, '2026-12-28')[0].rows[0].done, false);
  assert.equal(reviewPlan(data, p, actor, series, now), 'duplicate');
});

test('决定需确认并指定未来复核；暂缓不改清单，改派后仅现任负责人可以接续并保留历史', () => {
  const { data, p, save } = setup();
  for (const bad of [
    { nextReview: today },
    { nextReview: '2027-02-30' },
    { confirmed: false },
    { note: ' ' },
    { decision: 'other' },
  ])
    assert.equal(save(bad), 'decision');
  assert.equal(save({ owner: 'unknown' }), 'owner');
  data.staffLeaves = [{ start: '2026-12-26T01:00', end: '2026-12-26T16:00', fromRef: other.ref }];
  assert.equal(save({ owner: other.ref }), 'owner');
  assert.equal(save({}, other), 'unavailable');
  data.staffLeaves = [];
  assert.equal(save({ decision: 'defer' }), '');
  assert.equal(save({}), 'unavailable');
  assert.equal(save({ count: 1 }), 'open');
  const first = openCareDecisions(p)[0];
  assert.equal(careDecisionOwner(data, first), actor.ref);
  const next = { previousId: first.id, count: 1, nextReview: '2027-01-10' };
  data.taskAssignments['PLAN-CHECK-' + first.id] = { staffRef: '' };
  assert.equal(careDecisionOwner(data, first), '');
  data.taskAssignments['PLAN-CHECK-' + first.id].staffRef = other.ref;
  assert.equal(save(next), 'owner');
  assert.equal(save(next, other), '');
  assert.equal(save({ ...next, count: 2 }, other), 'unavailable');
  assert.equal(openCareDecisions(p).length, 1);
  assert.equal(openCareDecisions(p)[0].previousId, first.id);
  assert.equal(p.careDecisions.length, 2);
  assert.equal(data.personalCarePlans.length, 0);
  p.archivedAt = now;
  assert.equal(save(next), 'unavailable');
});

test('确认调整时只写入明确给家属的说明，已有反馈与历史完成状态保留，过期表单不产生决定', () => {
  const { data, p, save } = setup();
  assert.equal(reviewPlan(data, p, actor, series, now), '');
  const [plan, otherDay] = data.personalCarePlans;
  const edit = {
    decision: 'adjust',
    planId: plan.id,
    version: planVersion(plan),
    time: '17:15',
    title: plan.title,
    reply: '已调整',
  };
  assert.equal(noteOnPlan(data, p, plan.id, edit.version, '希望晚些', now), true);
  assert.equal(save(edit), 'unavailable');
  assert.equal(p.careDecisions, undefined);
  assert.ok(waitingFeedback(plan));
  edit.version = planVersion(plan);
  assert.equal(save({ ...edit, reply: '' }), 'reply');
  assert.equal(save(edit), '');
  assert.equal(plan.time, '17:15');
  assert.equal(otherDay.time, '16:00');
  assert.equal(plan.feedback.length, 1);
  assert.equal(plan.reviews.at(-1).feedbackId, plan.feedback[0].id);
  assert.equal(plan.reviews.at(-1).reply, '已调整');
  assert.equal(waitingFeedback(plan), null);
  assert.equal(p.careDecisions[0].planId, plan.id);
  assert.ok(!JSON.stringify(plan).includes('团队复核'));
  plan.completed = true;
  assert.equal(
    save({ ...edit, count: 1, previousId: p.careDecisions[0].id, version: planVersion(plan) }),
    'locked',
  );
  assert.equal(p.careDecisions.length, 1);
});
