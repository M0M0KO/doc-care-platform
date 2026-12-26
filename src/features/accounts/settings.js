import { currentRoute } from '../../core/navigation.js';
import { demoWorkspace, state, persistState } from '../../data/store.js';
import { CareCloud } from '../../services/demo-cloud.js';

const fields = [
  ['missingMinutes', '无读数提醒（分钟）', 'Missing readings (minutes)'],
  ['removedMinutes', '摘下手表后提醒（分钟）', 'Watch removed (minutes)'],
  ['callMinutes', '家属未回复，转电话随访（分钟）', 'Call if no reply (minutes)'],
  ['careIntervalMinutes', '照护提示间隔（分钟）', 'Care reminder interval (minutes)'],
];

export function registerSettings(ui) {
  const { register, forms, t, field, input, intro, submit, hint, error, admin, reviewButton } = ui;
  register(
    'admin-settings',
    () =>
      `${intro('admin-settings', 'settings', reviewButton('home', '', '管理首页', 'Admin home', 'home'))}
    <form id="admin-rules" data-ui-form="saveRules" class="v-box v-stack">
      <h2>${t('手表与照护提醒', 'Watch and care reminders')}</h2>
      <div class="v-two">${fields
        .map(([key, cn, en]) =>
          field(
            t(cn, en),
            input(key, state.careRules[key], 'type="number" min="1" max="10080" step="1" required'),
          ),
        )
        .join('')}</div>
      ${hint(t('提醒时间适用于当前工作区的所有手表，仅保存在本地。连续佩戴不代表有人全天值守。', 'These settings are saved locally and apply to all watches in this workspace. Continuous wear does not mean 24-hour staffing.'))}
      <p class="v-error" data-error role="alert"></p>
      <div class="v-row">${submit('admin-rules', t('保存设置', 'Save settings'), 'save')}<span role="status"></span></div>
    </form>${demoWorkspace ? CareCloud.settings(t) : ''}`,
  );
  document.addEventListener('input', (event) => {
    const form = event.target.closest('#admin-rules');
    if (!form) return;
    form.querySelector('[role="status"]').textContent = '';
    form.querySelector('[data-error]').textContent = '';
  });
  forms.saveRules = (form, value) => {
    if (!admin() || currentRoute() !== 'admin-settings' || form.id !== 'admin-rules') return;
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
