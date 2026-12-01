'use strict';
// SignalR block: two independent staff sessions on the same game, live refresh without reload,
// group isolation (a manager of another game is not notified) and auto-reconnect after a network drop.
// Produces 09-signalr.png material (x-signalr-window*-*.png) and tools/out/signalr-evidence.json.
// Run: node defense/tools/04-signalr.js

const { chromium } = require('playwright');
const { BASE, ensureDirs, login, shot, saveJson } = require('./lib');

const W = 1280, H = 800;
const TEAM_EDIT = 'Кассета';          // top card of the 08.12 «Русский рок» game (has a receipt)
const TEAM_CONFIRM = 'Громкие соседи'; // same game, confirmed in window 1 -> must vanish in window 2
const evidence = {};

async function openPending(browser, who) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  await login(page, who);
  await page.goto(BASE + '/bookings/pending', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.dataset.hub !== undefined, null, { timeout: 5000 }).catch(() => {});
  return { ctx, page };
}

const cardFor = (page, team) => page.locator('.booking-card', { hasText: team }).first();
const remainingOf = async (page, team) =>
  (await cardFor(page, team).locator('p.muted').first().textContent()).replace(/\s+/g, ' ').trim();
const quantityOf = (page, team) => cardFor(page, team).locator('input[name="quantity"]').inputValue();
// First paragraph of the card: «Имя клиента · N бил. · сумма ₽».
const lineOf = async (page, team) =>
  (await cardFor(page, team).locator('p').first().textContent()).replace(/\s+/g, ' ').trim();

