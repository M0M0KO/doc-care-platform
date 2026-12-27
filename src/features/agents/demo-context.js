import { agentDefinitions } from '../../../scripts/care-agents.mjs';
import { containsPrivateData } from '../assistant/care-boundary.js';
import { buildFamilyContext } from '../assistant/family-context.js';
import { assignedCaller, volunteerSample, waitingContact } from '../coordination/work.js';
import { appointment, eligible, scheduledTime, timelineStamp, workTime } from '../staff/schedule.js';
import { callPrompts, guideQuestion } from '../volunteer/guide.js';
import { surveyText } from '../volunteer/survey.js';
import { onePatient } from '../wearable/devices.js';
import { patientContext } from './patient-context.js';
import { clinicalValue } from './samples.js';

// Match the original 24 records, including the four that repeat the first enrolment dates.
// An identifier alone does not make a newly registered or restored file a demo case.
function original(data, id) {
  if (typeof id !== 'string' || !/^DOC-00(0[1-9]|1\d|2[0-4])$/.test(id)) return;
  const p = onePatient(data, id);
  const date = '2026-11-' + String(8 + ((Number(id.slice(-2)) - 1) % 20)).padStart(2, '0');
  if (
    p &&
    !p.archivedAt &&
    p.enrolled === date &&
    p.records?.[0]?.date === date &&
    p.records[0].text === '完成演示档案登记与资料授权记录'
  )
    return p;
}

export function demoPatients(data) {
  return data.patients.filter((p) => original(data, p.id));
}

function family(data, patient, visit, scopes) {
  const patientId = patient.id,
    visitId = visit.id;
  const report = data.informationReports.findLast(
    (r) => r.patientId === patientId && r.visitId === visitId,
  );
  // Project the selected file through the family view without changing the signed-in role,
  // the selected file, any account binding or the actual family model's access checks.
  const now = workTime(),
    today = now.slice(0, 10);
  const sameFile = (r) => r.patientId === patientId && (!r.visitId || r.visitId === visitId);
  const plans = (data.personalCarePlans || []).filter((r) => sameFile(r) && r.date === today);
  const snapshot = { ...data, personalCarePlans: plans, portal: { mode: 'family', patientId, visitId } };
  const values = buildFamilyContext(snapshot, { patient, visit, report }, now);
  // The family checklist always renders a default observation prompt. Do not
  // count the prompt alone as a recorded observation on an empty chart.
  if (
    !plans.length &&
    !patient.dailyCare?.some((d) => d.date === today && (d.items?.length || d.observationAt)) &&
    !data.dailyCareRecords?.some(
      (r) => sameFile(r) && r.date?.length === 10 && timelineStamp(r.date) === r.date && r.date <= today,
    )
  )
    values.care = [];
  return Object.fromEntries(
    agentDefinitions.family.scopes.map((key) => [
      key,
      scopes.includes(key)
        ? values[key].filter((line) => line.length <= 160 && !containsPrivateData(line))
        : [],
    ]),
  );
}

