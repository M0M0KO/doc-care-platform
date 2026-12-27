import { seriesDates, sourceKey, sourceName } from './care-review.js';

export function basisField(ui, sources, selected, creating = false) {
  const { field, t, opt, input } = ui;
  const manual = selected === 'manual';
  const choices = sources.map((s) =>
    opt(
      sourceKey(s),
      sourceName(s, t) + (['call', 'assessment'].includes(s.kind) ? ' · ' + s.id : ''),
      selected,
    ),
  );
  const label = creating ? t('计划依据', 'Plan basis') : t('复核依据', 'Basis for review');
  const selectBasis = choices.length
    ? field(
        label,
        `<select name="basis">${choices.join('')}${opt('manual', t('其他已核实依据', 'Other verified source'), selected)}</select>`,
      )
    : '<input type="hidden" name="basis" value="manual">';
  return `${selectBasis}
   <small data-basis-detail></small>
   <div data-plan-source ${manual ? '' : 'hidden'}>${field(t('计划来源（仅团队可见）', 'Plan source (team only)'), input('source', '', 'required maxlength="150" placeholder="' + t('如与家属确认的日常安排', 'e.g. Routine agreed with the family') + '"' + (manual ? '' : ' disabled')))}</div>`;
}

function taskFields(ui) {
  const { field, t, input, btn } = ui;
  return `<div class="care-task-inputs" data-care-task>
    ${field(t('照护事项', 'Care task'), input('title', '', 'data-plan-title required maxlength="150" placeholder="' + t('填写具体事项', 'Enter a task') + '"'))}
    ${field(t('时间', 'Time'), input('time', '', 'data-plan-time type="time" required'))}
    ${btn('', t('移除', 'Remove'), 'data-plan-remove', 'plain')}
  </div>`;
}

export function planFields(ui, today) {
  const { field, date, t, btn } = ui;
  const suggestions = [
    ['记录清醒时段', 'Record awake periods'],
    ['记录日常反应', 'Note responses'],
    ['整理随访问题', 'Prepare follow-up questions'],
  ];
  return `<div class="v-stack" data-plan-fields>
    <div class="v-row care-presets">${suggestions.map(([cn, en]) => btn('', t(cn, en), 'data-plan-example', 'soft')).join('')}</div>
    <div class="v-stack" data-care-items>${taskFields(ui)}</div>
    <div>${btn('plus', t('再加一项', 'Add another task'), 'data-plan-add', 'plain')}</div>
    ${field(t('开始日期', 'Start date'), date('date', today, `required min="${today}"`))}
    ${repeatFields(ui)}
  </div>`;
}

export function bindPlanFields(form, ui) {
  const items = form.querySelector('[data-care-items]');
  const update = bindRepeat(form, ui);
  form.addEventListener('click', ({ target }) => {
    const button = target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-plan-remove')) {
      if (items.children.length < 2) return;
      button.closest('[data-care-task]').remove();
      update();
      form.querySelector('[data-plan-add]').focus();
      return;
    }
    const example = button.hasAttribute('data-plan-example');
    if (!example && !button.hasAttribute('data-plan-add')) return;
    let row =
      example && [...items.children].find((el) => !el.querySelector('[data-plan-title]').value.trim());
    if (!row) {
      items.insertAdjacentHTML('beforeend', taskFields(ui));
      update();
      row = items.lastElementChild;
    }
    const title = row.querySelector('[data-plan-title]');
    if (example) title.value = button.textContent.trim();
    (example ? row.querySelector('[data-plan-time]') : title).focus();
  });
}

export function readPlanItems(form) {
  return Array.from(form.querySelectorAll('[data-care-task]'), (row) => ({
    title: row.querySelector('[data-plan-title]').value,
    time: row.querySelector('[data-plan-time]').value,
  }));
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
    const tasks = form.querySelectorAll('[data-care-task]').length || 1;
    count.textContent = dates.length
      ? t(
          (tasks > 1
            ? `${tasks} 项 × ${dates.length} 天，共 ${tasks * dates.length} 次`
            : `共 ${dates.length} 次`) +
            '，最后一次 ' +
            dates.at(-1),
          tasks * dates.length + ' tasks through ' + dates.at(-1),
        )
      : t('请选择结束日期，包含 2 至 90 次安排。', 'Choose an end date for 2–90 tasks.');
  }
  for (const field of [c.date, c.repeat, c.until]) field.addEventListener('change', update);
  update();
  return update;
}
