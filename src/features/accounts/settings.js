import { registerAgentSettings } from './agent-settings.js';
import { currentRoute, currentPanel } from '../../core/navigation.js';
import { demoWorkspace, state, persistState } from '../../data/store.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { agentAvailable } from '../../services/agent-runtime.js';
import { waitHours, waitRules } from '../coordination/overdue.js';

const fields = [
  ['missingMinutes', '无读数提醒（分钟）', 'Missing readings (minutes)'],
  ['removedMinutes', '摘下手表后提醒（分钟）', 'Watch removed (minutes)'],
  ['callMinutes', '家属未回复，转电话随访（分钟）', 'Call if no reply (minutes)'],
  ['careIntervalMinutes', '照护提示间隔（分钟）', 'Care reminder interval (minutes)'],
];

export function registerSettings(ui) {
  let agentPanel;
  ui.hasModelSettings = () =>
    agentAvailable() ||
    (demoWorkspace &&
      (location.protocol === 'file:' ||
        ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)));
  ui.hasSyncSettings = () => demoWorkspace && CareCloud.enabled;
  ui.modelSettings = (onBack) => {
    if (!agentAvailable()) {
      if (!ui.hasModelSettings())
        return ui.hint(t('当前环境不提供模型授权。', 'Model access is unavailable here.'));
      const reason = CareCloud.active
        ? t(
            '本机模型仅供本地演示使用。请先在「模拟库同步」中断开连接。',
            'Local model access requires a local demo. Disconnect in Demo sync first.',
          )
        : t(
            '静态页面无法接收密钥。在项目目录运行 npm run demo，打开 http://127.0.0.1:4182/ 后在这里添加 API Key。',
            'Static pages cannot accept keys. Run npm run demo in the project and open http://127.0.0.1:4182/ to add an API key here.',
          );
      return `<section class="v-box v-stack"><h2>${t('模型与 API Key', 'Model & API key')}</h2><p>${reason}</p></section>`;
    }
    agentPanel ??= registerAgentSettings(ui);
    return agentPanel(onBack);
  };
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
    <small class="v-muted">${assistant ? t('关闭后，家属仍可手动提问。', 'Families can still type questions when shortcuts are off.') : t('已有预约时间不变。', 'Existing bookings stay the same.')}</small>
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
    <small class="v-muted">${t('按自然小时计时，超时仅在待办中提醒。', 'Includes nights and weekends. Reminders appear only in Tasks.')}</small>`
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
        return head + ui.modelSettings();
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
      <small class="v-muted">${t('适用于工作区内所有手表。连续佩戴不代表有人全天值守。', 'Applies to all watches in this workspace. Continuous wear does not mean 24-hour staffing.')}</small>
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