function volunteer(data, p, visit, visits, id, scopes, t) {
  if (!eligible(p)) return {};
  const assigned = p.volunteerScope?.[volunteerSample] ?? ['DOC-0001', 'DOC-0002'].includes(p.id);
  if (!assigned) return {};
  const who = { ref: volunteerSample, assigned: [p.id] };
  // Phone work is linked to a patient, sometimes without a visit ID. In that case
  // show a call only against its most recent visit, never for every visit in the file.
  const inVisit = (at, visitId) =>
    visitId
      ? visitId === visit.id
      : at >= visit.date && !visits.some((v) => v !== visit && v.date >= visit.date && v.date <= at);
  if (id === 'outline') {
    const plan = appointment(p);
    if (
      !plan?.at ||
      !inVisit(plan.at, p.followUp?.visitId) ||
      !assignedCaller(data, p, who) ||
      waitingContact(p)
    )
      return {};
    const questions = callPrompts(data, p, who)
      .filter(
        (q) =>
          (q.kind !== 'phase' || Number.isSafeInteger(q.months)) &&
          (q.kind !== 'band' || (q.end && timelineStamp(q.end) === q.end)),
      )
      .map((q) => guideQuestion(q, t));
    const fallback = t(
      '询问近期照护安排、需要的帮助和下次方便联系的时间。',
      'Ask about recent care arrangements, support needs and a convenient time to call.',
    );
    return {
      prompts: [
        t('计划随访（北京时间）', 'Planned follow-up (UTC+8)') + ' · ' + scheduledTime(plan.at),
        ...(questions.length ? questions : [fallback]),
      ].slice(0, 10),
    };
  }
  const outcomes = {
    contacted: ['已接通', 'Reached'],
    unreachable: ['未接通', 'No answer'],
    retry: ['约好回拨', 'Call back'],
  };
  const call = p.records.findLast((r) => {
    const task = data.taskAssignments?.[r.taskId];
    return (
      r.callId &&
      r.patientId === p.id &&
      r.volunteerRef === who.ref &&
      task?.patientId === p.id &&
      task.volunteer?.ref === who.ref &&
      r.review?.status === 'approved' &&
      Object.hasOwn(outcomes, r.result) &&
      timelineStamp(r.date) &&
      inVisit(timelineStamp(r.date), r.visitId)
    );
  });
  if (!call) return {};
  const result = {};
  if (scopes.includes('survey')) {
    result.survey = [
      scheduledTime(call.date) + ' · ' + t(...outcomes[call.result]),
      surveyText(call, t),
    ].filter(Boolean);
  }
  // Only the exact preloaded phrase from this round can be previewed as a note.
  // Never forward an edited note, a free-text correction or an internal referral.
  const notes = {
    'DOC-0001': [
      '家属确认仍在机构照护，近期情况平稳。',
      'Family confirmed facility care and a stable recent situation.',
    ],
    'DOC-0002': ['家属接听，已核对居家照护情况。', 'A family member answered and confirmed home care.'],
  }[p.id];
  if (
    scopes.includes('notes') &&
    notes &&
    call.callId === 'CALL-' + p.id + '-prior' &&
    call.notes === notes[0]
  )
    result.notes = [t(...notes)];
  return result;
}

// Non-family endpoints reject empty groups. Family Q&A requires all three
// keys and an empty array for every unapproved or unavailable category.
export function demoContext(data, patientId, visitId, agentId, scopes, lang = 'zh') {
  const empty = agentId === 'family' ? { report: [], watch: [], care: [] } : {};
  if (typeof agentId !== 'string' || !Object.hasOwn(agentDefinitions, agentId) || !Array.isArray(scopes))
    return empty;
  const def = agentDefinitions[agentId];
  const allowed = def.scopes.filter((s) => scopes.includes(s));
  const p = original(data, patientId);
  if (!p || !allowed.length || !visitId) return empty;
  const visits = data.imaging.visits.filter((v) => v.patientId === p.id);
  const selected = visits.filter((v) => v.id === visitId);
  const visit = selected[0];
  if (selected.length !== 1 || visit.date?.length !== 10 || timelineStamp(visit.date) !== visit.date)
    return empty;
  const t = (zh, en) => (lang === 'en' ? en : zh);
  if (def.role === 'family') return family(data, p, visit, allowed);
  if (def.role === 'volunteer') return volunteer(data, p, visit, visits, agentId, allowed, t);
  const context = patientContext(data, p.id, visit.id, allowed, lang);
  // Sparse files have an actual enrolment record, not a reviewed clinical report.
  // Do not fill missing specialty results or later visits with example findings.
  if (
    allowed.includes('clinical') &&
    !context.clinical &&
    visit.id === 'VIS-' + p.id + '-01' &&
    visit.date === p.enrolled
  ) {
    context.clinical = [
      [
        visit.date,
        t('初次登记', 'Initial registration'),
        ['机构照护', '居家照护'].includes(p.setting) && clinicalValue(p.setting, t),
        t(
          '仅有登记信息，未提供已核对的病历摘要',
          'Registration only. No reviewed clinical summary provided.',
        ),
      ]
        .filter(Boolean)
        .join(' · '),
    ];
  }
  return context;
}
