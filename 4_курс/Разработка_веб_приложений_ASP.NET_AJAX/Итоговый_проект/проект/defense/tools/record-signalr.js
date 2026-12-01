'use strict';
// Video 2 — SignalR. Two independent signed-in sessions side by side (960x1080 each, stacked to 1920x1080):
//   window 1 — manager1 acts; window 2 — admin only watches and never reloads.
//   1) confirm a payment in window 1 -> the card disappears in window 2 by itself;
//   2) change the ticket count -> the same card recalculates in window 2;
//   3) cut window 2's connection, change the count again during the outage -> after the automatic
//      reconnect the change is already there (onreconnected -> joinGroups + refreshVisibleList).
// The two windows are recorded as two separate .webm files whose ends coincide (both contexts are closed
// together), so build-signalr-video.sh aligns them by duration and burns one caption band into the result.
// Run: node defense/tools/record-signalr.js

const { chromium } = require('playwright');
const { BASE, saveJson } = require('./lib');
const v = require('./video-lib');

const W = 960, H = 1080;
const TEAM_CONFIRM = 'Лампочки';   // 04.12, 2 tickets, has a receipt
const TEAM_EDIT = 'Танцпол';       // 04.12, 4 tickets — right below it, so both fit on one screen
const card = (team) => `.booking-card:has-text("${team}")`;
const marks = { closeAt: 0, segments: [] };

// Test-only hook: keep a reference to the HubConnection so the demo can close its WebSocket.
function hubHook() {
  let sr;
  const patch = (lib) => {
    if (!lib || !lib.HubConnectionBuilder || lib.__hooked) return;
    lib.__hooked = true;
    const build = lib.HubConnectionBuilder.prototype.build;
    lib.HubConnectionBuilder.prototype.build = function () {
      const connection = build.apply(this, arguments);
      window.__hub = connection;
      return connection;
    };
  };
  Object.defineProperty(window, 'signalR', {
    configurable: true,
    get: () => sr,
    set: (value) => { sr = value; try { patch(value); } catch { /* not the client we expect */ } },
  });
}

const dropSocket = () => {
  const hub = window.__hub;
  if (!hub) return 'no hub';
  const transport = hub.connection.transport;
  const socket = Object.values(transport).find((value) => value instanceof WebSocket)
    || transport.we || transport.webSocket || transport._webSocket;
  if (!socket) return 'no socket';
  socket.close();
  return 'closed';
};

const hubState = () => (window.__hub ? window.__hub.state : 'no hub');

let t0 = 0;
function mark(title, sub) {
  marks.segments.push({ title, sub, at: Date.now() });
  console.log(`  mark +${((Date.now() - t0) / 1000).toFixed(1)}s ${title}`);
}

async function scrollCardTop(page, team, top) {
  const y = await page.locator(card(team)).first().evaluate((el, want) => {
    const box = el.getBoundingClientRect();
    return Math.max(0, Math.round(window.scrollY + box.top - want));
  }, top);
  await v.scrollTo(page, y, 1);
  await page.waitForTimeout(250);
}

const quantityOf = (page, team) => page.locator(card(team) + ' input[name="quantity"]').first().inputValue();
const lineOf = async (page, team) =>
  (await page.locator(card(team) + ' p').first().textContent()).replace(/\s+/g, ' ').trim();
const remainingOf = async (page, team) =>
  (await page.locator(card(team) + ' p.muted').first().textContent()).replace(/\s+/g, ' ').trim();

