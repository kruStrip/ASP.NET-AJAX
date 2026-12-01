'use strict';
// Extra receipt-ready bookings so the AJAX and SignalR demos each get their own data.
// Run once: node defense/tools/00b-more.js

const { chromium } = require('playwright');
const { ensureDirs } = require('./lib');
const { bookThroughSite } = require('./booking');

const BOOKINGS = [
  // 11.12 «Саундтреки» is the only game assigned to manager2: it gives the group-isolation demo a visible card.
  // Created first so that the newest card on «Нужно подтвердить» is the 08.12 one both windows act on.
  { team: 'Тихий час', name: 'Инна Ким', phone: '+7 900 666-77-88', telegram: '@inna_demo', quantity: 3, sessionLabel: '11.12.2026' },
  { team: 'Танцпол', name: 'Мария Соколова', phone: '+7 900 333-44-55', telegram: '@maria_demo', quantity: 4, sessionLabel: '04.12.2026' },
  { team: 'Лампочки', name: 'Пётр Ким', phone: '+7 900 444-55-66', telegram: '', quantity: 2, sessionLabel: '04.12.2026' },
  { team: 'Кассета', name: 'Ольга Райт', phone: '+7 900 555-66-77', telegram: '@olga_demo', quantity: 5, sessionLabel: '08.12.2026' },
];

(async () => {
  ensureDirs();
  const browser = await chromium.launch();
  try {
    const ids = [];
    for (const b of BOOKINGS) ids.push(await bookThroughSite(browser, b));
    console.log(JSON.stringify(ids, null, 2));
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
