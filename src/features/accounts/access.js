import { volunteerSample } from '../coordination/work.js';
import { recordRef } from '../../core/records.js';
import { defaultStaffRef, secondStaffRef } from '../staff/ownership.js';
import { installAccessGuards } from './guards.js';
import { createReview } from './review.js';
import { createRoleDemo } from './role-demo.js';
import { startRoute, canAccessRoute, isFamilyRoute, isManagementRoute } from './routes.js';
import { dialog, main } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentRoute } from '../../core/navigation.js';
import { demoWorkspace, state, persistState, replaceState } from '../../data/store.js';
import { enrollmentFields, patientRecord } from '../shared/enrollment.js';
import { demoNames, examples } from '../../demo/patients.js';
import { accountData } from './account-data.js';
import { registerDuties } from './member-duties.js';
import { createCalls } from '../volunteer/calls.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { clearHostedGrant, isCareDomain } from '../../services/hosted-agent.js';
import { headerTools } from '../../ui/header-tools.js';
import { icon, logo } from '../../ui/illustrations.js';

function createAccess(ui) {
  const adminEntry =
    (import.meta.env.CARE_LOCAL_TRIAL || isCareDomain()) &&
    ['admin-settings', 'admin-assistants'].includes(currentRoute()) &&
    location.hash;
  const {
    t,
    h,
    btn,
    action,
    handlers,
    staff,
    tag,
    opt,
    routes,
    stopVoice,
    focusMain,
    field,
    input,
    submit,
    modal,
    forms,
    error,
  } = ui;
  const sessionKey = 'care.access.v2',
    policyKey = demoWorkspace ? 'care.demo.accounts.v1' : 'care.accounts.v1';
  const accountStore = demoWorkspace ? sessionStorage : localStorage;
  const demoLogin = {
    account: '900001',
    password: '123456',
    account_type: 'demo',
    role: 'admin',
    data_scope: 'synthetic_only',
  };
  const demoProfiles = [
    demoLogin,
    { account: 'family', password: '123456', role: 'family' },
    { account: 'staff', password: '123456', role: 'staff' },
  ];
  const accounts = {
    family: ['患者与家属', 'Patient & family', 'family', '王建国', 'Jianguo Wang'],
    volunteer: ['志愿者', 'Volunteer', 'call'],
    staff: ['工作人员', 'Care team', 'assistant', '林晓', 'Xiao Lin'],
    admin: ['管理员', 'Administrator', 'folder', '陈宁', 'Ning Chen'],
  };
  const accountName = (id) => t(...accounts[id].slice(3));
  const roleName = (id) =>
    demoWorkspace && id === 'admin' ? t('演示管理员', 'Demo admin') : t(...accounts[id]);
  const policy = () => JSON.parse(accountStore.getItem(policyKey) || '{}');
  let role = demoWorkspace
    ? sessionStorage.getItem(sessionKey).slice(5)
    : sessionStorage.getItem(sessionKey) || '';
  const enabled = (id) => {
    if (sessionStorage.getItem(activeKey)) {
      const a = currentIssued();
      return (
        !!a &&
        a.on &&
        a.role === id &&
        (id === 'volunteer' || id === 'staff' || (id === 'family' && patientExists(a.patient)))
      );
    }
    return id !== 'volunteer' && Object.hasOwn(accounts, id) && policy()[id] !== false;
  };
  const start = () => startRoute(role);
  const admin = () => role === 'admin';
  const reviewing = () => admin() && !isManagementRoute(currentRoute());
  function patientLabel(id) {
    if (role === 'volunteer') return id;
    if (demoWorkspace && demoNames.has(id)) return t(...demoNames.get(id));
    return (
      state.patients.find((p) => p.id === id)?.name || (id === 'DOC-0001' ? accountName('family') : id)
    );
  }
  function patientMatches(id, q) {
    const names = demoWorkspace && demoNames.get(id);
    return [id, patientLabel(id), ...(names || [])].some((v) => v.toLowerCase().includes(q));
  }
  const patientOption = (id) => (patientLabel(id) === id ? id : id + ' · ' + patientLabel(id));
  const currentId = () => (staff() ? state.staffWorkspace.patientId : state.portal.patientId);
  const displayName = () => patientLabel(currentId());
  const patientExists = (id) => state.patients.some((p) => p.id === id);
  const canEnroll = (id) => state.patients.some((p) => p.id === id && !p.archivedAt);
  const allowed = (route) => canAccessRoute(role, route, routes);
  function enter(id, issuedId = '') {
    if (!id && !import.meta.env.CARE_LOCAL_TRIAL) clearHostedGrant();
    if (issuedId) sessionStorage.setItem(activeKey, issuedId);
    else sessionStorage.removeItem(activeKey);
    if (id && !enabled(id)) return;
    stopVoice();
    if (dialog.open) dialog.close();
    document.getElementById('dialog-content').innerHTML = '';
    document.getElementById('toast').textContent = '';
    document.getElementById('toast').classList.remove('visible');
    endReview();
    if (demoWorkspace && !id) {
      CareCloud.clear();
      sessionStorage.removeItem(sessionKey);
      main.replaceChildren();
      document.getElementById('v-top').replaceChildren();
      history.replaceState(null, '', '#login');
      location.reload();
      return;
    }
    role = id;
    sessionStorage.setItem(sessionKey, demoWorkspace ? 'demo-' + id : id);
    if (role === 'staff') ui.resetFilters();
    if (id === 'family') {
      state.portal.patientId = familyId();
      state.portal.visitId = '';
    }
    if (!role) {
      state.portal.mode = 'family';
      state.portal.patientId = 'DOC-0001';
    }
    history.replaceState(null, '', '#' + start());
    legacyHooks.render();
    focusMain();
  }
  const accountBar = () =>
    role
      ? `<div class="v-roles account-bar">${icon(role === 'family' ? 'family' : 'staff')}<strong>${volunteer(currentIssued()) ? t('志愿者', 'Volunteer') : roleName(role)}</strong>${roleDemo.returnButton()}${btn('', t('退出', 'Sign out'), action('logout'), 'plain')}</div>`
      : '<span class="empty-role"></span>';
  const plainHead = () =>
    `<div class="v-topbar family-top"><div class="v-width v-head"><div class="v-brand">${logo}<span>${t('意识障碍照护平台', 'Disorders of Consciousness Care Platform')}</span></div>${role ? accountBar() : ''}<div class="v-right">${headerTools(t)}</div></div></div>`;
  function login() {
    return `<section class="v-area sign-panel">
      <header class="v-hero"><h1>${t('欢迎回来', 'Welcome back')}</h1></header>
      <form class="v-stack" id="account-login" data-ui-form="signin" autocomplete="off">
        ${field(t('账号', 'Account ID'), input('account', '', 'type="text" autocapitalize="none" spellcheck="false" autocomplete="off" required maxlength="12"'))}
        ${field(t('密码', 'Password'), input('code', '', 'type="password" inputmode="numeric" autocomplete="off" required maxlength="32"'))}
        <p role="alert" class="v-error"></p>
        ${submit('account-login', t('登录', 'Sign in'), 'ok')}
        <button class="demo-access" type="button" ${action('fill-demo')}>
          <span>${icon('staff', 23)}${t('演示管理员', 'Demo administrator')}</span>
          <b>${t('一键填入', 'Fill in')}</b>
          <small>${t('账号', 'ID')} ${demoLogin.account}　${t('密码', 'Password')} ${demoLogin.password}</small>
        </button>
      </form></section>`;
  }
  // Synthetic identities only. Keep them outside records, exports and local storage.
  const issuedKey = 'care.issued.v1',
    activeKey = 'care.issued.current';
  // These fixtures exist only in the synthetic demo. Store overrides for disabled accounts.
  const fixtures = [
    ...examples
      .slice(1)
      .map((e, i) => ({ id: 'family0' + (i + 2), role: 'family', patient: e.patient })),
    { id: 'staff02', role: 'staff', patient: '', staffRef: secondStaffRef },
    {
      id: 'volunteer',
      role: 'volunteer',
      staffRef: volunteerSample,
      patient: '',
      assigned: ['DOC-0001', 'DOC-0002'],
    },
  ].map((a) => ({ ...a, code: '123456', on: true, demo: true, sample: true }));
  const issued = () => {
    const rows = JSON.parse(sessionStorage.getItem(issuedKey) || '[]');
    return [
      ...rows.filter((a) => !a.sample),
      ...fixtures.map((a) => ({
        ...a,
        assigned: rows.find((r) => r.sample && r.id === a.id)?.assigned ?? a.assigned,
        on: !rows.some((r) => r.sample && r.id === a.id && !r.on),
      })),
    ];
  };
  const volunteer = (a) => a?.role === 'volunteer';
  const sampleName = (a) =>
    a.role === 'staff'
      ? t('周岚', 'Lan Zhou')
      : volunteer(a)
        ? t('许安', 'An Xu')
        : patientLabel(a.patient);
  const accountRoles = ['family', 'staff', 'volunteer'];
  const myAccounts = () => issued().filter((a) => a.demo === demoWorkspace);
  function disabledDemoMembers() {
    const refs = new Set(
      myAccounts()
        .filter((a) => a.sample && !a.on && a.staffRef)
        .map((a) => a.staffRef),
    );
    if (policy().staff === false) refs.add(defaultStaffRef);
    return refs;
  }
  function accountCounts(rows) {
    // Include the two built-in accounts and keep disabled accounts available for reactivation.
    const counts = { all: 2 + rows.length, family: 1, staff: 1, volunteer: 0 };
    for (const row of rows) if (accountRoles.includes(row.role)) counts[row.role]++;
    return counts;
  }
  function accountRole() {
    return accountRoles.includes(history.state?.accountRole) ? history.state.accountRole : 'all';
  }
  function rememberAccountRole(id) {
    history.replaceState({ ...history.state, accountRole: id }, '');
  }
  function openAccounts(id = 'all') {
    if (!admin() || (id !== 'all' && !accountRoles.includes(id))) return;
    const here = currentRoute() === 'account-settings';
    if (!here) ui.show('account-settings');
    rememberAccountRole(id);
    if (here) legacyHooks.render();
  }
  handlers['account-filter'] = (id) => {
    if (canIssue()) openAccounts(id);
  };
  ui.accountTotal = () => (admin() ? accountCounts(myAccounts()).all : 0);
  ui.accountRoleLinks = () => {
    if (!admin()) return [];
    const counts = accountCounts(myAccounts());
    const selected = canIssue() && accountRole();
    return accountRoles.map((id) => [
      id,
      accounts[id][0],
      accounts[id][1],
      id === 'volunteer' ? 'phone' : id,
      () => openAccounts(id),
      selected === id,
      counts[id],
    ]);
  };
  function accountFilters(counts, selected) {
    const title = (id) => (id === 'all' ? t('全部', 'All') : roleName(id));
    const n = counts[selected];
    return `<div class="v-row account-filters" role="group" aria-label="${t('按账号类型筛选', 'Filter by account type')}">${[
      'all',
      ...accountRoles,
    ]
      .map((id) => {
        return btn(
          '',
          title(id) + ' (' + counts[id] + ')',
          action('account-filter', id) + ' aria-pressed="' + (selected === id) + '"',
          selected === id ? 'solid' : 'soft',
        );
      })
      .join('')}</div>
      <div class="account-list-head v-row" role="status"><strong>${title(selected)}</strong><span class="v-muted">${t(`共 ${n} 个账号`, `${n} account${n === 1 ? '' : 's'}`)}</span></div>`;
  }
  const currentIssued = () => myAccounts().find((a) => a.id === sessionStorage.getItem(activeKey));
  // Assignment references are opaque. Account IDs and passwords never enter the clinical snapshot.
  function staffRef(account) {
    if (account.staffRef) return account.staffRef;
    const key = 'care.staff-ref.' + account.id;
    if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, recordRef());
    return sessionStorage.getItem(key);
  }
  function staffMembers() {
    if (!['staff', 'admin'].includes(role)) return [];
    const people = myAccounts()
      .filter((a) => a.on && a.role === 'staff')
      .map((a) => ({
        ref: staffRef(a),
        name: a.sample ? sampleName(a) : a.alias,
      }));
    if (policy().staff !== false) people.unshift({ ref: defaultStaffRef, name: accountName('staff') });
    return people;
  }
  function signedInStaff() {
    if (role !== 'staff' || !enabled(role)) return null;
    const account = currentIssued();
    const ref = account ? staffRef(account) : defaultStaffRef;
    return staffMembers().find((m) => m.ref === ref) || null;
  }
  function activeWorkRef() {
    if (role === 'staff') return signedInStaff()?.ref;
    const account = role === 'volunteer' && currentIssued();
    return account ? staffRef(account) : null;
  }
  const familyId = () => currentIssued()?.patient || 'DOC-0001';
  const canIssue = () => admin() && currentRoute() === 'account-settings';
  const saveIssued = (rows) =>
    sessionStorage.setItem(
      issuedKey,
      JSON.stringify(rows.filter((a) => !a.sample || !a.on || volunteer(a))),
    );
  const demoNumber = () => String(10000000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90000000));
  const assignedIds = (a) => {
    if (!volunteer(a)) return [];
    const ref = staffRef(a);
    return state.patients
      .filter((p) => !p.archivedAt && (p.volunteerScope?.[ref] ?? !!a.assigned?.includes(p.id)))
      .map((p) => p.id);
  };
  const volunteerProfile = (a) => ({
    ref: staffRef(a),
    name: a.sample ? sampleName(a) : a.alias,
    assigned: assignedIds(a),
  });
  const volunteers = () =>
    ['admin', 'staff'].includes(role)
      ? myAccounts()
          .filter((a) => volunteer(a) && a.on)
          .map(volunteerProfile)
      : [];
  const adminActor = () =>
    admin() && !reviewing() ? { ref: 'admin', name: accountName('admin') } : null;
  const accountHistory = () =>
    adminActor()
      ? [
          ...JSON.parse(sessionStorage.getItem(issuedKey + '.log.' + demoWorkspace) || '[]'),
          ...(policy().log || []),
        ]
          .map((row) => ({
            ...row,
            roleLabel: Object.hasOwn(accounts, row.kind) ? roleName(row.kind) : '',
          }))
          .sort((a, b) => b.at - a.at)
      : [];

  function assignmentFields(selected = []) {
    return `<fieldset class="assign-list"><legend>${t('分配随访患者（可多选）', 'Assign patients for calls')}</legend>
      <div>${state.patients
        .filter((p) => !p.archivedAt)
        .map(
          (p) =>
            `<label class="v-tick"><input type="checkbox" name="assigned" value="${h(p.id)}" ${selected.includes(p.id) ? 'checked' : ''}><span>${h(patientOption(p.id))}</span></label>`,
        )
        .join('')}</div></fieldset>`;
  }
  const readAssigned = (f) => [...new Set(new FormData(f).getAll('assigned').filter(canEnroll))];
  const canAssign = () => canIssue() || !!(adminActor() && currentRoute() === 'admin-team');
  function memberByRef(ref) {
    if (ref === defaultStaffRef && enabled('staff'))
      return { id: 'staff', role: 'staff', name: accountName('staff') };
    const a = myAccounts().find(
      (row) => row.on && (row.role === 'staff' || volunteer(row)) && staffRef(row) === ref,
    );
    return a && { id: a.id, role: a.role, name: a.sample ? sampleName(a) : a.alias };
  }
  registerDuties(ui, { canAssign, memberByRef, logIssued });
  handlers.volAssign = (id) => {
    if (!canAssign()) return;
    const a = myAccounts().find((r) => volunteer(r) && (r.id === id || staffRef(r) === id));
    if (!a) return;
    modal(
      t('分配随访患者', 'Assign patients') + ' · ' + (a.sample ? sampleName(a) : a.alias),
      `<form id="assignment" data-ui-form="volAssign" data-id="${h(a.id)}" class="v-stack">
        <p>${t('勾选后志愿者可随访这些患者。取消勾选即可移除，全部取消后将看不到任何患者。', 'Select patients for this volunteer. Clear all selections to remove access to all patients.')}</p>
        ${assignmentFields(assignedIds(a))}</form>`,
      'assignment',
      t('保存分配', 'Save assignments'),
    );
  };
  forms.volAssign = (f) => {
    if (!canAssign() || f.id !== 'assignment') return;
    const rows = issued(),
      a = rows.find((r) => r.demo === demoWorkspace && r.id === f.dataset.id && volunteer(r));
    if (!a) return;
    const before = assignedIds(a);
    a.assigned = [
      ...readAssigned(f),
      ...(a.assigned || []).filter((id) => patientExists(id) && !canEnroll(id)),
    ];
    ui.syncVolunteerScope(volunteerProfile(a), before, a.assigned.filter(canEnroll));
    saveIssued(rows);
    logIssued(a, 'assign');
    if (dialog.open) dialog.close();
    legacyHooks.render();
  };

  const { beginReview, endReview, reviewButton, reviewBar } = createReview(ui, {
    admin,
    openAccounts,
    reviewing,
    patientExists,
    patientOption,
    currentId,
  });
  const roleDemo = createRoleDemo(ui, {
    admin,
    accountName,
    enabled,
    enter,
    myAccounts,
    patientExists,
    roleName,
    sampleName,
  });
  const { canCall, demoCalls, appendCall, volunteerView } = createCalls({
    ...ui,
    getRole: () => role,
    enabled,
    assignedIds,
    currentIssued,
    volunteerProfile,
    sampleName,
    patientOption,
  });
  function issuedCard(a) {
    const ref = a.role === 'family' ? '' : staffRef(a);
    return `<article class="v-box v-between"><div class="v-stack">
      <div class="v-row"><h2>${a.sample ? sampleName(a) : h(a.alias)} · ${volunteer(a) ? t('志愿者', 'Volunteer') : roleName(a.role)}</h2>${tag(a.on ? t('使用中', 'Active') : t('已停用', 'Disabled'), a.on ? '' : 'warm')}</div>
      ${a.sample ? '' : `<p>${t('账号', 'ID')} · ${h(a.id)}</p>`}
      ${a.role === 'family' ? accountData(state, a.patient, ui, a.sample ? a.patient : patientOption(a.patient)) : ui.duties.summary(ref)}
        ${volunteer(a) ? `<p>${t('已分配', 'Assigned')} · ${assignedIds(a).map(h).join('、') || t('暂无患者', 'None')}</p>` : ''}</div>
      <div class="v-row">${ref && a.on ? ui.duties.button(ref) : ''}${volunteer(a) ? btn('family', t('分配患者', 'Assign patients'), action('volAssign', a.id), 'soft') : ''}${btn('', a.on ? t('停用账号', 'Disable account') : t('恢复账号', 'Enable account'), action('toggle-issued', a.id))}${a.on && a.role === 'staff' ? ui.handoverLink(ref) : ''}</div></article>`;
  }
  handlers['add-account'] = () => {
    if (!canIssue()) return;
    modal(
      t('新增账号', 'New account'),
      `<form id="new-account" class="v-stack" data-ui-form="issue" autocomplete="off">
      ${field(t('账号类型', 'Account type'), `<select name="kind">${['family', 'staff', 'volunteer'].map((k) => opt(k, roleName(k))).join('')}</select>`)}
      <fieldset class="patient-mode" aria-label="${t('患者档案', 'Patient record')}">
        <label><input type="radio" name="patientMode" value="existing" checked>${icon('folder')}${t('已有档案', 'Existing record')}</label>
        <label><input type="radio" name="patientMode" value="new">${icon('plus')}${t('新建患者', 'New patient')}</label>
      </fieldset>
      ${field(
        t('选择患者', 'Patient'),
        `<select name="patient" required>${opt('', t('请选择患者', 'Select a patient'))}${state.patients
          .filter((p) => !p.archivedAt)
          .map((p) => opt(p.id, patientOption(p.id)))
          .join('')}</select>`,
      )}
      <fieldset class="v-stack new-patient-fields" hidden disabled>
        ${CareCloud.active ? `<p>${t('共享模拟库仅支持已有档案。断开后可在本地新建患者。', 'The shared demo uses a fixed patient list. Disconnect to create a local patient.')}</p>` : enrollmentFields(ui, true)}
        <label class="v-tick" hidden><input name="confirmName" type="checkbox"><span></span></label>
      </fieldset>
      ${assignmentFields()}
      ${field(t('账号称呼', 'Display name'), input('alias', '', 'required maxlength="24"'))}</form>`,
      'new-account',
      t('创建账号', 'Create account'),
      '',
      'plus',
    );
    const f = dialog.querySelector('#new-account');
    const submit = dialog.querySelector('[form="new-account"]');
    const modes = f.querySelector('.patient-mode');
    const fields = f.querySelector('.new-patient-fields');
    const update = () => {
      const family = f.elements.kind.value === 'family';
      const creating = family && f.elements.patientMode.value === 'new';
      const list = f.querySelector('.assign-list');
      list.disabled = f.elements.kind.value !== 'volunteer';
      list.hidden = list.disabled;
      modes.disabled = modes.hidden = !family;
      fields.disabled = fields.hidden = !creating;
      f.elements.patient.disabled = f.elements.patient.closest('label').hidden = !family || creating;
      submit.disabled = creating && CareCloud.active;
      submit.querySelector('span').textContent = creating
        ? t('建档并创建账号', 'Create record and account')
        : t('创建账号', 'Create account');
      f.elements.alias.placeholder = family
        ? t('例如，小林家属', 'e.g. Alex’s family')
        : t('例如，随访员小陈', 'e.g. Casey');
      dialog.querySelector('#v-error').textContent = '';
    };
    f.elements.kind.onchange = update;
    modes.onchange = update;
    if (f.elements.patientName)
      f.elements.patientName.oninput = () => {
        const check = f.elements.confirmName;
        check.checked = false;
        check.closest('label').hidden = true;
        dialog.querySelector('#v-error').textContent = '';
      };
    update();
  };
  forms.issue = (f, val, data) => {
    if (!canIssue() || !dialog.open || f !== dialog.querySelector('#new-account')) return;
    const kind = val('kind'),
      alias = val('alias');
    if (!alias || alias.length > 24 || !['family', 'staff', 'volunteer'].includes(kind))
      return error(t('请核对称呼和档案。', 'Check the name and record.'));
    let patient = '',
      file;
    if (kind === 'family') {
      if (val('patientMode') === 'new') {
        if (CareCloud.active) return;
        file = patientRecord(state.patients, data);
        if (!file?.name)
          return error(t('请核对患者姓名和基本信息。', 'Check the patient name and details.'));
        const same = state.patients.find((p) =>
          [p.name, ...((demoWorkspace && demoNames.get(p.id)) || [])].some(
            (name) => name && name.toLowerCase() === file.name.toLowerCase(),
          ),
        );
        const check = f.elements.confirmName;
        if (same && (!check.checked || check.dataset.name !== file.name)) {
          check.closest('label').hidden = false;
          check.nextElementSibling.textContent = t(
            '已核对，另建同名患者档案',
            'Confirmed a different patient with the same name',
          );
          check.dataset.name = file.name;
          return error(
            t(`已有同名档案 ${same.id}，请核对。`, `Check the matching record ${same.id}.`),
            check,
          );
        }
        patient = file.id;
      } else {
        patient = val('patient');
        if (val('patientMode') !== 'existing' || !canEnroll(patient))
          return error(t('请选择已有患者。', 'Select an existing patient.'));
      }
    }
    const rows = issued();
    let id = demoNumber();
    while (rows.some((a) => a.id === id)) id = demoNumber();
    const a = {
      id,
      code: demoNumber(),
      role: kind,
      ...(kind === 'staff' || kind === 'volunteer' ? { staffRef: recordRef() } : {}),
      assigned: kind === 'volunteer' ? readAssigned(f) : [],
      patient,
      alias,
      demo: demoWorkspace,
      on: true,
    };
    // Credentials stay in this tab. Persist the clinical workspace last so a failed
    // write cannot leave an unlinked patient, orphaned account or audit entry.
    const previous = state;
    const prior = [issuedKey, issuedKey + '.log.' + demoWorkspace].map((key) => [
      key,
      sessionStorage.getItem(key),
    ]);
    try {
      saveIssued([a, ...rows]);
      logIssued(a, 'create');
      if (file) {
        replaceState(structuredClone(previous));
        state.patients.unshift(file);
        persistState((message) => {
          throw new Error(message);
        });
      }
    } catch {
      replaceState(previous);
      for (const [key, value] of prior) {
        if (value === sessionStorage.getItem(key)) continue;
        if (value === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, value);
      }
      return error(
        t('未能保存，请检查浏览器存储空间后重试。', 'Unable to save. Check browser storage and retry.'),
      );
    }
    rememberAccountRole('all');
    if (kind === 'volunteer' && a.assigned.length)
      ui.syncVolunteerScope(volunteerProfile(a), [], a.assigned);
    legacyHooks.render();
    legacyHooks.openDialog(
      t('账号已创建', 'Account created'),
      `<div class="v-area v-stack"><h2>${h(alias)} · ${roleName(kind)}</h2>
      ${patient ? `<p>${h(patientOption(patient))}</p>` : ''}
      <p>${t('演示账号', 'Demo ID')} <b>${a.id}</b></p><p>${t('演示密码', 'Demo password')} <b>${a.code}</b></p>
      <small>${t('仅在当前标签页有效', 'Valid in this tab only')}</small></div>`,
      btn('', t('完成', 'Done'), 'data-action="close-dialog"', 'solid'),
    );
  };
  function logIssued(a, event) {
    const row = { at: Date.now(), date: new Date().toLocaleString(), event, issued: a.id, kind: a.role };
    const key = issuedKey + '.log.' + demoWorkspace;
    sessionStorage.setItem(
      key,
      JSON.stringify([row, ...JSON.parse(sessionStorage.getItem(key) || '[]')].slice(0, 100)),
    );
  }
  handlers['toggle-issued'] = (id) => {
    if (!canIssue()) return;
    const rows = issued(),
      a = rows.find((row) => row.demo === demoWorkspace && row.id === id);
    if (!a || (a.on && !confirm(ui.disableMessage(a.id, a.role)))) return;
    if (a.on && (volunteer(a) || a.role === 'staff')) ui.beforeDisable(staffRef(a), a.role);
    a.on = !a.on;
    saveIssued(rows);
    logIssued(a, a.on ? 'enable' : 'disable');
    legacyHooks.render();
  };
  function adminView() {
    if (currentRoute() === 'accounts')
      return `<section class="v-area v-stack admin-home"><div class="v-between account-title"><h1>${ui.pic('home')}${t('管理首页', 'Administration')}</h1>${roleDemo.launcher()}</div>${ui.overview()}</section>`;
    if (currentRoute().startsWith('admin-') && routes[currentRoute()])
      return `<section class="v-area v-stack v-${currentRoute()}">${routes[currentRoute()]()}</section>`;
    const rows = myAccounts();
    const accountFilter = accountRole();
    return `<section class="v-area v-stack admin-accounts"><div class="v-between account-title"><h1>${ui.pic('account')}${t('账号管理', 'Account management')}</h1><div class="v-row">${reviewButton('home', '', '管理首页', 'Admin home', 'home')}${btn('plus', t('新增账号', 'New account'), action('add-account'), 'solid')}</div></div>
      ${accountFilters(accountCounts(rows), accountFilter)}
      ${rows
        .filter((a) => !a.sample && (accountFilter === 'all' || a.role === accountFilter))
        .map(issuedCard)
        .join('')}
      ${accountRoles
        .filter((id) => accountFilter === 'all' || accountFilter === id)
        .map((id) =>
          id === 'volunteer'
            ? rows
                .filter((a) => a.sample && volunteer(a))
                .map(issuedCard)
                .join('')
            : `<div class="v-box v-between"><div class="v-stack"><div class="v-row"><h2>${accountName(id)} · ${roleName(id)}</h2>${tag(enabled(id) ? t('使用中', 'Active') : t('已停用', 'Disabled'), enabled(id) ? '' : 'warm')}</div>${id === 'family' ? accountData(state, 'DOC-0001', ui) : ui.duties.summary(defaultStaffRef)}</div>
            <div class="v-row">${id === 'staff' && enabled(id) ? ui.duties.button(defaultStaffRef) : ''}${btn('', enabled(id) ? t('停用账号', 'Disable account') : t('恢复账号', 'Enable account'), action('toggle', id))}${id === 'staff' && enabled(id) ? ui.handoverLink(defaultStaffRef) : ''}</div></div>${rows
              .filter((a) => a.sample && a.role === id)
              .map(issuedCard)
              .join('')}`,
        )
        .join('')}</section>`;
  }
  handlers.toggle = (id) => {
    if (role !== 'admin' || !['family', 'staff'].includes(id)) return;
    const p = policy(),
      on = !enabled(id);
    if (!on && !confirm(ui.disableMessage(accountName(id), id))) return;
    if (!on && id === 'staff') ui.beforeDisable(defaultStaffRef, 'staff');
    p[id] = on;
    p.log = [{ at: Date.now(), date: new Date().toLocaleString(), id, on }, ...(p.log || [])].slice(
      0,
      100,
    );
    accountStore.setItem(policyKey, JSON.stringify(p));
    legacyHooks.render();
  };
  handlers.logout = () => enter('');
  // Browser-only account simulation. Never use this directory for real identities or records.
  const directory = [
    ['106825', '158206', 'family'],
    ['273640', '361825', 'staff'],
    ['485192', '729406', 'admin'],
  ];
  handlers['fill-demo'] = () => {
    if (role) return;
    const f = document.getElementById('account-login');
    f.elements.account.value = demoLogin.account;
    f.elements.code.value = demoLogin.password;
    f.querySelector('.v-error').textContent = '';
    f.querySelector('[type=submit]').focus({ preventScroll: true });
  };
  forms.signin = (f, val) => {
    if (role) return;
    const a = issued().find(
      (row) => row.on && row.id === val('account') && row.code === f.elements.code.value,
    );
    if (
      a &&
      !a.demo &&
      (a.role === 'volunteer' || a.role === 'staff' || (a.role === 'family' && patientExists(a.patient)))
    ) {
      f.reset();
      enter(a.role, a.id);
      return;
    }
    const demo = a?.demo
      ? a
      : demoProfiles.find(
          (row) =>
            row.account === val('account').toLowerCase() && row.password === f.elements.code.value,
        );
    if (
      demo &&
      (a || JSON.parse(sessionStorage.getItem('care.demo.accounts.v1') || '{}')[demo.role] !== false)
    ) {
      if (a) sessionStorage.setItem(activeKey, a.id);
      else sessionStorage.removeItem(activeKey);
      f.reset();
      sessionStorage.setItem(sessionKey, 'demo-' + demo.role);
      sessionStorage.setItem(
        adminEntry && demo.role === 'admin' ? 'care.openSettings' : 'care.openAdmin',
        (demo.role === 'admin' && adminEntry) || '1',
      );
      history.replaceState(null, '', '#' + start());
      location.reload();
      return;
    }
    const match = directory.find(
      ([account, code]) => account === val('account') && code === f.elements.code.value,
    );
    f.elements.code.value = '';
    if (!match || !enabled(match[2])) {
      f.querySelector('.v-error').textContent = t(
        '登录失败，请核对账号和密码。',
        'Sign-in failed. Check your account ID and password.',
      );
      f.elements.code.focus();
      return;
    }
    enter(match[2]);
  };
  window.addEventListener('storage', (e) => {
    if (e.key === policyKey) {
      if (role && !enabled(role)) enter('');
      else if (!role || role === 'admin') legacyHooks.render();
    }
  });
  window.addEventListener('pageshow', (event) => {
    if (
      role &&
      (!enabled(role) || sessionStorage.getItem(sessionKey) !== (demoWorkspace ? 'demo-' + role : role))
    )
      enter('');
    else if (event.persisted && !role) legacyHooks.render();
  });
  const lockView = installAccessGuards({
    getRole: () => role,
    activeWorkRef,
    reviewing,
    enabled,
    enter,
    allowed,
    canCall,
    canIssue,
    admin,
    familyId,
  });

  return {
    accountName,
    roleName,
    getRole: () => role,
    checkSession() {
      if (!enabled(role)) role = '';
    },
    start,
    admin,
    reviewing,
    isFamilyRoute,
    patientMatches,
    patientOption,
    displayName,
    patientExists,
    beginReview,
    endReview,
    reviewButton,
    reviewBar,
    lockView,
    allowed,
    accountBar,
    plainHead,
    login,
    volunteer,
    currentIssued,
    staffMembers,
    signedInStaff,
    activeWorkRef,
    adminActor,
    accountHistory,
    volunteers,
    familyId,
    demoCalls,
    disabledDemoMembers,
    appendCall,
    volunteerView,
    adminView,
  };
}
export { createAccess };
