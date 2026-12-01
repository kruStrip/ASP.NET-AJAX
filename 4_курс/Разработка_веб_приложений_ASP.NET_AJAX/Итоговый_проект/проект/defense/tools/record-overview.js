'use strict';
// Video 0 — overview, two clips cut together by build-videos.sh:
//   A) the public home page with the customer booking form (no sign-in);
//   B) the staff dashboard after signing in as admin.
// Produces tools/out/video-raw/overview-{a,b}.webm + tools/out/video-overview-evidence.json.
// Run: node defense/tools/record-overview.js

const { chromium } = require('playwright');
const { BASE, saveJson } = require('./lib');
const v = require('./video-lib');

const evidence = { base: BASE, at: new Date().toISOString() };

(async () => {
  v.ensureRaw();
  const browser = await chromium.launch();

  // A — public page, anonymous visitor.
  const marks = { clip: 'overview', parts: [] };
  {
    const stage = await v.openStage(browser, 'overview-a');
    const { page } = stage;
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await v.beat(page, 250);
    const t0 = Date.now();
    await v.caption(page, 'МузЛото: запись на игры в барах и на площадках',
      'публичная главная страница: форма брони, оплата по QR, личный кабинет');
    await v.beat(page, 1500);
    await v.scrollTo(page, 380, 900);
    await v.beat(page, 1700);
    await v.scrollTo(page, 780, 900);
    await v.beat(page, 1500);
    evidence.home = {
      title: await page.title(),
      form: await page.locator('form').count(),
      url: page.url().replace(BASE, ''),
    };
    const done = await v.finishStageMarks(stage, t0);
    marks.parts.push({ file: 'overview-a', contentSeconds: done.contentSeconds });
  }

  // B — staff dashboard.
  {
    const stage = await v.openStageSignedIn(browser, 'overview-b', 'admin', '/dashboard');
    const { page } = stage;
    await v.beat(page, 250);
    const t0 = Date.now();
    await v.caption(page, 'Кабинет сотрудника: Razor Pages + EF Core + PostgreSQL',
      'заявки, игры, отчёты, права по ролям и по назначенным играм');
    await v.beat(page, 3100);
    evidence.dashboard = {
      url: page.url().replace(BASE, ''),
      hasPending: /Нужно подтвердить|Ожидают/.test(await page.textContent('body')),
    };
    const done = await v.finishStageMarks(stage, t0);
    marks.parts.push({ file: 'overview-b', contentSeconds: done.contentSeconds });
  }

  await browser.close();
  saveJson('video-overview-marks.json', marks);
  saveJson('video-overview-evidence.json', evidence);
  console.log(JSON.stringify(evidence, null, 2));
})().catch((err) => { console.error(err); process.exit(1); });
