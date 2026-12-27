import { once } from 'node:events';
import { createServer } from 'node:http';
import { createTrialServer } from '../../scripts/agent-trial.mjs';
import { agentDefinitions } from '../../scripts/care-agents.mjs';
import { test, expect, login, navigate, demoState } from './fixtures.js';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

test('工作人员逐项核对授权摘要，切换患者丢弃迟到的回答，审核后仅向家属展示已签发简报', async ({
  page,
}) => {
  const calls = [];
  const upstream = createServer(async (req, res) => {
    req.setEncoding('utf8');
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({
      payload: JSON.parse(body),
      reply(content) {
        res.end(JSON.stringify({ choices: [{ message: { content } }] }));
      },
    });
  });
  const baseURL = await listen(upstream);
  const app = createTrialServer(() => ({
    baseURL,
    apiKey: 'fake-staff-model-key',
    model: 'demo-model',
  }));
  const admin = await page.context().newPage();
  try {
    const entry = (await listen(app)) + '/platform/';
    await admin.route('https://**/*', (route) => route.abort());
    await login(admin, '900001', entry);
    await navigate(admin, 'admin-settings/api');
    await admin.locator('#agent-settings [name=limit]').fill('14');
    await admin.locator('#agent-configure').click();
    await expect(admin.locator('#agent-current')).toContainText('剩余 14 / 14 次');
    await navigate(admin, 'work-reports');
    await expect(admin.locator('#staff-assistant')).toHaveCount(0);
    await page.bringToFront();

    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'staff', entry);
    await navigate(page, 'work-reports/ask');
    const panel = page.locator('#staff-assistant');
    const generate = panel.locator('#staff-generate');
    const task = panel.locator('#staff-task');
    const patient = page.locator('#professional-patient');
    const open = async (id) => {
      await expect(panel).toHaveAttribute('data-patient', id);
      await expect(panel).toHaveJSProperty('open', true);
      await expect(generate).toBeEnabled();
    };
    const request = async (id) => {
      await task.selectOption(id);
      await expect(generate).toBeEnabled();
      if (id === 'staff') await panel.locator('#staff-question').fill('这次有哪些资料？');
      const n = calls.length;
      await generate.click();
      await expect.poll(() => calls.length, { intervals: [10, 25, 50] }).toBe(n + 1);
      const call = calls[n];
      expect(call.payload.messages[0].content).toContain(agentDefinitions[id].instruction);
      expect(JSON.stringify(call.payload)).not.toMatch(/王建国|何芳|DOC-\d+|fake-staff-model-key/);
      const records = JSON.parse(call.payload.messages[1].content).records;
      const preview = await panel.locator('#staff-evidence li').allTextContents();
      expect(Object.values(records).flat()).toEqual(preview);
      return call;
    };
    const run = async (id) => {
      const call = await request(id);
      call.reply('**' + id + '** 草稿');
      await expect(panel.locator('#staff-result strong')).toHaveText(id);
    };
    await open('DOC-0001');
    await task.selectOption('diffusion');
    await expect(panel.locator('#staff-ai-status')).toContainText('暂无');
    await expect(generate).toBeDisabled();
    expect(calls).toHaveLength(0);
    const late = await request('staff');
    await patient.selectOption('DOC-0010');
    await open('DOC-0010');
    const delivered = page.waitForResponse(
      (r) => r.url().endsWith('/api/trial/agent') && r.request().method() === 'POST',
    );
    late.reply('来自前一位患者');
    await delivered;
    for (const id of ['structural', 'functional', 'diffusion']) await run(id);
    await expect(page.locator('body')).not.toContainText('来自前一位患者');
    await patient.selectOption('DOC-0001');
    await open('DOC-0001');
    for (const id of [
      'staff',
      'clinical',
      'scales',
      'wearable',
      'eeg',
      'pet',
      'handover',
      'combined',
      'professional',
      'brief',
    ])
      await run(id);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const review = page.locator('#agent-sign');
    await panel.locator('#staff-apply').click();
    await expect(review.locator('[name=professional]')).toHaveValue('**professional** 草稿');
    await expect(review.locator('[name=brief]')).toHaveValue('**brief** 草稿');
    await expect(review.locator('[name=confirm]')).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(review).toHaveCount(0);
    expect(JSON.stringify(await demoState(page))).not.toContain('**brief**');
    await panel.locator('#staff-apply').click();
    await review.locator('[name=professional]').fill('**仅供团队核对的内容**');
    await review.locator('[name=brief]').fill('家属可见的审核后简报');
    await review.locator('[name=physician]').fill('林医生');
    await review.locator('[name=confirm]').check();
    await page.locator('[form=agent-sign]').click();
    await navigate(page, 'work-reports/agents');
    await expect(page.locator('#agent-workspace>summary')).toContainText('已签发');
    expect((await demoState(page)).patients[0].reportReleases).toMatchObject([
      { professional: '**仅供团队核对的内容**', brief: '家属可见的审核后简报' },
    ]);
    await page.locator('[data-ui=agent-open][data-val=all]').click();
    await expect(page.locator('#dialog .assistant-md strong')).toHaveText('仅供团队核对的内容');
    await page.keyboard.press('Escape');
    await expect(page.locator('#dialog')).not.toContainText('仅供团队核对的内容');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await page.locator('.family-profile summary').click();
    await page.locator('[data-ui=logout]').click();
    await expect(page.locator('#account-login')).toBeVisible();
    await login(page, 'family', entry);
    await navigate(page, 'my-report');
    await expect(panel).toHaveCount(0);
    await expect(page.locator('#agent-family')).toContainText('家属可见的审核后简报');
    await expect(page.locator('body')).not.toContainText('仅供团队核对的内容');
    await expect(page.locator('body')).not.toContainText('**brief**');
    expect(calls).toHaveLength(14);
  } finally {
    await admin.close();
    for (const server of [app, upstream]) {
      server.close();
      server.closeAllConnections();
    }
  }
});
