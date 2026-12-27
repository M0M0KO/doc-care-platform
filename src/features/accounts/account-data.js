import { scaleArt } from '../../ui/scale-art.js';
import { getCollection } from '../collection/model.js';
import { activeBinding, equipment, onePatient, validLink } from '../wearable/devices.js';

// Use the same visit records as the collection board. A booking, a missing-data
// task or a file name alone does not mean that the test result is available.
function recordedTypes(data, patient) {
  const types = new Set();
  for (const visit of data.imaging.visits) {
    if (visit.patientId !== patient.id) continue;
    const collection = getCollection(data, patient.id, visit.id);
    for (const row of collection?.rows || []) {
      if (row.available) types.add(row.key);
    }
  }
  return types;
}

export function accountData(data, patientId, { t, h, pic }, patientLabel = patientId) {
  const patient = onePatient(data, patientId);
  const items = [];
  if (patient) {
    const types = recordedTypes(data, patient);
    const add = (art, label) => items.push(`<li>${art}<span>${label}</span></li>`);
    if (types.has('clinical')) add(pic('note'), t('病历', 'Clinical notes'));
    if (types.has('eeg')) add(pic('eeg'), 'EEG');
    if (['mri', 't1', 't2', 'other'].some((k) => types.has(k))) add(pic('mri'), 'MRI');
    if (types.has('rest') || types.has('task')) add(pic('mri'), 'fMRI');
    if (types.has('diffusion')) add(pic('mri'), t('弥散 MRI', 'Diffusion MRI'));
    if (types.has('asl')) add(pic('mri'), 'ASL');
    if (types.has('pet')) add(pic('pet'), 'PET');
    for (const type of ['CRS-R', 'SECONDs']) {
      // Patient-level assessments may predate the visit registry.
      const count = data.assessments.filter((a) => a.patientId === patientId && a.type === type).length;
      if (count || types.has(type)) add(scaleArt(type), type + (count > 1 ? ' ×' + count : ''));
    }
    if (data.dailyCareRecords.some((r) => r.patientId === patientId))
      add(pic('calendar'), t('照护记录', 'Care notes'));
    if (activeBinding(equipment(data, patient)) && validLink(data, patient))
      add(pic('watch'), t('手表', 'Watch'));
  }
  const details = items.length
    ? `<ul aria-label="${t('已记录资料与关联设备', 'Recorded data and linked devices')}">${items.join('')}</ul>`
    : `<span class="v-muted">${t('暂无资料', 'No records yet')}</span>`;
  return `<div class="account-data"><span>${h(patientLabel)}</span>${details}</div>`;
}
