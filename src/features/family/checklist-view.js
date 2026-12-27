import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { careThread } from '../staff/care-review-view.js';
import { noteOnPlan, planVersion, waitingFeedback } from '../staff/care-review.js';
import { eligible, workTime } from '../staff/schedule.js';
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
    const plan =
      row.key.startsWith('plan-') &&
      state.personalCarePlans.find((p) => p.patientId === current()?.id && 'plan-' + p.id === row.key);
    const feedback =
      plan && canEdit && eligible(current()) && !waitingFeedback(plan)
        ? btn('edit', t('反馈', 'Feedback'), action('care-feedback', plan.id), 'plain')
        : '';
    const title = observe ? t('日常观察', 'Daily observation') : row.title;
    const detail = observe
      ? row.notes
        ? t(
            `已保存 ${row.notes} 条观察记录`,
            `${row.notes} saved ` + (row.notes === 1 ? 'note' : 'notes'),
          )
        : ''
      : plan?.reviews?.[0]?.decision === 'add'
        ? t('工作人员登记', 'Added by staff') + ' · ' + plan.operator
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
            go(row.notes ? 'care-note/notes' : 'care-note'),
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
    return `<li class="care-item-row"${plan ? ` data-plan-ref="${h(plan.id)}"` : ''}><div class="care-item-text">
      <b>${row.done ? icon('ok', 18) : ''}${h(title)}</b>${detail ? `<small>${h(detail)}</small>` : ''}
      ${plan?.reviews?.at(-1)?.basis?.kind === 'assessment' ? `<small>${t('依据已复核评估', 'Based on a reviewed assessment')} · ${h(plan.reviews.at(-1).basis.type)} · ${h(plan.reviews.at(-1).basis.date)}</small>` : ''}
      </div><div class="v-row">${feedback}${note}${remove}${control}</div>${plan ? careThread(plan, ui) : ''}</li>`;
  }

  let midnight;
  function refreshDate() {
    const list = document.querySelector('#care-checklist, #care-summary');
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
  ui.planUpdate = (patientId, ref) => {
    if (!home() || ui.role() !== 'family' || ui.familyId() !== patientId || current()?.id !== patientId)
      return;
    const plan = state.personalCarePlans.find(
      (p) => p.patientId === patientId && p.reviews?.some((r) => r.id === ref),
    );
    // Future plans are not on a checklist yet. The caller can show the dated
    // care history entry instead of opening today's unrelated checklist.
    if (!plan || plan.date > today()) return;
    const lookup = (selector) =>
      [...document.querySelectorAll(selector)].find((el) => el.dataset.planRef === plan.id);
    let row = lookup('#care-checklist [data-plan-ref]');
    if (!row && plan.date < today()) {
      handlers['checklist-history']();
      row = lookup('#dialog .care-history [data-plan-ref]');
      if (!row) dialog.close();
    }
    if (!row) return;
    const review = [...row.querySelectorAll('[data-care-review]')].find(
      (el) => el.dataset.careReview === ref,
    );
    if (review) return review;
    // The initial plan has no reply until a reviewer sends one. A later
    // adjustment must not make a changed instruction look like the original.
    if (plan.reviews.length === 1) return row;
    if (dialog.open) dialog.close();
  };
  handlers['care-feedback'] = (id, button) => {
    const patient = current();
    const list = button.closest('#care-checklist');
    if (
      !editable(patient) ||
      !eligible(patient) ||
      list?.dataset.patient !== patient.id ||
      list.dataset.date !== today()
    )
      return;
    const plan = state.personalCarePlans.find(
      (x) => x.patientId === patient.id && x.id === id && x.date === today(),
    );
    if (!plan || waitingFeedback(plan)) return;
    modal(
      t('反馈照护安排', 'Care task feedback'),
      `<form id="care-feedback" class="v-stack" data-ui-form="careFeedback" data-date="${today()}" data-patient="${h(patient.id)}" data-id="${h(plan.id)}" data-version="${planVersion(plan)}">
      <strong>${h(plan.time)} · ${h(plan.title)}</strong>
      ${field(t('执行情况或想调整的地方', 'What happened or what would you like to change?'), ui.area('text', '', '', 'required maxlength="500"'))}
      <small>${t('仅用于非紧急反馈。可在清单查看回复。', 'For non-urgent feedback only. Check this list for replies.')}</small></form>`,
      'care-feedback',
      t('提交反馈', 'Send feedback'),
    );
  };
  forms.careFeedback = (form, v) => {
    const patient = current();
    if (
      !editable(patient) ||
      form.id !== 'care-feedback' ||
      form.dataset.patient !== patient.id ||
      !dialog.open
    )
      return;
    if (form.dataset.date !== today()) return error(changed());
    if (!v('text')) return error(t('请填写反馈。', 'Please enter your feedback.'), form.elements.text);
    if (!noteOnPlan(state, patient, form.dataset.id, form.dataset.version, v('text')))
      return error(
        t(
          '此项已有相同反馈或已更新，请查看清单。',
          'Feedback already sent or task changed. Check your list.',
        ),
      );
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(t('已提交，等待工作人员回复', 'Feedback sent for review'));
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

  return function checklist(patient, summary = false) {
    const [day] = checklistDays(state, patient);
    const canEdit = editable(patient);
    const recentReplies = state.personalCarePlans.filter(
      (plan) =>
        plan.patientId === patient.id &&
        plan.date < day.date &&
        plan.reviews?.at(-1)?.at?.slice(0, 10) === day.date,
    );
    clearTimeout(midnight);
    const next = Date.parse(day.date + 'T00:00:00+08:00') + 86400000;
    midnight = setTimeout(refreshDate, Math.max(0, next - Date.now() + 10));
    const progress = `<div class="v-between"><h2>${icon('calendar')}${summary ? t('今日照护清单', 'Today’s checklist') : t('照护事项', 'Care tasks')}</h2>${tag(count(day))}</div>
      <div class="care-progress"><small>${day.date} · ${t('北京时间', 'UTC+8')}</small>
        <progress aria-label="${t('今日完成进度', 'Today’s progress')}" value="${day.done}" max="${day.rows.length}"></progress>
      </div>`;
    if (summary) {
      const nextTask = day.rows.find((row) => !row.done);
      const title = nextTask?.key === 'observe' ? t('日常观察', 'Daily observation') : nextTask?.title;
      return `<section class="v-box v-stack" id="care-summary" data-date="${day.date}">
        ${progress}
        ${
          nextTask
            ? `<div class="v-between"><p>${t('下一项', 'Up next')} · <b>${h(title)}</b></p>${btn('calendar', t('查看清单', 'Open checklist'), go('care-home/checklist'), 'soft')}</div>`
            : `<p>${t('今天的清单已完成。', 'Today’s checklist is complete.')}</p>`
        }
      </section>`;
    }
    return `<section class="v-box v-stack" id="care-checklist" data-date="${day.date}" data-patient="${h(patient.id)}">
      ${progress}
      <ul class="care-items">${day.rows.map((row) => renderRow(row, canEdit)).join('')}</ul>
      ${recentReplies.map((plan) => `<div><b>${t('往日安排的新回复', 'New reply to a past task')} · ${h(plan.date)} · ${h(plan.title)}</b>${careThread(plan, ui)}</div>`).join('')}
      <div class="v-between">${canEdit ? btn('plus', t('添加事项', 'Add task'), action('checklist-add'), 'soft') : ''}
      ${btn('time', t('往日清单', 'Past checklists'), action('checklist-history'), 'plain')}</div>
    </section>`;
  };
}
