import { defaultStaffRef, secondStaffRef } from '../features/staff/ownership.js';
import { quickTime, workTime, planCall } from '../features/staff/schedule.js';
import { newCareId, companionNow } from '../core/records.js';
import { demoWorkspace, state } from '../data/store.js';
import { examples } from './patients.js';
import { CRS_R_FIELDS } from '../features/assessments/scoring.js';
import { updatePatientInformationReport } from '../legacy/professional.js';
import { storeInformationDraft } from '../legacy/reports.js';
import { CareCloud } from '../services/demo-cloud.js';

function createScenarios({ t, patientExists, seedSeconds }) {
  // Keep the case scenarios attached to the original nine synthetic patient IDs.
  const demoChecks = {
    'DOC-0002': [
      'SECONDs',
      '对照评估表，确认等级 4 和评估日期。',
      'Check level 4 and the assessment date against the form.',
    ],
    'DOC-0003': [
      'CRS-R',
      '核对最近一次的六项分数，确认总分与原表一致。',
      'Check the six latest subscores and total against the form.',
    ],
    'DOC-0005': [
      'SECONDs',
      '同日有两种量表，请核对 SECONDs 等级是否录在正确的表中。',
      'Both scales were used that day. Check the SECONDs level against the correct form.',
    ],
    'DOC-0007': [
      'CRS-R',
      '目前有两次评分，请对照原表核对第二次的日期和分项。',
      'Two results are on file. Check the date and subscores of the second one.',
    ],
  };
  const demoQuestions = [
    [
      'DOC-0001',
      '请帮我看报告',
      '这周做了 5 次 CRS-R，最近两次是 9 分和 10 分，能帮我找到哪些项目变了吗？',
      'The last two of five CRS-R scores were 9 and 10. Which items changed?',
    ],
    [
      'DOC-0004',
      '请帮我看报告',
      '手里只有脑电图报告和评估表，在哪里能看到脑电图的书面说明？',
      'We have the EEG report and assessment forms. Where can I find the EEG notes?',
    ],
    [
      'DOC-0006',
      '希望工作人员联系我',
      '已经录了 5 次 CRS-R，没找到 SECONDs 表。请回电帮我确认还要准备哪些资料。',
      'Five CRS-R scores are on file. I cannot find the SECONDs form. Please call about what to bring.',
    ],
    [
      'DOC-0008',
      '手表需要帮助',
      '手表刚充完电，戴回去后怎么确认读数已经恢复？',
      'How do I check that readings have resumed after charging the watch?',
    ],
    [
      'DOC-0009',
      '我想问照护问题',
      '上午叫他时睁了两次眼，下午右手动了一下。下次还要记下发生的时间吗？',
      'He opened his eyes twice in the morning and moved his right hand in the afternoon. Should I also log the times?',
    ],
  ];
  function seedDemoTasks() {
    if (!demoWorkspace || state.sampleTasksAdded) return;
    for (const [patientId, [type]] of Object.entries(demoChecks)) {
      const r = state.assessments
        .filter((a) => a.patientId === patientId && a.type === type && a.evidence === type)
        .sort((a, b) => b.date.localeCompare(a.date))[0];
      if (r && !r.reviewer && !r.reviewDate) {
        r.reviewed = false;
        r.sampleCheck = true;
      }
    }
    for (const [patientId, quickTopic, details] of demoQuestions) {
      if (
        !patientExists(patientId) ||
        state.serviceRequests.some((r) => r.patientId === patientId && r.details === details)
      )
        continue;
      state.serviceRequests.push({
        id: newCareId('SRV', state.serviceRequests),
        patientId,
        quickTopic,
        details,
        type: '照护助手转人工',
        localCallback: true,
        // These examples refer to the sample visit, not a submission by a signed-in family.
        date: state.imaging.visits.find((visit) => visit.patientId === patientId)?.date || '',
        notes: quickTopic + ' · ' + details,
        status: '待处理',
        history: [],
        sampleQuestion: true,
        ...(patientId === 'DOC-0004' && !CareCloud.active
          ? { createdAt: workTime(Date.now() - 26 * 3600000) }
          : {}),
      });
    }
    // Only new synthetic workspaces start with example assignments.
    if (!CareCloud.active) {
      const owner = (id, patientId, ref, name) => {
        state.taskAssignments[id] ??= {
          patientId,
          staffRef: ref,
          operator: name,
          updatedAt: workTime(),
        };
      };
      owner('FOLLOW-DOC-0001', 'DOC-0001', defaultStaffRef, '林晓');
      owner('FOLLOW-DOC-0002', 'DOC-0002', secondStaffRef, '周岚');
      owner('WEAR-S-012-1', 'DOC-0012', defaultStaffRef, '林晓');
      for (const row of state.serviceRequests.filter((r) => r.sampleQuestion)) {
        if (row.patientId === 'DOC-0001') owner(row.id, row.patientId, defaultStaffRef, '林晓');
        if (row.patientId === 'DOC-0004') owner(row.id, row.patientId, secondStaffRef, '周岚');
      }
      const review = state.assessments.find((a) => a.sampleCheck && a.patientId === 'DOC-0002');
      if (review) owner(review.id, review.patientId, defaultStaffRef, '林晓');
      const p = state.patients.find((p) => p.id === 'DOC-0006');
      if (p?.status === 'pending' && !p.followUp && p.records.length === 1) {
        const id = planCall(p, {
          at: quickTime('tomorrow'),
          kind: 'callback',
          note: t('家属希望上午联系，确认评估资料。', 'Family prefers a morning call about records.'),
          operator: '周岚',
        });
        if (id) owner(id, p.id, secondStaffRef, '周岚');
      }
    }
    state.sampleTasksAdded = true;
  }
  const checkPrompt = (r) => (r.sampleCheck ? t(...demoChecks[r.patientId].slice(1)) : '');
  function requestDetails(r) {
    const row = r.sampleQuestion && demoQuestions.find((q) => q[0] === r.patientId);
    return row ? t(row[2], row[3]) : r.details;
  }
  function seedRecords() {
    // Seed only the isolated in-memory workspace. No personal data or live integrations.
    const newReports = [];
    if (!state.dailyCareRecords.length)
      examples.forEach(({ patient: patientId }, i) => {
        const visit = state.imaging.visits.find((v) => v.patientId === patientId);
        if (!visit) return;
        const visitId = visit.id,
          date = visit.date;
        const detail = t(
          '上午呼唤时睁眼两次，下午换衣时右手动了一下。',
          'Eyes opened twice when called in the morning. The right hand moved during a change of clothes in the afternoon.',
        );
        state.dailyCareRecords.push({
          id: newCareId('DAILY', state.dailyCareRecords),
          patientId,
          visitId,
          date,
          observation: detail,
          selections: [],
          detail,
          temperature: 36.6,
          source: '家属日常观察',
          createdAt: companionNow(),
        });
        if (i < 8)
          storeInformationDraft({
            patientId,
            visitId,
            source: t('院内书面报告', 'Hospital reports'),
            focus: '',
            clinical: t(
              '脑外伤后第六周，正在住院康复。白天有自发睁眼，持续时间不一。',
              'Week six of inpatient rehabilitation after brain injury. Spontaneous eye opening varies in duration during the day.',
            ),
            pet:
              i < 1
                ? t(
                    'FDG-PET 报告记录双侧额顶叶葡萄糖代谢减低，右侧较明显。',
                    'The FDG-PET report describes reduced glucose metabolism in both frontoparietal regions, more marked on the right.',
                  )
                : '',
            mri:
              i < 2
                ? t(
                    '结构 MRI 可见双侧额叶损伤后改变。静息态 fMRI 显示前后脑区信号同步性降低，部分片段受头动影响。任务态 fMRI 在听故事时记录到双侧听觉区信号变化。',
                    'Structural MRI shows post-injury changes in both frontal lobes. Resting-state fMRI shows reduced synchrony between anterior and posterior regions, with motion in some segments. Task fMRI shows bilateral auditory region signal changes during a spoken story.',
                  )
                : i === 2
                  ? t(
                      '结构 MRI 可见双侧额叶损伤后改变。',
                      'Structural MRI shows post-injury changes in both frontal lobes.',
                    )
                  : '',
            eeg:
              i < 4
                ? t(
                    '脑电图以慢波为主。声音刺激后，部分时段可见短暂的背景节律变化。',
                    'EEG shows predominantly slow activity. Brief changes in background rhythm follow sound stimulation in some trials.',
                  )
                : '',
          });
        const add = (type, date, fields) =>
          state.assessments.push({
            id: newCareId('ASSESS', state.assessments),
            patientId,
            visitId,
            type,
            date,
            ...(i === 0 && date === '2026-11-08' && { time: type === 'CRS-R' ? '10:15' : '11:05' }),
            source: t('专业评估表', 'Assessment form'),
            examiner: t('康复科', 'Rehabilitation team'),
            evidence: type,
            notes: '',
            reviewed: true,
            scores: {},
            score: null,
            index: null,
            ...fields,
          });
        const rows = [
          [1, 1, 2, 1, 0, 2],
          [2, 1, 2, 1, 0, 2],
          [1, 1, 2, 1, 0, 2],
          [2, 2, 2, 1, 0, 2],
          [2, 2, 3, 1, 0, 2],
        ];
        if (i < 7)
          rows.forEach((row, j) => {
            if (i === 6 && j < 3) return;
            add(
              'CRS-R',
              new Date(Date.parse(date) - [6, 5, 3, 1, 0][j] * 86400000).toISOString().slice(0, 10),
              { scores: Object.fromEntries(CRS_R_FIELDS.map(([key], k) => [key, row[k]])) },
            );
          });
        if (i < 5) add('SECONDs', date, { score: 4 });
        newReports.push([patientId, visitId]);
      });
    const upgraded = seedSeconds();
    if (upgraded.length && CareCloud.active) sessionStorage.setItem('care.cloud.pending', '1');
    for (const pair of upgraded) {
      if (!newReports.some(([id]) => id === pair[0])) newReports.push(pair);
    }
    seedDemoTasks();
    for (const [patientId, visitId] of newReports)
      updatePatientInformationReport(patientId, visitId, '家属日常照护记录');
  }
  return { seedRecords, checkPrompt, requestDetails };
}
export { createScenarios };
