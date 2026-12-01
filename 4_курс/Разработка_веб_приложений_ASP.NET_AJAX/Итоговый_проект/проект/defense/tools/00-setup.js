'use strict';
// Prepares the isolated demo database for the screenshots:
//   1) admin fills /payment-settings (transfer text + QR),
//   2) two new customers book through the public form and upload a receipt,
//   3) the existing customer account uploads a receipt for «Громкие соседи».
// Only fake data is written. Run: node defense/tools/00-setup.js

const path = require('path');
const { chromium } = require('playwright');
const { BASE, ASSETS, ensureDirs, login, logout, shot } = require('./lib');

const QR = path.join(ASSETS, 'qr.png');
const RECEIPT = path.join(ASSETS, 'receipt.png');

const PAYMENT_TEXT = [
  'Перевод по номеру телефона +7 900 000-00-00 (Демо Банк), получатель «МузЛото».',
  'В назначении укажите название команды.',
  'После перевода приложите чек или скриншот в личном кабинете — менеджер подтвердит бронь.',
].join('\n');

async function fillPaymentSettings(page) {
  await login(page, 'admin');
  await page.goto(BASE + '/payment-settings', { waitUntil: 'domcontentloaded' });
  await page.fill('textarea[name="Instructions"]', PAYMENT_TEXT);
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    page.click('form[action*="handler=Text"] button[type="submit"], section:nth-of-type(1) button[type="submit"]'),
  ]);
  console.log('  payment text saved');

  const qrInput = await page.$('input[type=file][name="image"]');
  if (qrInput) {
    await qrInput.setInputFiles(QR);
    await Promise.all([
      page.waitForLoadState('domcontentloaded'),
      page.click('form[enctype*="multipart"] button[type="submit"]'),
    ]);
    console.log('  qr saved');
  }
  await shot(page, 'zz-setup-payment-settings');
  await logout(page);
}

async function bookThroughSite(browser, { team, name, phone, telegram, quantity, sessionLabel }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });

  if (sessionLabel) {
    const options = await page.$$eval('#game option', els => els.map(e => ({ value: e.value, label: e.textContent.trim() })));
    const hit = options.find(o => o.label.includes(sessionLabel));
    if (!hit) throw new Error('Session not found: ' + sessionLabel + ' in ' + JSON.stringify(options));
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
  // Review step -> «К оплате»
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    page.click('form button[asp-page-handler="Submit"], form button:has-text("К оплате")'),
  ]);
  console.log('  booking submitted, landed on', page.url().replace(BASE, ''));

  const bookingId = await page.$eval('input[name="id"]', el => el.value).catch(() => null);
  if (!bookingId) throw new Error('No booking id on ' + page.url());

  await page.setInputFiles(`#receipt-${bookingId}`, RECEIPT);
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    page.click('form.receipt-form button[type="submit"]'),
  ]);
  const sent = await page.textContent('body');
  if (!/Чек отправлен/.test(sent)) throw new Error('Receipt was not accepted for booking ' + bookingId);
  console.log('  receipt uploaded for', team, bookingId);
  await shot(page, 'zz-setup-' + team.replace(/\s+/g, '-'));
  await ctx.close();
  return bookingId;
}

async function uploadExistingReceipt(browser, team) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await login(page, 'user');
  await page.goto(BASE + '/bookings/mine', { waitUntil: 'domcontentloaded' });
  const card = page.locator('.booking-card', { hasText: team }).first();
  if (!(await card.count())) throw new Error('Booking card not found for ' + team);
  const id = await card.locator('input[name="id"]').first().inputValue();
  await page.setInputFiles(`#receipt-${id}`, RECEIPT);
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    card.locator('form.receipt-form button[type="submit"]').first().click(),
  ]);
  const body = await page.textContent('body');
  if (!/Чек отправлен/.test(body)) throw new Error('Receipt not accepted for ' + team);
  console.log('  receipt uploaded for existing booking', team, id);
  await shot(page, 'zz-setup-existing-receipt');
  await ctx.close();
  return id;
}

(async () => {
  ensureDirs();
  const browser = await chromium.launch();
  try {
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await fillPaymentSettings(await adminCtx.newPage());
    await adminCtx.close();

    const a = await bookThroughSite(browser, {
      team: 'Ночные птицы', name: 'Анна Демидова', phone: '+7 900 111-22-33',
      telegram: '@anna_demo', quantity: 3, sessionLabel: '04.12.2026',
    });
    const b = await bookThroughSite(browser, {
      team: 'Винил и ко', name: 'Игорь Ветров', phone: '+7 900 222-33-44',
      telegram: '', quantity: 2, sessionLabel: '04.12.2026',
    });
    const c = await uploadExistingReceipt(browser, 'Громкие соседи');

    console.log(JSON.stringify({ newBookings: [a, b], existingReceipt: c }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
