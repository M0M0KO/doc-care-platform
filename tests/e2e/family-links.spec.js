import { test, expect, login, navigate, demoState } from './fixtures.js';

test('家属消息能定位到原观察、旧版简报、往日照护、阶段记录及折叠页外的复核说明', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'family');
  const state = await demoState(page);
  const p = state.patients[0],
    patientId = p.id;
  const visit = state.imaging.visits.find((v) => v.patientId === patientId);
  const visitId = visit.id;
  const at = '2026-12-25T09:35';
  for (const i of [1, 2]) {
    const detail = '原始观察编号' + i;
    state.dailyCareRecords.push({
      id: 'daily' + i,
      patientId,
      visitId,
      date: '2026-12-24',
      time: '08:00',
      selections: [],
      detail,
      observation: detail,
      requestReview: true,
      behaviorReview: { status: 'reviewed', at, reply: '已核实的观察' + i, note: '内部复评意见' },
    });
  }
  p.reportReleases = [1, 2].map((version) => ({
    patientId,
    visitId,
    date: visit.date,
    version,
    at,
    brief: '简报内容' + version,
    physician: '示例医生',
    reports: { zh: [], en: [] },
  }));
  p.milestones = [1, 2].map((i) => ({
    id: 'phase' + i,
    patientId,
    at,
    date: '2026-12-15',
    phase: 'other',
    note: '内部阶段记录',
    brief: '第' + i + '份阶段反馈',
  }));
  p.milestones.push({
    id: 'wrong',
    patientId: 'DOC-0002',
    at,
    date: '2026-12-18',
    brief: '不应出现的其他家属小结',
  });
  const after = { title: '记录日常情况', time: '16:00' };
  state.personalCarePlans.push({
    id: 'earlier',
    patientId,
    date: '2026-12-15',
    ...after,
    reviews: [1, 2].map((i) => ({
      id: 'check' + i,
      at,
      decision: 'keep',
      by: '示例员工',
      after,
      reply: '往日清单答复' + i,
    })),
  });
  p.insightReviews = [
    { id: 'old', patientId, at: '2026-11-06T10:00', brief: '之前分享的说明', note: '内部建议' },
  ];
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), state);
  await page.reload();
  const visitUpdate = async (text, locator) => {
    await navigate(page, 'care-help');
    await expect(page.locator('#family-inbox')).not.toContainText(/内部|不应出现/);
    await page
      .locator('#family-inbox article.family-reply')
      .filter({ hasText: text })
      .locator('[data-ui=update-open]')
      .click();
    const dest = page.locator(locator).filter({ hasText: text });
    await expect(dest).toBeFocused();
    await expect(dest).toBeInViewport();
    if (await page.locator('#dialog').isVisible()) await page.keyboard.press('Escape');
  };
  await visitUpdate('已核实的观察1', '#family-notes .daily-history');
  await visitUpdate('简报内容1', '#agent-family details article');
  await visitUpdate('往日清单答复1', '#dialog .care-day details .care-reply');
  await visitUpdate('第1份阶段反馈', '#patient-recovery .recovery-list>li');
  await visitUpdate('之前分享的说明', '#family-history li');
  await navigate(page, 'care-help');
  const inbox = page.locator('#family-inbox');
  await expect(
    inbox.locator('article').filter({ hasText: '简报内容1' }).locator('[data-ui=inbox-read]'),
  ).toHaveCount(0);
  await expect(
    inbox.locator('article').filter({ hasText: '简报内容2' }).locator('[data-ui=inbox-read]'),
  ).toHaveCount(1);
});
