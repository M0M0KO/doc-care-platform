import { currentRoute } from '../../core/navigation.js';
import { state, demoWorkspace } from '../../data/store.js';
import { workTime, scheduledTime } from '../staff/schedule.js';
import { collectionKeys } from '../collection/model.js';
import { centers, cohort, criteria, researchRows, spans } from './model.js';
import { createRelease } from './release.js';
import { researchViews } from './views.js';

// The research ledger deliberately lives outside the care-state / cloud snapshot.
// It contains no medical text and never stores reusable authorizations.
const ledgerKey = 'care.demo.research.v1';
const route = 'admin-research';
const fresh = () => ({ center: 'all', keys: [], criterion: 'ready', span: 'all' });
const validFilter = (f) =>
  f &&
  ['all', ...centers].includes(f.center) &&
  ['all', ...spans].includes(f.span) &&
  criteria.includes(f.criterion) &&
  Array.isArray(f.keys) &&
  f.keys.every((k) => collectionKeys.includes(k));

function load() {
  try {
    const data = JSON.parse(sessionStorage.getItem(ledgerKey) || 'null');
    if (!data) return { assignments: {}, saved: [], events: [], version: 0 };
    if (
      data.assignments &&
      Array.isArray(data.saved) &&
      data.saved.every(validFilter) &&
      Array.isArray(data.events) &&
      Number.isSafeInteger(data.version)
    )
      return data;
  } catch {
    // Do not authorize any export if its audit trail cannot be read.
  }
  return null;
}

