'use strict';
// Razor Pages + server-side validation + reports. Produces 01, 02, 03, 04, 15 and extra frames.
// Run: node defense/tools/01-basic.js

const { chromium } = require('playwright');
const { BASE, ensureDirs, login, logout, shot, shotFull } = require('./lib');

(async () => {
  ensureDirs();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  // Public entry point (extra frame for the «обзор интерфейса» video part)
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);
  await shot(page, 'x-home');

  await login(page, 'admin');

  await page.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
  await shot(page, '01-dashboard');

  await page.goto(BASE + '/events', { waitUntil: 'domcontentloaded' });
  await shotFull(page, '02-events');

  // First session card -> details page
  const firstEvent = await page.$('a[href^="/events/"]:not([href="/events/create"])');
  if (firstEvent) {
    await Promise.all([page.waitForLoadState('domcontentloaded'), firstEvent.click()]);
    await shotFull(page, 'x-event-details');
  }

  await page.goto(BASE + '/bookings/pending', { waitUntil: 'domcontentloaded' });
  await shotFull(page, '03-bookings');

  // Server-side validation: empty / invalid create form
  await page.goto(BASE + '/events/create', { waitUntil: 'domcontentloaded' });
  await page.fill('input[name="Input.Title"]', '');
  await page.fill('input[name="Input.LocalStart"]', '01.01.2020 10:00');
  await page.fill('input[name="Input.Venue"]', '');
  await page.fill('input[name="Input.DurationMinutes"]', '0');
  await page.fill('input[name="Input.Capacity"]', '0');
  await page.fill('input[name="Input.TicketPrice"]', '0');
  // Skip the browser's own HTML5 checks so the request reaches the server and its messages are shown.
  await page.$eval('main form', f => { f.noValidate = true; });
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    page.click('main form button[type="submit"]'),
  ]);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  const errors = await page.$$eval('.field-validation-error, .validation-summary-errors li', els =>
    els.map(e => e.textContent.trim()).filter(Boolean));
  console.log('  validation messages:', JSON.stringify(errors));
  await shotFull(page, '04-validation');

  await page.goto(BASE + '/reports', { waitUntil: 'domcontentloaded' });
  await shotFull(page, '15-reports');

  await page.goto(BASE + '/bookings/history', { waitUntil: 'domcontentloaded' });
  await shotFull(page, 'x-history');

  await page.goto(BASE + '/staff', { waitUntil: 'domcontentloaded' });
  await shotFull(page, 'x-staff');

  await logout(page);

  // Customer cabinet with a receipt already uploaded
  await login(page, 'user');
  await page.goto(BASE + '/bookings/mine', { waitUntil: 'domcontentloaded' });
  await shotFull(page, 'x-my-bookings');
  await logout(page);

  // Manager view of the same pending list
  await login(page, 'manager');
  await page.goto(BASE + '/bookings/pending', { waitUntil: 'domcontentloaded' });
  await shotFull(page, 'x-pending-manager');

  await browser.close();
  console.log('done');
})().catch(err => { console.error(err); process.exit(1); });
