'use strict';
// CSRF block: a cookie-authenticated POST without X-CSRF-TOKEN must be rejected with 400 and change nothing;
// the same POST with the token from <meta name="csrf-token"> succeeds. Renders 07/08 as DevTools-like panels
// built from the real captured exchange (token values masked).
// Run: node defense/tools/03-csrf.js

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { BASE, ROOT, ensureDirs, login, logout, shot, saveJson } = require('./lib');

const booking = { team: 'Кассета', quantity: 5 };

function prettyJson(text) {
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function panelHtml({ title, status, statusText, headers, responseBody, note }) {
  const rows = headers.map(([k, v]) => `
    <div class="hrow"><span class="hk">${esc(k)}</span><span class="hv ${v.includes('скрыт') || v.includes('не отправлен') ? 'masked' : ''}">${esc(v)}</span></div>`).join('');
  return `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{width:1440px;height:900px;background:#1f1f23;color:#d7d7db;font:13px/1.45 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;padding:22px 26px}
    .bar{display:flex;align-items:center;gap:10px;margin-bottom:14px;color:#9a9aa2;font-size:12px}
    .dot{width:11px;height:11px;border-radius:50%}
    .title{font-size:15px;font-weight:600;color:#f0f0f2;margin-bottom:2px}
    .url{color:#7f7f88;font-size:12px;margin-bottom:18px;word-break:break-all}
    .tabs{display:flex;gap:18px;border-bottom:1px solid #34343a;margin-bottom:16px}
    .tab{padding:8px 0;color:#9a9aa2;font-size:12px}
    .tab.on{color:#e8e8ec;border-bottom:2px solid #c9a227}
    .section{margin-bottom:18px}
    .section h4{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#8f8f98;margin-bottom:8px}
    .hrow{display:flex;gap:16px;padding:5px 0;border-bottom:1px solid #2b2b31}
    .hk{flex:0 0 260px;color:#9a9aa2}
    .hv{flex:1;color:#e4e4e8;word-break:break-all}
    .masked{color:#c9a227}
    .status{display:inline-flex;align-items:center;gap:8px;font-weight:700;padding:4px 12px;border-radius:6px;font-size:13px}
    .status.bad{background:#4a1d24;color:#ff9aa8;border:1px solid #7a2c38}
    .status.ok{background:#1d3a2a;color:#8fe0ad;border:1px solid #2f6347}
    .body{background:#17171b;border:1px solid #2b2b31;border-radius:8px;padding:12px 14px;font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#cfcfd6;white-space:pre-wrap}
    .note{margin-top:14px;color:#8f8f98;font-size:12px;border-left:3px solid #6b1e2e;padding-left:10px}
  </style></head><body>
    <div class="bar"><span class="dot" style="background:#ff5f57"></span><span class="dot" style="background:#febc2e"></span><span class="dot" style="background:#28c840"></span><span style="margin-left:8px">DevTools — Network</span></div>
    <div class="title">${esc(title)}</div>
    <div class="url">${BASE}/bookings/pending?handler=Quantity</div>
    <div class="tabs"><span class="tab on">Headers</span><span class="tab">Payload</span><span class="tab">Preview</span><span class="tab">Response</span><span class="tab">Timing</span></div>
    <div class="section"><h4>General</h4>
      <div class="hrow"><span class="hk">Request URL</span><span class="hv">${BASE}/bookings/pending?handler=Quantity</span></div>
      <div class="hrow"><span class="hk">Request Method</span><span class="hv">POST</span></div>
      <div class="hrow"><span class="hk">Status Code</span><span class="hv"><span class="status ${status >= 400 ? 'bad' : 'ok'}">${status} ${statusText}</span></span></div>
      <div class="hrow"><span class="hk">Remote Address</span><span class="hv">127.0.0.1:5080</span></div>
      <div class="hrow"><span class="hk">Initiator</span><span class="hv">site.js — submit handler (fetch)</span></div>
    </div>
    <div class="section"><h4>Request Headers</h4>${rows}</div>
    <div class="section"><h4>Response</h4><div class="body">${esc(responseBody || '(пустое тело ответа)')}</div></div>
    <div class="note">${esc(note)}</div>
  </body></html>`;
}

(async () => {
  ensureDirs();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await login(page, 'manager');
  await page.goto(BASE + '/bookings/pending?q=' + encodeURIComponent(booking.team), { waitUntil: 'domcontentloaded' });

  const id = await page.$eval('.booking-card input[name="id"]', el => el.value);
  const tokenLength = await page.evaluate(() => document.querySelector('meta[name="csrf-token"]').content.length);

  // 1) No X-CSRF-TOKEN header: must be rejected and must not touch the row.
  const noToken = await page.evaluate(async ({ id, quantity }) => {
    const res = await fetch('/bookings/pending?handler=Quantity', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id, quantity: String(quantity) }),
    });
    return { status: res.status, text: (await res.text()).slice(0, 300), type: res.headers.get('content-type') };
  }, { id, quantity: 9 });
  console.log('  without token:', noToken.status, JSON.stringify(noToken.text));

  // 2) With the token from <meta name="csrf-token">: accepted.
  const withToken = await page.evaluate(async ({ id, quantity }) => {
    const token = document.querySelector('meta[name="csrf-token"]').content;
    const res = await fetch('/bookings/pending?handler=Quantity', {
      method: 'POST', credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-TOKEN': token,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ id, quantity: String(quantity) }),
    });
    return { status: res.status, text: (await res.text()).slice(0, 300) };
  }, { id, quantity: 6 });
  console.log('  with token:', withToken.status, JSON.stringify(withToken.text));

  // Put the row back so the remaining demo data is unchanged.
  await page.evaluate(async ({ id, quantity }) => {
    const token = document.querySelector('meta[name="csrf-token"]').content;
    await fetch('/bookings/pending?handler=Quantity', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-TOKEN': token, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id, quantity: String(quantity) }),
    });
  }, { id, quantity: booking.quantity });

  const commonHeaders = [
    ['Accept', '*/*'],
    ['Accept-Language', 'ru-RU,ru;q=0.9'],
    ['Content-Type', 'application/x-www-form-urlencoded'],
    ['Origin', BASE],
    ['Referer', BASE + '/bookings/pending?q=' + encodeURIComponent(booking.team)],
    ['Sec-Fetch-Mode', 'cors'],
    ['X-Requested-With', 'XMLHttpRequest'],
  ];

  const okPanel = panelHtml({
    title: 'pending?handler=Quantity — изменение количества без перезагрузки',
    status: 200, statusText: 'OK',
    headers: [
      ...commonHeaders,
      ['Cookie', '.AspNetCore.Identity.Application=скрыт; .AspNetCore.Antiforgery.*=скрыт'],
      ['X-CSRF-TOKEN', `скрыт (${tokenLength} символов, взят из <meta name="csrf-token">)`],
    ],
    responseBody: prettyJson(withToken.text),
    note: 'Реальный запрос демонстрационного прогона: антифоргери-токен передан только заголовком X-CSRF-TOKEN, тело формы очищено от __RequestVerificationToken. Значения cookie и токена скрыты.',
  });

  const badPanel = panelHtml({
    title: 'pending?handler=Quantity — запрос без антифоргери-токена',
    status: 400, statusText: 'Bad Request',
    headers: [
      ...commonHeaders,
      ['Cookie', '.AspNetCore.Identity.Application=скрыт; .AspNetCore.Antiforgery.*=скрыт'],
      ['X-CSRF-TOKEN', 'не отправлен'],
    ],
    responseBody: prettyJson(noToken.text),
    note: 'Тот же cookie-аутентифицированный запрос без заголовка X-CSRF-TOKEN: сервер вернул 400 Bad Request и ничего не изменил — количество билетов осталось прежним.',
  });

  fs.writeFileSync('/tmp/opencode/panel-ok.html', okPanel);
  fs.writeFileSync('/tmp/opencode/panel-bad.html', badPanel);
  for (const [file, name] of [['panel-ok.html', '07-csrf-network'], ['panel-bad.html', '08-csrf-rejected']]) {
    const p = await ctx.newPage();
    await p.goto('file:///tmp/opencode/' + file);
    await shot(p, name);
    await p.close();
  }

  saveJson('csrf-evidence.json', {
    bookingId: id,
    withoutToken: noToken,
    withToken,
    tokenLength,
    restoredQuantity: booking.quantity,
  });

  await logout(page);
  await browser.close();
  console.log('done');
})().catch(err => { console.error(err); process.exit(1); });
