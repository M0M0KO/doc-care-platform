import test from 'node:test';
import assert from 'node:assert/strict';
import { agentDefinitions, defaultAgents } from '../../scripts/care-agents.mjs';
import { prepareAgent } from '../../scripts/agent-policy.mjs';
import { initialState } from '../../src/data/defaults.js';
import { familySamples } from '../../src/demo/family-records.js';
import { seedTeamActivity } from '../../src/demo/team-activity.js';
import { demoPatients, demoContext } from '../../src/features/agents/demo-context.js';
import { purpose, questions } from '../../src/features/agents/agent-purpose.js';
import { containsPrivateData } from '../../src/features/assistant/care-boundary.js';

const hidden = '无关自填内容';
const date = '2026-12-27T16:00';

function fixture(t) {
  t.mock.method(Date, 'now', () => Date.parse(date + '+08:00'));
  const data = initialState();
  data.sampleTasksAdded = true;
  for (let i = 0; i < 9; i++) {
    const { patientId, id: visitId, date } = data.imaging.visits[i];
    const own = { patientId, visitId, date };
    data.dailyCareRecords.push({
      ...own,
      id: 'DAILY-000' + (i + 1),
      source: '家属日常观察',
      detail: familySamples.observation[0],
      temperature: 36.6,
      notes: hidden,
    });
    if (i < 8)
      data.informationDrafts.push({
        ...own,
        source: '院内书面报告',
        clinical: familySamples.clinical[0],
        eeg: i < 4 ? familySamples.eeg[0] : '',
        pet: i === 0 ? familySamples.pet[0] : '',
        mri: i < 2 ? familySamples.mriFull[0] : i === 2 ? familySamples.mri[0] : '',
        focus: hidden,
      });
    if (i < 7)
      data.assessments.push({
        ...own,
        type: 'CRS-R',
        reviewed: true,
        examiner: hidden,
        notes: hidden,
        scores: { auditory: 2, visual: 2, motor: 3, oromotor: 1, communication: 0, arousal: 2 },
      });
  }
  seedTeamActivity(data, date);
  return data;
}

function context(data, index, id, scopes = agentDefinitions[id].scopes, language = 'zh') {
  const visit = data.imaging.visits[index - 1];
  return demoContext(data, visit.patientId, visit.id, id, scopes, language);
}
const populated = (value) => Object.values(value).some((lines) => lines.length);

test('24 位演示患者和全部 16 个智能体按已授权范围试用，两种语言均能通过实际网关的校验', (t) => {
  const data = fixture(t);
  const patients = demoPatients(data);
  assert.equal(patients.length, 24);
  const initial = structuredClone(data);
  const grant = { agents: defaultAgents() };
  for (const language of ['zh', 'en']) {
    const translate = (zh, en) => (language === 'zh' ? zh : en);
    const counts = {};
    for (const [id, def] of Object.entries(agentDefinitions)) {
      assert.ok(purpose(id, translate).trim());
      counts[id] = 0;
      for (const [i, patient] of patients.entries()) {
        const records = context(data, i + 1, id, def.scopes, language);
        if (!populated(records)) continue;
        counts[id]++;
        for (const prompt of questions[id] ?? [['', '']]) {
          const request = { context: records, question: translate(...prompt), language };
          if (id !== 'family') request.id = id;
          const op = id === 'family' ? 'family' : 'agent';
          const result = prepareAgent(op, request, grant);
          assert.ok(result.task, id + ' ' + patient.id);
          const outgoing = result.task.messages[1].content;
          assert.equal(containsPrivateData(outgoing), false);
          assert.doesNotMatch(outgoing, /无关自填内容|DOC-|VIS-|CALL-|王建国|李秀兰|林晓|周岚|许安/);
        }
      }
    }
    assert.deepEqual(counts, {
      staff: 24,
      clinical: 24,
      scales: 7,
      wearable: 12,
      eeg: 2,
      structural: 1,
      functional: 2,
      diffusion: 1,
      pet: 1,
      handover: 24,
      combined: 24,
      professional: 24,
      brief: 24,
      outline: 1,
      callnote: 2,
      family: 12,
    });
  }
  assert.deepEqual(data, initial);
});

