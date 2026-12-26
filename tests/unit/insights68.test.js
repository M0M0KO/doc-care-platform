import assert from 'node:assert/strict';
import test from 'node:test';
import { additionalTasks } from '../../src/features/coordination/additional.js';
import { familyUpdates } from '../../src/features/family/updates.js';
import { reviewState, saveInsight } from '../../src/features/insights/review.js';
import { careSummary } from '../../src/features/insights/summary.js';
const at = '2026-12-26T10:30',
  t = (a) => a;
const staff = [
  { ref: 'a', name: '甲' },
  { ref: 'b', name: '乙' },
];
function seed() {
  const p = { id: 'A', records: [], status: 'done', milestones: [] };
  const data = {
    patients: [p, { id: 'B', records: [] }],
    taskAssignments: {},
    personalCarePlans: [],
    dailyCareRecords: [],
    assessments: [],
    serviceRequests: [],
    imaging: { visits: [] },
  };
  const review = () => ({
    revision: reviewState(data, p).revision,
    note: '内部意见',
    share: false,
    confirmed: true,
  });
  const submit = (v = review(), actor = staff[0]) => saveInsight(data, p.id, actor, staff, v, at);
  const tasks = () => additionalTasks(data, at).filter((r) => r.careKind === 'synthesis');
  return { data, p, review, submit, tasks };
}
test('首次复核不凭空产生待办，后续多种变化合并、转派并重新核实', () => {
  const { data, p, review, submit, tasks } = seed();
  const old = review();
  assert.deepEqual(tasks(), []);
  assert.equal(submit(), '');
  assert.equal(submit(old), 'stale');
  data.dailyCareRecords.push({ patientId: 'B', date: '2026-12-15' });
  assert.deepEqual(tasks(), []);
  data.dailyCareRecords.push({ patientId: 'A', date: '2026-12-15' });
  const initial = review();
  data.assessments.push({
    patientId: 'A',
    id: 'n',
    type: 'SECONDs',
    score: 0,
    date: '2026-12-14',
    reviewed: true,
  });
  const [r] = tasks();
  assert.equal(tasks().length, 1);
  assert.deepEqual(r.changed, ['care', 'scales']);
  assert.equal(submit(initial), 'stale');
  const prior = review();
  data.taskAssignments[r.id] = { staffRef: 'b' };
  assert.equal(submit(prior), 'stale');
  assert.equal(submit(), 'owner');
  assert.equal(submit(review(), staff[1]), '');
  assert.equal(tasks().length, 0);
  p.wearable = { history: [{ at }] };
  p.milestones.push({ date: at });
  data.imaging.visits.push({ id: 'v', patientId: p.id, date: '2026-12-15' });
  assert.deepEqual(reviewState(data, p).changed, ['records', 'band', 'follow']);
  assert.deepEqual(reviewState(data, p).changedVisits, [{ id: 'v', date: '2026-12-15' }]);
});
test('只向本人的家属分享明确勾选的说明，拒绝休假、归档、无权限提交', () => {
  const { p, data, submit, review } = seed();
  const shared = { ...review(), brief: '请核对清单' };
  assert.equal(submit(shared), 'review');
  shared.share = true;
  data.staffLeaves = [{ fromRef: 'a', start: '2026-12-26T10:00', end: '2026-12-26T18:00' }];
  assert.equal(submit(shared), 'access');
  data.staffLeaves = [];
  assert.equal(submit(shared, { ref: 'not-staff' }), 'access');
  p.archivedAt = at;
  assert.equal(submit(shared), 'access');
  delete p.archivedAt;
  assert.equal(submit(shared), '');
  assert.equal(familyUpdates(data, 'B', t).length, 0);
  const visible = familyUpdates(data, 'A', t);
  assert.equal(visible[0].body, shared.brief);
  assert.doesNotMatch(JSON.stringify(visible), /内部意见/);
});
test('无检查或手环时仍可回顾照护，不把未核对、异人分数或未审通话纳入比较', () => {
  const { p, data } = seed();
  data.assessments = ['2026-12-14', '2026-12-14', '2026-12-16'].map((date, i) => ({
    patientId: p.id,
    type: 'SECONDs',
    date,
    score: i,
    reviewed: i < 2,
  }));
  data.assessments.push({
    patientId: 'B',
    type: 'SECONDs',
    date: '2026-12-18',
    score: 8,
    reviewed: true,
  });
  p.records = [
    {
      patientId: p.id,
      volunteerRef: 'v',
      result: 'contacted',
      review: { status: 'pending' },
      date: '2026-12-18',
    },
  ];
  const { cards } = careSummary(data, p, 'none', t, at);
  assert.match(cards[0].lines[0], /今日清单/);
  assert.match(cards[1].lines[0], /0 分.*1 分.*先后未定/);
  assert.doesNotMatch(cards[1].lines[0], /→|2 分|8 分/);
  assert.match(cards[3].lines[0], /未找到/);
  assert.match(cards[4].lines[0], /暂无已核实/);
});

test('未超警戒时间的手环记录和家属追问都能触发复核，普通审计记录不会重复触发', () => {
  const { data, p, submit, tasks } = seed();
  data.serviceRequests.push({ id: 's', patientId: p.id, status: '处理中', history: [], questions: [] });
  assert.equal(submit(), '');
  data.careEvents = [
    { patientId: p.id, type: 'record-change' },
    { patientId: 'B', deviceId: 'b', type: 'missing' },
  ];
  assert.deepEqual(tasks(), []);
  data.careEvents.push({ patientId: p.id, type: 'removed', deviceId: 'a', date: at, minutes: 10 });
  assert.deepEqual(tasks()[0].changed, ['band']);
  assert.match(careSummary(data, p, 'none', t, at).cards[3].lines.join(' '), /摘下.*10 分钟/);
  data.serviceRequests[0].questions.push({ date: at, notes: '追问' });
  assert.deepEqual(tasks()[0].changed, ['care', 'band']);
});
