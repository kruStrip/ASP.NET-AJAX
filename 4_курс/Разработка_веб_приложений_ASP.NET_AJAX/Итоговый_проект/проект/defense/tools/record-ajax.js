'use strict';
// Video 1 — AJAX. Records three real actions on the isolated demo instance:
//   1) «Подтвердить оплату» (POST ?handler=Confirm)  -> card removed, list refreshed;
//   2) «Изменить» количество 2 -> 4 (?handler=Quantity) -> total and free seats recalculated;
//   3) «Игра прошла» (game-complete) -> badge «Завершено» without a page reload.
// Produces tools/out/video-raw/ajax.webm (1920x1080), re-encoded by build-videos.sh.
// Run: node defense/tools/record-ajax.js

const { chromium } = require('playwright');
const { BASE, saveJson } = require('./lib');
const v = require('./video-lib');

const evidence = { actions: [] };

(async () => {
  v.ensureRaw();
  const browser = await chromium.launch();
  const stage = await v.openStageSignedIn(browser, 'ajax', 'manager', null);
  const { page } = stage;

  // ---- 1. Confirm a payment ----
  await page.goto(BASE + '/bookings/pending?q=' + encodeURIComponent('Ночные птицы'), { waitUntil: 'domcontentloaded' });
  await v.caption(page, 'AJAX: подтверждение оплаты без перезагрузки страницы',
    'кнопка «Подтвердить оплату» отправляет POST и перерисовывает только список');
  await v.beat(page, 2400);

  const confirmCard = '.booking-card:has-text("Ночные птицы")';
  await v.aim(page, confirmCard + ' button:has-text("Подтвердить оплату")');
  await v.beat(page, 500);
  const confirmWait = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('handler=Confirm'));
  await v.clickAt(page, confirmCard + ' button:has-text("Подтвердить оплату")', { pause: 200 });
  const confirmRes = await confirmWait;
  const confirmBody = await confirmRes.text();
  evidence.actions.push({
    action: 'Подтверждение оплаты «Ночные птицы»',
    status: confirmRes.status(),
    body: confirmBody.slice(0, 300),
    cardGone: (await page.locator(confirmCard).count()) === 0,
    notice: (await page.textContent('#ajax-notice')).trim(),
  });
  await v.beat(page, 900);
  await v.caption(page, 'Ответ 200 и сообщение «Бронь подтверждена»',
    'страница не перезагружалась: исчезла одна карточка, счётчики обновились');
  await v.beat(page, 2600);

  // ---- 2. Change the ticket count ----
  await page.goto(BASE + '/bookings/pending?q=' + encodeURIComponent('Винил и ко'), { waitUntil: 'domcontentloaded' });
  await v.caption(page, 'Изменение количества билетов: 2 → 4',
    'AJAX-запрос несёт X-CSRF-TOKEN из <meta name="csrf-token">');
  await v.beat(page, 1400);
  const qtyCard = '.booking-card:has-text("Винил и ко")';
  const before = (await page.textContent(qtyCard + ' p')).replace(/\s+/g, ' ').trim();
  await v.typeInto(page, qtyCard + ' input[name="quantity"]', '4', { delay: 130 });
  await v.beat(page, 400);
  const qtyWait = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('handler=Quantity'));
  await v.clickAt(page, qtyCard + ' button:has-text("Изменить")', { pause: 200 });
  const qtyRes = await qtyWait;
  const qtyBody = await qtyRes.text();
  await v.beat(page, 800);
  const after = (await page.textContent(qtyCard + ' p')).replace(/\s+/g, ' ').trim();
  evidence.actions.push({
    action: 'Количество 2 → 4',
    status: qtyRes.status(),
    body: qtyBody.slice(0, 300),
    lineBefore: before,
    lineAfter: after,
  });
  await v.caption(page, 'Итого и свободные места пересчитаны на сервере',
    '1 400 ₽ → 2 800 ₽, карточка обновлена на месте');
  await v.beat(page, 2400);

  // ---- 3. Complete a game ----
  await page.goto(BASE + '/events/completed', { waitUntil: 'domcontentloaded' });
  await v.caption(page, 'Завершение мероприятия — тоже без перезагрузки',
    '«Игра прошла» удаляет неоплаченные заявки и ставит статус в карточке');
  await v.beat(page, 1200);
  const gameCard = '.booking-card:has-text("22.12.2026")';
  await v.scrollToElement(page, gameCard, 700);
  await v.beat(page, 600);
  const completeWait = page.waitForResponse((r) => r.request().method() === 'POST');
  await v.clickAt(page, gameCard + ' button:has-text("Игра прошла")', { pause: 250 });
  const completeRes = await completeWait;
  const completeBody = await completeRes.text();
  await v.beat(page, 900);
  evidence.actions.push({
    action: 'Завершение игры 22.12.2026',
    status: completeRes.status(),
    body: completeBody.slice(0, 300),
    badge: (await page.textContent(gameCard)).includes('Завершено'),
  });
  await v.caption(page, 'Три действия — ноль перезагрузок страницы',
    'успех — 200 {"ok":true}, бизнес-ошибка — 409 ProblemDetails, без токена — 400');
  await v.beat(page, 2600);

  const file = await v.finishStage(stage);
  saveJson('video-ajax-evidence.json', evidence);
  console.log(JSON.stringify(evidence, null, 2));
  await browser.close();
  console.log('recorded', file);
})().catch((err) => { console.error(err); process.exit(1); });
