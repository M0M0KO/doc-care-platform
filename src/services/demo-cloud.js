import { main, dialog } from '../core/dom.js';
import { initialState } from '../data/defaults.js';

// Only a publishable key can go here, after provisioning the isolated demo.
const CareCloud = (() => {
  const url = 'https://uizilyuvkdossgfalyiv.supabase.co',
    key = 'sb_publishable_Hd76WjMksHnppvAXo0LREg_tyanWiny';
  const enabled = /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) && key.startsWith('sb_publishable_');
  const authKey = 'care.cloud.auth',
    cache = 'care.cloud.workspace';
  const storage = sessionStorage;
  const auth = enabled && JSON.parse(storage.getItem(authKey) || 'null');
  const active =
    !!auth &&
    ['demo-admin', 'demo-family', 'demo-staff', 'demo-volunteer'].includes(
      storage.getItem('care.access.v2'),
    );
  const fields = [
    'patients',
    'devices',
    'careAlerts',
    'assessments',
    'outcomeRecords',
    'serviceRequests',
    'careEvents',
    'informationReports',
    'informationDrafts',
    'dailyCareRecords',
    'personalCarePlans',
    'reportUpdates',
    'handledTasks',
    'taskAssignments',
    'staffLeaves',
  ];
  const clear = () => {
    stopped = true;
    storage.removeItem(authKey);
    storage.removeItem(cache);
    storage.removeItem('care.cloud.pending');
  };
  const snapshot = (state) => {
    const result = { visits: state.imaging.visits };
    for (const k of fields) if (state[k] !== undefined) result[k] = state[k];
    return result;
  };
  function restore(data) {
    const result = initialState();
    if (!data) return result;
    if (
      !Array.isArray(data.patients) ||
      data.patients.length !== 24 ||
      !result.patients.every((p, i) => p.id === data.patients[i]?.id)
    )
      throw Error('patients');
    for (const k of fields) if (Object.hasOwn(data, k)) result[k] = data[k];
    result.imaging = { visits: data.visits, assets: [], jobs: [], connectors: [] };
    result.sampleTasksAdded = true;
    return result;
  }
  async function api(path, body, token = auth?.token) {
    const headers = { apikey: key, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const r = await fetch(url + path, {
      method: body ? 'POST' : 'GET',
      headers,
      cache: 'no-store',
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(35000),
    });
    if (!r.ok) throw Error(String(r.status));
    return r.json();
  }
  const read = async (token, full = true) => {
    const rows = await api('/rest/v1/care_demo?select=revision' + (full ? ',payload' : ''), null, token);
    if (rows.length !== 1) throw Error('access');
    return rows[0];
  };
  function settings(t) {
    if (!enabled) return '';
    if (auth)
      return (
        '<div class="v-between" style="padding:16px 24px;background:#eaf6f1"><p>' +
        t('已连接模拟库，可选择演示角色。', 'Connected. Choose a demo role.') +
        '</p><button type="button" id="cloud-off">' +
        t('断开连接', 'Disconnect') +
        '</button></div>'
      );
    return `<details id="cloud-settings" style="padding:18px 24px;border-top:1px solid #dceae4;background:#f5faf8"><summary style="cursor:pointer;font-weight:700;color:#126858">${t('模拟库同步设置', 'Demo sync settings')}</summary>
    <div class="v-stack" style="padding-top:16px"><small>${t('仅限虚构资料。两站使用同一个测试邮箱和独立的测试密码。不会上传已有本地记录。', 'Synthetic only. Use the same test login on both sites. Existing local records stay here.')}</small>
    <input id="cloud-mail" type="email" placeholder="${t('测试邮箱', 'Test email')}" autocomplete="off">
    <input id="cloud-pass" type="password" placeholder="${t('测试密码', 'Test password')}" autocomplete="off">
    <button type="button" class="v-btn solid" id="cloud-on">${t('连接模拟库', 'Connect')}</button><small role="status" id="cloud-result"></small></div></details>`;
  }
  if (enabled)
    document.addEventListener('click', async (e) => {
      if (e.target.id === 'cloud-off') {
        clear();
        storage.setItem('care.openSettings', '1');
        location.reload();
        return;
      }
      if (e.target.id !== 'cloud-on') return;
      const mail = document.getElementById('cloud-mail'),
        pass = document.getElementById('cloud-pass');
      const msg = document.getElementById('cloud-result');
      e.target.disabled = true;
      msg.textContent = document.documentElement.lang === 'en' ? 'Connecting…' : '正在连接模拟库…';
      try {
        const res = await api('/auth/v1/token?grant_type=password', {
          email: mail.value.trim(),
          password: pass.value,
        });
        if (!res.access_token) throw Error('auth');
        const row = await read(res.access_token);
        storage.removeItem('care.cloud.pending');
        storage.setItem(cache, JSON.stringify(restore(row.payload)));
        storage.setItem(authKey, JSON.stringify({ token: res.access_token, revision: row.revision }));
        storage.setItem('care.openSettings', '1');
        location.reload();
      } catch {
        msg.textContent =
          document.documentElement.lang === 'en'
            ? 'Check test login, access and network.'
            : '连接失败，请检查测试账号、授权和网络。';
      } finally {
        pass.value = '';
        e.target.disabled = false;
      }
    });
  let dirty = false,
    busy = false,
    stopped = false,
    stale = false,
    last = '';
  const callsReady = () =>
    !active || !(dirty || stale || stopped || storage.getItem('care.cloud.pending'));
  const notifyCallControls = () => window.dispatchEvent(new Event('care-cloud-calls'));
  let verifyCall = () => !active;
  function start(t, getState) {
    if (!active) return;
    const status = document.createElement('div');
    status.className = 'v-area v-between';
    status.style.cssText =
      'width:min(calc(100% - 2 * var(--v-pad)),var(--v-width));margin:14px auto 0;padding:10px 16px;border-radius:14px;background:#e2f5ec;color:#124539';
    const label = document.createElement('span'),
      refresh = document.createElement('button');
    refresh.id = 'cloud-read';
    refresh.className = 'v-btn solid';
    refresh.type = 'button';
    refresh.hidden = true;
    refresh.style.display = 'none';
    refresh.textContent = t('读取云端版本', 'Load cloud version');
    let editing = false;
    document.addEventListener(
      'input',
      () => {
        editing = true;
      },
      true,
    );
    refresh.onclick = async () => {
      if (busy) return;
      if (dirty && !confirm(t('本页未同步的修改将被替换。继续吗？', 'Replace unsaved local changes?')))
        return;
      try {
        const row = await read();
        if (busy || !storage.getItem(authKey)) return;
        storage.removeItem('care.cloud.pending');
        storage.setItem(cache, JSON.stringify(restore(row.payload)));
        auth.revision = row.revision;
        storage.setItem(authKey, JSON.stringify(auth));
        dirty = false;
        location.reload();
      } catch {
        label.textContent = t('读取失败，请检查网络或重新登录', 'Check network or sign in again');
      }
    };
    status.append(label, refresh);
    main.before(status);
    const ok = () =>
      (label.textContent =
        t('模拟库已连接 · 仅限虚构资料', 'Demo connected · Synthetic data only') +
        ' · v' +
        auth.revision);
    last =
      auth.revision && !storage.getItem('care.cloud.pending')
        ? JSON.stringify(snapshot(getState()))
        : '';
    ok();
    async function sync() {
      if (busy || stopped) return;
      busy = true;
      try {
        const data = snapshot(getState()),
          serialized = JSON.stringify(data);
        if (last === serialized) {
          dirty = false;
          return;
        }
        dirty = true;
        storage.setItem('care.cloud.pending', '1');
        notifyCallControls();
        restore(data);
        label.textContent = t('正在同步模拟记录…', 'Saving demo…');
        auth.revision = await api('/rest/v1/rpc/save_care_demo', {
          expected: auth.revision,
          snapshot: data,
        });
        if (stopped || !storage.getItem(authKey)) return;
        storage.setItem(authKey, JSON.stringify(auth));
        storage.removeItem('care.cloud.pending');
        last = serialized;
        dirty = last !== JSON.stringify(snapshot(getState()));
        ok();
      } catch (err) {
        stopped = true;
        refresh.hidden = false;
        refresh.style.display = '';
        label.textContent =
          err.message === '409'
            ? t('两站同时修改，已保留云端版本。本页未同步。', 'Conflict. Local changes not saved.')
            : t(
                '未同步，请检查网络、登录状态和模拟档案。',
                'Not synced. Check network, session and demo records.',
              );
      } finally {
        busy = false;
        if (dirty && !stopped) sync();
        else notifyCallControls();
      }
    }
    window.addEventListener('care-save', sync);
    window.addEventListener('beforeunload', (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    });
    async function check() {
      if (document.hidden || busy || stopped) return;
      try {
        const row = await read(auth.token, false);
        if (busy || dirty || stopped) return false;
        if (row.revision <= auth.revision) return callsReady();
        stale = true;
        notifyCallControls();
        if (editing || dialog.open || document.activeElement?.matches('input,textarea,select')) {
          refresh.hidden = false;
          refresh.style.display = '';
          label.textContent = t('云端有更新，请在填写完后读取', 'Cloud update available');
          return;
        }
        refresh.hidden = false;
        refresh.style.display = '';
        label.textContent = t('另一网站有新记录，请读取云端版本', 'Updates available on the other site');
      } catch {
        label.textContent = t(
          '无法检查更新，请检查网络或重新登录',
          'Cannot check updates. Check network or sign in again.',
        );
      }
    }
    // Recheck the assigned round before allowing a volunteer to start a simulated call.
    verifyCall = check;
    if (auth.revision) check();
    setInterval(check, 30000);
    window.addEventListener('focus', check);
    sync();
  }
  return {
    active,
    settings,
    start,
    clear,
    records: active ? cache : 'care.demo.records',
    get callsReady() {
      return callsReady();
    },
    verifyCall: () => verifyCall(),
  };
})();

export { CareCloud };
