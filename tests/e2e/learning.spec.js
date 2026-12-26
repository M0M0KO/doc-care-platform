import { test, expect, login, navigate, demoState } from './fixtures.js';
test('中英文家属示例可离线播放，练习不写入专业量表，观察可复核', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'family');
  await navigate(page, 'care-learning');
  const before = await demoState(page);
  for (const english of [false, true]) {
    if (english) await page.locator('[data-ui=language]:visible').first().click();
    await page.locator('[data-ui=lesson-video]').click();
    const player = page.locator('#dialog video');
    await expect.poll(() => player.evaluate((v) => v.readyState)).toBeGreaterThan(1);
    expect(await player.evaluate((v) => v.duration)).toBeCloseTo(24);
    await page.keyboard.press('Escape');
  }
  await page.locator('.lesson-try>summary').click();
  await page.locator('[data-ui=lesson-try][data-val="0-1"]').click();
  await expect(page.locator('.lesson-try [role=status]').first()).toContainText('Correct');
  await page.locator('#lesson-seconds [data-val=care-note]').click();
  await page.locator('#v-daily [name=detail]').fill('Eyes moved once');
  await page.locator('#v-daily [name=requestReview]').check();
  await page.locator('[form=v-daily]').click();
  await expect(page.locator('#dialog')).toBeVisible();
  const d = await demoState(page);
  expect(d.assessments).toEqual(before.assessments);
  expect(d.dailyCareRecords.at(-1)).toMatchObject({ requestReview: true, detail: 'Eyes moved once' });
  await page.keyboard.press('Escape');
  await navigate(page, 'care-assistant');
  await expect(page.locator('#daily-coach [data-review-progress]')).toContainText('Awaiting');
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
});
