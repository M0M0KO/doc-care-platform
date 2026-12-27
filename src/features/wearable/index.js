import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentPanel, currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { workTime, scheduledTime, eligible } from '../staff/schedule.js';
import {
  activeBinding,
  changeDevice,
  deviceVersion,
  equipment,
  dayStart,
  minute,
  onePatient,
  stamp,
} from './devices.js';
import { channels, trends, addGap, restoreGap, gapTypes, lastReadingDay } from './stream.js';
import { alignmentText, alignVisit, validLink, names } from './report.js';
import { gapNames, renderSignals } from './plots.js';
import { registerBandChecks } from './check-view.js';
export { wearableReport } from './report.js';

const ops = {
  bind: ['绑定手环', 'Link band'],
  issue: ['确认发放', 'Issue band'],
  cancel: ['解除绑定', 'Unlink'],
  replace: ['更换手环', 'Replace band'],
  return: ['回收手环', 'Return band'],
};
const errors = {
  invalid: ['请检查当前档案与设备状态。', 'Check the patient and device.'],
  inUse: ['这个编号已被占用，或仍有待核实提醒。', 'This device is assigned or has an open alert.'],
  serial: [
    '请输入 2–32 位英文字母、数字、下划线或连字符。',
    'Use 2–32 letters, digits, hyphens or underscores.',
  ],
  reason: ['请填写经办说明。', 'Enter a reason.'],
  stale: ['记录已更新，请重新打开。', 'This record has changed. Reopen it.'],
  alert: ['请先核实当前手环的未结提醒。', 'Resolve outstanding alerts before changing devices.'],
  duplicate: ['已登记相同时段。', 'This interval already exists.'],
  range: [
    '请核对起止时间，限同一次发放后已过去的时段。',
    'Use an elapsed interval within this assignment.',
  ],
};
export function registerWearable(ui) {
  const { t, h, btn, action, tag, field, opt, input, modal, handlers, forms, error } = ui;
  let owner = '',
    day = '',
    range = 'day',
    key = 'heart',
    visible = 5;
  const inFile = () => currentRoute() === 'work-patient' && state.staffWorkspace.tab === 'watch';
  const staff = () =>
    (currentRoute() === 'work-watch' || inFile()) && ui.staff() && (ui.role() === 'staff' || ui.admin());
  const family = () =>
    currentRoute() === 'care-watch' && !ui.staff() && (ui.role() === 'family' || ui.admin());
  const current = () => (staff() ? state.staffWorkspace : family() ? state.portal : null);
  const patient = () => {
    const p = onePatient(state, current()?.patientId);
    return p && (staff() || ui.admin() || p.id === ui.familyId()) ? p : null;
  };
  const actor = () => staff() && !ui.admin() && ui.signedInStaff();
  const checks = registerBandChecks(ui, patient, updated);
  const visits = (p) => state.imaging.visits.filter((v) => v.patientId === p.id);
  const view = (title, val, selected) =>
    btn(
      '',
      title,
      action('wearable-view', val) + (selected == null ? '' : ` aria-pressed="${selected}"`),
      selected ? 'soft' : 'plain',
    );
  const today = () => workTime().slice(0, 10);
  function redraw(scroll = false) {
    legacyHooks.render();
    if (scroll) document.getElementById('wearable-panel')?.scrollIntoView({ block: 'start' });
  }
  function choose(id) {
    const p = onePatient(state, id);
    if (!staff() || inFile() || !p || (p.archivedAt && !ui.admin())) return;
    const selected = state.staffWorkspace;
    const visit =
      visits(p).find((v) => p.id === selected.patientId && v.id === selected.visitId) ||
      visits(p).at(-1);
    if (!visit) return;
    Object.assign(state.staffWorkspace, { patientId: p.id, visitId: visit.id, tab: 'overview' });
    owner = '';
    if (currentPanel() !== 'monitor') return ui.show('work-watch/monitor');
    redraw(true);
  }
  handlers['wearable-view'] = (value) => {
    if (!staff() && !family()) return;
    if (value.startsWith('patient:')) return choose(value.slice(8));
    const [type, target] = value.split(':');
    if (type === 'channel' && channels.includes(target)) key = target;
    else if (type === 'range' && ['day', 'week', 'month'].includes(target)) range = target;
    else if (type === 'date' && Number.isFinite(dayStart(target)) && target <= today()) {
      day = target;
      range = 'day';
    } else if (type === 'more') visible += 10;
    else return;
    if (type !== 'more') visible = 5;
    redraw(type === 'date');
  };
  document.addEventListener('change', (e) => {
    const el = e.target;
    const p = patient();
    if (!p || !el.closest('#wearable-panel')) return;
    if (el.id === 'wearable-patient') return choose(el.value);
    if (el.id === 'wearable-visit') {
      const v = visits(p).find((x) => x.id === el.value);
      if (!v) return;
      current().visitId = v.id;
      owner = '';
    } else if (el.id === 'wearable-date') {
      if (!Number.isFinite(dayStart(el.value)) || el.value > today() || el.value < '1900-01-01') {
        el.value = day;
        return;
      }
      day = el.value;
    } else return;
    visible = 5;
    redraw();
  });
  function updated() {
    if (dialog.open) dialog.close();
    legacyHooks.save();
    redraw();
    legacyHooks.toast(t('已更新手环记录', 'Band record updated'));
  }
  handlers['wearable-manage'] = (operation) => {
    const p = patient();
    if (!actor() || !p || p.archivedAt || !Object.hasOwn(ops, operation)) return;
    const eq = equipment(state, p);
    const before = activeBinding(eq)?.deviceId || eq.reserved;
    const requiresDevice = ['bind', 'replace'].includes(operation);
    modal(
      t(...ops[operation]),
      `<form id="wearable-manage" data-ui-form="wearableManage" class="v-stack"
      data-operation="${operation}" data-version="${h(deviceVersion(eq))}" data-patient="${h(p.id)}">
      <b>${h(ui.patientOption(p.id))}${before ? ' · ' + h(before) : ''}</b>
      ${requiresDevice ? field(t('新手环编号', 'New device ID'), input('deviceId', '', 'required maxlength="32" placeholder="WB-025" autocomplete="off"')) : ''}
      ${field(t('经办说明', 'Reason'), input('note', '', 'required maxlength="160"'))}
      <small>${h(actor().name)} · ${t('仅演示。发放后从当前时间开始模拟，回收保留历史。', 'Demo only. Simulated data start at issue. Returns preserve history.')}</small></form>`,
      'wearable-manage',
      t(...ops[operation]),
    );
  };
  forms.wearableManage = (form, v) => {
    const p = patient();
    if (!actor() || !p || !dialog.open || form.id !== 'wearable-manage' || form.dataset.patient !== p.id)
      return;
    const code = changeDevice(state, p.id, actor(), {
      ...form.dataset,
      deviceId: v('deviceId'),
      note: v('note'),
    });
    if (code) return error(t(...errors[code]));
    day = today();
    range = 'day';
    updated();
  };
  handlers['wearable-gap'] = (id) => {
    const p = patient();
    if (!actor() || !eligible(p)) return;
    const binding = equipment(state, p).assignments.find((b) => b.id === id && b.start);
    if (!binding) return;
    const end = [day + 'T23:59', binding.end || workTime(), workTime()].sort()[0];
    const start = [stamp(minute(end) - 15), binding.start].sort().at(-1);
    const attrs = `type="datetime-local" required min="${h(binding.start)}" max="${h(binding.end || workTime())}"`;
    modal(
      t('登记中断时段', 'Log an interruption'),
      `<form id="wearable-gap" class="v-stack" data-patient="${h(p.id)}" data-binding="${h(id)}" data-ui-form="wearableGap">
      <b>${h(ui.patientOption(p.id))} · ${h(binding.deviceId)}</b>
      ${field(t('原因', 'Reason'), `<select name="kind">${gapTypes.map((type) => opt(type, t(...gapNames[type]))).join('')}</select>`)}
      ${field(t('开始时间', 'Start time'), input('start', start, attrs))}
      ${field(t('结束时间', 'End time'), input('end', end, attrs))}
      <small>${t('北京时间。仅影响模拟时段，不触发电话提醒。离线时段可模拟补传。', 'UTC+8. Updates the simulation only. Offline intervals can be replayed later.')}</small></form>`,
      'wearable-gap',
      t('保存时段', 'Save interval'),
    );
  };
  forms.wearableGap = (form, v) => {
    const p = patient();
    if (!actor() || !p || !dialog.open || form.id !== 'wearable-gap' || form.dataset.patient !== p.id)
      return;
    const code = addGap(state, p.id, actor(), {
      binding: form.dataset.binding,
      kind: v('kind'),
      start: v('start'),
      end: v('end'),
    });
    if (code) return error(t(...errors[code]));
    day = v('start').slice(0, 10);
    updated();
  };
  handlers['wearable-sync'] = (id, button) => {
    const p = patient();
    if (!actor() || !eligible(p) || button.closest('#wearable-panel')?.dataset.patient !== p.id) return;
    const code = restoreGap(state, p.id, actor(), id, button.dataset.day);
    if (code) return legacyHooks.toast(t(...errors[code]));
    updated();
  };

  function devicePanel(p, eq) {
    const active = activeBinding(eq);
    const device = active && state.devices.find((d) => d.id === active.deviceId && d.patientId === p.id);
    const snapshot = device
      ? [
          device.online === true
            ? t('已连接', 'Online')
            : device.online === false
              ? t('未连接', 'Offline')
              : '',
          Number.isFinite(device.battery) ? t('电量', 'Battery') + ' ' + device.battery + '%' : '',
          device.wear?.contact === 'removed'
            ? t('已摘下', 'Removed')
            : device.wear?.contact === 'on'
              ? t('佩戴中', 'Worn')
              : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : '';
    const options = active ? ['replace', 'return'] : eq.reserved ? ['issue', 'cancel'] : ['bind'];
    const currentId = active?.deviceId || eq.reserved;
    const stateLabel = active
      ? t('已发放', 'Issued')
      : eq.reserved
        ? t('已绑定，待发放', 'Linked, pending issue')
        : t('当前未绑定', 'No band linked');
    return `<div class="v-between wb-device"><div class="v-row"><b>${h(currentId || t('手环', 'Wristband'))}</b>${tag(stateLabel)}
      ${active && !active.start ? tag(t('发放时间未知', 'Issue date unknown'), 'quiet') : ''}</div>
      <div class="v-row">${
        actor() && !p.archivedAt
          ? options
              .filter((op) => eligible(p) || ['return', 'cancel'].includes(op))
              .map((op) =>
                btn(
                  '',
                  t(...ops[op]),
                  action('wearable-manage', op),
                  op === 'return' || op === 'cancel' ? 'plain' : 'soft',
                ),
              )
              .join('')
          : ''
      }</div></div>
      ${snapshot ? `<small class="wb-snapshot">${t('当前设备快照', 'Current device snapshot')} · ${h(snapshot)} · ${t('不计入访视覆盖率', 'Excluded from visit coverage')}</small>` : ''}
      ${
        staff() && (eq.history.length || eq.assignments.length)
          ? `<details class="wb-devices"><summary>${t('设备流转记录', 'Device history')}</summary>
        ${eq.history
          .slice()
          .reverse()
          .map(
            (r) =>
              `<p>${h(scheduledTime(r.at))} · <b>${t(...ops[r.operation])}</b> · ${h([...new Set([r.before, r.after].filter(Boolean))].join(' → '))} · ${h(r.by)}<br>${h(r.note)}</p>`,
          )
          .join('')}
        ${eq.assignments
          .filter((b) => b.id.startsWith('original-'))
          .map(
            (b) =>
              `<p>${h(scheduledTime(b.start) || '—')} · ${t('原有设备', 'Original device')} · ${h(b.deviceId)}</p>`,
          )
          .join('')}</details>`
          : ''
      }`;
  }
  function alignments(p, v) {
    if (!v) return '';
    const rows = alignVisit(state, p, v).filter((r) => staff() || r.reviewed);
    if (!rows.length)
      return `<small>${t('本次访视暂无可对照的量表或 EEG。', 'No matching assessments or EEG for this visit.')}</small>`;
    return `<details class="wb-match" open><summary>${t('与评估、EEG 的时间对照', 'Assessment and EEG timing')} · ${t(...names[key])}</summary>
      <small>${t('按本次访视的实际记录对照。单个时刻只核对当分钟，不估算整次时长。', 'Uses actual visit records. A point checks one minute only.')}</small>
      ${rows
        .map(
          (
            r,
          ) => `<div class="wb-row"><div><b>${h(r.type)}</b> ${r.reviewed ? '' : tag(t('待核对', 'Pending'), 'warm')}
        <small>${h(scheduledTime(r.start) || r.date || '—')}${r.end ? ' – ' + h(r.end.slice(0, 10) === r.date ? r.end.slice(11) : scheduledTime(r.end)) : ''}</small></div>
        <div class="v-row">${tag(alignmentText(r, t, key), r.counts[key] ? '' : 'quiet')}${r.date && r.date <= today() ? view(t('看当天', 'View day'), 'date:' + r.date) : ''}</div></div>`,
        )
        .join('')}</details>`;
  }
  function events(series, p, eq) {
    const bindings = eq.assignments.filter(
      (b) =>
        b.start && b.start.slice(0, 10) <= series.date && (!b.end || b.end.slice(0, 10) >= series.start),
    );
    const visibleEvents = series.events.slice(0, visible);
    return `<section class="wb-gaps"><div class="v-between">
      <h3>${t('中断与补传', 'Gaps and uploads')} (${series.events.length})</h3>
      ${actor() && eligible(p) ? bindings.map((b) => btn('plus', t('登记时段', 'Log interval') + (bindings.length > 1 ? ' · ' + b.deviceId : ''), action('wearable-gap', b.id), 'soft')).join('') : ''}</div>
      ${visibleEvents
        .map(
          (
            e,
          ) => `<div class="wb-row"><div>${tag(t(...gapNames[e.receivedAt ? 'restored' : e.kind]), e.receivedAt ? '' : 'quiet')} ${h(e.deviceId)}
        <small>${h(scheduledTime(e.start))} – ${h(e.start.slice(0, 10) === e.end.slice(0, 10) ? (e.end > workTime() ? t('至今', 'ongoing') : e.end.slice(11)) : scheduledTime(e.end))}</small>
        ${e.receivedAt ? `<small>${t('补传时间', 'Received')} · ${h(scheduledTime(e.receivedAt))}</small>` : ''}</div>
        ${e.kind === 'offline' && !e.receivedAt && actor() && eligible(p) && e.end <= workTime() ? btn('', t('模拟补传', 'Simulate upload'), action('wearable-sync', e.id) + ` data-day="${h(e.day)}"`, 'soft') : ''}
        ${checks.controls(p, e)}</div>`,
        )
        .join('')}
      ${visibleEvents.length < series.events.length ? view(t('显示更多', 'Show more'), 'more') : ''}
      <small>${t('离线补传仅恢复已收到的模拟数据。充电、脱戴与其他缺测仍保留。', 'Uploads restore only cached data. Charging, removal and other gaps remain.')}</small></section>`;
  }
  ui.wearablePanel = (c) => {
    const p = patient();
    if (!p || c?.patient?.id !== p.id) return '';
    const v = c.visit;
    const token = [ui.role(), currentRoute(), p.id, v?.id].join('|');
    const eq = equipment(state, p);
    if (owner !== token) {
      owner = token;
      visible = 5;
      key = 'heart';
      range = 'day';
      const original = eq.assignments.find((b) => b.sample);
      day =
        original &&
        v?.date >= original.start.slice(0, 10) &&
        v.date <= today() &&
        (!original.end || v.date < original.end.slice(0, 10))
          ? v.date
          : (inFile() && ui.admin() && lastReadingDay(state, p)) || today();
    }
    const series = trends(state, p.id, day, range);
    const pick =
      staff() && !inFile()
        ? field(
            t('患者', 'Patient'),
            `<select id="wearable-patient">${state.patients
              .filter((x) => ui.admin() || !x.archivedAt)
              .map((x) => opt(x.id, ui.patientOption(x.id), p.id))
              .join('')}</select>`,
          )
        : '';
    const visit = field(
      t('对照访视', 'Visit'),
      `<select id="wearable-visit">${visits(p)
        .map((x) => opt(x.id, [x.date, ui.label(x.label)].join(' · '), v?.id))
        .join('')}</select>`,
    );
    const conflict = !validLink(state, p);
    return `<section class="v-box v-stack wb-panel" id="wearable-panel" data-patient="${h(p.id)}">
      <div class="v-between"><h2>${ui.icon('watch')}${t('手环趋势与佩戴记录', 'Wristband trends and wear')}</h2>${tag(t('模拟数据', 'Simulated'))}</div>
      <div class="wb-selectors">${pick}${visit}</div>
      ${
        conflict
          ? `<p>${t('请工作人员核对患者和设备编号。', 'Ask staff to check the device assignment.')}</p>`
          : `${devicePanel(p, eq)}${checks.panel(p)}
      ${
        eq.assignments.length && series
          ? `<div class="v-between"><div class="v-row" role="group" aria-label="${t('趋势范围', 'Trend period')}">
        ${[
          ['day', '日', 'Day'],
          ['week', '近 7 天', '7 days'],
          ['month', '近 30 天', '30 days'],
        ]
          .map(([target, cn, en]) => view(t(cn, en), 'range:' + target, range === target))
          .join('')}</div>
        <div class="v-row"><label>${t('截至', 'Through')} <input id="wearable-date" type="date" min="1900-01-01" max="${today()}" value="${h(day)}"></label>${view(t('今天', 'Today'), 'date:' + today())}</div></div>
      <div class="wb-coverage"><div class="v-between"><strong>${t('有效佩戴覆盖率', 'Observed wear')} · ${series.coverage == null ? '—' : series.coverage + '%'}</strong>
        <span>${series.worn} / ${series.planned} ${t('分钟', 'min')}</span></div>
        ${series.planned ? `<progress aria-label="${t('有效佩戴覆盖率', 'Observed wear')}" max="${series.planned}" value="${series.worn}"></progress>` : ''}
        <small>${h(series.start === day ? day : series.start + ' – ' + day)} · ${t('按北京时间回放，与设备当前状态分开显示。分母为已发放且已过去的分钟，无法确认的时段不计入有效佩戴。', 'Replay in UTC+8, separate from the current device status. Elapsed assigned minutes only. Unconfirmed minutes do not count as observed wear.')}</small></div>
      ${renderSignals(ui, series, key)}
      <small>${t('模拟信号仅用于演示。活动可能来自护理动作，贴肤温度与手测体温分列。不能据此判断意识或恢复。', 'Synthetic signals only. Care activity may move the wrist. Skin temperature is separate from measured body temperature. No assessment of awareness or recovery.')}</small>
      ${alignments(p, v)}${events(series, p, eq)}`
          : ''
      }`
      }</section>`;
  };
}
