import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { state } from '../../data/store.js';
import {
  eligible,
  appointment,
  planKind,
  workTime,
  scheduledTime,
  validFuture,
  quickTime,
  planCall,
  cancelPlan,
  applyCall,
  dueBucket,
} from './schedule.js';
import { assignTask } from './ownership.js';

export function registerFollowups(ui, { ownerOf, trackHandled }) {
  const {
    h,
    t,
    btn,
    tag,
    action,
    field,
    area,
    input,
    opt,
    modal,
    error,
    handlers,
    forms,
    signedInStaff,
    staffMembers,
  } = ui;
  const patient = (id) => state.patients.find((p) => p.id === id);
  const timeFields = (title, at = '', required = true) => `<div class="slot-fields">
    ${field(title, input('nextContact', at, `type="datetime-local" min="${workTime(Date.now() + 60000)}" ${required ? 'required' : ''}`))}
    <div class="v-row quick-time">${btn('', t('1 小时后', 'In 1 hour'), action('quick-slot', 'hour'), 'soft')}
    ${btn('', t('明天 ', 'Tomorrow ') + ui.defaultCallback(), action('quick-slot', 'tomorrow'), 'soft')}
    <small>${t('北京时间', 'UTC+8')}</small></div></div>`;

  handlers['quick-slot'] = (key, button) => {
    if (!signedInStaff()) return;
    const slot = button.closest('form')?.elements.nextContact;
    if (!slot) return;
    slot.value =
      key === 'tomorrow' ? quickTime(key).slice(0, 11) + ui.defaultCallback() : quickTime(key);
    slot.dispatchEvent(new Event('input', { bubbles: true }));
  };
  document.addEventListener('input', (event) => {
    const el = event.target;
    if (el.name === 'nextContact') el.setCustomValidity('');
  });
  function validSlot(form, at, required) {
    if ((!required && !at) || validFuture(at)) return true;
    error(
      t('请选择晚于当前时间的联系时间。', 'Choose a time in the future.'),
      form.elements.nextContact,
    );
    return false;
  }
  function finish(message) {
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(message);
  }
  function delegatedCall(p) {
    const id = appointment(p)?.id;
    const volunteer = id && state.taskAssignments[id]?.volunteer;
    if (!volunteer) return false;
    modal(
      t('志愿者正在跟进', 'Assigned to a volunteer'),
      `<div class="v-stack"><p>${h(volunteer.name)} · ${t('为避免重复联系，请由负责人先收回任务，再记录工作人员的通话。', 'To avoid duplicate calls, the owner must recall this task before staff log a call.')}</p>${ui.volunteerAction({ id, patientId: p.id, category: 'contact' })}</div>`,
    );
    return true;
  }
  const planLabel = (p) =>
    planKind(p) === 'callback'
      ? t('预约回拨', 'Scheduled callback')
      : planKind(p) === 'retry'
        ? t('内部重试', 'Internal retry')
        : t('下次随访', 'Next follow-up');
  function scheduleBody(p) {
    if (!eligible(p)) return '';
    if (ui.waitingContact(p)) return ui.reviewSummary(p);
    const current = appointment(p);
    const owner = current && ownerOf(current.id);
    const assigned = current && state.taskAssignments[current.id]?.staffRef;
    const ownerText = assigned
      ? owner.name || t('请联系管理员核对负责人', 'Check the owner with an admin')
      : t('保存后由我负责', 'I will take this task on save') + ' · ' + signedInStaff()?.name;
    const kinds = [
      ['routine', '常规随访', 'Routine follow-up'],
      ['callback', '已约好回拨', 'Agreed callback'],
      ['retry', '内部重试', 'Internal retry'],
      ['records', '补资料随访', 'Missing records'],
    ];
    return `${p.followUp ? `<p class="v-note">${planLabel(p)} · ${h(scheduledTime(current.at))} · ${t('保存后更新原计划', 'Saving will update this appointment')}</p>` : ''}
      <div class="v-two">
        ${field(t('随访类型', 'Purpose'), `<select name="kind">${kinds.map(([key, cn, en]) => opt(key, t(cn, en), current?.kind)).join('')}</select>`)}
        <div class="v-stack"><strong>${t('负责人', 'Owner')}</strong><span>${h(ownerText)}</span></div>
      </div>
      <small>${t('仅「已约好回拨」会显示在家属的预约中。未接通时请选择「内部重试」。', 'Only agreed callbacks appear in the family schedule. Choose internal retry after no answer.')}</small>
      ${timeFields(t('下次联系时间', 'Next contact'), validFuture(current?.at) ? current.at : '')}
      ${field(t('随访要点（选填）', 'Call agenda (optional)'), area('agenda', current?.note || '', '', 'maxlength="500"'))}
      ${p.followUp ? btn('', t('取消这次计划', 'Cancel plan'), action('cancel-slot', p.id), 'plain cancel-slot') : ''}`;
  }

  handlers.schedule = (id = '') => {
    if (!signedInStaff()) return;
    const p = patient(id);
    if (id && !eligible(p)) return;
    modal(
      p
        ? ui.patientOption(id) + ' · ' + t('随访计划', 'Follow-up plan')
        : t('安排随访', 'Schedule a call'),
      `<form id="schedule-form" data-ui-form="schedule" class="v-stack">
      ${
        p
          ? `<input name="patient" type="hidden" value="${h(id)}">`
          : field(
              t('患者', 'Patient'),
              `<select name="patient" required>${opt('', t('选择患者', 'Select a patient'))}${state.patients
                .filter(eligible)
                .map((row) => opt(row.id, ui.patientOption(row.id)))
                .join('')}</select>`,
            )
      }
      <div class="v-stack" id="schedule-details">${scheduleBody(p)}</div>
      </form>`,
      'schedule-form',
      t('保存计划', 'Save plan'),
      '',
      'calendar',
    );
  };
  document.addEventListener('change', (event) => {
    const el = event.target;
    if (el.matches('#schedule-form [name="patient"]')) {
      document.getElementById('schedule-details').innerHTML = scheduleBody(patient(el.value));
    }
    if (el.matches('#followup-form [name="contact"]')) {
      const done = el.value === 'contacted';
      el.form.elements.nextContact.required = !done;
      el.form.querySelector('.slot-fields label span').textContent = done
        ? t('下次随访时间（选填）', 'Next follow-up (optional)')
        : el.value === 'unreachable'
          ? t('内部重试时间（家属不可见）', 'Internal retry (hidden from family)')
          : el.value === 'retry'
            ? t('约好回拨时间（家属可见）', 'Agreed callback (visible to family)')
            : t('下次联系时间（必填）', 'Next contact (required)');
    }
  });
  forms.schedule = (form, v) => {
    const actor = signedInStaff(),
      p = patient(v('patient'));
    if (!actor || !eligible(p) || ui.held(p) || !validSlot(form, v('nextContact'), true)) return;
    const id = planCall(p, {
      at: v('nextContact'),
      kind: v('kind'),
      note: v('agenda').slice(0, 500),
      operator: actor.name,
    });
    if (!id) return;
    if (!state.taskAssignments[id]?.staffRef) assignTask(state, { id, patientId: p.id }, actor, actor);
    finish(t('已安排随访 · ', 'Scheduled · ') + scheduledTime(v('nextContact')));
  };
  handlers['cancel-slot'] = (id) => {
    const p = patient(id),
      actor = signedInStaff();
    if (!actor || !p?.followUp || ui.held(p)) return;
    const pending = p.followUp.original?.status !== 'done';
    if (
      !confirm(
        pending
          ? t(
              '取消这次计划？原来未完成的随访会保留在待办中。',
              'Cancel the appointment? The outstanding call will stay open.',
            )
          : t(
              '取消这次随访计划？已完成的随访记录会保留。',
              'Cancel the appointment? Completed calls will be kept.',
            ),
      )
    )
      return;
    cancelPlan(p, actor.name);
    finish(t('已取消计划', 'Plan cancelled'));
  };

  forms.staffFollow = (form, v) => {
    const actor = signedInStaff(),
      p = patient(form.dataset.id);
    const result = v('contact'),
      at = v('nextContact');
    if (
      !actor ||
      !eligible(p) ||
      ui.held(p) ||
      delegatedCall(p) ||
      !['contacted', 'unreachable', 'incomplete', 'retry'].includes(result)
    )
      return;
    const done = result === 'contacted';
    if (!validSlot(form, at, !done || !!v('nextNote'))) return;
    const notes = v('notes');
    if (!notes) return error(t('请填写通话记录。', 'Enter call notes.'), form.elements.notes);
    const before = appointment(p);
    const previousOwner = before && ownerOf(before.id);
    const outcome = done
      ? '已完成资料核对'
      : result === 'unreachable'
        ? '暂未联系到'
        : result === 'retry'
          ? '已约好回拨'
          : '已联系，资料待补充';
    const record = {
      date: workTime(),
      operator: actor.name,
      staffRef: actor.ref,
      result,
      notes,
      text: outcome + '。' + notes,
      nextContact: at,
      nextNote: at ? v('nextNote').slice(0, 500) : '',
    };
    p.setting = v('setting');
    const nextId = applyCall(p, record);
    if (nextId) {
      const owner = staffMembers().find((m) => m.ref === previousOwner?.ref) || actor;
      if (!previousOwner?.unresolved || done)
        assignTask(state, { id: nextId, patientId: p.id }, owner, actor);
    }
    if (done && !before) trackHandled([{ id: record.taskId, patientId: p.id, category: 'contact' }], []);
    finish(
      at
        ? t('已保存，下次联系 · ', 'Saved · Next contact ') + scheduledTime(at)
        : t('随访已完成', 'Follow-up completed'),
    );
  };

  function scheduleSummary(p) {
    if (!eligible(p)) return '';
    if (ui.waitingContact(p)) return ui.reviewSummary(p);
    const slot = appointment(p);
    const owner = slot && ownerOf(slot.id);
    const late = slot?.at && dueBucket(slot.at) === 'late';
    const caption = planLabel(p);
    return `<section class="slot-overview">
      <div>${ui.icon('calendar', 22)}<div><strong>${caption} · ${slot?.at ? h(scheduledTime(slot.at)) : t('暂未安排', 'Not scheduled')}</strong>
       ${late ? tag(t('已逾期', 'Overdue'), 'warm') : ''}
       ${owner?.name ? `<p>${t('负责人', 'Owner')} · ${h(owner.name)}${owner.unresolved ? t('（待确认）', ' (unconfirmed)') : ''}</p>` : ''}
       ${slot?.note ? `<p>${h(slot.note)}</p>` : ''}</div></div>
       ${btn('calendar', p.followUp ? t('修改计划', 'Edit plan') : t('安排随访', 'Schedule call'), action('schedule', p.id), 'soft')}
    </section>`;
  }
  Object.assign(ui, { timeFields, scheduleSummary, planLabel, delegatedCall });
}
