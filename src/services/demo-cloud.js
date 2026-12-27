import { main, dialog } from '../core/dom.js';
import { currentPanel, currentRoute } from '../core/navigation.js';
import { initialState } from '../data/defaults.js';
import { cleanSharedSettings } from './demo-settings.js';

import { projectUrl as url, publishableKey as key } from './demo-project.js';

const CareCloud = (() => {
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
    const settings = cleanSharedSettings(state);
    if (Object.keys(settings).length) result.sharedSettings = settings;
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
    Object.assign(result, cleanSharedSettings(data.sharedSettings));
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
  const canManage = () =>
    enabled &&
    storage.getItem('care.access.v2') === 'demo-admin' &&
    currentRoute() === 'admin-settings' &&
    currentPanel() === 'sync';
  function settings(t) {
    if (!canManage()) return '';
    const panel = active
      ? `<div class="v-row"><button type="button" class="v-btn" id="cloud-off">${t('断开连接', 'Disconnect')}</button></div>`
      : `<p>${t('仅限虚构资料。连接后读取模拟库，不上传已有本地记录。请先连接，再生成 API 临时授权。', 'Synthetic data only. Connecting loads the cloud workspace and leaves existing local records here. Connect before creating temporary API access.')}</p>
        <div class="v-two">
          <label class="v-field"><span>${t('测试邮箱', 'Test email')}</span><input id="cloud-mail" type="email" autocomplete="off" required></label>
          <label class="v-field"><span>${t('测试密码', 'Test password')}</span><input id="cloud-pass" type="password" autocomplete="off" required></label>
        </div>
        <div class="v-row"><button type="button" class="v-btn solid" id="cloud-on">${t('连接模拟库', 'Connect')}</button></div>`;
    return `<section id="cloud-settings" class="v-box v-stack">
      <h2>${t('模拟库同步设置', 'Demo sync settings')}</h2>
      <p>${t('连接后，模拟记录、照护提醒、随访时间与时限、家属快捷提问开关、模型和调用限额在同一模拟库内共享。', 'Connected sessions share demo records, care reminders, callback and timeout settings, family question shortcuts, model defaults and call limits.')}</p>
      <p class="v-muted">${t('账号、密码、API 密钥和临时授权不参与同步。连接或断开会刷新页面，当前标签页的临时授权将失效。', 'Sync excludes accounts, passwords, API keys and grants. Connecting or disconnecting reloads this page and ends temporary access in this tab.')}</p>
      ${panel}
      <p role="status" id="cloud-result"></p>
    </section>`;
  }
  if (enabled)
    document.addEventListener('click', async (e) => {
      if (!canManage() || !e.target.closest('#cloud-settings')) return;
      if (e.target.id === 'cloud-off') {
        if (!active) return;
        const en = document.documentElement.lang === 'en';
        if (busy) {
          document.getElementById('cloud-result').textContent = en
            ? 'Wait for the current sync to finish.'
            : '正在同步，请稍后再断开。';
          return;
        }
        if (
          (dirty || storage.getItem('care.cloud.pending')) &&
          !confirm(
            en ? 'Disconnect and discard unsynced changes?' : '断开后将丢弃尚未同步的修改。继续吗？',
          )
        )
          return;
        dirty = false;
        clear();
        storage.setItem('care.openSettings', '1');
        location.reload();
        return;
      }
      if (e.target.id !== 'cloud-on' || active) return;
      const mail = document.getElementById('cloud-mail'),
        pass = document.getElementById('cloud-pass');
      const msg = document.getElementById('cloud-result');
      if (!mail.reportValidity() || !pass.reportValidity()) return;
      const stillHere = () => canManage() && e.target.isConnected && !stopped;
      e.target.disabled = true;
      msg.textContent = document.documentElement.lang === 'en' ? 'Connecting…' : '正在连接模拟库…';
      try {
        const res = await api('/auth/v1/token?grant_type=password', {
          email: mail.value.trim(),
          password: pass.value,
        });
        if (!stillHere()) return;
        if (!res.access_token) throw Error('auth');
        const row = await read(res.access_token);
        if (!stillHere()) return;
        storage.setItem(cache, JSON.stringify(restore(row.payload)));
        storage.setItem(authKey, JSON.stringify({ token: res.access_token, revision: row.revision }));
        storage.removeItem('care.cloud.pending');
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
      if (busy || refresh.disabled) return;
      if (
        (dirty || storage.getItem('care.cloud.pending')) &&
        !confirm(t('本页未同步的修改将被替换。继续吗？', 'Replace unsaved local changes?'))
      )
        return;
      const before = auth.revision;
      const previous = storage.getItem(cache);
      refresh.disabled = true;
      try {
        const row = await read();
        if (
          busy ||
          !storage.getItem(authKey) ||
          before !== auth.revision ||
          previous !== storage.getItem(cache)
        )
          return;
        storage.setItem(cache, JSON.stringify(restore(row.payload)));
        auth.revision = row.revision;
        storage.setItem(authKey, JSON.stringify(auth));
        storage.removeItem('care.cloud.pending');
        dirty = false;
        location.reload();
      } catch {
        label.textContent = t('读取失败，请检查网络或重新登录', 'Check network or sign in again');
      } finally {
        refresh.disabled = false;
      }
    };
    status.append(label, refresh);
    main.before(status);
    const ok = () =>
      (label.textContent =
        t('模拟库已连接 · 仅限虚构资料', 'Demo connected · Synthetic data only') +
        t(' · 修订号 ', ' · Revision ') +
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
        last = serialized;
        dirty = last !== JSON.stringify(snapshot(getState()));
        if (!dirty) storage.removeItem('care.cloud.pending');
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
    enabled,
    active,
    projectUrl: url,
    publishableKey: key,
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
