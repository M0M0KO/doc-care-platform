import { dialog } from '../../core/dom.js';
import { currentRoute } from '../../core/navigation.js';
import { demoWorkspace } from '../../data/store.js';

// Switching requires an administrator and an enabled sample, never a newly issued login.
export function createRoleDemo(
  ui,
  { admin, accountName, enabled, enter, myAccounts, patientExists, roleName, sampleName },
) {
  const { t, h, btn, field, action, opt, handlers, modal } = ui;
  const onHome = () => admin() && currentRoute() === 'accounts';
  const title = () =>
    demoWorkspace ? t('切换演示角色', 'Switch demo role') : t('只读查看', 'Read-only views');
  let inDemo = false;
  function identities() {
    const defaults = ['staff', 'family'].map((role) => ({
      id: role,
      role,
      name: accountName(role),
      on: enabled(role),
      patient: role === 'family' ? 'DOC-0001' : '',
    }));
    const samples = myAccounts()
      .filter((a) => a.sample && (demoWorkspace || a.role !== 'volunteer'))
      .map((a) => ({
        id: a.id,
        role: a.role,
        name: sampleName(a),
        on: a.on,
        patient: a.patient,
        issued: true,
      }));
    return [...defaults, ...samples].filter(
      (person) => person.on && (!person.patient || patientExists(person.patient)),
    );
  }
  function controls(person) {
    const { role, id, patient } = person;
    const view = role === 'staff' ? 'staff' : 'family:' + patient;
    const switchLabel =
      role === 'staff'
        ? t('切换为工作人员', 'Switch to staff')
        : role === 'volunteer'
          ? t('切换为志愿者', 'Switch to volunteer')
          : t('切换为家属', 'Switch to family');
    const control = demoWorkspace
      ? btn('person', switchLabel, action('try-role', id), 'solid')
      : btn('folder', t('只读查看', 'Read only'), action('admin-view', view), 'soft');
    const identity = [roleName(role), demoWorkspace && id, patient].filter(Boolean).join(' · ');
    return `<strong>${h(identity)}</strong><div class="v-row">${control}</div>`;
  }
  handlers['role-demo'] = () => {
    if (!onHome()) return;
    const options = identities();
    if (!options.length) {
      modal(
        title(),
        t('暂无可用账号，请先在账号管理中启用账号。', 'Enable an account in Account management first.'),
      );
      return;
    }
    const groups = ['staff', 'family', 'volunteer'].map((role) => {
      const entries = options
        .filter((item) => item.role === role)
        .map((item) => opt(item.id, item.name));
      return entries.length
        ? `<optgroup label="${h(roleName(role))}">${entries.join('')}</optgroup>`
        : '';
    });
    modal(
      title(),
      `<div class="v-stack">
      ${field(t('选择账号', 'Select account'), `<select id="demo-identity">${groups.join('')}</select>`)}
      <div id="demo-actions" class="v-stack" aria-live="polite"></div></div>`,
    );
    const select = dialog.querySelector('#demo-identity');
    const actions = dialog.querySelector('#demo-actions');
    const update = () => {
      actions.innerHTML = controls(options.find((item) => item.id === select.value));
    };
    select.addEventListener('change', update);
    update();
  };
  handlers['try-role'] = (id) => {
    if (
      !demoWorkspace ||
      !onHome() ||
      !dialog.open ||
      dialog.querySelector('#demo-identity')?.value !== id
    )
      return;
    const person = identities().find((item) => item.id === id);
    if (!person) return;
    inDemo = true;
    enter(person.role, person.issued ? id : '');
  };
  handlers['back-admin'] = () => {
    if (!demoWorkspace || !inDemo || admin()) return;
    inDemo = false;
    enter('admin');
  };
  return {
    launcher: () => btn('person', title(), action('role-demo'), 'soft'),
    returnButton: () =>
      inDemo ? btn('home', t('返回管理首页', 'Back to admin'), action('back-admin'), 'plain') : '',
  };
}
