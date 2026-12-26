import { state } from '../../data/store.js';
import { CRS_R_FIELDS, completeCrsr } from './scoring.js';
import { createSeconds } from './seconds.js';
import { assessmentHistory, assessmentVisit, assessmentWhen } from './visits.js';
import { inReportWindow } from '../reports/inputs.js';

function registerAssessments(ui) {
  const {
    person,
    pid,
    h,
    t,
    staff,
    ctx,
    handlers,
    tag,
    opt,
    field,
    input,
    area,
    date,
    tick,
    modal,
    hint,
    label,
    options,
    assessmentLabel,
  } = ui;
  const placeholders = ['Hearing', 'Vision', 'Movement', 'Mouth / speech', 'Communication', 'Arousal'];
  const range = (max) => Array.from({ length: max + 1 }, (_, n) => opt(n, n)).join('');

  const { secondsFields, secondsDetail } = createSeconds(ui);
  handlers.scale = (type) => {
    if (!['CRS-R', 'SECONDs'].includes(type)) return;
    const c = ctx();
    const crsr = type === 'CRS-R';
    const fields = crsr
      ? `<div class="v-two">${CRS_R_FIELDS.map(([key, cn, max], i) => field(`${t(cn, placeholders[i])} · 0–${max}`, `<select name="${key}" data-crsr-score>${opt('', t('未记录', 'Not recorded'))}${range(max)}</select>`)).join('')}</div>
      <p id="crsr-live-total" role="status">${t('缺项时保留空白，不计算总分。', 'Leave missing items blank. No total until all six are recorded.')}</p>`
      : `<div class="v-two">${field(t('等级 0–8', 'Level 0–8'), `<select name="score" required>${opt('', t('请选择', 'Choose'))}${range(8)}</select>`)}${field('Index · ' + t('选填', 'Optional'), input('index', '', 'type="number" min="0" max="100" step="1" placeholder="0–100"'))}</div>${secondsFields()}`;
    modal(
      `${t('录入', 'Enter')} ${type}`,
      `<form id="assessment-record-form" class="v-stack" data-type="${type}" data-family="no">
      ${pid(c.patient.id)}${input('visitId', c.visit.id, 'type="hidden"')}${ui.contextLine(c)}
      ${hint(staff() ? t('核对评估来源后再录入。', 'Check the assessment source before entry.') : t('请照着已有的专业评估表填写。没有记录的项目留空。', 'Copy an existing professional assessment. Leave missing items blank.'))}
      <div class="v-two">${field(t('评估日期', 'Assessment date'), date('date', c.visit.date))}
      ${field(t('评估时刻（北京时间，选填）', 'Time (UTC+8, optional)'), input('time', '', 'type="time" step="60"'))}</div>
      <small id="assessment-window" role="status"></small>
      ${staff() ? field(t('来源', 'Source'), `<select name="source">${options(['已有专业报告转录', '专业人员直接施测'])}</select>`) : '<input type="hidden" name="source" value="已有专业报告转录">'}
      ${fields}${person('评估者或机构', 'Examiner or clinic', 'examiner')}${person('原报告编号或出处', 'Report ID or reference', 'evidence')}
      ${field(t('说明或缺项原因（选填）', 'Notes or missing items (optional)'), area('notes', '', '', 'maxlength="1200"'))}
      </form>`,
      'assessment-record-form',
      t('提交待核对', 'Save for review'),
    );
    const form = document.getElementById('assessment-record-form');
    const showWindow = () => {
      const record = { type, date: form.elements.date.value, visitId: c.visit.id };
      form.querySelector('#assessment-window').textContent = inReportWindow(record, c.visit)
        ? t(
            '本次报告收录资料日期当天及此前 6 天的评估。',
            'This report covers the visit date and the previous 6 days.',
          )
        : t(
            '超出本次报告的 7 天范围。评估仍会保存在本次访视的历史记录中。',
            'Outside the 7-day report window. This assessment stays in the visit history.',
          );
    };
    form.elements.date.addEventListener('input', showWindow);
    showWindow();
  };
  document.addEventListener('change', (e) => {
    if (!e.target.matches('[data-crsr-score]')) return;
    const f = e.target.form,
      d = new FormData(f);
    const scores = Object.fromEntries(
      CRS_R_FIELDS.map(([key]) => [key, d.get(key) === '' ? null : Number(d.get(key))]),
    );
    const sum = CRS_R_FIELDS.reduce((n, [key]) => n + (scores[key] || 0), 0);
    document.getElementById('crsr-live-total').textContent = completeCrsr(scores)
      ? t(`总分 ${sum} / 23`, `Total ${sum} / 23`)
      : t('分项不全，暂不计算总分。', 'Missing items. No total yet.');
  });
  handlers['scale-detail'] = (id) => {
    const r = state.assessments.find(
      (x) => x.id === id && (staff() || x.patientId === state.portal.patientId),
    );
    if (!r) return;
    const canReview = staff() && !r.reviewed && !ui.admin();
    const visit = assessmentVisit(r, state.imaging.visits);
    modal(
      `${staff() ? ui.patientOption(r.patientId) : r.patientId} · ${r.type}`,
      `<div class="v-stack">
      <div class="v-between"><b>${h(assessmentLabel(r))}</b>${tag(r.reviewed ? t('已核对', 'Reviewed') : t('待核对', 'Needs review'))}</div>
      <p>${h(assessmentWhen(r))}${r.time ? t('（北京时间）', ' (UTC+8)') : ''} · ${h(label(r.source))}</p>
      <p>${visit ? t('所属访视', 'Visit') + ' · ' + h(visit.date) + ' · ' + h(label(visit.label)) : t('访视归属待确认', 'Visit not confirmed')}</p>
      <p>${t('评估者 / 机构', 'Examiner / clinic')} · ${h([ui.examinerLabel(r), r.evidence === r.type ? '' : r.evidence].filter(Boolean).join(' · '))}</p>
      ${r.type === 'SECONDs' ? secondsDetail(r) : ''}
      ${r.type === 'CRS-R' ? ui.crsTrend(assessmentHistory(state.assessments, r)) : ''}
      ${canReview && ui.checkPrompt(r) ? hint(ui.checkPrompt(r)) : ''}
      ${r.notes ? `<p>${h(r.notes)}</p>` : ''}
      ${r.reviewed && (r.reviewDate || r.reviewer) ? `<p>${h([r.reviewDate, r.reviewer].filter(Boolean).join(' · '))}</p>` : ''}
      ${
        canReview
          ? `<form id="review-assessment-form" data-id="${h(id)}" class="v-stack">
        ${person('专业核对人', 'Professional reviewer', 'reviewer')}
        ${tick('confirmed', t('已对照原报告核对来源和分项', 'I checked the source and items against the original.'))}</form>`
          : ''
      }</div>`,
      canReview ? 'review-assessment-form' : '',
      t('确认核对', 'Mark reviewed'),
    );
  };
}
export { registerAssessments };
