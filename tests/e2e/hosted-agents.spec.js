import { bundle } from '../../scripts/offline.mjs';
import { agentDefinitions } from '../../scripts/care-agents.mjs';
import { projectUrl, publishableKey } from '../../src/services/demo-project.js';
import { createGateway } from '../../supabase/functions/care-ask/handler.mjs';
import { test, expect, login, navigate, demoState } from './fixtures.js';

const entry = 'https://momokoyjt.top/doc-care-platform/';
const endpoint = projectUrl + '/functions/v1/care-ask';
const standIn = 'mock-credential-for-agent-test';
let html;

test.use({ serviceWorkers: 'block' });
test.beforeAll(async () => {
  html = await bundle('index.html', true);
});

// Exercise the real browser client, CORS envelope, grant validation, quota and prompt builder.
// Only the database and provider are stand-ins. No traffic is forwarded to the network.
async function hostedDemo(page) {
  const rows = new Map(),
    calls = [],
    unexpected = [];
  const gateway = createGateway(
    {
      issue(id, secret, cap) {
        rows.set(id, { secret, cap, used: 0 });
        return true;
      },
      get(id) {
        return structuredClone(rows.get(id));
      },
      claim(id, expected, agentUsed) {
        const row = rows.get(id);
        if (!row || row.used !== expected || expected >= row.cap) return;
        row.agentUsed = agentUsed;
        return ++row.used;
      },
      remove(id) {
        rows.delete(id);
      },
    },
    publishableKey,
    ({ model }, task) => {
      calls.push({ model, task });
      return { text: '**模拟整理** 第 ' + calls.length + ' 份校对稿', tokens: 31 };
    },
  );
  await page.route('**/*', async (route) => {
    const request = route.request();
    if (
      request.isNavigationRequest() &&
      request.url().split('#')[0] === entry &&
      request.method() === 'GET'
    )
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    if (request.url() !== endpoint || !['POST', 'OPTIONS'].includes(request.method())) {
      if (['fetch', 'xhr'].includes(request.resourceType())) unexpected.push(request.url());
      return route.abort();
    }
    const response = await gateway(
      new Request(endpoint, {
        method: request.method(),
        headers: request.headers(),
        body: request.postData(),
      }),
    );
    return route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    });
  });
  await login(page, '900001', entry);
  return { rows, calls, unexpected };
}

async function grant(page, limit = 4) {
  await navigate(page, 'admin-settings/api');
  const form = page.locator('#agent-settings');
  await form.locator('[name=model]').fill('demo-base');
  await form.locator('[name=apiKey]').fill(standIn);
  await form.locator('[name=limit]').fill(String(limit));
  await form.locator('#agent-configure').click();
  await expect(form.locator('#agent-current')).toContainText('剩余 ' + limit + ' / ' + limit + ' 次');
  await expect(form.locator('[name=apiKey]')).toHaveValue('');
}

test('域名版按角色和患者试用全部智能体，预览与网关收到的摘要一致且分别计次', async ({ page }) => {
  const { rows, calls, unexpected } = await hostedDemo(page);
  const ids = Object.keys(agentDefinitions);
  await grant(page, ids.length);
  await page.locator('#agent-agents').click();
  const select = page.locator('#agent-choice');
  const patient = page.locator('#assistant-patient');
  const run = page.locator('#policy-test');
  const current = page.locator('#policy-example p');
  await expect(patient).toHaveValue('DOC-0001');
  await expect(patient.locator('option')).toHaveCount(24);
  let role = 'staff';
  for (const [i, id] of ids.entries()) {
    await test.step(id, async () => {
      const def = agentDefinitions[id];
      if (role !== def.role) {
        role = def.role;
        await page.locator(`#branch-assistants [data-val="${role}"]`).click();
      }
      await select.selectOption(id);
      const selected = ['structural', 'diffusion'].includes(id)
        ? 'DOC-0010'
        : id === 'outline'
          ? 'DOC-0002'
          : 'DOC-0001';
      if ((await patient.inputValue()) !== selected) await patient.selectOption(selected);
      await expect(run).toBeEnabled();
      const preview = await current.allTextContents();
      const question = await page.locator('#policy-question option:checked').allTextContents();
      expect(preview.join(' ')).not.toMatch(/DOC-\d+|王建国|李秀兰|何芳/);
      await run.click();
      await expect(page.locator('#policy-comparison article').first()).toContainText(
        '第 ' + (i + 1) + ' 份校对稿',
      );
      await expect(select).toBeEnabled();
      expect(calls).toHaveLength(i + 1);
      const sent = calls[i].task.messages[1].content;
      expect(sent).not.toMatch(/DOC-\d+|王建国|李秀兰|何芳/);
      const data = JSON.parse(sent);
      expect(id === 'family' ? data.本次问题 : data.question).toBe(question[0] || '');
      const records =
        id === 'family' ? { report: data.报告, watch: data.手环, care: data.日常照护 } : data.records;
      if (id === 'family') {
        expect(data.本次问题).toBeTruthy();
        expect(Object.keys(data).sort()).toEqual(['本次问题', '手环', '日常照护', '报告'].sort());
      }
      for (const [scope, lines] of Object.entries(records)) {
        expect(def.scopes).toContain(scope);
        expect(Array.isArray(lines)).toBe(true);
        if (id !== 'family') expect(lines.length).toBeGreaterThan(0);
      }
      expect(preview.length).toBeGreaterThan(0);
      expect(preview).toEqual(Object.values(records).flat());
      if (id === 'scales') expect(records.scales.join(' ')).toMatch(/CRS-R/);
      if (id === 'pet') expect(records.pet.join(' ')).toMatch(/PET/);
    });
  }
  await expect(page.locator('#policy-active')).toContainText('已用完');
  await expect(page.locator('#policy-test')).toBeDisabled();
  expect([...rows.values()][0].agentUsed).toEqual(Object.fromEntries(ids.map((id) => [id, 1])));
  expect(unexpected).toEqual([]);
});

