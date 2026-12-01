'use strict';
// Video 5 — access rights, three clips cut together by build-videos.sh:
//   A) a plain user opens /staff                     -> redirect to /account/denied, 403 page;
//   B) manager1 searches for «Тихий час» (manager2's game) -> nothing found;
//   C) manager2 runs the same search                  -> the booking is there, with its actions.
// Produces tools/out/video-raw/authz-{a,b,c}.webm + tools/out/video-authz-evidence.json.
// Run: node defense/tools/record-authz.js

const { chromium } = require('playwright');
const { BASE, saveJson } = require('./lib');
const v = require('./video-lib');

const QUERY = 'Тихий час';
const evidence = { base: BASE, at: new Date().toISOString() };

async function clip(browser, name, who, captionText, captionSub, url, hold, probe) {
  const stage = await v.openStageSignedIn(browser, name, who, '/');
  const { page } = stage;
  const t0 = Date.now();
  await v.caption(page, captionText, captionSub);
  await v.beat(page, 600);
  await page.goto(BASE + url, { waitUntil: 'domcontentloaded' });
  await v.urlChip(page, 'GET ' + decodeURIComponent(page.url().replace(BASE, '')));
  await v.aim(page, 'h1').catch(() => {});
  await v.beat(page, hold);
  const result = await probe(page);
  const file = await v.finishStageMarks(stage, t0);
  return { file, result, contentSeconds: file.contentSeconds };
}

(async () => {
  v.ensureRaw();
  const browser = await chromium.launch();

  // A — plain user, staff-only page.
  const a = await clip(browser, 'authz-a', 'user',
    'Обычный пользователь открывает /staff',
    '[Authorize(Roles = "Admin")] — редирект на страницу «Доступ запрещён», HTTP 403',
    '/staff', 4200,
    async (page) => ({
      url: page.url().replace(BASE, ''),
      deniedText: /Доступ запрещён/.test(await page.textContent('body')),
    }));
  evidence.user = a.result;

  // B — manager1, a game assigned to manager2.
  const b = await clip(browser, 'authz-b', 'manager',
    'manager1 ищет «Тихий час» — игру manager2',
    'список ограничен назначенными играми: заявка не попадает в выборку',
    '/bookings/pending?q=' + encodeURIComponent(QUERY), 4400,
    async (page) => {
      const html = await page.content();
      return {
        cards: await page.$$eval('article.booking-card', (els) => els.length),
        emptyMessage: /Ничего не найдено/i.test(html),
      };
    });
  evidence.manager1 = b.result;

  // C — manager2, the same query.
  const c = await clip(browser, 'authz-c', 'manager2',
    'manager2 — та же игра и та же заявка на месте',
    'права проверяются на ресурсе: URL одинаковый, результат разный',
    '/bookings/pending?q=' + encodeURIComponent(QUERY), 5200,
    async (page) => ({
      cards: await page.$$eval('article.booking-card', (els) => els.length),
      teamName: (await page.textContent('article.booking-card h2').catch(() => '')).trim(),
      canConfirm: (await page.locator('article.booking-card button:has-text("Подтвердить оплату")').count()) > 0,
    }));
  evidence.manager2 = c.result;

  await browser.close();
  saveJson('video-authz-marks.json', {
    clip: 'authz',
    parts: [
      { file: 'authz-a', contentSeconds: a.contentSeconds },
      { file: 'authz-b', contentSeconds: b.contentSeconds },
      { file: 'authz-c', contentSeconds: c.contentSeconds },
    ],
  });
  saveJson('video-authz-evidence.json', evidence);
  console.log(JSON.stringify(evidence, null, 2));
  console.log('recorded', [a, b, c].map((x) => x.file.file.split('/').pop() + ' ' + x.contentSeconds + 's').join(', '));
})().catch((err) => { console.error(err); process.exit(1); });
