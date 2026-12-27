import { volunteerSample } from '../coordination/work.js';
import { recordRef } from '../../core/records.js';
import { defaultStaffRef, secondStaffRef } from '../staff/ownership.js';
import { installAccessGuards } from './guards.js';
import { createReview } from './review.js';
import { startRoute, canAccessRoute, isFamilyRoute, isManagementRoute } from './routes.js';
import { adminPreview, adminSections } from '../../config/routes.js';
import { dialog, main } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentRoute } from '../../core/navigation.js';
import { demoWorkspace, state } from '../../data/store.js';
import { demoNames, examples, exampleFor } from '../../demo/patients.js';
import { createCalls } from '../volunteer/calls.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { clearHostedGrant, isCareDomain } from '../../services/hosted-agent.js';
import { headerTools } from '../../ui/header-tools.js';
import { icon, logo } from '../../ui/illustrations.js';

function createAccess(ui) {
  const openTrialSettings =
    (import.meta.env.CARE_LOCAL_TRIAL || isCareDomain()) && currentRoute() === 'admin-settings';
  const {
    t,
    h,
    btn,
    action,
    handlers,
    staff,
    tag,
    opt,
    tile,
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
  function demoEntry(id, compact = false) {
    if (!demoWorkspace || !admin() || !['staff', 'family'].includes(id)) return '';
    const profile = demoProfiles.find((p) => p.role === id);
    const title =
      id === 'family' ? t('进入家属端', 'Try family account') : t('进入工作台', 'Try staff account');
    const button = enabled(id)
      ? btn(id === 'family' ? 'family' : 'staff', title, action('try-role', id), 'solid')
      : '';
    if (compact) return button;
    return `<div class="demo-profile"><div><span>${t('演示账号', 'Demo ID')} <b>${profile.account}</b></span><span>${t('密码', 'Password')} <b>${profile.password}</b></span></div>${button}</div>`;
  }
  handlers['try-role'] = (id) => {
    if (!demoWorkspace || !admin()) return;
    const sample = myAccounts().find((a) => a.sample && a.on && a.id === id);
    if (sample) {
      enter(sample.role, sample.id);
      return;
    }
    if (!['family', 'staff'].includes(id) || !enabled(id)) return;
    enter(id);
  };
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
  function adminLinks() {
    const group = (title, links, cls = '') => `<section class="admin-group">
      <h2>${title}</h2><div class="v-tiles admin-links ${cls}">${links
        .map(([id, cn, en, art, tone]) => {
          const extra =
            id === 'patients'
              ? tag(String(state.patients.filter((p) => !p.archivedAt).length))
              : adminPreview(id)
                ? tag(t('只读', 'Read only'), 'quiet')
                : '';
          return tile(art, cn, en, action('admin-view', id), tone, extra);
        })
        .join('')}</div></section>`;
    const split = adminSections.findIndex(([id]) => id === 'research');
    return (
      group(t('人员与工作', 'People and work'), adminSections.slice(0, split)) +
      group(t('研究与系统', 'Research and settings'), adminSections.slice(split), 'system-links')
    );
  }
  const allowed = (route) => canAccessRoute(role, route, routes);
  function enter(id, issuedId = '') {
    if (!id && !import.meta.env.CARE_LOCAL_TRIAL) clearHostedGrant();
    if (issuedId) sessionStorage.setItem(activeKey, issuedId);
    else sessionStorage.removeItem(activeKey);
    if (id && !enabled(id)) return;
    accountFilter = 'all';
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
      ? `<div class="v-roles account-bar">${icon(role === 'family' ? 'family' : 'staff')}<strong>${volunteer(currentIssued()) ? t('志愿者', 'Volunteer') : roleName(role)}</strong>${btn('', t('退出', 'Sign out'), action('logout'), 'plain')}</div>`
      : '<span class="empty-role"></span>';
  const plainHead = () =>
    `<div class="v-topbar family-top"><div class="v-width v-head"><div class="v-brand">${logo}<span>${t('意识障碍照护平台', 'Disorders of Consciousness Care Platform')}</span></div>${role ? accountBar() : ''}<div class="v-right">${headerTools(t)}</div></div></div>`;
  const scope = (id) =>
    id === 'volunteer'
      ? t('仅可查看分配给自己的患者、电话随访并记录结果', 'Assigned patients and call notes only')
      : id === 'family'
        ? t('记录近况、添加资料、查看报告', 'Add notes and records, view reports')
        : t('管理患者档案、处理随访和家属求助', 'Manage records, follow-ups and requests');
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
  let accountFilter = 'all';
  ui.activeAccountFilter = () => (demoWorkspace ? accountFilter : null);
  handlers['account-filter'] = (id) => {
    if (!canIssue() || !['all', 'family', 'staff', 'volunteer'].includes(id)) return;
    accountFilter = id;
    legacyHooks.render();
  };
  function accountFilters() {
    return `<div class="v-row">${['all', 'family', 'staff', 'volunteer']
      .map((id) => {
        const count =
          id === 'all'
            ? 2 + myAccounts().length
            : Number(id !== 'volunteer') + myAccounts().filter((a) => a.role === id).length;
        return btn(
          '',
          (id === 'all' ? t('全部', 'All') : roleName(id)) + ' (' + count + ')',
          action('account-filter', id) + ' aria-pressed="' + (accountFilter === id) + '"',
          accountFilter === id ? 'solid' : 'soft',
        );
      })
      .join('')}</div>`;
  }
  function trySample(a) {
    return a?.sample && a.on
      ? btn(
          a.patient ? 'family' : 'staff',
          volunteer(a)
            ? t('进入随访', 'Open calls')
            : a.patient
              ? t('进入家属端', 'Try family account')
              : t('进入工作台', 'Try staff account'),
          action('try-role', a.id),
          'solid',
        )
      : '';
  }
  const myAccounts = () => issued().filter((a) => a.demo === demoWorkspace);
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
        ].sort((a, b) => b.at - a.at)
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
    reviewing,
    patientExists,
    patientOption,
    currentId,
    demoEntry,
    trySample,
    myAccounts,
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
    return `<article class="v-box v-between"><div class="v-stack">
      <div class="v-row"><h2>${a.sample ? sampleName(a) : h(a.alias)} · ${volunteer(a) ? t('志愿者', 'Volunteer') : roleName(a.role)}</h2>${tag(a.on ? t('使用中', 'Active') : t('已停用', 'Disabled'), a.on ? '' : 'warm')}</div>
      <p>${a.patient ? h(a.patient) + ' · ' : ''}${a.sample && a.patient ? t(...exampleFor(a.patient).summary) : scope(a.role)}</p>
        ${volunteer(a) ? `<p>${t('已分配', 'Assigned')} · ${assignedIds(a).map(h).join('、') || t('暂无患者', 'None')}</p>` : ''}</div>
      <div class="v-row">${volunteer(a) ? btn('family', t('分配患者', 'Assign patients'), action('volAssign', a.id), 'soft') : a.sample ? (a.patient ? reviewButton('family', a.patient, '只读查看家属端', 'Preview family view') : reviewButton('staff', '', '只读查看工作台', 'Preview workspace')) : ''}${btn('', a.on ? t('停用账号', 'Disable account') : t('恢复账号', 'Enable account'), action('toggle-issued', a.id))}${a.on && a.role === 'staff' ? ui.handoverLink(staffRef(a)) : ''}</div>
      <div class="demo-profile"><div><span>${t('演示账号', 'Demo ID')} <b>${h(a.id)}</b></span><span>${t('演示密码', 'Demo password')} <b>${h(a.code)}</b></span></div>${trySample(a)}</div></article>`;
  }
  handlers['add-account'] = () => {
    if (!canIssue()) return;
    modal(
      t('新增账号', 'New account'),
      `<form id="new-account" class="v-stack" data-ui-form="issue" autocomplete="off">
      <p class="v-note">${t('仅供演示，请用虚构称呼。账号和密码自动生成，退出后可在本标签页登录，关闭标签页后失效。', 'Use a fictional name. The generated demo ID and password work after sign-out in this tab until it closes.')}</p>
      ${field(t('账号类型', 'Account type'), `<select name="kind">${['family', 'staff', 'volunteer'].map((k) => opt(k, roleName(k))).join('')}</select>`)}
      ${field(
        t('绑定患者档案', 'Link patient record'),
        `<select name="patient" required>${opt('', t('请选择患者', 'Select a patient'))}${state.patients
          .filter((p) => !p.archivedAt)
          .map((p) => opt(p.id, patientOption(p.id)))
          .join('')}</select>`,
      )}
      ${assignmentFields()}
      ${field(t('账号称呼', 'Display name'), input('alias', '', 'required maxlength="24"'))}
      <p class="v-muted" id="new-scope"></p></form>`,
      'new-account',
      t('创建账号', 'Create account'),
      '',
      'plus',
    );
    const f = dialog.querySelector('#new-account');
    const update = () => {
      const family = f.elements.kind.value === 'family';
      const list = f.querySelector('.assign-list');
      list.disabled = f.elements.kind.value !== 'volunteer';
      list.hidden = list.disabled;
      f.elements.patient.disabled = !family;
      f.elements.patient.closest('label').style.display = family ? '' : 'none';
      f.elements.alias.placeholder = family
        ? t('例如，小林家属', 'e.g. Alex’s family')
        : t('例如，随访员小陈', 'e.g. Casey');
      f.querySelector('#new-scope').textContent = scope(f.elements.kind.value);
    };
    f.elements.kind.onchange = update;
    update();
  };
  forms.issue = (f, val) => {
    if (!canIssue() || f.id !== 'new-account') return;
    const kind = val('kind'),
      patient = kind === 'family' ? val('patient') : '',
      alias = val('alias');
    if (
      !alias ||
      !['family', 'staff', 'volunteer'].includes(kind) ||
      (kind === 'family' && !canEnroll(patient))
    )
      return error(t('请核对称呼和档案。', 'Check the name and record.'));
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
    accountFilter = 'all';
    saveIssued([a, ...rows]);
    if (kind === 'volunteer' && a.assigned.length)
      ui.syncVolunteerScope(volunteerProfile(a), [], a.assigned);
    logIssued(a, 'create');
    legacyHooks.render();
    legacyHooks.openDialog(
      t('账号已创建', 'Account created'),
      `<div class="v-area v-stack"><h2>${h(alias)} · ${roleName(kind)} ${h(patient)}</h2>
      <p>${t('演示账号', 'Demo ID')} <b>${a.id}</b></p><p>${t('演示密码', 'Demo password')} <b>${a.code}</b></p>
      <p>${t('请记下账号和密码。退出管理员后，在当前标签页登录即可。', 'Note these details. Sign out and sign in again in this tab.')}</p></div>`,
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
    const p = policy();
    if (currentRoute() === 'accounts')
      return `<section class="v-area v-stack"><h1>${t('管理首页', 'Administration')}</h1>${ui.overview()}${adminLinks()}</section>`;
    if (currentRoute().startsWith('admin-') && routes[currentRoute()])
      return `<section class="v-area v-stack v-${currentRoute()}">${routes[currentRoute()]()}</section>`;
    return `<section class="v-area v-stack"><div class="v-between account-title"><h1>${ui.pic('account')}${t('账号管理', 'Account management')}</h1><div class="v-row">${reviewButton('home', '', '管理首页', 'Admin home', 'home')}${btn('plus', t('新增账号', 'New account'), action('add-account'), 'solid')}</div></div>
      ${demoWorkspace ? accountFilters() : ''}
      ${myAccounts()
        .filter((a) => !a.sample && (accountFilter === 'all' || a.role === accountFilter))
        .map(issuedCard)
        .join('')}
      ${['family', 'staff', 'volunteer']
        .filter((id) => accountFilter === 'all' || accountFilter === id)
        .map((id) =>
          id === 'volunteer'
            ? myAccounts()
                .filter((a) => a.sample && volunteer(a))
                .map(issuedCard)
                .join('')
            : `<div class="v-box v-between"><div class="v-stack"><div class="v-row"><h2>${accountName(id)} · ${roleName(id)}</h2>${tag(enabled(id) ? t('使用中', 'Active') : t('已停用', 'Disabled'), enabled(id) ? '' : 'warm')}</div><p>${demoWorkspace && id === 'family' ? 'DOC-0001 · ' + t(...examples[0].summary) : scope(id)}</p></div><div class="v-row">${demoWorkspace ? (id === 'family' ? reviewButton('family', 'DOC-0001', '只读查看家属端', 'Preview family view') : reviewButton('staff', '', '只读查看工作台', 'Preview workspace')) : ''}${btn('', enabled(id) ? t('停用账号', 'Disable account') : t('恢复账号', 'Enable account'), action('toggle', id))}${id === 'staff' && enabled(id) ? ui.handoverLink(defaultStaffRef) : ''}</div>${demoEntry(id)}</div>${myAccounts()
                .filter((a) => a.sample && a.role === id)
                .map(issuedCard)
                .join('')}`,
        )
        .join(
          '',
        )}${demoWorkspace ? `<div class="v-row">${reviewButton('settings', '', '模拟库同步设置', 'Demo sync settings', 'settings')}</div>` : ''}<section class="v-box v-stack"><h2>${t('权限变更记录', 'Access history')}</h2>${
        [
          ...JSON.parse(sessionStorage.getItem(issuedKey + '.log.' + demoWorkspace) || '[]'),
          ...(p.log || []),
        ]
          .sort((a, b) => (b.at || 0) - (a.at || 0))
          .slice(0, 100)
          .map((row) =>
            row.issued
              ? `<p>${h(row.date)} · ${accountName('admin')} · ${row.event === 'assign' ? t('调整分配', 'Reassigned') : row.event === 'create' ? t('创建', 'Created') : row.event === 'enable' ? t('恢复', 'Enabled') : t('停用', 'Disabled')} · ${roleName(row.kind)} ${h(row.issued)}</p>`
              : `<p>${h(row.date)} · ${accountName('admin')} · ${row.on ? t('恢复', 'Enabled') : t('停用', 'Disabled')} · ${accountName(row.id)}</p>`,
          )
          .join('') || t('暂无变更', 'No changes yet')
      }</section></section>`;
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
        openTrialSettings && demo.role === 'admin' ? 'care.openSettings' : 'care.openAdmin',
        '1',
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
    signedInStaff,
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
    adminActor,
    accountHistory,
    volunteers,
    familyId,
    demoCalls,
    appendCall,
    volunteerView,
    adminView,
  };
}
export { createAccess };
