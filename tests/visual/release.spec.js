import { resolve } from 'node:path';
import { test, expect, login, navigate, revealAvailable } from '../e2e/fixtures.js';

// 两个独立标签页使用相同地址和时钟，仅一边的文档替换为仓库中的发布快照。
test.use({
  launchOptions: {
    args: [
      '--disable-gpu',
      '--disable-skia-runtime-opts',
      '--disable-partial-raster',
      '--disable-accelerated-2d-canvas',
    ],
  },
});

const workspaces = {
  family: [
    'care-home',
    'care-home/checklist',
    'care-home/journey',
    'care-note',
    'care-note/notes',
    'my-info',
    'my-report',
    'my-report/prepare',
    'care-watch',
    'care-watch/monitor',
    'care-assistant',
    'care-learning',
    'care-help',
    'care-help/request',
  ],
  staff: [
    'work-today',
    'work-patients',
    'work-patient',
    'work-calls',
    'work-calls/reviews',
    'work-requests',
    'work-watch',
    'work-watch/devices',
    'work-watch/monitor',
    'work-records',
    'work-database',
    'work-reports',
    'work-reports/agents',
    'work-integrations',
    'work-history',
    'budget',
    'architecture',
    'scope',
  ],
  900001: [
    'accounts',
    'account-settings',
    'admin-team',
    'admin-team/assign',
    'admin-patients',
    'admin-stats',
    'admin-stats/current',
    'admin-stats/workload',
    'admin-research',
    'admin-log',
    'admin-assistants',
    'admin-assistants/family',
    'admin-assistants/volunteer',
    'admin-settings',
  ],
  volunteer: ['volunteer-calls'],
  trial: [],
};

async function capture(page) {
  await page.mouse.move(0, 0);
  const content = await page.evaluate(async () => {
    if (!document.querySelector('dialog[open]')) window.scrollTo({ top: 0, behavior: 'instant' });
    await document.fonts.ready;
    // Let pressed buttons finish returning to full size before rasterizing their labels.
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a instanceof CSSTransition)
        .map((a) => a.finished),
    );
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const boxes = Array.from(
      document.querySelectorAll('#v-top *, #main *, #dialog *, #trial *, .bar *, footer *'),
      (element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [element.tagName, x, y, width, height];
      },
    );
    return { boxes, text: document.body.innerText, title: document.title, hash: location.hash };
  });
  const image = await page.screenshot({
    fullPage: !(await page.locator('dialog[open]').count()),
    animations: 'disabled',
    caret: 'hide',
  });
  return { content, image };
}

