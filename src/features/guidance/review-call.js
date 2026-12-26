import { readSurvey } from '../volunteer/survey.js';
import { guideDetails, readGuide } from '../volunteer/guide-view.js';
import { guideAnswers, unanswered } from '../volunteer/guide.js';
import { workTime, scheduledTime } from '../staff/schedule.js';
import { behaviorFields, guideSummary, observationState } from './review.js';

// Work inside the existing, assignment-checked call form. No patient file, other
// volunteers' notes, clinical reports or staff-only fields enter this preview.
export function mountCallGuide(form, ui, previous) {
  const { t, h, field, tick, area, input } = ui;
  if (form.dataset.call) return;
  const prior = previous?.patientId === form.dataset.id ? previous.result : '';
  const firstQuestion =
    prior === 'unreachable'
      ? t(
          '上次未接通。先确认现在能否通话。',
          'The last attempt did not connect. Check whether now is convenient.',
        )
      : prior === 'retry'
        ? t(
            '按约回拨时，先确认仍方便通话。',
            'For an agreed callback, check that this time still works.',
          )
        : t(
            '先说明随访来意，确认是否方便接听。',
            'Explain the purpose of this call and check if it is convenient.',
          );
  form.insertAdjacentHTML(
    'afterbegin',
    `<div class="guide-box"><b>${t('随访提纲', 'Call guide')}</b>
    <p>${firstQuestion}</p><p data-guide-prompt></p>
    <small>${t('只记录已经发生的情况。不要请家属做测试或代为评分。紧急情况请立即联系现场医护人员或当地急救服务。', 'Record only what happened. Do not ask the family to test or score the patient. For emergencies, contact local clinicians or emergency services immediately.')}</small></div>`,
  );
  form.insertAdjacentHTML(
    'beforeend',
    `<div class="v-stack" data-ask-review hidden>
    ${tick('requestReview', t('把观察到的行为转交工作人员复评', 'Refer observed behavior for professional review'), '')}
    <div class="v-stack" data-ask-detail hidden>
      ${field(t('接听人描述的行为（仅供工作人员核实）', 'What the caller observed (for staff only)'), area('behaviorObservation', '', '', 'disabled maxlength="500"'))}
      ${field(t('发生时间（北京时间，不清楚可留空）', 'Time observed (UTC+8, optional)'), input('observedAt', '', `type="datetime-local" disabled max="${workTime()}"`))}
    </div></div>
    <div class="guide-box" data-guide-summary hidden aria-live="polite"></div>`,
  );
  function update() {
    const el = form.elements;
    const result = el.result.value;
    const request = el.requestReview;
    const reached = result === 'contacted' || result === 'transfer';
    form.querySelector('[data-ask-review]').hidden = !reached;
    request.disabled = !reached;
    if (!reached) request.checked = false;
    form.querySelector('[data-ask-detail]').hidden = !request.checked;
    el.behaviorObservation.disabled = el.observedAt.disabled = !request.checked;
    el.behaviorObservation.required = request.checked;
    const val = (k) => el.namedItem(k)?.value?.trim() || '';
    const survey = readSurvey(result === 'transfer' ? 'contacted' : result, val);
    const guide = guideSummary(
      {
        result,
        survey,
        nextContact: val('nextContact'),
        question: result === 'transfer' ? val('question') : '',
        notes: val('notes'),
      },
      t,
    );
    form.querySelector('[data-guide-prompt]').textContent = guide.prompt;
    const summary = form.querySelector('[data-guide-summary]');
    summary.hidden = !result;
    if (request.checked && !val('behaviorObservation'))
      guide.missing.push(t('行为描述', 'observed behavior'));
    const missing = reached && readGuide(form, val)?.answers.filter(unanswered).length;
    if (missing) guide.missing.push(t('本轮重点问题 ' + missing + ' 项', missing + ' call questions'));
    summary.innerHTML = `<b>${t('随访小结预览', 'Call summary preview')}</b>
    <p>${h(guide.summary)}${request.checked ? t(' · 申请复评', ' · Review requested') : ''}</p>${
      guide.missing.length
        ? `<small>${t('请核实', 'Check')} · ${h(guide.missing.join(t('、', ', ')))}。${t('不确定的内容请保留未知。', 'Leave uncertain answers unknown.')}</small>`
        : ''
    }`;
  }
  form.addEventListener('change', (event) => {
    // The host's delegated result handler clears old callback times on change.
    if (event.target.name === 'result') form.elements.nextContact.value = '';
    update();
  });
  form.addEventListener('input', update);
  update();
}

export function callReviewFields(form, val) {
  return behaviorFields(
    val('result'),
    form.elements.requestReview?.checked,
    val('behaviorObservation'),
    val('observedAt'),
  );
}

export function callReviewTag(row, ui) {
  const status = observationState(row);
  if (!status) return '';
  const { t, tag } = ui;
  return tag(
    status === 'reviewed'
      ? t('复评转交已处理', 'Referral handled')
      : status === 'accepted'
        ? t('复评已接手', 'Referral accepted')
        : t('待专业复评', 'Review requested'),
    'quiet',
  );
}

export function callReviewSummary(row, ui) {
  const { t, h } = ui;
  const guide = guideSummary(row, t);
  const missing = guideAnswers(row).filter(unanswered).length;
  if (missing) guide.missing.push(t('本轮重点问题 ' + missing + ' 项', missing + ' call questions'));
  if (!guide.summary) return '';
  return `<div class="guide-box"><b>${t('随访小结', 'Call summary')}</b><p>${h(guide.summary)}</p>
    ${guide.missing.length ? `<small>${t('未确认', 'Unconfirmed')} · ${h(guide.missing.join(t('、', ', ')))}</small>` : ''}
    ${row.requestReview ? `<p>${callReviewTag(row, ui)} ${h(scheduledTime(row.observedAt))} ${h(row.behaviorObservation)}</p>` : ''}</div>${guideDetails(row, ui)}`;
}
