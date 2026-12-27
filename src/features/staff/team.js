import { currentRoute } from '../../core/navigation.js';
import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { state } from '../../data/store.js';
import { staffTasks } from '../../legacy/staff.js';
import { assignTask, taskOwner, scopeTasks } from './ownership.js';

export function createTeam(ui, view) {
  const { h, t, handlers, action, btn, tag, staffMembers, signedInStaff } = ui;
  const ownerOf = (id, members = staffMembers()) => taskOwner(state.taskAssignments, id, members);
  const ownersOf = (rows, members) => new Map(rows.map((task) => [task.id, ownerOf(task.id, members)]));
  const scopes = {
    mine: ['我的待办', 'My tasks'],
    team: ['团队待办', 'Team tasks'],
    unassigned: ['待分配', 'Unassigned'],
  };

  function teamBadge(rows, current) {
    const { scope } = view('work-today');
    const count =
      scope === 'team'
        ? rows.length
        : scopeTasks(rows, scope, current, ownersOf(rows, staffMembers())).length;
    return { count, label: t(...scopes[scope]) };
  }

  function team(rows, route, upcoming = []) {
    const current = signedInStaff();
    const filters = view(route);
    if (!current || route === 'work-history' || ['devices', 'monitor'].includes(filters.filter))
      return { rows, bar: '' };
    const members = staffMembers();
    const owners = ownersOf(rows, members);
    const list = (scope) => scopeTasks(rows, scope, current, owners);
    const later = upcoming.filter((row) => {
      const ref = ownerOf(row.id, members).ref;
      return filters.scope === 'mine'
        ? ref === current.ref
        : filters.scope === 'unassigned'
          ? !ref
          : true;
    }).length;
    const choices = Object.entries(scopes).map(([value, names]) => [value, t(...names)]);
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
    const actor = signedInStaff();
    const saved = state.taskAssignments[task.id];
    const claimable = actor && !saved?.staffRef && !saved?.handoff;
    const hint = saved?.handoff
      ? t('对方接手前，仍由原负责人负责。', 'The current owner remains responsible until acceptance.')
      : t(
          '更换负责人需由原负责人发起交接，或由管理员改派。',
          'To change owners, the owner can offer a handover or an admin can reassign.',
        );
    return `<div class="assignment-panel v-stack"><div class="v-row">${ownerTag(task.id)}
      ${claimable ? btn('person', t('我来处理', 'Claim task'), action('claim', task.id), 'soft') : ''}</div>
      ${!claimable && actor ? `<small>${hint}</small>` : ''}</div>`;
  }
  handlers.claim = (id) => {
    const actor = signedInStaff();
    const task = staffTasks().find((row) => row.id === id);
    if (!actor || !task) return;
    if (!assignTask(state, task, actor, actor)) {
      legacyHooks.toast(t('请核对当前负责人。', 'Check the current owner.'));
      return;
    }
    legacyHooks.save();
    if (dialog.open) dialog.close();
    legacyHooks.render();
    legacyHooks.toast(t('已领取任务', 'Task claimed'));
  };
  handlers['task-scope'] = (scope) => {
    if (!signedInStaff() || !Object.hasOwn(scopes, scope)) return;
    Object.assign(view(currentRoute()), { scope, page: 1 });
    legacyHooks.render();
  };
  handlers.upcoming = () => {
    if (!signedInStaff()) return;
    Object.assign(view('work-calls'), {
      scope: view(currentRoute() === 'work-today' ? 'work-today' : 'work-calls').scope,
      filter: 'all',
      page: 1,
      query: '',
      when: 'later',
    });
    ui.show('work-calls');
  };
  return { team, teamBadge, ownerTag, assignmentPanel, ownerOf };
}
