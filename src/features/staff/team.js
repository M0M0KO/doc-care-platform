import { currentRoute } from '../../core/navigation.js';
import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { state } from '../../data/store.js';
import { staffTasks } from '../../legacy/staff.js';
import { assignTask, taskOwner, scopeTasks } from './ownership.js';

export function createTeam(ui, view) {
  const { h, t, handlers, forms, action, btn, tag, field, opt, staffMembers, signedInStaff } = ui;
  const ownerOf = (id, members = staffMembers()) => taskOwner(state.taskAssignments, id, members);

  function memberOptions(chosen, members = staffMembers()) {
    const current = signedInStaff();
    return members
      .map((m) => {
        const disambiguate = members.filter((other) => other.name === m.name).length > 1;
        const label =
          m.name +
          (disambiguate ? ' · ' + m.ref.slice(-6) : '') +
          (current?.ref === m.ref ? t('（我）', ' (me)') : '');
        return opt(m.ref, label, chosen);
      })
      .join('');
  }

  function team(rows, route, upcoming = []) {
    const current = signedInStaff();
    const filters = view(route);
    if (!current || route === 'work-history' || filters.filter === 'devices') return { rows, bar: '' };
    const members = staffMembers();
    const owners = new Map(rows.map((task) => [task.id, ownerOf(task.id, members)]));
    const list = (scope) => scopeTasks(rows, scope, current, owners);
    const later = upcoming.filter((row) => {
      const ref = ownerOf(row.id, members).ref;
      return filters.scope === 'mine'
        ? ref === current.ref
        : filters.scope === 'unassigned'
          ? !ref
          : true;
    }).length;
    const choices = [
      ['mine', t('我的待办', 'My tasks')],
      ['team', t('团队待办', 'Team tasks')],
      ['unassigned', t('待分配', 'Unassigned')],
    ];
    return {
      rows: list(filters.scope),
      bar: `<div class="team-bar">
      <div class="team-choices" role="group" aria-label="${t('任务归属', 'Task owner')}">
      ${choices.map(([value, label]) => `<button type="button" ${action('task-scope', value)} aria-pressed="${filters.scope === value}">${h(label)} <b>${list(value).length}</b></button>`).join('')}
      </div>
      <div class="team-summary"><span class="team-member">${ui.icon('person', 18)}${h(current.name)}</span>${later ? btn('calendar', t('后续计划', 'Upcoming') + ' (' + later + ')', action('upcoming'), 'soft') : ''}</div></div>`,
    };
  }

  function ownerTag(id, members) {
    const owner = ownerOf(id, members);
    if (owner.unresolved)
      return tag(
        (owner.name || t('原负责人', 'Former owner')) + t(' · 待确认', ' · Check owner'),
        'warm',
      );
    if (!owner.ref) return tag(t('待分配', 'Unassigned'), 'quiet');
    return tag(
      t('负责', 'Owner') + ' · ' + owner.name,
      owner.ref === signedInStaff()?.ref ? '' : 'quiet',
    );
  }

  function assignmentPanel(task) {
    const owner = ownerOf(task.id);
    if (!signedInStaff()) return ownerTag(task.id);
    const placeholder = owner.unresolved
      ? `<option value="keep" selected disabled>${h(owner.name)} · ${t('请确认负责人', 'Confirm owner')}</option>`
      : '';
    return `<form id="v-assign" data-ui-form="assign" data-id="${h(task.id)}" class="assignment-panel v-stack">
        ${field(t('任务负责人', 'Task owner'), `<select name="staffRef">${placeholder}${opt('', t('暂不分配', 'Unassigned'), owner.unresolved ? 'keep' : owner.ref)}${memberOptions(owner.ref)}</select>`)}
        <div class="v-row">${!owner.ref ? btn('person', t('我来处理', 'Claim task'), action('claim', task.id), 'soft') : ''}
        ${btn('save', t('保存分配', 'Save assignment'), action('assign'), 'soft')}</div>
        <span id="v-assigned" role="status"></span>
      </form>`;
  }
  function save(id, ref, claim = false) {
    const actor = signedInStaff();
    const task = staffTasks().find((row) => row.id === id);
    const member = staffMembers().find((m) => m.ref === ref);
    if (!actor || !task || (ref && !member) || (claim && ownerOf(id).ref)) return;
    if (!assignTask(state, task, member, actor)) {
      legacyHooks.toast(t('负责人未变', 'Assignment unchanged'));
      return;
    }
    legacyHooks.save();
    if (dialog.open) dialog.close();
    legacyHooks.render();
    legacyHooks.toast(
      member ? t('已分配给 ', 'Assigned to ') + member.name : t('已移回待分配', 'Task unassigned'),
    );
  }
  handlers['task-scope'] = (scope) => {
    if (!signedInStaff() || !['mine', 'team', 'unassigned'].includes(scope)) return;
    Object.assign(view(currentRoute()), { scope, page: 1, filter: 'all', query: '', when: 'all' });
    legacyHooks.render();
  };
  handlers.upcoming = () => {
    if (!signedInStaff()) return;
    Object.assign(view('work-calls'), {
      scope: view('work-today').scope,
      filter: 'all',
      page: 1,
      query: '',
      when: 'later',
    });
    ui.show('work-calls');
  };
  handlers.claim = (id) => {
    const me = signedInStaff();
    if (me) save(id, me.ref, true);
  };
  handlers.assign = () => document.getElementById('v-assign')?.requestSubmit();
  forms.assign = (f, v) => {
    if (f.id !== 'v-assign' || f.elements.staffRef.value === 'keep') return;
    save(f.dataset.id, v('staffRef'));
  };
  return { team, ownerTag, assignmentPanel, ownerOf, memberOptions };
}
