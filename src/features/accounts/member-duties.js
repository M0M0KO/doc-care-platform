import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { demoWorkspace } from '../../data/store.js';
import { defaultStaffRef, secondStaffRef } from '../staff/ownership.js';
import { volunteerSample } from '../coordination/work.js';

const duties = {
  records: ['folder', '档案管理', 'Patient records'],
  calls: ['call', '电话随访', 'Follow-up calls'],
  requests: ['family', '家属求助', 'Family requests'],
  watch: ['watch', '手表核实', 'Watch checks'],
  collection: ['camera', '资料补采', 'Missing records'],
  scores: ['notes', '量表核对', 'Score review'],
  care: ['calendar', '照护计划', 'Care planning'],
  review: ['team', '随访审核', 'Call review'],
  reports: ['report', '报告整理', 'Reports'],
  wear: ['watch', '佩戴确认', 'Wear check'],
  observation: ['eye', '记录家属观察', 'Note family observations'],
  relay: ['family', '转交家属问题', 'Relay family questions'],
};

const options = {
  staff: ['records', 'calls', 'requests', 'watch', 'collection', 'scores', 'care', 'review', 'reports'],
  volunteer: ['calls', 'wear', 'observation', 'relay'],
};

const examples = {
  [defaultStaffRef]: ['calls', 'requests', 'watch'],
  [secondStaffRef]: ['records', 'calls', 'collection'],
  [volunteerSample]: ['calls', 'wear'],
};

// Duties describe a person's work. Keep them out of the patient snapshot, assignment rules and grants.
export function registerDuties(ui, { canAssign, memberByRef, logIssued }) {
  const { t, h, action, btn, field, input, modal, pic } = ui;
  const key = 'care.issued.v1.duties.' + demoWorkspace;
  const read = () => JSON.parse(sessionStorage.getItem(key) || '{}');
  const profile = (ref) =>
    read()[ref] || { selected: demoWorkspace ? examples[ref] || [] : [], custom: '' };
  const label = (id) => t(duties[id][1], duties[id][2]);
  function summary(ref) {
    const { selected, custom } = profile(ref);
    const badges = selected.map((id) => `<li>${pic(duties[id][0])}${label(id)}</li>`);
    if (custom) badges.push(`<li>${pic('note')}${h(custom)}</li>`);
    return badges.length
      ? `<ul class="member-duties" aria-label="${t('职责分工', 'Duties')}">${badges.join('')}</ul>`
      : `<span class="v-muted">${t('暂未设置分工', 'No duties set')}</span>`;
  }
  function button(ref) {
    return btn('edit', t('编辑分工', 'Edit duties'), action('edit-duties', ref), 'soft');
  }
  // Only the displayed option includes duties. Stored names and assignment references stay unchanged.
  function option(person, members) {
    const { selected, custom } = profile(person.ref);
    const duplicate = members.some((m) => m.ref !== person.ref && m.name === person.name);
    const name = person.name + (duplicate ? ' · ' + person.ref.slice(-6) : '');
    return [name, ...selected.map(label), custom].filter(Boolean).join(' · ');
  }
  ui.duties = { summary, button, option };
  ui.handlers['edit-duties'] = (ref) => {
    if (!canAssign()) return;
    const person = memberByRef(ref);
    if (!person) return;
    const { selected, custom } = profile(ref);
    const items = options[person.role]
      .map(
        (id) =>
          `<label class="v-tick"><input type="checkbox" name="duty" value="${id}" ${selected.includes(id) ? 'checked' : ''}>${pic(duties[id][0])}<span>${label(id)}</span></label>`,
      )
      .join('');
    modal(
      t('编辑分工', 'Edit duties') + ' · ' + person.name,
      `<form id="member-duties" data-ui-form="saveDuties" data-ref="${h(ref)}" class="v-stack">
      <fieldset><legend>${t('负责事项（可多选）', 'Responsibilities (select any)')}</legend>
        <div class="duty-options">${items}</div>
      </fieldset>
      ${field(t('其他分工（选填）', 'Other duties (optional)'), input('custom', custom, 'maxlength="40" autocomplete="off"'))}
      <small class="v-muted">${t('保留现有任务和患者权限。', 'Current tasks and patient access stay the same.')}</small>
      </form>`,
      'member-duties',
      t('保存分工', 'Save duties'),
    );
  };
  ui.forms.saveDuties = (form, val, data) => {
    if (!canAssign() || form.id !== 'member-duties') return;
    const ref = form.dataset.ref;
    const person = memberByRef(ref);
    if (!person) return;
    const choices = data.getAll('duty');
    const custom = val('custom');
    if (custom.length > 40 || choices.some((id) => !options[person.role].includes(id)))
      return ui.error(t('请核对分工内容。', 'Check the selected duties.'));
    const selected = options[person.role].filter((id) => choices.includes(id));
    const previous = profile(ref);
    if (previous.custom !== custom || previous.selected.join() !== selected.join()) {
      sessionStorage.setItem(key, JSON.stringify({ ...read(), [ref]: { selected, custom } }));
      logIssued(person, 'duties');
    }
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(t('分工已保存', 'Duties saved'));
  };
}
