import { currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { staffTasks } from '../../legacy/staff.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { applyBatch, batchScope, onLeave } from './admin-ops.js';

export function registerBatch(ui, current) {
  const { t, h, field, area, tick, opt, action, btn, forms, handlers, modal, adminActor, error } = ui;
  const staff = () => ui.staffMembers().filter((m) => !onLeave(state, m.ref));
  const availableVolunteers = () => ui.volunteers().filter((m) => !onLeave(state, m.ref));
  const selected = () => current().selected;
  const valid = () => adminActor() && ['admin-team', 'admin-patients'].includes(currentRoute());
  const summary = () => t('已选 ' + selected().size + ' 项', selected().size + ' selected');
  const checks = () => [...document.querySelectorAll('#admin-results [data-batch-id]')];
  let pending;

  function updateBar() {
    const box = document.getElementById('batch-bar');
    if (!box) return;
    const all = box.querySelector('input');
    const n = checks().filter((el) => el.checked).length;
    all.checked = n > 0 && n === checks().length;
    all.indeterminate = n > 0 && !all.checked;
    box.querySelector('[aria-live]').textContent = summary();
    for (const button of box.querySelectorAll('button')) button.disabled = !selected().size;
  }
  document.addEventListener('change', (e) => {
    if (!valid() || !e.target.matches('#admin-results [data-batch-id],#batch-all')) return;
    const affected = e.target.id === 'batch-all' ? checks() : [e.target];
    for (const el of affected) {
      el.checked = e.target.checked;
      if (el.checked) selected().add(el.dataset.batchId);
      else selected().delete(el.dataset.batchId);
    }
    updateBar();
  });
  handlers['batch-clear'] = () => {
    if (!valid()) return;
    selected().clear();
    for (const el of checks()) el.checked = false;
    updateBar();
  };
  function pick(id, label) {
    return `<label class="coord-inputs batch-pick v-tick"><input type="checkbox" data-batch-id="${h(id)}" aria-label="${t('选择 ', 'Select ')}${h(label)}" ${selected().has(id) ? 'checked' : ''}></label>`;
  }
  function bar(rows) {
    if (!rows.length || current().status === 'archived') return '';
    const checked = rows.every((r) => selected().has(r.id));
    const disabled = selected().size ? '' : ' disabled';
    return `<div id="batch-bar" class="coord-inputs v-between">
      <div class="v-row"><label class="v-tick"><input type="checkbox" id="batch-all" ${checked ? 'checked' : ''}><b>${t('全选本页', 'Select page')}</b></label>
      <span aria-live="polite">${summary()}</span></div>
      <div class="v-row">${btn('', t('清空选择', 'Clear selection'), action('batch-clear') + disabled, 'plain')}${btn('staff', t('批量分配', 'Assign selected'), action('batch-open') + disabled, 'soft')}</div>
    </div>`;
  }
  const options = (name, members) =>
    `<select name="${name}">${opt('', t('不调整', 'No change'))}${members.map((m) => opt(m.ref, ui.duties.option(m, members))).join('')}</select>`;
  const scope = () => batchScope(state, staffTasks(), currentRoute(), [...selected()]);
  const stale = () =>
    error(t('任务或成员已变更，请重新选择。', 'Tasks or members changed. Select again.'));
  handlers['batch-open'] = () => {
    if (!valid()) return;
    const s = scope();
    if (!s) return stale();
    pending = { version: s.version, route: currentRoute() };
    const labels = s.patients.map((p) => h(ui.patientOption(p.id))).join(' · ');
    const owners = s.byPatient ? t('档案负责人', 'Care coordinator') : t('任务负责人', 'Task owner');
    const unavailable = s.work.filter((r) => state.taskAssignments[r.id]?.handoff).length;
    const availableCalls = s.calls.filter((r) => {
      const a = state.taskAssignments[r.id];
      return !a?.handoff && !a?.volunteer && !a?.staffOnly;
    }).length;
    modal(
      t('批量分配', 'Assign selected'),
      `<form id="admin-batch" data-ui-form="batchAssign" class="v-stack">
      <div class="v-stack"><strong>${t('涉及 ' + s.patients.length + ' 位患者、' + s.work.length + ' 项待办', s.patients.length + ' patients · ' + s.work.length + ' tasks')}</strong>
        <p class="batch-scope">${labels}</p></div>
      ${field(owners, options('owner', staff()))}
      ${s.byPatient && s.work.length ? tick('includeWork', t('同时把现有待办交给新负责人', 'Also assign open tasks to this coordinator'), '') : ''}
      ${field(t('新增志愿者授权', 'Grant a volunteer access'), options('volunteer', availableVolunteers()))}
      <small>${t('志愿者将获得以上患者的随访权限，保留其他人的现有授权。', 'Grants follow-up access to the patients listed above. Existing access is kept.')}</small>
      ${availableCalls ? tick('dispatch', t('同时分配本轮空缺电话（' + availableCalls + ' 项）', 'Also assign open calls this round (' + availableCalls + ')'), '') : ''}
      <small>${t('保留已分给其他志愿者的电话和交接中的任务（' + unavailable + ' 项）。', 'Existing volunteer callers and pending handovers (' + unavailable + ') are preserved.')}</small>
      ${field(t('分配说明（仅团队可见）', 'Assignment note (team only)'), area('reason', '', '', 'required maxlength="500"'))}
    </form>`,
      'admin-batch',
      t('确认分配', 'Confirm assignments'),
    );
  };
  forms.batchAssign = (form, val) => {
    if (!valid() || form.id !== 'admin-batch' || pending?.route !== currentRoute()) return;
    if (!CareCloud.callsReady)
      return error(t('请先核对同步状态。', 'Check sync status before assigning.'));
    const s = scope();
    if (!s || s.version !== pending.version) return stale();
    const owner = staff().find((m) => m.ref === val('owner'));
    const volunteer = availableVolunteers().find((m) => m.ref === val('volunteer'));
    if ((val('owner') && !owner) || (val('volunteer') && !volunteer)) return stale();
    const includeWork = !!val('includeWork'),
      dispatch = !!val('dispatch');
    if ((includeWork && !owner) || (dispatch && !volunteer))
      return error(t('请为已勾选的任务选择相应人员。', 'Choose a person for each checked assignment.'));
    const result = applyBatch(
      state,
      s,
      { owner, includeWork, volunteer, dispatch, reason: val('reason') },
      adminActor(),
    );
    if (!result)
      return error(
        t(
          '请选择负责人或志愿者，并填写分配说明。',
          'Choose a staff member or volunteer and enter a note.',
        ),
      );
    const { owners, tasks, access, calls, skipped } = result;
    if (!owners && !tasks && !access && !calls)
      return error(
        t(
          '分配未变化，请核对现有分工和待接手任务。',
          'No changes. Check current owners and pending handovers.',
        ),
      );
    selected().clear();
    pending = null;
    ui.commitWork(
      t(
        `已分配档案 ${owners}、待办 ${tasks}、志愿者授权 ${access}、电话 ${calls}`,
        `Updated ${owners} files, ${tasks} tasks, ${access} grants and ${calls} calls`,
      ) + (skipped ? t('，保留原分工 ' + skipped + ' 项', ' · ' + skipped + ' unchanged') : ''),
    );
  };
  return { pick, bar };
}
