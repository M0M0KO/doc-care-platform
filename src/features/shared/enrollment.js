import { workTime } from '../staff/schedule.js';

export const settings = ['居家照护', '机构照护', '住院 / 转院', '其他 / 待核实'];
const sources = ['合作医院 A', '合作医院 B', '家属登记'];
const sexes = ['女', '男'];

export function enrollmentFields({ field, input, opt, options, t }, requireName = false) {
  const select = (name, values) =>
    `<select name="${name}" required>${opt('', t('请选择', 'Select'))}${options(values)}</select>`;
  return `${field(t('患者姓名', 'Patient name'), input('patientName', '', 'maxlength="32" autocomplete="off"' + (requireName ? ' required' : '')))}
    <div class="v-two">${field(t('年龄', 'Age'), input('age', '', 'type="number" min="0" max="120" required'))}
      ${field(t('性别', 'Sex'), select('sex', sexes))}</div>
    <div class="v-two">${field(t('来源', 'Source'), select('source', sources))}
      ${field(t('照护地点', 'Care location'), `<select name="setting">${options(settings, '其他 / 待核实')}</select>`)}</div>`;
}

// Build a pending file without touching the workspace. Saving initializes the first visit.
export function patientRecord(patients, form, now = workTime()) {
  const value = (key) => String(form.get(key) || '').trim();
  const age = Number(value('age'));
  if (
    !value('age') ||
    !Number.isInteger(age) ||
    age < 0 ||
    age > 120 ||
    !(sexes.includes(value('sex')) || value('sex') === '未记录') ||
    !sources.includes(value('source')) ||
    !settings.includes(value('setting')) ||
    value('patientName').length > 32
  )
    return null;
  const maxId = patients.reduce((n, p) => Math.max(n, Number(/^DOC-(\d+)$/.exec(p.id)?.[1] || 0)), 0);
  if (!Number.isSafeInteger(maxId + 1)) return null;
  const notes = value('notes');
  return {
    id: 'DOC-' + String(maxId + 1).padStart(4, '0'),
    name: value('patientName'),
    age,
    sex: value('sex'),
    source: value('source'),
    setting: value('setting'),
    enrolled: now.slice(0, 10),
    lastFollowup: '尚未随访',
    due: now.slice(0, 10),
    status: 'pending',
    device: '',
    notes,
    records: [{ date: now, text: `演示档案登记${notes ? `，备注：${notes}` : ''}` }],
  };
}
