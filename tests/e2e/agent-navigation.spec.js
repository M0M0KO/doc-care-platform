import { test, expect, login, navigate } from './fixtures.js';
import { agentDefinitions } from '../../scripts/care-agents.mjs';

const roles = ['staff', 'family', 'volunteer'];
const agentsFor = (role) =>
  Object.keys(agentDefinitions).filter((id) => agentDefinitions[id].role === role);
const branch = (page, role) => page.locator(`#branch-assistants .rail-child[data-val="${role}"]`);
const tab = (page, role) => page.locator(`.admin-tabs-assistants [data-val="assistants:${role}"]`);

async function expectChoices(page, role) {
  const options = page.locator('#agent-choice option');
  const ids = agentsFor(role);
  await expect(options).toHaveCount(ids.length);
  expect(await options.evaluateAll((rows) => rows.map((opt) => opt.value).sort())).toEqual(ids.sort());
}

test('智能体按角色显示数量，切换和刷新后只列出该角色的智能体', async ({ page }) => {
  await login(page, '900001');
  await page.locator('.rail-main[data-val=assistants]').click();
  await expect(page).toHaveURL(/#admin-assistants$/);
  await expect(page.locator('.admin-tabs-assistants')).toBeHidden();
  await expect(page.locator('#branch-assistants .rail-child')).toHaveText([
    '工作人员',
    '家属',
    '志愿者',
  ]);
  for (const role of roles) {
    const count = agentsFor(role).length;
    await expect(branch(page, role)).toHaveAttribute('data-count', String(count));
    await expect(branch(page, role)).toHaveAttribute('aria-description', count + ' 个智能体');
    if (role !== 'staff') await branch(page, role).click();
    await expect(branch(page, role)).toHaveAttribute('aria-current', 'location');
    await expectChoices(page, role);
  }
  await expect(page).toHaveURL(/#admin-assistants\/volunteer$/);
  await page.locator('.rail-toggle').click();
  await expectChoices(page, 'volunteer');
  await page.locator('.rail-toggle').click();
  await page.reload();
  await expect(branch(page, 'volunteer')).toHaveAttribute('aria-current', 'location');
  await expectChoices(page, 'volunteer');
  await page.goBack();
  await expect(branch(page, 'family')).toHaveAttribute('aria-current', 'location');
  await expectChoices(page, 'family');
  await navigate(page, 'admin-assistants/staff');
  await expectChoices(page, 'staff');
});

test('手机端按当前角色显示智能体，切换语言及恢复侧栏保留选择', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, '900001');
  await navigate(page, 'admin-assistants/family');
  await expect(tab(page, 'family')).toHaveAttribute('aria-pressed', 'true');
  await expectChoices(page, 'family');
  await page.locator('[data-ui=language]').first().click();
  await expect(tab(page, 'family')).toContainText('Family');
  for (const role of ['volunteer', 'staff']) {
    await tab(page, role).click();
    await expect(tab(page, role)).toHaveAttribute('aria-pressed', 'true');
    await expectChoices(page, role);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    ).toBeTruthy();
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.admin-tabs-assistants')).toBeHidden();
  await expect(branch(page, 'staff')).toHaveAttribute('aria-current', 'location');
  await expect(branch(page, 'family')).toHaveAttribute('aria-description', '1 agent');
});

test('智能体角色分区沿用管理员权限', async ({ page }) => {
  for (const [role, start] of [
    ['staff', 'work-today'],
    ['family', 'care-home'],
    ['volunteer', 'volunteer-calls'],
  ]) {
    await login(page, role);
    await navigate(page, 'admin-assistants/' + role, start);
    await expect(page.locator('#branch-assistants, #agent-choice, #agent-open-key')).toHaveCount(0);
    await page.evaluate(() => sessionStorage.clear());
  }
});