test('24 位演示患者均可预览临床摘要，切换或查看资料不会消耗授权次数', async ({ page }) => {
  const { rows, calls, unexpected } = await hostedDemo(page);
  await grant(page);
  await page.locator('#agent-agents').click();
  await page.locator('#agent-choice').selectOption('clinical');
  const patient = page.locator('#assistant-patient');
  const run = page.locator('#policy-test');
  await page.locator('#policy-sources > summary').click();
  for (let i = 1; i <= 24; i++) {
    const id = 'DOC-' + String(i).padStart(4, '0');
    await patient.selectOption(id);
    await expect(patient).toHaveValue(id);
    await expect(run).toBeEnabled();
    await expect(page.locator('#policy-example p').first()).toBeVisible();
    await expect(page.locator('#policy-example')).not.toContainText(/DOC-\d+/);
  }
  expect([...rows.values()][0].used).toBe(0);
  expect(calls).toHaveLength(0);
  expect(unexpected).toEqual([]);
});

test('同一智能体切换患者与访视时隔离结果，缺少所需资料不会计次，可选择有资料的患者', async ({
  page,
}) => {
  const { rows, calls, unexpected } = await hostedDemo(page);
  const data = await demoState(page);
  const extra = { id: 'MISSING-PET-VISIT', patientId: 'DOC-0001', date: '2026-12-24', label: '复查' };
  const first = data.imaging.visits.find((visit) => visit.patientId === extra.patientId);
  data.imaging.visits.push(extra);
  await page.evaluate(
    (records) => sessionStorage.setItem('care.demo.records', JSON.stringify(records)),
    data,
  );
  await page.reload();
  await grant(page);
  await page.locator('#agent-agents').click();
  await page.locator('#agent-choice').selectOption('pet');
  const patient = page.locator('#assistant-patient');
  const visit = page.locator('#assistant-visit');
  const run = page.locator('#policy-test');
  const results = page.locator('#policy-comparison');
  await visit.selectOption(first.id);
  await run.click();
  await expect(results).toContainText('第 1 份校对稿');
  await expect(patient).toBeEnabled();
  await visit.selectOption(extra.id);
  await expect(run).toBeDisabled();
  await expect(results).not.toContainText('第 1 份校对稿');
  await patient.selectOption('DOC-0002');
  await expect(run).toBeDisabled();
  await expect(results).not.toContainText('第 1 份校对稿');
  await page.locator('#policy-suggest').click();
  await expect(patient).not.toHaveValue('DOC-0002');
  await expect(run).toBeEnabled();
  expect(calls).toHaveLength(1);
  expect([...rows.values()][0]).toMatchObject({ used: 1, agentUsed: { pet: 1 } });
  expect(unexpected).toEqual([]);
});

