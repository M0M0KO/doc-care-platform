import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { workTime } from '../staff/schedule.js';
import { addCareItem, checklistDays, removeCareItem, setCareItem } from './checklist.js';

export function createChecklist(ui) {
  const { h, t, action, btn, icon, tag, go, handlers, forms, modal, field, input, error } = ui;
  const today = () => workTime().slice(0, 10);
  const home = () => currentRoute() === 'care-home' && state.portal.mode === 'family';
  const current = () => state.patients.find((p) => p.id === state.portal.patientId);
  const editable = (p) =>
    p && !p.archivedAt && home() && ui.role() === 'family' && ui.familyId() === p.id;
  const count = (day) =>
    t(`已完成 ${day.done} / ${day.rows.length}`, `${day.done} / ${day.rows.length} done`);
  const changed = () => t('日期已更新，请查看今天的清单。', 'The day has changed. Check today’s list.');

  function renderRow(row, canEdit) {
    const observe = row.key === 'observe';
    const title = observe ? t('日常观察', 'Daily observation') : row.title;
    const detail = observe
      ? row.notes
        ? t(
            `已保存 ${row.notes} 条观察记录`,
            `${row.notes} saved ` + (row.notes === 1 ? 'note' : 'notes'),
          )
        : ''
      : (row.detail ?? t('自定义事项', 'Personal task'));
    const mark = row.done ? t('已完成', 'Done') : t('未完成', 'Open');
    const change = row.done ? t('撤销', 'Undo') : t('完成', 'Mark done');
    const control =
      canEdit && !row.locked
        ? btn(
            row.done ? '' : 'check',
            change,
            `${action('checklist-toggle', row.key)} data-done="${row.done}" aria-label="${h(change + ' · ' + title)}"`,
            row.done ? 'plain' : 'soft',
          )
        : tag(mark, row.done ? '' : 'quiet');
    const note =
      canEdit && observe
        ? btn(
            'edit',
            row.notes ? t('查看记录', 'View notes') : t('记录观察', 'Add note'),
            row.notes ? action('note-history') : go('care-note'),
            'plain',
          )
        : '';
    const remove =
      canEdit && row.key.startsWith('item-') && !row.done
        ? btn(
            '',
            t('移除', 'Remove'),
            `${action('checklist-remove', row.key)} aria-label="${h(t('移除', 'Remove') + ' · ' + title)}"`,
            'plain',
          )
        : '';
    return `<li class="care-item-row"><div class="care-item-text">
      <b>${row.done ? icon('ok', 18) : ''}${h(title)}</b>${detail ? `<small>${h(detail)}</small>` : ''}
      </div><div class="v-row">${note}${remove}${control}</div></li>`;
  }

  let midnight;
  function refreshDate() {
    const list = document.getElementById('care-checklist');
    if (list && home() && list.dataset.date !== today() && !dialog.open) legacyHooks.render();
  }
  // A suspended tab can miss the midnight timer. Recheck when it becomes visible.
  document.addEventListener('visibilitychange', refreshDate);
  window.addEventListener('focus', refreshDate);
  dialog.addEventListener('close', refreshDate);

  handlers['checklist-history'] = () => {
    if (!home() || !current()) return;
    const past = checklistDays(state, current()).slice(1);
    const title = t('往日清单', 'Past checklists');
    legacyHooks.openDialog(
      title,
      `<section class="v-area v-stack care-history">
      ${
        past.length
          ? past
              .map(
                (day, i) => `<details class="care-day" ${i === 0 ? 'open' : ''}>
        <summary>${h(day.date)} ${tag(count(day))}</summary>
        <ul class="care-items">${day.rows.map((row) => renderRow(row, false)).join('')}</ul>
      </details>`,
              )
              .join('')
          : t('还没有往日记录。', 'No past entries yet.')
      }
    </section>`,
      btn('', t('关闭', 'Close'), 'data-action="close-dialog"', 'soft'),
    );
    dialog.querySelector('.dialog-header button').setAttribute('aria-label', t('关闭', 'Close'));
  };
  handlers['checklist-add'] = () => {
    const patient = current();
    if (!editable(patient)) return;
    modal(
      t('添加今日事项', 'Add a task for today'),
      `<form class="v-stack" id="care-item" data-patient="${h(patient.id)}" data-date="${today()}" data-ui-form="careItem">
      ${field(t('事项名称', 'Task'), input('title', '', `required maxlength="80" placeholder="${t('例如，整理复诊问题', 'For example, list questions for the visit')}"`))}
      <small>${t('只加入今天的清单，明天不会重复。', 'This entry is for today only.')}</small>
    </form>`,
      'care-item',
      t('添加', 'Add'),
      '',
      'plus',
    );
  };
  forms.careItem = (form, val) => {
    const patient = current();
    if (!editable(patient) || form.id !== 'care-item' || form.dataset.patient !== patient.id) return;
    if (form.dataset.date !== today()) return error(changed());
    if (!val('title') || val('title').length > 80)
      return error(t('请填写 1 至 80 个字。', 'Enter 1–80 characters.'), form.elements.title);
    if (!addCareItem(patient, form.dataset.date, val('title')))
      return error(t('这项已在今天的清单中。', 'Already on today’s list.'), form.elements.title);
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(t('已加入今日清单', 'Added to today’s list'));
  };
  handlers['checklist-remove'] = (key, button) => {
    const patient = current(),
      list = button.closest('#care-checklist');
    if (!editable(patient) || list?.dataset.patient !== patient.id || list.dataset.date !== today())
      return;
    if (!confirm(t('从今天的清单移除这项自定义事项？', 'Remove this personal task from today’s list?')))
      return;
    if (!removeCareItem(patient, list.dataset.date, key)) return;
    legacyHooks.save();
    legacyHooks.render();
    legacyHooks.toast(t('已移除该事项', 'Task removed'));
  };
  handlers['checklist-toggle'] = (key, button) => {
    const patient = current(),
      list = button.closest('#care-checklist');
    if (!editable(patient) || list?.dataset.patient !== patient.id) return;
    if (list.dataset.date !== today()) {
      refreshDate();
      return legacyHooks.toast(changed());
    }
    const done = button.dataset.done !== 'true';
    if (!setCareItem(state, patient, list.dataset.date, key, done)) return;
    legacyHooks.save();
    legacyHooks.render();
    const controls = document.querySelectorAll('#care-checklist [data-ui="checklist-toggle"]');
    [...controls].find((el) => el.dataset.val === key)?.focus({ preventScroll: true });
    legacyHooks.toast(done ? t('已记完成', 'Marked as done') : t('已撤销完成标记', 'Completion undone'));
  };

  return function checklist(patient) {
    const [day] = checklistDays(state, patient);
    const canEdit = editable(patient);
    clearTimeout(midnight);
    const next = Date.parse(day.date + 'T00:00:00+08:00') + 86400000;
    midnight = setTimeout(refreshDate, Math.max(0, next - Date.now() + 10));
    return `<section class="v-box v-stack" id="care-checklist" data-date="${day.date}" data-patient="${h(patient.id)}">
      <div class="v-between"><h2>${icon('calendar')}${t('今日照护清单', 'Today’s checklist')}</h2>${tag(count(day))}</div>
      <div class="care-progress"><small>${day.date} · ${t('北京时间', 'UTC+8')}</small>
        <progress aria-label="${t('今日完成进度', 'Today’s progress')}" value="${day.done}" max="${day.rows.length}"></progress>
      </div>
      <ul class="care-items">${day.rows.map((row) => renderRow(row, canEdit)).join('')}</ul>
      <div class="v-between">${canEdit ? btn('plus', t('添加事项', 'Add task'), action('checklist-add'), 'soft') : ''}
      ${btn('time', t('往日清单', 'Past checklists'), action('checklist-history'), 'plain')}</div>
    </section>`;
  };
}
