const CRS_R_FIELDS = [
  ['auditory', '听觉', 4],
  ['visual', '视觉', 5],
  ['motor', '运动', 6],
  ['oromotor', '口部运动／言语', 3],
  ['communication', '交流', 2],
  ['arousal', '觉醒', 3],
];
function completeCrsr(scores) {
  return CRS_R_FIELDS.every(
    ([key, , max]) => Number.isInteger(scores?.[key]) && scores[key] >= 0 && scores[key] <= max,
  );
}
function assessmentTotal(record) {
  if (record.type === 'CRS-R')
    return completeCrsr(record.scores)
      ? CRS_R_FIELDS.reduce((sum, [key]) => sum + record.scores[key], 0)
      : null;
  return Number.isInteger(record.score) && record.score >= 0 && record.score <= 8 ? record.score : null;
}

export { assessmentTotal, CRS_R_FIELDS, completeCrsr };
