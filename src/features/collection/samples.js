import { defaultStaffRef, secondStaffRef } from '../staff/ownership.js';

// Only the original demo visit with its matching synthetic observation is eligible.
// Never insert sample records into the clinical, imaging or assessment source arrays.
export function collectionSample(data, patient, visit, draft) {
  // A separate synthetic acquisition, independent of the original nine histories.
  if (
    data.sampleTasksAdded === true &&
    patient.id === 'DOC-0010' &&
    visit.id === 'VIS-DOC-0010-01' &&
    visit.date === '2026-11-17' &&
    patient.enrolled === visit.date &&
    patient.records?.[0]?.text === '完成演示档案登记与资料授权记录'
  ) {
    const scans = {
      t1: ['13:00', '13:06'],
      t2: ['13:08', '13:13'],
      diffusion: ['13:15', '13:26'],
      rest: ['13:28', '13:38'],
      asl: ['13:40', '13:46'],
    };
    return {
      rows: Object.fromEntries(
        Object.entries(scans).map(([key, [start, end]]) => [
          key,
          {
            plan: 'required',
            start: visit.date + 'T' + start,
            end: visit.date + 'T' + end,
            raw: true,
            derived: true,
            qc: 'pass',
            presetScan: true,
          },
        ]),
      ),
    };
  }
  const index = Number(patient.id.slice(-1));
  if (
    !data.sampleTasksAdded ||
    !/^DOC-000[1-9]$/.test(patient.id) ||
    visit.id !== 'VIS-' + patient.id + '-01' ||
    visit.date !== '2026-11-' + String(7 + index).padStart(2, '0') ||
    patient.enrolled !== visit.date ||
    patient.records?.[0]?.text !== '完成演示档案登记与资料授权记录' ||
    !data.dailyCareRecords?.some(
      (r) =>
        r.patientId === patient.id &&
        r.visitId === visit.id &&
        r.date === visit.date &&
        r.id === 'DAILY-000' + index &&
        r.source === '家属日常观察' &&
        [
          '上午呼唤时睁眼两次，下午换衣时右手动了一下。',
          'Eyes opened twice when called in the morning. The right hand moved during a change of clothes in the afternoon.',
        ].includes(r.detail),
    )
  )
    return null;
  if (
    index < 9 &&
    ![
      '脑外伤后第六周，正在住院康复。白天有自发睁眼，持续时间不一。',
      'Week six of inpatient rehabilitation after brain injury. Spontaneous eye opening varies in duration during the day.',
    ].includes(draft?.clinical)
  )
    return null;

  const day = (delta) => new Date(Date.parse(visit.date) + delta * 86400000).toISOString().slice(0, 10);
  const span = (delta, start, end) => ({
    start: day(delta) + 'T' + start,
    end: day(delta) + 'T' + end,
  });
  const follow = (reason, owner, due) => ({ plan: 'required', reason, owner, due, task: true });
  const rows = {};
  if (index === 9) {
    if (!draft?.clinical)
      rows.clinical = follow('仅有家属观察，确认是否有出院小结。', defaultStaffRef, day(5));
    return { rows };
  }

  // These are explicitly fictional collection cards. The report text and scores
  // continue to come from the original nine cases, never from these supplements.
  const clinical = {
    etiology: '外伤性脑损伤',
    mechanism: ['交通事故', '跌倒', '高处跌落', '碰撞伤'][index - 1] || '',
    onsetDate: index <= 4 ? day(-38) : '',
    careSetting: patient.setting,
    history: index === 1 ? '伤后第六周，白天间歇睁眼，已转入康复科。' : '',
    medication: index === 1 ? '本次用药清单见转科记录。' : '',
    sedation: index === 1 ? '评估时未记录持续镇静。' : '',
    intervention: index === 1 ? '已登记床旁康复训练时段。' : '',
  };
  rows.clinical = { plan: 'required', date: visit.date, qc: index <= 4 ? 'pass' : 'pending' };
  if (index <= 7) rows['CRS-R'] = { plan: 'required' };
  if (index <= 5) rows.SECONDs = { plan: 'required' };

  if (index <= 4 && /^(脑电图以慢波为主|EEG shows predominantly slow activity)/.test(draft.eeg)) {
    rows.eeg = {
      plan: 'required',
      ...span(-1, '09:10', '09:40'),
      raw: index <= 2,
      qc: index <= 2 ? 'pass' : 'pending',
    };
    if (index === 4)
      Object.assign(rows.eeg, follow('已有脑电报告，请核对原始记录能否补交。', secondStaffRef, day(6)));
  }
  if (
    index <= 3 &&
    /^(结构 MRI 可见双侧额叶损伤后改变|Structural MRI shows post-injury changes)/.test(draft.mri)
  ) {
    // The source describes a structural study, without identifying T1 or T2.
    rows.mri = {
      plan: 'required',
      ...span(-2, '13:30', '13:42'),
      raw: index === 1,
      qc: 'pending',
      note: '结构像序列待核对。',
    };
    if (
      index <= 2 &&
      /静息态 fMRI|Resting-state fMRI/.test(draft.mri) &&
      /任务态 fMRI|Task fMRI/.test(draft.mri)
    ) {
      rows.rest = {
        plan: 'required',
        ...span(-2, '13:45', '13:55'),
        raw: index === 1,
        derived: index === 1,
        note: '书面报告提及部分片段受头动影响，需复核原始序列。',
      };
      rows.task = {
        plan: 'required',
        ...span(-2, '14:00', '14:12'),
        raw: index === 1,
        qc: index === 1 ? 'pass' : 'pending',
      };
    }
  }
  if (index === 1 && /^(FDG-PET 报告记录|The FDG-PET report describes)/.test(draft.pet))
    rows.pet = { plan: 'required', ...span(-3, '10:20', '10:40'), raw: true, derived: true, qc: 'pass' };
  if (index === 2 && !draft.pet)
    rows.pet = follow('尚未提供 PET 资料，先确认是否做过检查。', defaultStaffRef, day(7));
  if (index === 3) {
    rows.rest = { plan: 'required', plannedAt: day(8) + 'T15:00' };
    rows.task = { plan: 'skip', reason: '本次未安排任务态采集。' };
  }
  if (index === 5 && !draft.eeg) rows.eeg = { plan: 'optional', reason: '外院脑电记录尚未确认。' };
  if (index === 6) rows.SECONDs = follow('核实是否留有 SECONDs 评估表。', secondStaffRef, day(4));
  if (index === 7) rows['CRS-R'].note = '本次已有两份评分记录，核对其他日期的评估表。';
  if (index === 8) rows['CRS-R'] = { plan: 'required', plannedAt: day(5) + 'T10:30' };
  return { rows, clinical };
}
