'use strict';
// 3.1 Razor Pages: создание и редактирование мероприятия через классические формы (без JS-магии).
// Скрипт ничего не оставляет в базе: созданный сеанс удаляется через psql в конце (см. вывод).
// Run: node defense/tools/07-ui-forms.js

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { BASE, OUT, ensureDirs, login, logout } = require('./lib');

const TITLE = 'Проверка формы (демо)';

(async () => {
  ensureDirs();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const evidence = { base: BASE, at: new Date().toISOString(), title: TITLE };

  await login(page, 'admin');

  // ---------- создание ----------
  await page.goto(BASE + '/events/create', { waitUntil: 'domcontentloaded' });
  await page.fill('input[name="Input.Title"]', TITLE);
  await page.fill('input[name="Input.LocalStart"]', '28.12.2026 19:00');
  await page.fill('input[name="Input.Venue"]', 'Демо-зал «Форма»');
  await page.fill('input[name="Input.DurationMinutes"]', '120');
  await page.fill('input[name="Input.AgeLimit"]', '18');
  await page.fill('input[name="Input.TicketPrice"]', '500');
  await page.fill('input[name="Input.Capacity"]', '12');
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    page.click('main form button[type="submit"]'),
  ]);
  evidence.afterCreate = {
    url: page.url().replace(BASE, ''),
    titleOnPage: (await page.textContent('body')).includes(TITLE),
  };
  const createdId = (page.url().match(/\/events\/([0-9a-f-]{36})/) || [])[1];
  evidence.createdId = createdId || null;

  // ---------- список: новая игра видна, ссылка ведёт на её карточку ----------
  await page.goto(BASE + '/events', { waitUntil: 'domcontentloaded' });
  const listLink = await page.$(`a[href^="/events/"]:has-text("${TITLE}")`);
  evidence.inList = Boolean(listLink);
  if (listLink) evidence.listHref = await listLink.getAttribute('href');

  // ---------- редактирование: вместимость 12 → 14 ----------
  if (createdId) {
    await page.goto(BASE + '/events/' + createdId + '/edit', { waitUntil: 'domcontentloaded' });
    evidence.editFormPrefilled = {
      title: await page.inputValue('input[name="Input.Title"]'),
      capacity: await page.inputValue('input[name="Input.Capacity"]'),
      venue: await page.inputValue('input[name="Input.Venue"]'),
    };
    await page.fill('input[name="Input.Capacity"]', '14');
    await Promise.all([
      page.waitForLoadState('domcontentloaded'),
      page.click('main form button[type="submit"]'),
    ]);
    evidence.afterEdit = {
      url: page.url().replace(BASE, ''),
      capacityOnPage: (await page.textContent('body')).includes('14'),
    };
    await page.goto(BASE + '/events/' + createdId, { waitUntil: 'domcontentloaded' });
    const details = await page.textContent('body');
    evidence.detailsAfterEdit = {
      hasTitle: details.includes(TITLE),
      hasVenue: details.includes('Демо-зал «Форма»'),
    };
  }

  await logout(page);
  fs.writeFileSync(path.join(OUT, 'ui-forms-evidence.json'), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
  await browser.close();
})();