test('域名版智能体策略随授权生效，可对比两次结果并撤销授权', async ({ page }) => {
  const { rows, calls, unexpected } = await hostedDemo(page);
  await navigate(page, 'admin-assistants');
  await page.locator('#agent-choice').selectOption('clinical');
  const form = page.locator('#policy-editor');
  await page.locator('details:has(#policy-editor) > summary').click();
  await form.locator('[name=model]').fill('demo-clinical');
  await form.locator('[name=effort]').selectOption('low');
  await form.locator('[name=limit]').fill('2');
  await form.locator('[name=maxTokens]').fill('320');
  await form.locator('[name=scope][value=care]').uncheck();
  await form.locator('[name=scope][value=followup]').uncheck();
  await form.locator('[name=prompt]').fill('按时间排序');
  await form.locator('[type=submit]').click();
  await expect(page.locator('#policy-status')).toContainText('已保存');
  await grant(page);
  await page.locator('#agent-agents').click();
  await page.locator('#agent-choice').selectOption('clinical');
  await expect(page.locator('#policy-active')).toContainText(
    'demo-clinical · low · 可用 2 次 · 320 tokens',
  );
  expect(calls).toHaveLength(0);
  const run = page.locator('#policy-test');
  await run.click();
  await expect(page.locator('#policy-active')).toContainText('可用 1 次');
  await run.click();
  await expect(page.locator('#policy-active')).toContainText('已用完');
  await expect(run).toBeDisabled();
  const comparison = page.locator('#policy-comparison article');
  await expect(comparison).toHaveCount(2);
  await expect(comparison.first()).toContainText('第 2 份校对稿');
  await expect(comparison.last()).toContainText('第 1 份校对稿');
  await page.locator('#assistant-patient').selectOption('DOC-0002');
  await expect(comparison).toHaveCount(0);
  await expect(run).toBeDisabled();
  await page.locator('details:has(#policy-log) > summary').click();
  await expect(page.locator('#policy-log article')).toHaveCount(2);
  await expect(page.locator('#policy-log article').first()).toContainText(
    /demo-clinical · \d+ ms · 31 tokens/,
  );
  expect(calls).toHaveLength(2);
  expect(calls[0]).toMatchObject({ model: 'demo-clinical', task: { effort: 'low', maxTokens: 320 } });
  const input = JSON.parse(calls[0].task.messages[1].content);
  expect(Object.keys(input.records)).toEqual(['clinical']);
  expect(input.formatPreference).toBe('按时间排序');
  expect([...rows.values()][0]).toMatchObject({ used: 2, agentUsed: { clinical: 2 } });
  const saved = await page.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage, document.cookie, location.href]),
  );
  expect(saved).not.toContain(standIn);
  expect(saved).not.toContain('份校对稿');
  await navigate(page, 'admin-settings/api');
  await expect(page.locator('#agent-current')).toContainText('剩余 2 / 4 次');
  await page.locator('#agent-revoke').click();
  await expect(page.locator('#agent-current')).toContainText('已停用');
  expect(rows.size).toBe(0);
  await page.locator('#agent-agents').click();
  await page.locator('#agent-choice').selectOption('clinical');
  await expect(page.locator('#policy-active')).toContainText('配置 API Key');
  await expect(run).toBeDisabled();
  expect(calls).toHaveLength(2);
  expect(unexpected).toEqual([]);
});

test('管理员切换工作人员后仅提交所选量表摘要，调用元数据不记入病例', async ({ page }) => {
  const { rows, calls, unexpected } = await hostedDemo(page);
  await grant(page);
  await navigate(page, 'accounts');
  await page.locator('[data-ui=role-demo]').click();
  await page.locator('#dialog [data-ui=try-role][data-val=staff]').click();
  await expect(page).toHaveURL(/#work-today$/);
  await navigate(page, 'work-reports/ask');
  await expect(page.locator('#staff-assistant')).toHaveJSProperty('open', true);
  await page.locator('#staff-task').selectOption('scales');
  await expect(page.locator('#staff-ai-status')).toContainText('demo-base · 剩余 4');
  await expect(page.locator('#staff-evidence > summary')).toContainText('已核对量表');
  expect(calls).toHaveLength(0);
  await page.locator('#staff-generate').click();
  await expect(page.locator('#staff-result .assistant-md strong')).toHaveText('模拟整理');
  await expect(page.locator('#staff-result')).toContainText('31 tokens');
  await expect(page.locator('#staff-ai-status')).toContainText('剩余 3');
  expect(calls).toHaveLength(1);
  const { records } = JSON.parse(calls[0].task.messages[1].content);
  expect(Object.keys(records)).toEqual(['scales']);
  expect(records.scales.join(' ')).toMatch(/CRS-R/);
  expect(records.scales.join(' ')).not.toMatch(/王建国|DOC-\d+|REPORT-\d+/);
  expect([...rows.values()][0]).toMatchObject({ used: 1, agentUsed: { scales: 1 } });
  const { log, chart } = await page.evaluate(() => ({
    log: sessionStorage.getItem('care.agent-events.v1'),
    chart: sessionStorage.getItem('care.demo.records'),
  }));
  expect(JSON.parse(log)).toMatchObject([{ id: 'scales', model: 'demo-base', reason: '', tokens: 31 }]);
  expect(log).not.toMatch(/CRS-R|份校对稿|DOC-\d+/);
  expect(chart).not.toContain('份校对稿');
  expect(unexpected).toEqual([]);
});
