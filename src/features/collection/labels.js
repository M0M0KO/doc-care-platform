const names = {
  clinical: ['临床信息', 'Clinical history'],
  'CRS-R': ['CRS-R', 'CRS-R'],
  SECONDs: ['SECONDs', 'SECONDs'],
  eeg: ['脑电图 EEG', 'EEG'],
  t1: ['结构 MRI · T1', 'Structural MRI · T1'],
  t2: ['结构 MRI · T2 / FLAIR', 'Structural MRI · T2 / FLAIR'],
  rest: ['静息态 fMRI', 'Resting-state fMRI'],
  task: ['任务态 fMRI', 'Task fMRI'],
  diffusion: ['弥散 MRI · DWI / DTI', 'Diffusion MRI · DWI / DTI'],
  asl: ['灌注 MRI · ASL', 'Perfusion MRI · ASL'],
  mri: ['MRI · 序列待确认', 'MRI · sequence unknown'],
  other: ['其他 MRI', 'Other MRI'],
  pet: ['PET', 'PET'],
};
export const collectionName = (key, t) => (names[key] ? t(...names[key]) : key);
export const categories = [
  ['raw', '原始数据', 'Raw data'],
  ['report', '书面报告', 'Written report'],
  ['derived', '分析结果', 'Derived results'],
];
export const plans = [
  ['unknown', '未指定', 'Unspecified'],
  ['required', '计划采集', 'Planned'],
  ['optional', '按需采集', 'Optional'],
  ['skip', '本次不适用', 'Not applicable'],
];
export const checks = [
  ['pending', '待核对', 'Pending'],
  ['pass', '已核对', 'Checked'],
  ['fail', '未通过', 'Failed'],
];
const statuses = {
  ready: ['已核对', 'Checked'],
  pending: ['待核对', 'Pending review'],
  missing: ['待补资料', 'Missing'],
  planned: ['已安排', 'Scheduled'],
  empty: ['未登记', 'No entry'],
  skipped: ['不适用', 'Not applicable'],
};
export function rowStatus(r, t) {
  return r.qc === 'fail' ? t('质控未通过', 'QC failed') : t(...statuses[r.status]);
}
export const needsAttention = (r) => r.task || r.status === 'pending' || r.status === 'missing';
export const contextFields = [
  ['etiology', '具体病因', 'Etiology'],
  ['mechanism', '损伤机制', 'Mechanism of injury'],
  ['onsetDate', '发病 / 受伤日期', 'Onset / injury date'],
  ['careSetting', '照护地点', 'Care setting'],
  ['medication', '用药及变更', 'Medication and changes'],
  ['sedation', '镇静情况', 'Sedation'],
  ['intervention', '干预措施及时间', 'Interventions and timing'],
  ['complications', '合并情况', 'Complications'],
  ['history', '病程与照护要点', 'Clinical course and care notes'],
];
export function dateGap(value, base) {
  return value && base && Number.isFinite(Date.parse(value) - Date.parse(base))
    ? Math.round((Date.parse(value) - Date.parse(base)) / 86400000)
    : null;
}
export function offsetLabel(days, t) {
  if (days == null) return '';
  if (days === 0) return t('访视当天', 'Visit day');
  const count = Math.abs(days);
  return days < 0
    ? t(`访视前 ${count} 天`, `${count} d before visit`)
    : t(`访视后 ${count} 天`, `${count} d after visit`);
}
