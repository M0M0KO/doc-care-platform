import { guideAnswers, guideChoices, guideQuestion, validAnswers, unanswered } from './guide.js';

// Source IDs stay in this form's closure. Its DOM contains only question
// numbers, translated wording, the relevant dates and whitelisted choices.
const snapshots = new WeakMap();
const control = (i) => 'prompt' + i;
export function mountQuestions(form, ui, prompts, previous) {
  if (!prompts.length) return;
  snapshots.set(form, prompts);
  const { h, t, field, opt } = ui;
  const prior = guideAnswers(previous);
  if (previous && prompts.length !== prior.length) return;
  const heading = previous
    ? t('补充本轮重点问题', 'Update this round’s answers')
    : t('本轮重点问题', 'Questions for this call');
  const fields = prompts
    .map((q, i) => {
      const choices = guideChoices(q.kind);
      const redo = previous
        ? t('不修改', 'No change') + (prior[i] ? ' · ' + t(...choices[prior[i]]) : '')
        : t('请选择', 'Choose');
      return field(
        h(guideQuestion(q, t)),
        `<select name="${control(i)}" data-prompt="${h(q.kind)}" disabled>
      ${opt('', redo)}${Object.entries(choices)
        .map(([code, names]) => opt(code, t(...names)))
        .join('')}</select>`,
      );
    })
    .join('');
  form.querySelector('.vol-survey').insertAdjacentHTML(
    'beforebegin',
    `<fieldset class="vol-prompts">
    <legend>${heading}</legend><p>${t('时间为北京时间。请按对方描述填写，不确定时选择“不清楚”。', 'Times are UTC+8. Record what the caller says. Choose “Unknown” when unsure.')}</p>
    ${fields}<small data-prompt-remaining aria-live="polite"></small></fieldset>`,
  );
  const box = form.querySelector('.vol-prompts');
  const notice = box.querySelector('[data-prompt-remaining]');
  const list = [...box.querySelectorAll('select')];
  function update() {
    const result = previous?.result || form.elements.result.value;
    const reached = result === 'contacted' || result === 'transfer';
    box.hidden = !!result && !reached;
    let remaining = 0;
    list.forEach((el, i) => {
      el.disabled = !reached;
      if (!reached) el.value = '';
      if (unanswered(el.value || prior[i])) remaining++;
    });
    const remind =
      reached &&
      !previous &&
      result !== 'transfer' &&
      list.some((el) => ['help', 'missing', 'unclear', 'ongoing'].includes(el.value));
    notice.textContent =
      (!reached
        ? t('接通后可记录回答。', 'Record answers after connecting.')
        : remaining
          ? t('还有 ' + remaining + ' 项未询问或未记录。', remaining + ' not asked or not recorded.')
          : t('每项都已记录。', 'All items recorded.')) +
      (remind
        ? t(
            ' 如需工作人员回复，请选择「转交家属问题」。',
            ' For a reply, choose “Refer family question”.',
          )
        : '');
  }
  form.addEventListener('change', update);
  update();
}

export function readGuide(form, val) {
  const prompts = snapshots.get(form);
  if (!prompts) return;
  return { version: 1, prompts, answers: prompts.map((_, i) => val(control(i))) };
}

export function guideDetails(r, { t, h }, changes) {
  const prompts = r.guide?.prompts;
  const values = changes || guideAnswers(r);
  if (!validAnswers(prompts, values)) return '';
  const rows = prompts
    .map((q, i) => {
      const answer = values[i];
      if (changes && !answer) return '';
      const result = answer ? t(...guideChoices(q.kind)[answer]) : t('未记录', 'Not recorded');
      return `<div><dt>${h(guideQuestion(q, t))}</dt><dd>${h(result)}</dd></div>`;
    })
    .join('');
  if (!rows) return '';
  return `<section class="vol-guide-answers"><b>${changes ? t('更正的回答', 'Corrected answers') : t('本轮重点问题', 'Questions for this call')}</b>
    <dl>${rows}</dl></section>`;
}
