import { seriesDates, sourceKey, sourceName } from './care-review.js';

export function basisField(ui, sources, selected) {
  const { field, t, opt, input } = ui;
  const manual = selected === 'manual';
  const choices = sources.map((s) =>
    opt(
      sourceKey(s),
      sourceName(s, t) + (['call', 'assessment'].includes(s.kind) ? ' · ' + s.id : ''),
      selected,
    ),
  );
  return `${field(t('复核依据', 'Basis for review'), `<select name="basis">${choices.join('')}${opt('manual', t('其他已核实依据', 'Other verified source'), selected)}</select>`)}
   <small data-basis-detail></small>
   <div data-plan-source ${manual ? '' : 'hidden'}>${field(t('个人计划来源', 'Plan source'), input('source', '', 'required maxlength="150"' + (manual ? '' : ' disabled')))}</div>`;
}

export function bindBasis(form, sources, ui) {
  const { t } = ui;
  const controls = form.elements;
  const detail = form.querySelector('[data-basis-detail]');
  const sync = () => {
    const choice = sources.find((s) => sourceKey(s) === controls.basis.value);
    const manual = controls.basis.value === 'manual';
    form.querySelector('[data-plan-source]').hidden = !manual;
    controls.source.disabled = !manual;
    detail.hidden = !choice || !['milestone', 'release', 'wearable'].includes(choice.kind);
    if (detail.hidden) return;
    detail.textContent =
      sourceName(choice, t) +
      ' · ' +
      (choice.visitId || choice.id) +
      (choice.kind === 'wearable'
        ? ' · ' + t('模拟心率覆盖仅供核对时段。', 'Synthetic HR coverage is for timing checks only.')
        : '');
  };
  controls.basis.onchange = sync;
  sync();
}

export function repeatFields(ui) {
  const { field, t, opt, date } = ui;
  return `<div class="v-stack care-repeat" data-care-repeat>
    <div class="v-two">
      ${field(t('重复频率', 'Repeat'), `<select name="repeat">${opt('0', t('仅这一次', 'Once'))}${[1, 2, 7, 14, 30].map((n) => opt(n, n === 1 ? t('每天', 'Daily') : t('每 ' + n + ' 天', 'Every ' + n + ' days'))).join('')}</select>`)}
      <div data-repeat-end hidden>${field(t('重复至（含当天）', 'Through (inclusive)'), date('until', '', 'required disabled'))}</div>
    </div>
    <small hidden data-repeat-count aria-live="polite"></small>
  </div>`;
}

export function bindRepeat(form, ui, available = () => true) {
  const { t } = ui;
  const c = form.elements;
  const pane = form.querySelector('[data-care-repeat]');
  const count = pane.querySelector('[data-repeat-count]');
  function update() {
    const show = available();
    pane.hidden = !show;
    c.repeat.disabled = !show;
    const recurring = show && c.repeat.value !== '0';
    pane.querySelector('[data-repeat-end]').hidden = !recurring;
    c.until.disabled = count.hidden = !recurring;
    if (!recurring) return;
    c.until.min = c.date.value;
    const dates = seriesDates(c.date.value, c.repeat.value, c.until.value);
    count.textContent = dates.length
      ? t(
          '共 ' +
            dates.length +
            ' 次，最后一次 ' +
            dates.at(-1) +
            '。分别进入当天清单，逐次记录完成情况。',
          dates.length + ' tasks through ' + dates.at(-1) + '. Track each on its own day.',
        )
      : t('请选择结束日期，包含 2 至 90 次安排。', 'Choose an end date for 2–90 tasks.');
  }
  for (const field of [c.date, c.repeat, c.until]) field.addEventListener('change', update);
  update();
  return update;
}
