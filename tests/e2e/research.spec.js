import { readFile } from 'node:fs/promises';
import { researchRows, summarize, cohort } from '../../src/features/research/model.js';
import { test, expect, login, navigate, demoState } from './fixtures.js';

const button = (page, name, value = '') =>
  page.locator(`[data-ui="research-${name}"]` + (value ? `[data-val="${value}"]` : ''));
const tab = async (page, k) => {
  const fallback = page.locator(`.admin-tabs-research [data-val="research:${k}"]`);
  const sidebar = page.locator(`#branch-research .rail-child[data-val="${k}"]`);
  await ((await fallback.isVisible()) ? fallback : sidebar).click();
  await expect(page).toHaveURL(new RegExp('#admin-research' + (k === 'overview' ? '' : '/' + k) + '$'));
};
const field = (page, k) => page.locator(`[data-research] [name="${k}"]`);
async function open(page) {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, '900001');
  const menu = page.locator('[data-ui=admin-menu]');
  if (await menu.isVisible()) await menu.click();
  await page.locator('.management-nav .rail-main[data-val=research]').click();
  await expect(page).toHaveURL(/#admin-research$/);
  await expect(page.locator('.rs-metrics')).toContainText('24');
}

test('研究概览按中心和项目显示对应访视，切换分区会撤销未使用的导出授权', async ({ page }) => {
  await open(page);
  await expect(page.locator('#branch-research .rail-child')).toHaveCount(4);
  await expect(page.locator('.admin-tabs-research')).toBeHidden();
  const details = page.locator('#dialog .rs-details');
  async function inspect(key, selector, count) {
    await button(page, 'details', key).click();
    await expect(details).toBeVisible();
    await expect(details.locator(selector)).toHaveCount(count);
    await expect(details).not.toContainText('王建国');
    await page.keyboard.press('Escape');
    await expect(page.locator('#dialog')).not.toBeVisible();
    await expect(page).toHaveURL(/#admin-research$/);
  }
  await inspect('patients', 'li', 24);
  await inspect('site:A', 'li', 8);
  const rows = researchRows(await demoState(page), {}, '2026-12-26T10:00');
  const all = summarize(rows);
  expect(all.missing).toBeGreaterThan(0);
  expect(all.ready).toBeGreaterThan(0);
  await inspect('due', '[data-rs-item]', all.due);
  await inspect('missing', '[data-rs-item=missing]', all.missing);
  await inspect('quality', '[data-rs-item=ready]', all.ready);
  await field(page, 'site').selectOption('B');
  await inspect('missing', '[data-rs-item=missing]', summarize(cohort(rows, { center: 'B' })).missing);
  await expect(field(page, 'site')).toHaveValue('B');
  await tab(page, 'cohort');
  await field(page, 'consent').check();
  await button(page, 'authorize').click();
  await expect(button(page, 'download')).toBeEnabled();
  await tab(page, 'activity');
  await expect(page.locator('[data-research]')).toContainText('授权导出演示清单');
  await page.goBack();
  await expect(button(page, 'download')).toBeDisabled();
  await expect(field(page, 'consent')).not.toBeChecked();
});

test('中心分配、访视队列、一次性授权、CSV 列白名单和本地操作记录', async ({ page }) => {
  await open(page);
  await expect(page.locator('[data-research]')).toContainText('2 天');
  await field(page, 'site').selectOption('C');
  await expect(page.locator('.rs-metrics')).toContainText('不适用');
  await tab(page, 'sites');
  await field(page, 'destination').selectOption('C');
  await page.locator('[name="member"][value="DOC-0001"]').check();
  await button(page, 'assign').click();
  await expect(page.locator('.rs-status')).toContainText('1 位患者');
  await page.reload();
  await expect(field(page, 'destination')).toBeVisible();
  await tab(page, 'cohort');
  await field(page, 'site').selectOption('C');
  await page.locator('[name="modality"][value=eeg]').check();
  await expect(page.locator('.rs-grid article')).toHaveCount(1);
  await button(page, 'save').click();
  await button(page, 'reset').click();
  await button(page, 'load').click();
  await expect(field(page, 'site')).toHaveValue('C');
  await expect(button(page, 'download')).toBeDisabled();
  await expect(button(page, 'authorize')).toBeDisabled();
  await field(page, 'consent').check();
  await button(page, 'authorize').click();
  await expect(button(page, 'download')).toBeEnabled();
  await field(page, 'site').selectOption('all');
  await expect(button(page, 'download')).toBeDisabled();
  await button(page, 'load').click();
  await field(page, 'consent').check();
  await button(page, 'authorize').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'download').click(),
  ]);
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv.trim().split('\n')).toHaveLength(2);
  expect(csv).toContain('demo_v1,C,');
  expect(csv).not.toMatch(/DOC-|VIS-|2026|王建国|脑外伤|姓名|编号|=/);
  await expect(button(page, 'download')).toBeDisabled();
  await tab(page, 'activity');
  await expect(page.locator('[data-research]')).toContainText('生成演示清单 CSV');
  await expect(page.locator('[data-research]')).toContainText('V2');
});

test('窄屏可切换英文且不横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.locator('[data-ui="language"]').first().click();
  await expect(page.locator('[data-research]')).toContainText('Collection gaps');
  await expect(page.locator('.admin-tabs-research')).toBeVisible();
  await button(page, 'details', 'quality').click();
  await expect(page.locator('#dialog')).toContainText('Quality checks');
  expect(
    await page.locator('#dialog').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  for (const key of ['overview', 'sites', 'cohort', 'activity']) {
    await tab(page, key);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    ).toBeTruthy();
  }
});

test('工作人员、家属、志愿者无研究页或导出入口', async ({ page }) => {
  for (const [role, start] of [
    ['staff', 'work-today'],
    ['family', 'care-home'],
    ['volunteer', 'volunteer-calls'],
  ]) {
    await login(page, role);
    await navigate(page, 'admin-research', start);
    await expect(page.locator('[data-research],[data-ui="research-download"]')).toHaveCount(0);
    await page.evaluate(() => sessionStorage.clear());
  }
});
