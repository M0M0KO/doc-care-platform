// Short, task-specific descriptions serve both the directory and the active selection.
const tasks = {
  staff: [
    '按问题查找记录，列出有依据的变化、日期和缺少的资料。',
    'Answer a question with dated observations and identify gaps in the record.',
  ],
  clinical: [
    '按时间整理病史、已记录的干预和照护观察，标出还要核实的内容。',
    'Put history, interventions and care observations in order, and flag details to check.',
  ],
  scales: [
    '对照历次 CRS-R 和 SECONDs 评估，分开列出总分、分项和行为变化。',
    'Compare CRS-R and SECONDs scores, individual items and observed behaviour over time.',
  ],
  wearable: [
    '汇总手环佩戴时段和缺测情况，对照照护记录核实时间。',
    'Check wear time and gaps against the care log.',
  ],
  eeg: [
    '整理脑电报告中的检查时间、记录结果和影响判读的因素。',
    'Summarise the EEG date, reported findings and recording limitations.',
  ],
  structural: [
    '整理结构 MRI 报告描述的部位、所见及待核对之处。',
    'Summarise locations and findings described in the structural MRI report.',
  ],
  functional: [
    '区分静息态和任务态 fMRI，分别列出已记录的结果和检查限制。',
    'Separate resting and task fMRI findings and note limitations.',
  ],
  diffusion: [
    '整理弥散 MRI 报告和已核对指标，标明采集日期和缺项。',
    'List dated diffusion MRI findings, reviewed measures and gaps.',
  ],
  pet: [
    '摘录 PET 报告中的检查日期、代谢描述和比较依据。',
    'Extract the PET date, reported metabolism and basis for comparison.',
  ],
  handover: [
    '把近期变化、未完成任务、下次联系和待核实问题整理成交班单。',
    'Turn changes, open tasks, next contacts and questions into a handover.',
  ],
  combined: [
    '对照检查、量表和照护记录，列出一致之处、时间差和缺失资料。',
    'Compare findings, assessments and care observations across dates.',
  ],
  professional: [
    '起草供医生复核的访视报告，逐项注明来源、发现和局限。',
    'Draft a visit report for clinical review with sources, findings and limitations.',
  ],
  brief: [
    '把已核对的变化写成家属易读的简报草稿，列出可向团队询问的问题。',
    'Draft a plain-language brief with questions a family can ask the team.',
  ],
  family: [
    '用家属可见的报告、手环和照护记录回答问题，说明哪些情况还不清楚。',
    'Answer family questions using shared reports, watch summaries and care records.',
  ],
  outline: [
    '把已分配的随访任务改写成三至五个电话提问，提醒哪些问题要交给工作人员。',
    'Turn an assigned call into three to five questions and flag issues for staff.',
  ],
  callnote: [
    '按本次通话记录整理接通情况、家属反馈、下次联系和待转交问题。',
    'Summarise contact, family feedback, the next call and items to pass to staff.',
  ],
};
export function purpose(id, t) {
  return t(...tasks[id]);
}

export const questions = {
  staff: [
    ['请概括记录到的变化和缺失信息。', 'Summarise changes and missing information.'],
    ['下次随访需要核对哪些记录？', 'Which records should we check at the next follow-up?'],
    [
      '哪些资料能相互印证，哪些采集时间不同？',
      'Which findings agree, and which were recorded at different times?',
    ],
  ],
  family: [
    ['最近记录了哪些变化？', 'What has changed in the latest records?'],
    ['手环有哪些时段没有记录？', 'When are watch readings missing?'],
    ['下次和工作人员沟通时，可以问哪些问题？', 'What could I ask the team next time?'],
  ],
};
