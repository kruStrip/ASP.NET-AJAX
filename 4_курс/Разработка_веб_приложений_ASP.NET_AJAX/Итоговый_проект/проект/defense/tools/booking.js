'use strict';
// Books through the public site form as a brand-new customer and uploads a demo receipt.
// Used by 00-setup.js and 00b-more.js.

const path = require('path');
const { BASE, ASSETS, shot } = require('./lib');
const RECEIPT = path.join(ASSETS, 'receipt.png');

async function bookThroughSite(browser, { team, name, phone, telegram, quantity, sessionLabel }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });

  if (sessionLabel) {
    const options = await page.$$eval('#game option', els => els.map(e => ({ value: e.value, label: e.textContent.trim() })));
    const hit = options.find(o => o.label.includes(sessionLabel));
    if (!hit) throw new Error('Session not found: ' + sessionLabel);
    await page.selectOption('#game', hit.value);
    await page.waitForLoadState('domcontentloaded');
  }

  await page.selectOption('select[name="Input.Quantity"]', String(quantity));
  await page.fill('input[name="Input.Name"]', name);
  await page.fill('input[name="Input.Phone"]', phone);
  if (telegram) await page.fill('input[name="Input.Telegram"]', telegram);
  await page.fill('input[name="Input.Team"]', team);
  await page.check('input[name="Input.AcceptPrivacy"]');

  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    page.click('form.booking-fields button[type="submit"]'),
  ]);
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    page.click('form button[asp-page-handler="Submit"], form button:has-text("К оплате")'),
  ]);

  const bookingId = await page.$eval('input[name="id"]', el => el.value).catch(() => null);
  if (!bookingId) throw new Error('No booking id on ' + page.url());

  await page.setInputFiles(`#receipt-${bookingId}`, RECEIPT);
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    page.click('form.receipt-form button[type="submit"]'),
  ]);
  if (!/Чек отправлен/.test(await page.textContent('body'))) {
    throw new Error('Receipt was not accepted for booking ' + bookingId);
  }
  console.log('  booked', team, '->', bookingId);
  await ctx.close();
  return bookingId;
}

module.exports = { bookThroughSite };