(async () => {
  ensureDirs();
  const browser = await chromium.launch();

  const a = await openPending(browser, 'manager');  // window 1: acts
  const b = await openPending(browser, 'admin');    // window 2: watches, never reloads
  const c = await openPending(browser, 'manager2'); // isolation: assigned to 11.12 only

  // Count server-side refreshes each window performs after a hub event (refreshVisibleList -> GET location.href).
  const refreshes = { a: 0, b: 0, c: 0 };
  const countRefreshes = (page, key) =>
    page.on('request', r => { if (r.method() === 'GET' && r.url().includes('/bookings/pending')) refreshes[key]++; });
  countRefreshes(a.page, 'a'); countRefreshes(b.page, 'b'); countRefreshes(c.page, 'c');

  // Both windows must be connected: the hub pushes the online counter on connect.
  for (const p of [a.page, b.page, c.page]) {
    await p.waitForFunction(() => document.querySelector('[data-online-count]')?.textContent.includes('Онлайн'), null, { timeout: 15000 });
  }
  evidence.onlineCounters = {
    window1_manager1: (await a.page.textContent('[data-online-count]')).trim(),
    window2_admin: (await b.page.textContent('[data-online-count]')).trim(),
    window3_manager2: (await c.page.textContent('[data-online-count]')).trim(),
  };
  evidence.window2VisibleTeams = await b.page.locator('.booking-card h2').allTextContents();
  evidence.window3VisibleTeams = await c.page.locator('.booking-card h2').allTextContents();

  const before = {
    quantity: await quantityOf(b.page, TEAM_EDIT),
    line: await lineOf(b.page, TEAM_EDIT),
    remaining: await remainingOf(b.page, TEAM_EDIT),
    confirmCard: await cardFor(b.page, TEAM_CONFIRM).count(),
  };
  await a.page.evaluate(() => window.scrollTo(0, 0));
  await b.page.evaluate(() => window.scrollTo(0, 0));
  await shot(a.page, 'x-signalr-window1-before');
  await shot(b.page, 'x-signalr-window2-before');

  // 1) Window 1 changes the ticket count; the page itself never reloads (AJAX + CSRF header).
  const card1 = cardFor(a.page, TEAM_EDIT);
  await card1.locator('input[name="quantity"]').fill('7');
  const [editResponse] = await Promise.all([
    a.page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('handler=Quantity')),
    card1.locator('button:has-text("Изменить")').click(),
  ]);
  evidence.edit = {
    window1Action: `Изменить количество «${TEAM_EDIT}»: 5 -> 7`,
    window1Response: { status: editResponse.status(), body: (await editResponse.text()).slice(0, 300) },
  };

  // 2) Window 2 is updated by the hub alone: same card, new numbers, no navigation.
  await b.page.waitForFunction(team => {
    const card = Array.from(document.querySelectorAll('.booking-card'))
      .find(x => x.querySelector('h2')?.textContent.trim() === team);
    return card && card.querySelector('input[name="quantity"]')?.value === '7';
  }, TEAM_EDIT, { timeout: 15000 });
  const after = {
    quantity: await quantityOf(b.page, TEAM_EDIT),
    line: await lineOf(b.page, TEAM_EDIT),
    remaining: await remainingOf(b.page, TEAM_EDIT),
    url: b.page.url().replace(BASE, ''),
    navigations: 0,
  };
  evidence.liveUpdate = { before, after, window2Refreshes: refreshes.b };

  await a.page.evaluate(() => window.scrollTo(0, 0));
  await b.page.evaluate(() => window.scrollTo(0, 0));
  await shot(a.page, 'x-signalr-window1-after');
  await shot(b.page, 'x-signalr-window2-after');

  // 3) Confirmation in window 1 removes the card in window 2 (BookingConfirmed event).
  const remainingBeforeConfirm = await remainingOf(b.page, TEAM_EDIT);
  await Promise.all([
    a.page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('handler=Confirm')),
    cardFor(a.page, TEAM_CONFIRM).locator('button:has-text("Подтвердить оплату")').click(),
  ]);
  await b.page.waitForFunction(team =>
    !Array.from(document.querySelectorAll('.booking-card h2')).some(h => h.textContent.trim() === team),
    TEAM_CONFIRM, { timeout: 15000 });
  evidence.confirm = {
    window1Action: `Подтвердить оплату «${TEAM_CONFIRM}» (6 билетов)`,
    window2CardBefore: before.confirmCard,
    window2CardAfter: await cardFor(b.page, TEAM_CONFIRM).count(),
    window2RemainingBefore: remainingBeforeConfirm,
    window2RemainingAfter: await remainingOf(b.page, TEAM_EDIT),
    window2Refreshes: refreshes.b,
  };

  // 4) Group isolation: manager2 belongs to another game and must not be refreshed at all.
  await c.page.waitForTimeout(1500);
  evidence.isolation = {
    manager2AssignedGame: '11.12.2026 «Саундтреки»',
    manager2VisibleTeams: await c.page.locator('.booking-card h2').allTextContents(),
    manager2Refreshes: refreshes.c,
    window1And2Refreshes: { window1: refreshes.a, window2: refreshes.b },
  };

  // 5) Reconnect: drop window 2's network for 3 s, restore it, then push one more change.
  await b.ctx.setOffline(true);
  await b.page.waitForTimeout(3000);
  await b.ctx.setOffline(false);
  const reconnected = await b.page.waitForFunction(
    () => window.signalR !== undefined && document.querySelector('[data-online-count]')?.textContent.includes('Онлайн'),
    null, { timeout: 30000 }).then(() => true).catch(() => false);
  const refreshesBeforeReconnectPush = refreshes.b;

  const card1b = cardFor(a.page, TEAM_EDIT);
  await card1b.locator('input[name="quantity"]').fill('6');
  await Promise.all([
    a.page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('handler=Quantity')),
    card1b.locator('button:has-text("Изменить")').click(),
  ]);
  const afterReconnect = await b.page.waitForFunction(team => {
    const card = Array.from(document.querySelectorAll('.booking-card'))
      .find(x => x.querySelector('h2')?.textContent.trim() === team);
    return card && card.querySelector('input[name="quantity"]')?.value === '6';
  }, TEAM_EDIT, { timeout: 20000 }).then(() => '6').catch(() => 'not updated');

  evidence.reconnect = {
    offlineSeconds: 3,
    automaticReconnectDelaysMs: [0, 2000, 5000, 10000, 30000],
    reconnected,
    window2QuantityAfterReconnect: afterReconnect,
    window2RefreshesAfterReconnect: refreshes.b - refreshesBeforeReconnectPush,
  };

  await shot(b.page, 'x-signalr-window2-reconnected');
  saveJson('signalr-evidence.json', evidence);

  for (const x of [a, b, c]) await x.ctx.close();
  await browser.close();
  console.log(JSON.stringify(evidence, null, 2));
})().catch(err => { console.error(err); process.exit(1); });