(async () => {
  v.ensureRaw();
  const evidence = {};
  const browser = await chromium.launch();

  const stateA = await v.storageFor(browser, 'manager');
  const stateB = await v.storageFor(browser, 'admin');

  const a = await v.openStage(browser, 'signalr-w1', { width: W, height: H, storageState: stateA, initScripts: [hubHook] });
  const b = await v.openStage(browser, 'signalr-w2', { width: W, height: H, storageState: stateB, initScripts: [hubHook] });

  await Promise.all([
    a.page.goto(BASE + '/bookings/pending', { waitUntil: 'domcontentloaded' }),
    b.page.goto(BASE + '/bookings/pending', { waitUntil: 'domcontentloaded' }),
  ]);
  for (const page of [a.page, b.page]) {
    await page.waitForFunction(() => /Онлайн: \d/.test(document.querySelector('[data-online-count]')?.textContent || ''),
      null, { timeout: 15000 });
  }
  await Promise.all([scrollCardTop(a.page, TEAM_CONFIRM, 92), scrollCardTop(b.page, TEAM_CONFIRM, 92)]);
  await a.page.waitForTimeout(600);

  evidence.online = {
    window1: (await a.page.textContent('[data-online-count]')).trim(),
    window2: (await b.page.textContent('[data-online-count]')).trim(),
  };
  evidence.before = {
    window1: { quantity: await quantityOf(a.page, TEAM_EDIT), line: await lineOf(a.page, TEAM_EDIT), remaining: await remainingOf(a.page, TEAM_EDIT) },
    window2: { quantity: await quantityOf(b.page, TEAM_EDIT), line: await lineOf(b.page, TEAM_EDIT), remaining: await remainingOf(b.page, TEAM_EDIT) },
    window2ConfirmCard: await b.page.locator(card(TEAM_CONFIRM)).count(),
  };

  t0 = Date.now();

  // ---- 1. Confirm a payment in window 1 ----
  mark('SignalR: две независимые сессии — manager1 и admin, одна игра',
    'хаб /hubs/bookings, группа игры; счётчик «Онлайн» в шапке обновляет сервер');
  await v.beat(a.page, 2600);

  mark(`Окно 1: «Подтвердить оплату» («${TEAM_CONFIRM}», 2 билета)`,
    'окно 2 не перезагружается — карточку убирает событие BookingConfirmed от хаба');
  await v.highlight(a.page, card(TEAM_CONFIRM) + ' button[type="submit"].button', '#e3d473', 1800);
  await v.beat(a.page, 700);
  const confirmWait = a.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('handler=Confirm'));
  await v.clickAt(a.page, card(TEAM_CONFIRM) + ' button[type="submit"].button', { pause: 150 });
  const confirmRes = await confirmWait;
  const confirmBody = await confirmRes.text();
  await b.page.waitForFunction((team) => !Array.from(document.querySelectorAll('.booking-card h2'))
    .some((h) => h.textContent.trim() === team), TEAM_CONFIRM, { timeout: 15000 });
  await v.beat(a.page, 400);
  const remainingAfterConfirm = await remainingOf(b.page, TEAM_EDIT);
  await v.highlight(b.page, card(TEAM_EDIT) + ' p.muted', '#e3d473', 2600);
  evidence.confirm = {
    status: confirmRes.status(),
    body: confirmBody.slice(0, 200),
    window2CardGone: (await b.page.locator(card(TEAM_CONFIRM)).count()) === 0,
    window2RemainingBefore: evidence.before.window2.remaining,
    window2RemainingAfter: remainingAfterConfirm,
  };
  await v.beat(a.page, 3400);

  // ---- 2. Change the ticket count ----
  mark(`Окно 1: количество билетов 4 → 6 у «${TEAM_EDIT}»`,
    'окно 2 пересчитывает сумму и места само: событие BookingUpdated → fetch списка');
  await v.beat(a.page, 500);
  await v.typeInto(a.page, card(TEAM_EDIT) + ' input[name="quantity"]', '6', { delay: 140 });
  await v.beat(a.page, 300);
  const quantityWait = a.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('handler=Quantity'));
  await v.clickAt(a.page, card(TEAM_EDIT) + ' button:has-text("Изменить")', { pause: 150 });
  const quantityRes = await quantityWait;
  const quantityBody = await quantityRes.text();
  await b.page.waitForFunction((team) => {
    const el = Array.from(document.querySelectorAll('.booking-card'))
      .find((x) => x.querySelector('h2')?.textContent.trim() === team);
    return el && el.querySelector('input[name="quantity"]')?.value === '6';
  }, TEAM_EDIT, { timeout: 15000 });
  await v.beat(a.page, 400);
  evidence.quantity = {
    status: quantityRes.status(),
    body: quantityBody.slice(0, 200),
    window1: { quantity: await quantityOf(a.page, TEAM_EDIT), line: await lineOf(a.page, TEAM_EDIT) },
    window2: { quantity: await quantityOf(b.page, TEAM_EDIT), line: await lineOf(b.page, TEAM_EDIT) },
  };
  await v.highlight(b.page, card(TEAM_EDIT) + ' p', '#e3d473', 2600);
  await v.beat(a.page, 3200);

  // ---- 3. Connection loss and automatic reconnect ----
  mark('Обрыв связи у окна 2: изменение 6 → 8 сделано, пока оно было offline',
    'WebSocket закрыт и сеть недоступна ~2 с → withAutomaticReconnect и повторный JoinSession');
  await v.beat(a.page, 500);
  // Offline first: otherwise the client's zero-delay retry could reconnect before the network is cut.
  await b.ctx.setOffline(true);
  const dropped = await b.page.evaluate(dropSocket);
  const offlineAt = Date.now();
  await v.beat(a.page, 150);
  // The value is set without the typing animation so that the whole outage stays under the 2 s retry.
  await a.page.fill(card(TEAM_EDIT) + ' input[name="quantity"]', '8');
  await v.beat(a.page, 150);
  const missedWait = a.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('handler=Quantity'));
  await v.clickAt(a.page, card(TEAM_EDIT) + ' button:has-text("Изменить")', { pause: 150 });
  const missedRes = await missedWait;
  const missedBody = await missedRes.text();
  const window2WhileOffline = await quantityOf(b.page, TEAM_EDIT);
  // Back online before the 2 s retry of withAutomaticReconnect([0, 2000, 5000, ...]) — that attempt succeeds.
  await b.ctx.setOffline(false);
  const backOnlineAt = Date.now();

  const caughtUp = await b.page.waitForFunction((team) => {
    const el = Array.from(document.querySelectorAll('.booking-card'))
      .find((x) => x.querySelector('h2')?.textContent.trim() === team);
    return el && el.querySelector('input[name="quantity"]')?.value === '8';
  }, TEAM_EDIT, { timeout: 25000 }).then(() => true).catch(() => false);
  const reconnectedAt = Date.now();
  const state = await b.page.evaluate(hubState);
  await v.beat(a.page, 300);
  await v.highlight(b.page, card(TEAM_EDIT) + ' p', '#e3d473', 2600);
  evidence.reconnect = {
    socketDropped: dropped,
    offlineMs: backOnlineAt - offlineAt,
    window2QuantityWhileOffline: window2WhileOffline,
    missedChangeStatus: missedRes.status(),
    missedChangeBody: missedBody.slice(0, 200),
    window2CaughtUp: caughtUp,
    window2HubState: state,
    catchUpMsAfterOnline: reconnectedAt - backOnlineAt,
    window2Quantity: await quantityOf(b.page, TEAM_EDIT),
    window2Line: await lineOf(b.page, TEAM_EDIT),
  };
  mark('Окно 2 догнало пропущенное изменение: 8 билетов, без F5',
    'onreconnected → joinGroups() и refreshVisibleList(); «Онлайн» снова 2');
  await v.beat(a.page, 2400);

  // Both videos must end at the same instant, so the composite can align them by duration.
  marks.closeAt = Date.now();
  evidence.totalSeconds = Number(((marks.closeAt - t0) / 1000).toFixed(2));
  await Promise.all([a.ctx.close(), b.ctx.close()]);
  await browser.close();

  for (const stage of [a, b]) v.collectStage(stage);
  saveJson('video-signalr-marks.json', marks);
  saveJson('video-signalr-evidence.json', evidence);
  console.log(JSON.stringify(evidence, null, 2));
})().catch((err) => { console.error(err); process.exit(1); });