export function registerResearch(ui) {
  const { register, adminActor, handlers, intro, t, h, btn, action, hint } = ui;
  const views = researchViews(ui);
  const tabs = [
    ['overview', '采集概览', 'Overview'],
    ['sites', '中心分配', 'Sites'],
    ['cohort', '科研队列', 'Cohorts'],
    ['activity', '授权与记录', 'Activity'],
  ];
  const labels = {
    assign: ['调整所属中心', 'Site assignment'],
    save: ['保存动态队列', 'Cohort saved'],
    remove: ['移除动态队列', 'Cohort removed'],
    authorize: ['授权导出演示清单', 'Demo export authorized'],
    export: ['生成演示清单 CSV', 'Demo CSV generated'],
  };
  const isDemo = () =>
    demoWorkspace &&
    sessionStorage.getItem('care.access.v2') === 'demo-admin' &&
    adminActor()?.ref === 'admin';
  const allowed = () => currentRoute() === route && isDemo();
  const root = () => document.querySelector('#main [data-research]');
  let tab = 'overview',
    filter = fresh(),
    scope = 'all',
    site = 'all',
    from = 'eeg',
    to = 'pet',
    approved = false;
  const storageError = () =>
    t('无法保存本页记录，请检查浏览器存储。', 'Could not save this page. Check browser storage.');
  function write(event, count, { version, center, update } = {}) {
    if (!allowed()) return false;
    const data = load();
    if (!data) return false;
    if (event === 'authorize') version = ++data.version;
    if (
      event === 'export' &&
      (data.version !== version ||
        data.events.some((e) => e.event === 'export' && e.version === version))
    )
      return false;
    update?.(data);
    data.events.push({
      event,
      count,
      at: workTime(),
      version,
      center,
      filter: version || event === 'save' ? filter : undefined,
    });
    try {
      sessionStorage.setItem(ledgerKey, JSON.stringify(data));
      return version ?? true;
    } catch {
      return false;
    }
  }
  const gate = createRelease(
    () => {
      const ledger = load();
      return {
        data: state,
        role: ui.role(),
        demo: allowed() && !!ledger,
        assignments: ledger?.assignments,
        filter,
      };
    },
    (event, count, version) => write(event, count, { version }),
  );
  const revoke = () => {
    approved = false;
    gate.revoke();
  };
  window.addEventListener('hashchange', revoke);
  ui.researchActivity = () => {
    if (![route, 'admin-log'].includes(currentRoute()) || !isDemo()) return [];
    return (load()?.events || [])
      .filter((e) => e && Object.hasOwn(labels, e.event))
      .map((e) => ({
        by: ui.accountName('admin'),
        at: e.at,
        title: t(...labels[e.event]),
        detail: [
          e.version ? 'V' + e.version : '',
          e.center ? views.site(e.center) : '',
          validFilter(e.filter) ? views.rules(e.filter) : '',
          e.event === 'assign'
            ? t(`${e.count} 位患者`, `${e.count} patients`)
            : e.event !== 'remove'
              ? t(`${e.count} 次访视`, `${e.count} visits`)
              : '',
        ]
          .filter(Boolean)
          .join(' · '),
      }));
  };
  function activity() {
    const logs = ui.researchActivity().reverse();
    return `<section class="v-box v-stack"><h2>${t('操作记录', 'Activity log')}</h2>
    <small>${t('每次授权仅限当前范围下载一次，切换页面或筛选条件即失效。时间为北京时间。', 'Each approval allows one download for the current selection. Navigating or changing filters revokes it. Times are UTC+8.')}</small>
    ${logs.map((e) => `<article class="v-line v-between"><div><b>${h(e.title)}</b><p>${h([e.by, e.detail].filter(Boolean).join(' · '))}</p></div><small>${h(scheduledTime(e.at))}</small></article>`).join('') || t('暂无操作记录', 'No activity yet')}</section>`;
  }
  function content(message = '') {
    const ledger = load();
    if (!ledger) return hint(storageError(), true);
    const rows = researchRows(state, ledger.assignments);
    const panel =
      tab === 'overview'
        ? views.overview(cohort(rows, { center: scope }), from, to, scope)
        : tab === 'sites'
          ? views.allocation(cohort(rows, { center: site }), site)
          : tab === 'cohort'
            ? views.screening(cohort(rows, filter), filter, ledger.saved, approved)
            : activity();
    return `<div class="v-row rs-tabs">${tabs.map(([k, cn, en]) => btn('', t(cn, en), action('research-tab', k) + ` aria-pressed="${tab === k}"`, tab === k ? 'solid' : 'soft')).join('')}</div>
      ${message ? `<p class="rs-status" role="status">${h(message)}</p>` : ''}${panel}`;
  }
  function refresh(message, focus) {
    const box = root();
    if (!box || !allowed()) return;
    box.innerHTML = content(message);
    if (focus) box.querySelector(focus)?.focus({ preventScroll: true });
  }
  register(route, () => {
    revoke();
    if (!allowed())
      return hint(t('仅演示管理员可查看虚构数据。', 'Available to the demo administrator only.'));
    return (
      intro(route, 'database') +
      `<p class="v-muted">${t('仅限内置、未归档的虚构患者。中心分配、队列和日志仅保存在当前标签页。', 'Built-in, active synthetic cases only. Sites, cohorts and logs stay in this browser tab.')}</p>
      <div class="v-stack" data-research>${content()}</div>`
    );
  });
  const handle = (name, page, callback) => {
    handlers['research-' + name] = (value, button) => {
      if (!allowed() || !root()?.contains(button) || (page && page !== tab)) return;
      if (name !== 'download') revoke();
      callback(value);
    };
  };
  handle('tab', '', (k) => {
    if (!tabs.some(([key]) => k === key)) return;
    tab = k;
    refresh('', '[data-ui="research-tab"][aria-pressed="true"]');
  });
  document.addEventListener('change', (e) => {
    const box = root(),
      el = e.target;
    if (!box?.contains(el) || !allowed()) return;
    revoke();
    const value = (name) => box.querySelector(`[name="${name}"]`)?.value;
    if (tab === 'overview') {
      if (el.name === 'site') scope = el.value;
      else if (el.name === 'from') from = el.value;
      else if (el.name === 'to') to = el.value;
      if (from === to) {
        const alternate = from === 'eeg' ? 'pet' : 'eeg';
        if (el.name === 'from') to = alternate;
        else from = alternate;
      }
    } else if (tab === 'sites') {
      if (el.name !== 'site') {
        const all = box.querySelector('[name="all"]');
        const members = [...box.querySelectorAll('[name="member"]')];
        if (el === all)
          members.forEach((member) => {
            member.checked = all.checked;
          });
        const selected = members.filter((m) => m.checked);
        all.checked = selected.length > 0 && selected.length === members.length;
        all.indeterminate = selected.length > 0 && !all.checked;
        box.querySelector('[data-ui="research-assign"]').disabled = !selected.length;
        return;
      }
      site = el.value;
    } else if (tab === 'cohort') {
      if (el.name === 'consent') {
        box.querySelector('[data-ui="research-authorize"]').disabled = !el.checked;
        return;
      }
      const next = {
        center: value('site'),
        span: value('span'),
        criterion: value('criterion'),
        keys: [...box.querySelectorAll('[name="modality"]:checked')].map((m) => m.value),
      };
      if (validFilter(next)) filter = next;
    }
    refresh(
      '',
      el.name === 'modality' && collectionKeys.includes(el.value)
        ? `[name="modality"][value="${el.value}"]`
        : el instanceof HTMLSelectElement
          ? `select[name="${CSS.escape(el.name)}"]`
          : '',
    );
  });
  handle('assign', 'sites', () => {
    const center = root().querySelector('[name="destination"]').value;
    const ids = new Set([...root().querySelectorAll('[name="member"]:checked')].map((m) => m.value));
    const rows = cohort(researchRows(state, load()?.assignments), { center: site });
    const changes = [
      ...new Set(
        rows.filter((r) => ids.has(r.patientId) && r.center !== center).map((r) => r.patientId),
      ),
    ];
    if (!centers.includes(center) || !changes.length)
      return refresh(t('所属中心没有变化。', 'No site changed.'));
    const saved = write('assign', changes.length, {
      center,
      update: (d) => {
        for (const id of changes) d.assignments[id] = center;
      },
    });
    refresh(
      saved
        ? t(
            `已调整 ${changes.length} 位患者的所属中心。`,
            `Updated the site for ${changes.length} patients.`,
          )
        : storageError(),
    );
  });
  handle('reset', 'cohort', () => {
    filter = fresh();
    refresh();
  });
  handle('load', 'cohort', (i) => {
    const saved = load()?.saved[Number(i)];
    if (!validFilter(saved)) return;
    filter = saved;
    refresh(t('已按保存的条件重新筛选。', 'Saved filters applied to current visits.'));
  });
  handle('save', 'cohort', () => {
    const ledger = load();
    if (!ledger) return refresh(storageError());
    if (ledger.saved.some((f) => JSON.stringify(f) === JSON.stringify(filter)))
      return refresh(t('这个队列已保存。', 'Cohort already saved.'));
    const rows = cohort(researchRows(state, ledger.assignments), filter);
    if (!rows.length) return;
    const saved = write('save', rows.length, { update: (d) => d.saved.push(filter) });
    refresh(
      saved
        ? t('已保存筛选条件，队列随资料更新。', 'Saved filters. This cohort updates as records change.')
        : storageError(),
    );
  });
  handle('delete', 'cohort', (i) => {
    if (!load()?.saved[Number(i)]) return;
    const removed = write('remove', 0, { update: (d) => d.saved.splice(Number(i), 1) });
    refresh(
      removed
        ? t('已移除队列，患者资料保留。', 'Cohort removed. Patient records retained.')
        : storageError(),
    );
  });
  handle('authorize', 'cohort', () => {
    approved = gate.authorize(root().querySelector('[name="consent"]')?.checked);
    refresh(
      approved
        ? t('已授权一次本机下载。', 'One local download authorized.')
        : t('无法授权，请核对范围及存储。', 'Unable to authorize. Check selection and storage.'),
      '[data-ui="research-download"]',
    );
  });
  handle('download', 'cohort', () => {
    const release = gate.take();
    approved = false;
    if (!release)
      return refresh(
        t('授权失效，请重新确认范围。', 'Authorization expired. Review the selection again.'),
      );
    const url = URL.createObjectURL(new Blob([release.csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `demo-cohort-v${release.version}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    refresh(
      t(
        `已生成清单 V${release.version}，本次授权已使用。`,
        `Manifest V${release.version} generated. Authorization used.`,
      ),
    );
  });
}