for (const width of [1440, 390]) {
  for (const [account, routes] of Object.entries(workspaces)) {
    test(`${account} · ${width}px · 与发布页一致`, async ({ browser, baseURL }, info) => {
      const file = account === 'trial' ? 'try.html' : 'index.html';
      const entry = './' + file;
      const errors = [];
      const pages = [];
      const both = (fn) => Promise.all(pages.map(fn));
      async function compare(label) {
        await test.step(label, async () => {
          const [released, built] = await both(capture);
          expect(built.content).toEqual(released.content);
          if (!built.image.equals(released.image)) {
            await info.attach(label + '-release', { body: released.image, contentType: 'image/png' });
            await info.attach(label + '-build', { body: built.image, contentType: 'image/png' });
            expect.soft(false, label + ' 截图不同，见两张附件').toBe(true);
          }
        });
      }
      try {
        for (const baseline of [true, false]) {
          const page = await browser.newPage({
            viewport: { width, height: 900 },
            baseURL,
            timezoneId: 'Asia/Shanghai',
          });
          pages.push(page);
          page.setDefaultTimeout(6000);
          page.on('pageerror', (error) => errors.push(error.message));
          await page.clock.setFixedTime(new Date('2026-12-20T03:00:00Z'));
          await page.route('https://**/*', (route) => route.abort());
          if (baseline) {
            await page.route('**/' + file, (route) =>
              route.fulfill({
                path: resolve(process.env.CARE_VISUAL_BASELINE || 'docs', file),
                contentType: 'text/html; charset=utf-8',
              }),
            );
          }
        }
        if (account === 'trial') {
          await both((page) => page.goto(entry));
          await compare('看图试用');
          await both((page) => page.locator('#lang').click());
          await compare('英文试用');
          await both((page) => page.locator('[data-start]').first().click());
          await compare('图片答题');
        } else {
          if (account === 'family') {
            await both((page) => page.goto(entry));
            await compare('登录页');
          }
          await both((page) => login(page, account, entry));
          for (const route of routes) {
            const redirected = ['budget', 'architecture', 'scope'].includes(route);
            await both((page) => navigate(page, route, redirected ? 'work-today' : route));
            await compare(route);
            if (route === 'admin-patients') {
              await both((page) => page.locator('.file-tabs [data-val=report]').click());
              await both((page) => expect(page.locator('[data-report-patient]')).toHaveCount(9));
              await compare('有报告的患者');
              await both((page) =>
                page.locator('[data-report-patient=DOC-0001] .admin-file-name').click(),
              );
              await both((page) => expect(page.locator('#v-report-result')).toBeVisible());
              await compare('只读报告正文');
            }
            if (route === 'work-today') {
              await both((page) => page.locator('[data-ui="task-scope"][data-val="mine"]').click());
              await compare('我的待办');
              await both((page) => page.locator('[data-ui="task"][data-val="FOLLOW-DOC-0001"]').click());
              await compare('任务分配');
              await both((page) => page.keyboard.press('Escape'));
            }
            if (route === 'work-patient') {
              await both((page) => page.locator('[data-ui="case-tab"][data-val="timeline"]').click());
              await compare('患者时间轴');
            }
            if (route === 'work-records') {
              await both((page) =>
                page
                  .locator(
                    width >= 1100
                      ? '.rail-child[data-val=collection]'
                      : '.page-switcher [data-val=collection]',
                  )
                  .click(),
              );
              await both((page) =>
                expect(page.locator('#collection-board')).toHaveJSProperty('open', true),
              );
              await compare('采集总览');
              await both((page) =>
                page.locator('[data-ui="collection-edit"][data-val="clinical"]').click(),
              );
              await compare('临床登记');
              await both((page) => page.keyboard.press('Escape'));
            }
            if (route === 'work-calls') {
              await both((page) =>
                page
                  .locator(
                    width >= 1100
                      ? '.rail-child[data-val=calendar]'
                      : '.page-switcher [data-val=calendar]',
                  )
                  .click(),
              );
              await both((page) => expect(page.locator('#call-calendar')).toBeVisible());
              await compare('随访日历');
              await both((page) =>
                page
                  .locator(
                    width >= 1100 ? '.rail-child[data-val=calls]' : '.page-switcher [data-val=calls]',
                  )
                  .click(),
              );
              await both((page) => page.getByRole('button', { name: '安排随访', exact: true }).click());
              await both((page) =>
                page.locator('#schedule-form [name="patient"]').selectOption('DOC-0001'),
              );
              // Expand the form before pressing the shortcut so the dialog doesn't recenter mid-click.
              await both((page) => page.locator('#schedule-form [name="repeat"]').selectOption('7'));
              await both((page) => page.locator('[data-ui="quick-slot"][data-val="tomorrow"]').click());
              await compare('随访计划');
              await both((page) => page.keyboard.press('Escape'));
            }
            if (route === 'work-history') {
              await both((page) =>
                page
                  .locator(
                    width >= 1100 ? '.rail-child[data-val=stats]' : '.page-switcher [data-val=stats]',
                  )
                  .click(),
              );
              await both((page) => expect(page.locator('#work-stats')).toBeVisible());
              await compare('工作统计');
            }

            if (route === 'volunteer-calls') {
              await both((page) => page.locator('[data-ui="vol-section"][data-val="people"]').click());
              await both((page) => expect(page.locator('.vol-directory')).toBeVisible());
              await compare('分配给我的患者');
              await both((page) =>
                page
                  .locator('.vol-directory [data-vol-patient="DOC-0001"] [data-ui=vol-section]')
                  .click(),
              );
              await both(revealAvailable);
              await both((page) => page.locator('[data-ui="vol-claim"][data-val=DOC-0001]').click());
              await both((page) => page.locator('[data-ui="vol-transfer"][data-val=DOC-0001]').click());
              await compare('转交工作人员');
              await both((page) => page.keyboard.press('Escape'));
              await both((page) => page.locator('[data-ui="vol-section"][data-val="history"]').click());
              await both((page) => expect(page).toHaveURL(/#volunteer-calls\/history$/));
              await compare('随访记录');
            }
            if (route === 'my-info') {
              for (const scale of ['CRS-R', 'SECONDs']) {
                await both((page) =>
                  page
                    .locator('[data-ui="brief"][data-val="' + scale + '"]')
                    .first()
                    .click(),
                );
                await compare(scale);
                await both((page) => page.locator('dialog .dialog-header button').first().click());
              }
            }
          }
          if (account === 'family') {
            await both((page) => page.locator('.v-lang').first().click());
            await compare('英文界面');
          }
        }
        expect(errors).toEqual([]);
      } finally {
        await both((page) => page.close());
      }
    });
  }
}
