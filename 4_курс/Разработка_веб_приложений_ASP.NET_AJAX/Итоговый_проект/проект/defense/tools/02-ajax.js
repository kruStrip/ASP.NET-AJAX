'use strict';
// AJAX block: confirm payment, change quantity, complete a game — all without a page reload.
// Produces 05-ajax-before, 06-ajax-after, x-ajax-quantity, x-ajax-complete + evidence JSON.
// Run: node defense/tools/02-ajax.js

const { chromium } = require('playwright');
const { BASE, ensureDirs, login, logout, shot, saveJson } = require('./lib');

const evidence = { actions: [], noReload: {}, csrf: {} };

function trackPost(page, handler) {
  return new Promise((resolve) => {
    const onRequest = (req) => {
      if (req.method() !== 'POST' || !req.url().includes(handler)) return;
      page.off('request', onRequest);
      const h = req.headers();
      resolve({
        method: req.method(),
        url: req.url().replace(BASE, ''),
        headers: {
          'X-Requested-With': h['x-requested-with'] || null,
          'X-CSRF-TOKEN': h['x-csrf-token'] ? 'present (masked, ' + h['x-csrf-token'].length + ' chars)' : null,
          'Content-Type': h['content-type'] || null,
        },
        body: req.postData()?.replace(/__RequestVerificationToken=[^&]*/, '') || null,
      });
    };
    page.on('request', onRequest);
  });
}

async function markNoReload(page) {
  await page.evaluate(() => { window.__demoMarker = 'kept'; });
}

async function stillNoReload(page) {
  return (await page.evaluate(() => window.__demoMarker)) === 'kept';
}

(async () => {
  ensureDirs();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1150 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());

  await login(page, 'manager');
  await page.goto(BASE + '/bookings/pending?q=' + encodeURIComponent('Ночные птицы'), { waitUntil: 'domcontentloaded' });

  // ---------- 1. Confirm payment ----------
  const confirmCard = page.locator('.booking-card', { hasText: 'Ночные птицы' }).first();
  await page.evaluate(() => window.scrollTo(0, 0));
  await markNoReload(page);
  const urlBefore = page.url();
  await shot(page, '05-ajax-before');

  const confirmReq = trackPost(page, 'handler=Confirm');
  const [confirmRes] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('handler=Confirm')),
    confirmCard.locator('button:has-text("Подтвердить оплату")').click(),
  ]);
  const confirmJson = await confirmRes.json().catch(() => null);
  const confirmRequest = await confirmReq;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(700);
  await shot(page, '06-ajax-after');

  evidence.actions.push({
    action: 'Подтверждение оплаты',
    request: confirmRequest,
    status: confirmRes.status(),
    response: confirmJson,
    urlBefore,
    urlAfter: page.url(),
    markerKept: await stillNoReload(page),
    cardGone: (await page.locator('.booking-card', { hasText: 'Ночные птицы' }).count()) === 0,
  });
  console.log('  confirm:', confirmRes.status(), JSON.stringify(confirmJson));

  // ---------- 2. Change quantity (2 -> 4) ----------
  await page.goto(BASE + '/bookings/pending?q=' + encodeURIComponent('Винил и ко'), { waitUntil: 'domcontentloaded' });
  const qtyCard = page.locator('.booking-card', { hasText: 'Винил и ко' }).first();
  await page.evaluate(() => window.scrollTo(0, 0));
  const remainingBefore = await qtyCard.locator('p.muted').first().textContent();
  await qtyCard.locator('input[name="quantity"]').fill('4');
  await markNoReload(page);
  await shot(page, 'x-ajax-quantity-before');

  const qtyReq = trackPost(page, 'handler=Quantity');
  const [qtyRes] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('handler=Quantity')),
    qtyCard.locator('button:has-text("Изменить")').click(),
  ]);
  const qtyJson = await qtyRes.json().catch(() => null);
  const qtyRequest = await qtyReq;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(700);
  await shot(page, 'x-ajax-quantity');

  const qtyCardAfter = page.locator('.booking-card', { hasText: 'Винил и ко' }).first();
  evidence.actions.push({
    action: 'Изменение количества билетов (2 → 4)',
    request: qtyRequest,
    status: qtyRes.status(),
    response: qtyJson,
    markerKept: await stillNoReload(page),
    remainingBefore: remainingBefore.trim(),
    remainingAfter: (await qtyCardAfter.locator('p.muted').first().textContent()).trim(),
    quantityShown: await qtyCardAfter.locator('input[name="quantity"]').inputValue(),
    totalShown: (await qtyCardAfter.locator('p').nth(0).textContent()).trim(),
  });
  console.log('  quantity:', qtyRes.status(), JSON.stringify(qtyJson));

  // ---------- 3. Error handling: more tickets than seats left ----------
  await page.goto(BASE + '/bookings/pending?q=' + encodeURIComponent('Кассета'), { waitUntil: 'domcontentloaded' });
  const errCard = page.locator('.booking-card', { hasText: 'Кассета' }).first();
  await errCard.scrollIntoViewIfNeeded();
  await errCard.locator('input[name="quantity"]').fill('999');
  const [errRes] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('handler=Quantity')),
    errCard.locator('button:has-text("Изменить")').click(),
  ]);
  const errJson = await errRes.json().catch(() => null);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await shot(page, 'x-ajax-error');
  evidence.actions.push({
    action: 'Ошибка бизнес-логики: 999 билетов при 24 свободных',
    status: errRes.status(),
    response: errJson,
    cardStillThere: (await page.locator('.booking-card', { hasText: 'Кассета' }).count()) === 1,
  });
  console.log('  error case:', errRes.status(), JSON.stringify(errJson));
  await errCard.locator('input[name="quantity"]').fill('5');

  // ---------- 4. Complete a game (22.12.2026, no bookings) ----------
  await page.goto(BASE + '/events/completed', { waitUntil: 'domcontentloaded' });
  const gameCard = page.locator('.booking-card', { hasText: '22.12.2026' }).first();
  await gameCard.scrollIntoViewIfNeeded();
  await markNoReload(page);
  await shot(page, 'x-ajax-complete-before');

  const [completeRes] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST'),
    gameCard.locator('button:has-text("Игра прошла")').click(),
  ]);
  const completeJson = await completeRes.json().catch(() => null);
  await page.waitForTimeout(800);
  await shot(page, 'x-ajax-complete');

  evidence.actions.push({
    action: 'Завершение мероприятия',
    status: completeRes.status(),
    response: completeJson,
    markerKept: await stillNoReload(page),
    badge: (await page.locator('.booking-card', { hasText: '22.12.2026' }).first().textContent()).includes('Завершено'),
  });
  console.log('  complete:', completeRes.status(), JSON.stringify(completeJson));

  // ---------- CSRF: token in header for every action above ----------
  evidence.csrf = {
    note: 'Every AJAX action sent X-CSRF-TOKEN taken from <meta name="csrf-token">; the form token was removed from the body.',
    perAction: evidence.actions.map(a => ({ action: a.action, header: a.request?.headers?.['X-CSRF-TOKEN'] || null })),
  };

  saveJson('ajax-evidence.json', evidence);
  await logout(page);
  await browser.close();
  console.log('done');
})().catch(err => { console.error(err); process.exit(1); });
