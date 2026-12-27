import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect, login, navigate, demoState } from './fixtures.js';

async function saveNote(page, text) {
  await navigate(page, 'care-note');
  await page.locator('#v-daily [name="detail"]').fill(text);
  await page.locator('[form="v-daily"]').click();
  await expect(page.locator('#dialog')).toContainText(text);
}

test('旧发布页保存的记录在多文件版本中可读取、追加并刷新', async ({ page }) => {
  // 同源、同一标签页切换版本，模拟线上更新时保留浏览器存储。
  await page.route('**/previous.html', (route) =>
    route.fulfill({ path: resolve('docs/index.html'), contentType: 'text/html; charset=utf-8' }),
  );
  await login(page, 'family', './previous.html');
  await saveNote(page, '旧版虚构观察');
  const before = await demoState(page);
  await page.goto('./index.html#care-note/notes');
  await expect(page.locator('#family-notes')).toContainText('旧版虚构观察');
  const upgraded = await demoState(page);
  expect(upgraded.dailyCareRecords.slice(0, before.dailyCareRecords.length)).toEqual(
    before.dailyCareRecords,
  );
  expect(upgraded.patients.map((p) => p.id)).toEqual(before.patients.map((p) => p.id));
  for (const [index, p] of before.patients.entries()) {
    expect(upgraded.patients[index].records).toEqual(expect.arrayContaining(p.records));
  }
  await saveNote(page, '新版虚构观察');
  await page.reload();
  const after = await demoState(page);
  expect(after.dailyCareRecords.slice(0, -1)).toEqual(upgraded.dailyCareRecords);
  expect(after.dailyCareRecords.at(-1).detail).toBe('新版虚构观察');
  expect(after.patients).toEqual(upgraded.patients);
  expect(after.assessments).toEqual(before.assessments);
});

test('试用页切换语言、答题、刷新及返回主站均在部署子路径内', async ({ page }) => {
  await page.goto('./try.html');
  await page.locator('#lang').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('[data-start]').first().click();
  const question = await page.locator('#trial').innerText();
  await page.locator('[data-answer]').first().click();
  await expect(page.locator('#trial')).not.toHaveText(question);
  await page.reload();
  await expect(page.locator('[data-start]').first()).toBeVisible();
  await page.locator('#platform').click();
  await expect(page).toHaveURL(/\/doc-care-platform\/index\.html#login$/);
});

test('两个离线文件用 file:// 打开，不依赖静态资源服务器', async ({ page }) => {
  const requests = [];
  page.on('request', (request) => {
    if (request.resourceType() !== 'document' && !request.url().startsWith('data:')) {
      requests.push(request.url());
    }
  });
  const file = (name) => pathToFileURL(resolve('offline', name)).href;
  await page.goto(file('try.html'));
  await page.locator('[data-start]').first().click();
  await expect(page.locator('[data-answer]').first()).toBeVisible();
  await login(page, 'family', file('index.html'));
  await navigate(page, 'my-report');
  await expect(page.locator('#main')).toContainText('CRS-R');
  expect(requests).toEqual([]);
});

test('模拟库在另一站点写入后可读取，保存只提交允许的演示字段', async ({ page }) => {
  await login(page, 'family');
  const seed = await demoState(page);
  let revision = 1;
  const payload = { ...seed, visits: seed.imaging.visits };
  const writes = [];
  await page.route('https://*.supabase.co/rest/v1/**', async (route) => {
    if (route.request().method() === 'POST') {
      const data = route.request().postDataJSON();
      writes.push(data);
      await route.fulfill({ json: ++revision });
    } else {
      await route.fulfill({ json: [{ revision, payload }] });
    }
  });
  await page.evaluate((seed) => {
    sessionStorage.setItem('care.cloud.auth', JSON.stringify({ token: 'fixture', revision: 1 }));
    sessionStorage.setItem('care.cloud.workspace', JSON.stringify(seed));
  }, seed);
  await page.reload();
  await expect(page.locator('#cloud-read')).toBeHidden();
  revision = 2;
  payload.dailyCareRecords.push({ ...seed.dailyCareRecords.at(-1), detail: '模拟另一站写入' });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#cloud-read')).toBeVisible();
  await page.locator('#cloud-read').click();
  await expect(page.locator('body')).toContainText('仅限虚构资料 · 修订号 2');
  await saveNote(page, '新模拟记录');
  await expect.poll(() => writes.length).toBe(1);
  const { expected, snapshot } = writes[0];
  expect(expected).toBe(2);
  expect(snapshot.dailyCareRecords.at(-2).detail).toBe('模拟另一站写入');
  expect(snapshot.dailyCareRecords.at(-1).detail).toBe('新模拟记录');
  expect(snapshot.patients).toHaveLength(24);
  expect(snapshot).not.toHaveProperty('budget');
  expect(snapshot).not.toHaveProperty('imaging');
  expect(snapshot).not.toHaveProperty('accounts');
});
