import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createTrialServer } from '../../scripts/agent-trial.mjs';

async function local(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

test('本机照护测试只提交选中的固定输入，预览、重读与切换不消耗调用', async ({ page }) => {
  const requests = [];
  const config = {};
  const upstream = createServer(async (req, res) => {
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    const content =
      requests.length === 1
        ? 'OK'
        : [
            '**已记录的变化：**阶段结局0',
            '**待核对事项：**1条求助待处理',
            '**下次联系要问的问题：**手环何时恢复读数？',
            '',
            '<strong>待核对</strong> · 运动分项',
            '',
            '`**待核对事项：**1条`',
            '',
            '```text',
            '**已记录的变化：**' + 'A'.repeat(120),
            '```',
            '',
            '![影像](https://asset.invalid/image) [资料](javascript:alert(1))',
            '',
            '<img src="https://asset.invalid/raw" onerror="alert(1)">',
          ].join('\n');
    res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 42 } }));
  });
  const app = createTrialServer(() => config);
  try {
    const loaded = [];
    await page.route('https://asset.invalid/**', (route) => {
      loaded.push(route.request().url());
      return route.abort();
    });
    const baseURL = await local(upstream);
    await page.goto(await local(app));
    const click = (id) => page.locator('#' + id).click();
    await expect(page.locator('#run')).toBeDisabled();
    await expect(page.locator('#badge')).toHaveText('未配置');
    await click('gaps');
    await expect(page.locator('#sample')).toContainText('45 分钟');
    await click('handoff');
    Object.assign(config, { baseURL, model: 'local-model', apiKey: 'test-only-mock-key' });
    await click('refresh');
    await expect(page.locator('#badge')).toHaveText('待测试');
    expect(requests).toHaveLength(0);
    await click('ping');
    await expect(page.locator('#pingStatus')).toContainText('OK');
    await click('run');
    const draft = page.locator('#draft');
    await expect(draft.locator('strong')).toHaveText([
      '已记录的变化：',
      '待核对事项：',
      '下次联系要问的问题：',
    ]);
    await expect(draft.locator('p').nth(1)).toHaveText('待核对事项：1条求助待处理');
    await expect(draft).toContainText('<strong>待核对</strong> · 运动分项');
    await expect(draft.locator('p code')).toHaveText('**待核对事项：**1条');
    await expect(draft.locator('pre code')).toContainText('**已记录的变化：**');
    await expect(draft.locator('img, a, [onerror]')).toHaveCount(0);
    await expect(page.locator('#metrics')).toContainText('42 tokens');
    expect(requests[1].messages.map((m) => m.content)).toEqual([
      await page.locator('#prompt').textContent(),
      await page.locator('#sample').textContent(),
    ]);
    await page.setViewportSize({ width: 360, height: 760 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    expect(loaded).toEqual([]);
    await click('gaps');
    await expect(draft).toBeEmpty();
    expect(requests).toHaveLength(2);
    expect(await page.content()).not.toContain(config.apiKey);
  } finally {
    for (const server of [upstream, app]) {
      server.close();
      server.closeAllConnections();
    }
  }
});
