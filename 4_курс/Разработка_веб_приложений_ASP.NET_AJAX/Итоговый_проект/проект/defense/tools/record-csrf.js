'use strict';
// Video 3 — CSRF / Network. One real card, two real POSTs to the same handler:
//   1) the same multipart request *without* X-CSRF-TOKEN  -> 400, handler never runs, nothing changes;
//   2) the site's own form (site.js) with X-CSRF-TOKEN    -> 200 {"ok":true,...}, the card is refreshed.
// The exchange is drawn as a DevTools-like drawer *inside the page*, filled from the headers that
// Playwright actually saw on the wire (the anti-forgery token is shortened, the session cookie is not
// printed at all). Nothing here is a mock: both requests hit the running demo instance.
// Produces tools/out/video-raw/csrf.webm + tools/out/video-csrf-evidence.json.
// Run: node defense/tools/record-csrf.js

const { chromium } = require('playwright');
const { BASE, saveJson } = require('./lib');
const v = require('./video-lib');

const evidence = { base: BASE, at: new Date().toISOString(), exchanges: [] };

// Draws the drawer; kept as a page function so it lives in the recording, not in a compositor.
function installDrawer() {
  const ID = '__net-drawer';
  const el = document.createElement('div');
  el.id = ID;
  Object.assign(el.style, {
    position: 'fixed', left: '64px', right: '64px', bottom: '112px', height: '198px',
    background: 'rgba(20,15,14,.97)', borderTop: '3px solid #e3d473', borderRadius: '14px',
    boxShadow: '0 18px 46px rgba(0,0,0,.55)', zIndex: '2147483100', boxSizing: 'border-box',
    padding: '14px 26px 16px', display: 'none',
    font: '400 18px/1.42 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', color: '#efe7dc',
  });
  const cols = document.createElement('div');
  Object.assign(cols.style, { display: 'flex', gap: '26px', height: '100%' });
  const mk = () => {
    const c = document.createElement('div');
    Object.assign(c.style, { flex: '1', minWidth: '0', overflow: 'hidden' });
    return c;
  };
  const left = mk();
  const sep = document.createElement('div');
  Object.assign(sep.style, { width: '2px', background: 'rgba(227,212,115,.35)', flex: '0 0 2px' });
  const right = mk();
  cols.append(left, sep, right);
  el.append(cols);
  document.body.append(el);

  const header = (text, colour) => {
    const h = document.createElement('div');
    h.textContent = text;
    Object.assign(h.style, {
      font: '700 15px/1.4 Arial, Helvetica, sans-serif', letterSpacing: '.14em',
      textTransform: 'uppercase', color: colour, marginBottom: '7px',
    });
    return h;
  };
  const row = (key, value, colour) => {
    const r = document.createElement('div');
    Object.assign(r.style, { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
    if (key) {
      const k = document.createElement('span');
      k.textContent = key + ': ';
      k.style.color = '#e3d473';
      r.append(k);
    }
    const val = document.createElement('span');
    val.textContent = value;
    if (colour) val.style.color = colour;
    r.append(val);
    return r;
  };

  window.__net = {
    show(leftTitle, leftRows, rightTitle, rightRows, accent) {
      el.style.display = 'block';
      left.replaceChildren(header(leftTitle, '#e3d473'), ...leftRows.map(r => row(r[0], r[1], r[2])));
      right.replaceChildren(header(rightTitle, accent || '#e3d473'), ...rightRows.map(r => row(r[0], r[1], r[2])));
    },
    hide() { el.style.display = 'none'; },
  };
}

const shortToken = (t) => (t ? `${t.slice(0, 6)}… (${t.length} симв.)` : null);

(async () => {
  v.ensureRaw();
  const browser = await chromium.launch();
  const stage = await v.openStageSignedIn(browser, 'csrf', 'manager', null);
  const { page } = stage;

  const QUERY = 'Громкие соседи';
  await page.goto(BASE + '/bookings/pending?q=' + encodeURIComponent(QUERY), { waitUntil: 'domcontentloaded' });
  await page.evaluate(installDrawer);
  const card = '.booking-card:has-text("Громкие соседи")';
  const bookingId = await page.locator(card).getAttribute('id');
  const id = bookingId.replace(/^booking-/, '');
  const before = Number(await page.locator(card + ' input[name="quantity"]').inputValue());
  const target = before + 1;

  // Everything that goes over the wire for this handler, captured as it happens.
  const seen = [];
  page.on('request', (req) => {
    if (req.method() !== 'POST' || !req.url().includes('handler=Quantity')) return;
    const h = req.headers();
    seen.push({ headers: h, at: Date.now() });
  });
  page.on('response', async (res) => {
    if (res.request().method() !== 'POST' || !res.url().includes('handler=Quantity')) return;
    const entry = seen[seen.length - 1];
    if (!entry) return;
    entry.status = res.status();
    entry.contentType = res.headers()['content-type'] || '';
    entry.body = (await res.text().catch(() => '')).slice(0, 160);
  });

  const t0 = Date.now();
  await v.caption(page, 'CSRF: тот же POST без антифоржери-токена',
    'заголовка X-CSRF-TOKEN нет — сервер обязан отклонить запрос до обработчика');
  await v.beat(page, 1100);
  // ---- 1. The same form data, sent without the token -------------------------------------------
  const tokenless = await page.evaluate(async ([bookingId, qty]) => {
    const body = new FormData();
    body.append('id', bookingId);
    body.append('quantity', String(qty));
    const res = await fetch('/bookings/pending?handler=Quantity', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      body,
    });
    return { status: res.status, contentType: res.headers.get('content-type') || '', text: (await res.text()).slice(0, 200) };
  }, [id, target]);

  const noTokenReq = seen[0] || { headers: {} };
  await page.evaluate(([rowsL, rowsR]) => window.__net.show(
    'Запрос · без токена', rowsL,
    'Ответ · ' + rowsR[0][0], rowsR, '#f0a0a0'), [
    [
      ['POST', '/bookings/pending?handler=Quantity'],
      ['Content-Type', 'multipart/form-data'],
      ['X-Requested-With', 'XMLHttpRequest'],
      ['X-CSRF-TOKEN', '— заголовка нет', '#f0a0a0'],
      ['Cookie', 'сессия менеджера (не показываем)'],
    ],
    [
      [String(tokenless.status), tokenless.status === 400 ? 'Bad Request' : '', '#f0a0a0'],
      ['тело', tokenless.text ? tokenless.text.slice(0, 60) : '(пустое)'],
      ['обработчик', 'не выполнялся — бронь не изменена'],
    ],
  ]);
  const afterTokenless = Number(await page.locator(card + ' input[name="quantity"]').inputValue());
  evidence.exchanges.push({
    step: 'POST без X-CSRF-TOKEN',
    status: tokenless.status,
    contentType: tokenless.contentType,
    bodyLength: tokenless.text.length,
    quantityBefore: before, quantityAfter: afterTokenless, unchanged: before === afterTokenless,
  });
  await v.caption(page, '400 Bad Request — запрос отклонён антифоржери-фильтром',
    `в форме «${QUERY}» осталось ${afterTokenless} бил.: обработчик не вызывался`);
  await v.beat(page, 2300);

  // ---- 2. The site's own form, with the token from <meta name="csrf-token"> ---------------------
  await v.caption(page, 'Тот же POST из формы — с X-CSRF-TOKEN',
    'токен берётся из <meta name="csrf-token"> и уходит только заголовком');
  await v.beat(page, 450);

  const wait = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('handler=Quantity'));
  await v.typeInto(page, card + ' input[name="quantity"]', String(target), { delay: 140 });
  await v.beat(page, 200);
  await v.clickAt(page, card + ' button:has-text("Изменить")', { pause: 150 });
  const res = await wait;
  const body = await res.text();
  await v.beat(page, 450);

  const tokenReq = seen[seen.length - 1] || { headers: {} };
  const tokenValue = tokenReq.headers['x-csrf-token'] || '';
  const afterChange = Number(await page.locator(card + ' input[name="quantity"]').inputValue());
  const line = (await page.textContent(card + ' p')).replace(/\s+/g, ' ').trim();
  // The handler answers with escaped unicode; show the same JSON with readable Russian.
  let bodyText = body.slice(0, 78);
  try {
    const parsed = JSON.parse(body);
    bodyText = JSON.stringify({ ok: parsed.ok, message: parsed.message }).slice(0, 78);
  } catch { /* keep the raw prefix */ }
  await page.evaluate(([leftRows, rightRows]) => window.__net.show(
    'Запрос · с токеном', leftRows,
    'Ответ · ' + rightRows[0][0], rightRows, '#9fd6b4'), [
    [
      ['POST', '/bookings/pending?handler=Quantity'],
      ['Content-Type', 'multipart/form-data'],
      ['X-Requested-With', 'XMLHttpRequest'],
      ['X-CSRF-TOKEN', shortToken(tokenValue), '#9fd6b4'],
      ['Cookie', 'сессия менеджера (не показываем)'],
    ],
    [
      [String(res.status()), 'OK', '#9fd6b4'],
      ['тело', bodyText],
      ['карточка', `${before} → ${afterChange} бил.`],
    ],
  ]);
  evidence.exchanges.push({
    step: 'POST с X-CSRF-TOKEN',
    status: res.status(),
    tokenLength: tokenValue.length,
    tokenMasked: shortToken(tokenValue),
    quantityBefore: before, quantityAfter: afterChange,
    cardLine: line,
    body: body.slice(0, 200),
  });
  await v.caption(page, '200 OK — изменение применено и карточка обновлена',
    'токен привязан к сессии и к форме: без него запрос не проходит');
  await v.beat(page, 2900);

  const file = await v.finishStageMarks(stage, t0);
  saveJson('video-csrf-marks.json', { clip: 'csrf', contentSeconds: file.contentSeconds });
  saveJson('video-csrf-evidence.json', evidence);
  console.log(JSON.stringify(evidence, null, 2));
  await browser.close();
  console.log('recorded', file.file, file.contentSeconds + 's of content');
})().catch((err) => { console.error(err); process.exit(1); });
