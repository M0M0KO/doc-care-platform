import { test, expect, login, navigate, demoState } from './fixtures.js';

async function seed(page, account = 'family') {
  await login(page, account);
  const state = await demoState(page);
  const request = state.serviceRequests.find((r) => r.patientId === 'DOC-0001');
  request.questions = [{ notes: '还需补交什么？', date: '2026-12-26T09:20', seq: 1 }];
  request.history = [
    { date: '2026-12-26T09:20', notes: '已看到您的问题', status: '已联系', seq: 0 },
    { date: '2026-12-26T09:20', notes: '请带上上次的报告', status: '已完成', seq: 2 },
  ];
  request.status = '已完成';
  state.serviceRequests.find((r) => r.patientId !== 'DOC-0001').history = [
    { date: '2026-12-26T09:30', notes: '其他家属回复' },
  ];
  await page.evaluate((s) => sessionStorage.setItem('care.demo.records', JSON.stringify(s)), state);
  await page.reload();
}
const inbox = '#family-inbox';
const button = (page, name) => page.locator(`[data-ui="${name}"]`);
const unreadFilter = (page) => page.locator('[data-ui="inbox-filter"][data-val="unread"]');

test('首页直达最新一条，逐条标记并刷新，未读筛选可返回完整对话', async ({ page }) => {
  await seed(page);
  const home = page.locator('.family-inbox-banner');
  await expect(home).toContainText('2 条新回复');
  await home.getByRole('button', { name: '查看最新回复' }).click();
  await expect(page).toHaveURL(/#care-help$/);
  const entries = page.locator('#family-inbox .family-reply');
  await expect(entries.last()).toBeFocused();
  await expect(page.locator(inbox)).not.toContainText('其他家属回复');
  await expect(page.locator('#family-inbox .family-reply, #family-inbox .family-question')).toHaveText([
    /已看到您的问题/,
    /还需补交什么/,
    /请带上上次的报告/,
  ]);
  await expect(unreadFilter(page)).toContainText('2');
  await entries.last().getByRole('button', { name: '标为已读' }).click();
  await page.reload();
  await expect(unreadFilter(page)).toContainText('1');
  await navigate(page, 'care-home');
  await expect(home).toContainText('1 条新回复');
  await home.getByRole('button', { name: '查看回复' }).click();
  await expect(entries.first()).toBeFocused();
  await unreadFilter(page).click();
  await expect(entries).toHaveCount(1);
  await expect(entries).toContainText('已看到您的问题');
  await entries.getByRole('button', { name: '查看完整对话' }).click();
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toBeFocused();
  await unreadFilter(page).click();
  await button(page, 'inbox-read').click();
  await expect(page.locator(inbox)).toContainText('没有未读回复');
  await navigate(page, 'care-home');
  await expect(home).toHaveCount(0);
});

test('管理员预览消息只读，不代替家属标记已读', async ({ page }) => {
  await seed(page, '900001');
  await navigate(page, 'care-help');
  await expect(page.locator('.v-review')).toBeVisible();
  await expect(page.locator(inbox)).toContainText('请带上上次的报告');
  await expect(button(page, 'inbox-read')).toHaveCount(0);
  await expect(button(page, 'family-question')).toHaveCount(0);
  expect(
    await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('care.replies.'))),
  ).toHaveLength(0);
});

test('手机上查看未读不会整页清空，切换语言后可逐条操作', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page);
  await page.getByRole('button', { name: '全部未读' }).click();
  await expect(unreadFilter(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'inbox-read')).toHaveCount(2);
  await button(page, 'language').first().click();
  await expect(page.locator(inbox)).toContainText('Unread (2)');
  await page.getByRole('button', { name: 'Mark as read' }).first().click();
  await expect(page.locator(inbox)).toContainText('Unread (1)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