test('冒用编号、重复身份、归档和跨档案访视都不可用于试用', (t) => {
  const data = fixture(t);
  const p = data.patients[0];
  const scopes = agentDefinitions.staff.scopes;
  assert.deepEqual(demoContext(data, p.id, data.imaging.visits[1].id, 'staff', scopes), {});
  assert.deepEqual(context(data, 1, '__proto__', scopes), {});
  data.patients.push({ ...p, id: 'DOC-0025' });
  assert.equal(demoPatients(data).length, 24);
  data.patients.push({ ...p });
  assert.equal(demoPatients(data).length, 23);
  assert.deepEqual(context(data, 1, 'pet'), {});
  data.patients.pop();
  p.archivedAt = date;
  assert.equal(demoPatients(data).length, 23);
  assert.deepEqual(context(data, 1, 'family'), { report: [], care: [], watch: [] });
  delete p.archivedAt;
  p.records[0].text = hidden;
  assert.equal(demoPatients(data).length, 23);
  assert.deepEqual(context(data, 1, 'staff'), {});
  data.imaging.visits.push({ ...data.imaging.visits[1] });
  assert.deepEqual(context(data, 2, 'outline'), {});
});

test('缺少报告时仅给出登记事实，未核对的检查、其他访视和新增自由文本不进入试用', (t) => {
  const data = fixture(t);
  assert.match(context(data, 1, 'pet').pet[0], /FDG-PET/);
  assert.deepEqual(context(data, 2, 'pet'), {});
  assert.deepEqual(context(data, 1, 'pet', ['clinical', 'scales']), {});
  assert.deepEqual(context(data, 1, 'staff', ['scales']), context(data, 1, 'scales'));
  assert.deepEqual(context(data, 1, 'staff', []), {});
  assert.match(context(data, 10, 'diffusion').diffusion[0], /模拟质控/);
  assert.deepEqual(context(data, 24, 'staff'), {
    clinical: ['2026-11-11 · 初次登记 · 机构照护 · 仅有登记信息，未提供已核对的病历摘要'],
  });
  assert.deepEqual(context(data, 24, 'family'), { report: [], watch: [], care: [] });
  const p = data.patients[23];
  p.setting = hidden;
  assert.doesNotMatch(context(data, 24, 'clinical').clinical[0], /无关自填内容/);
  data.imaging.visits.push({ patientId: p.id, id: 'new-visit', date: '2026-12-10' });
  assert.deepEqual(demoContext(data, p.id, 'new-visit', 'clinical', ['clinical']), {});
  data.informationDrafts[0].pet += hidden;
  assert.deepEqual(context(data, 1, 'pet'), {});
  data.dailyCareRecords[0].detail = hidden;
  data.dailyCareRecords[0].selections = [hidden];
  data.dailyCareRecords[1].temperature = 40.1;
  data.informationReports.push({
    patientId: 'DOC-0001',
    visitId: data.imaging.visits[0].id,
    referenceDate: data.imaging.visits[0].date,
    sources: [{ group: 'pet', text: hidden }],
  });
  const family = context(data, 1, 'family', ['care', 'report', 'clinical']);
  assert.deepEqual(family.watch, []);
  assert.match(family.report.join(' '), /仅目录.*PET/);
  assert.match(family.care.join(' '), /36\.6/);
  assert.doesNotMatch(JSON.stringify(family), /40\.1|无关自填内容|FDG-PET/);
});

test('志愿者试用分开当前受派提纲与上轮审核通过的通话，不发送补充自由文本或工作人员任务', (t) => {
  const data = fixture(t);
  assert.deepEqual(context(data, 1, 'outline'), {});
  assert.deepEqual(context(data, 2, 'outline', ['notes']), {});
  assert.match(context(data, 2, 'outline').prompts[0], /计划随访/);
  assert.deepEqual(context(data, 13, 'callnote'), {});
  const p = data.patients[1];
  const call = p.records.find((r) => r.volunteerRef);
  assert.match(context(data, 2, 'callnote', ['notes']).notes[0], /居家照护/);
  call.notes = hidden;
  call.text = hidden;
  call.review.history.at(-1).note = hidden;
  const result = context(data, 2, 'callnote');
  assert.deepEqual(Object.keys(result), ['survey']);
  assert.match(result.survey.join(' '), /家中.*没有明显变化/);
  assert.doesNotMatch(result.survey.join(' '), /无关自填内容|未问/);
  assert.deepEqual(context(data, 2, 'callnote', ['notes']), {});
  call.review.status = 'pending';
  assert.deepEqual(context(data, 2, 'callnote'), {});
  assert.deepEqual(context(data, 2, 'outline'), {});
  call.review.status = 'approved';
  p.volunteerScope = { [call.volunteerRef]: false };
  assert.deepEqual(context(data, 2, 'outline'), {});
  assert.deepEqual(context(data, 2, 'callnote'), {});
});
