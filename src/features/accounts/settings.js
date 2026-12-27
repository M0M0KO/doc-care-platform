import { registerAgentSettings } from './agent-settings.js';
import { currentRoute, currentPanel } from '../../core/navigation.js';
import { demoWorkspace, state, persistState } from '../../data/store.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { hostedAgentEnabled } from '../../services/hosted-agent.js';
import { waitHours, waitRules } from '../coordination/overdue.js';

const fields = [
  ['missingMinutes', '无读数提醒（分钟）', 'Missing readings (minutes)'],
  ['removedMinutes', '摘下手表后提醒（分钟）', 'Watch removed (minutes)'],
  ['callMinutes', '家属未回复，转电话随访（分钟）', 'Call if no reply (minutes)'],
  ['careIntervalMinutes', '照护提示间隔（分钟）', 'Care reminder interval (minutes)'],
];

export function registerSettings(ui) {
  let agentPanel;
  ui.hasModelSettings = () => import.meta.env.CARE_LOCAL_TRIAL || hostedAgentEnabled();
  ui.hasSyncSettings = () => demoWorkspace && CareCloud.enabled;
  function modelSettings() {
    if (!ui.hasModelSettings())
      return ui.hint(
        ui.t('当前环境不提供模型授权。', 'Model access is unavailable in this environment.'),
      );
    agentPanel ??= registerAgentSettings(ui);
    return agentPanel();
  }
  const { register, forms, t, field, input, intro, submit, hint, error, admin } = ui;
  ui.defaultCallback = () =>
    /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(state.preferences?.callback)
      ? state.preferences.callback
      : '10:00';
  ui.controlSettings = (
    assistant,
  ) => `<form id="coord-settings" data-ui-form="coordSettings" class="v-box v-stack">
    <h2>${assistant ? t('家属端快捷提问', 'Family question shortcuts') : t('随访快捷时间', 'Quick callback time')}</h2>
    ${assistant ? field(t('在「问助手」展示常用问题', 'Show common questions in Ask the assistant'), `<select name="shortcuts">${ui.opt('yes', t('显示', 'Show'), state.preferences?.shortcuts === false ? '' : 'yes')}${ui.opt('no', t('隐藏', 'Hide'), state.preferences?.shortcuts === false ? 'no' : '')}</select>`) : field(t('明天回拨的默认时间（北京时间）', 'Default time for tomorrow (UTC+8)'), input('callback', ui.defaultCallback(), 'type="time" required'))}
    <p class="v-muted">${assistant ? t('仅影响当前工作区的快捷入口。家属仍可直接输入问题。', 'Only affects shortcuts here. Families can still enter questions.') : t('用于工作人员安排回拨时的快捷按钮，已有预约不变。设置保存在当前工作区。', 'Changes the quick button for staff. Existing bookings stay the same.')}</p>
    ${
      assistant
        ? ''
        : `<h2>${t('团队超时提醒', 'Team reminders')}</h2>
    <div class="wait-settings">${waitRules
      .map(([key, cn, en]) =>
        field(
          t(cn + '（小时）', en + ' (hours)'),
          input(
            key + 'Hours',
            waitHours(state, key),
            'type="number" min="1" max="720" step="1" required',
          ),
        ),
      )
      .join('')}</div>
    <p class="v-muted">${t('演示默认值为求助 24 小时、审核 24 小时、接手 2 小时。按北京时间连续计时，达到时限后在待办中提醒。连接模拟库后设置随工作区同步，不会发送外部通知。', 'Demo defaults are 24 hours for replies and reviews, 2 hours for handovers. Time runs continuously in UTC+8. Connected workspaces share these settings. Reminders appear only in the app.')}</p>`
    }
    <div class="v-row">${submit('coord-settings', t('保存偏好', 'Save preference'), 'save')}<span role="status"></span></div>
  </form>`;
  forms.coordSettings = (form, val) => {
    if (!ui.adminActor() || form.id !== 'coord-settings') return;
    const route = currentRoute();
    const updates =
      route === 'admin-settings' &&
      currentPanel() === 'limits' &&
      /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(val('callback'))
        ? { callback: val('callback') }
        : route === 'admin-assistants' && ['yes', 'no'].includes(val('shortcuts'))
          ? { shortcuts: val('shortcuts') === 'yes' }
          : null;
    if (!updates) return;
    if (route === 'admin-settings') {
      updates.waitHours = Object.fromEntries(
        waitRules.map(([key]) => [key, Number(val(key + 'Hours'))]),
      );
      if (Object.values(updates.waitHours).some((n) => !Number.isInteger(n) || n < 1 || n > 720))
        return error(
          t('请将时限设置为 1 至 720 之间的整数。', 'Enter a whole number between 1 and 720 hours.'),
        );
    }
    state.preferences = { ...state.preferences, ...updates };
    let failed = false;
    persistState((message) => {
      failed = true;
      error(message);
    });
    if (!failed) form.querySelector('[role="status"]').textContent = t('偏好已保存', 'Preference saved');
  };
  register('admin-settings', () => {
    if (!ui.adminActor()) return '';
    const head = intro('admin-settings', 'settings') + ui.adminTabs('settings');
    switch (currentPanel()) {
      case 'api':
        return head + modelSettings();
      case 'sync':
        return (
          head +
          (ui.hasSyncSettings()
            ? CareCloud.settings(t)
            : hint(t('当前环境未启用模拟库。', 'Sync is not available here.')))
        );
      case 'limits':
        return head + ui.controlSettings(false);
      default:
        return (
          head +
          `<form id="admin-rules" data-ui-form="saveRules" class="v-box v-stack">
      <h2>${t('手表与照护提醒', 'Watch and care reminders')}</h2>
      <div class="v-two">${fields
        .map(([key, cn, en]) =>
          field(
            t(cn, en),
            input(key, state.careRules[key], 'type="number" min="1" max="10080" step="1" required'),
          ),
        )
        .join('')}</div>
      ${hint(t('提醒时间适用于当前工作区的所有手表，连接模拟库后随设置同步。连续佩戴不代表有人全天值守。', 'These settings are shared when connected and apply to all watches in this workspace. Continuous wear does not mean 24-hour staffing.'))}
      <p class="v-error" data-error role="alert"></p>
      <div class="v-row">${submit('admin-rules', t('保存设置', 'Save settings'), 'save')}<span role="status"></span></div>
    </form>`
        );
    }
  });
  document.addEventListener('input', (event) => {
    const form = event.target.closest('#admin-rules');
    if (!form) return;
    form.querySelector('[role="status"]').textContent = '';
    form.querySelector('[data-error]').textContent = '';
  });
  forms.saveRules = (form, value) => {
    if (
      !admin() ||
      currentRoute() !== 'admin-settings' ||
      currentPanel() !== 'reminders' ||
      form.id !== 'admin-rules'
    )
      return;
    const rules = Object.fromEntries(fields.map(([key]) => [key, Number(value(key))]));
    if (Object.values(rules).some((n) => !Number.isInteger(n) || n < 1 || n > 10080))
      return error(t('请输入 1 至 10080 之间的整数。', 'Enter whole minutes from 1 to 10080.'));
    if (rules.callMinutes < Math.max(rules.missingMinutes, rules.removedMinutes))
      return error(
        t(
          '电话随访的等待时间不能短于无读数或摘下手表的提醒时间。',
          'The callback delay must be at least as long as both watch delays.',
        ),
        form.elements.callMinutes,
      );
    // 管理员只能在独立设置页保存规则。预览中的患者记录副本不会在这里写入。
    state.careRules = rules;
    let failed = false;
    persistState((message) => {
      failed = true;
      error(message);
    });
    if (failed) return;
    form.querySelector('[data-error]').textContent = '';
    form.querySelector('[role="status"]').textContent = t('设置已保存', 'Settings saved');
  };
}
