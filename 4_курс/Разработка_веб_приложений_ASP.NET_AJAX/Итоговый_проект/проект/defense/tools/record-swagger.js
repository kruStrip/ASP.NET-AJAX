'use strict';
// Video 4 — REST API + JWT in Swagger UI, all against the running instance:
//   GET /api/v1/events without a token -> 401; paste the access token from POST /api/auth/login
//   (the field is masked with -webkit-text-security, so the JWT is never visible in a frame);
//   the same call again -> 200 with the JSON list.
// The generated curl line is redacted the moment Swagger renders it (a MutationObserver runs before paint),
// because it echoes the Authorization header.
// Produces tools/out/video-raw/swagger.webm + tools/out/video-swagger-evidence.json.
// Run: node defense/tools/record-swagger.js

const { chromium, request } = require('playwright');
const { BASE, saveJson } = require('./lib');
const v = require('./video-lib');

const evidence = { base: BASE, at: new Date().toISOString() };

// Keeps the JWT out of the picture: Swagger prints it inside the "Curl" box.
function installRedactor() {
  const fix = () => {
    document.querySelectorAll('.curl-command pre').forEach((pre) => {
      const text = pre.textContent || '';
      const masked = text.replace(/Bearer\s+[A-Za-z0-9._-]{20,}/, 'Bearer <JWT скрыт>');
      if (masked !== text) pre.textContent = masked;
    });
  };
  new MutationObserver(fix).observe(document.body, { subtree: true, childList: true, characterData: true });
  fix();
}

const scrollToBlock = async (page, locator, offset = 130, ms = 650) => {
  const y = await locator.evaluate((el, top) =>
    Math.max(0, window.scrollY + el.getBoundingClientRect().top - top), offset);
  await v.scrollTo(page, y, ms);
};

(async () => {
  v.ensureRaw();
  const api = await request.newContext({ baseURL: BASE, extraHTTPHeaders: { Accept: 'application/json' } });
  const login = await api.post('/api/auth/login', { data: { email: 'manager1@muzloto.local', password: 'Manager2026!' } });
  const { accessToken, expiresAt } = await login.json();
  evidence.login = { status: login.status(), tokenLength: accessToken.length, expiresAt };

  const browser = await chromium.launch();
  const stage = await v.openStage(browser, 'swagger');
  const { page } = stage;
  await page.goto(BASE + '/swagger/index.html', { waitUntil: 'networkidle' });
  await page.evaluate(installRedactor);

  const block = page.locator('.opblock').filter({ hasText: '/api/v1/events' }).first();

  const t0 = Date.now();
  await v.caption(page, 'REST API: документация OpenAPI в Swagger UI',
    'эндпоинты /api/v1 и /api/v2, схема авторизации — JWT Bearer');
  await v.beat(page, 2100);

  await scrollToBlock(page, block);
  await v.beat(page, 500);
  await block.locator('.opblock-summary').click();
  await v.beat(page, 650);

  await v.caption(page, 'GET /api/v1/events — запрос без токена',
    'заголовка Authorization в запросе нет');
  await v.beat(page, 700);
  await block.locator('button.try-out__btn').click();
  await v.beat(page, 600);
  await block.locator('button.execute').click();
  await block.locator('.live-responses-table tbody .response-col_status', { hasText: '401' }).first().waitFor({ timeout: 15000 });
  await v.beat(page, 700);
  const status401 = (await block.locator('.live-responses-table tbody .response-col_status').first().textContent()).trim();
  evidence.withoutToken = { status: status401 };
  await v.caption(page, '401 Unauthorized · WWW-Authenticate: Bearer',
    'JWT-аутентификация отклоняет запрос до обработчика');
  await v.beat(page, 2300);

  // Authorize: paste the real token into a masked field.
  await v.scrollTo(page, 0, 600);
  await v.beat(page, 350);
  await v.clickAt(page, '.auth-wrapper button.authorize', { pause: 300 });
  await page.locator('#auth-bearer-value').waitFor({ timeout: 10000 });
  await page.evaluate(() => {
    const field = document.querySelector('#auth-bearer-value');
    field.style.webkitTextSecurity = 'disc';
    field.style.letterSpacing = '3px';
  });
  await v.caption(page, 'Вставляем access token из POST /api/auth/login',
    'поле маскирует значение: JWT в кадре не виден');
  await page.fill('#auth-bearer-value', accessToken);
  await v.beat(page, 2600);
  await page.locator('.modal-ux button[aria-label="Apply credentials"]').click();
  await v.beat(page, 700);
  await page.locator('.modal-ux button.btn-done').first().click();
  await v.beat(page, 500);

  await scrollToBlock(page, block);
  await v.beat(page, 400);
  await block.locator('button.execute').click();
  await block.locator('.live-responses-table tbody .response-col_status', { hasText: '200' }).first().waitFor({ timeout: 15000 });
  await v.beat(page, 800);
  const status200 = (await block.locator('.live-responses-table tbody .response-col_status').first().textContent()).trim();
  const responseText = (await block.locator('.live-responses-table').first().textContent()).replace(/\s+/g, ' ');
  evidence.withToken = {
    status: status200,
    bodyStart: responseText.slice(0, 220),
    itemsShown: (responseText.match(/"gameTitle"/g) || []).length,
    tokenInPage: (await page.content()).includes(accessToken),
  };
  await v.highlight(page, '.opblock.is-open .live-responses-table tbody .response-col_status >> nth=0', '#e3d473', 2600).catch(() => {});
  await v.caption(page, 'С Bearer-токеном — 200 OK и JSON со списком игр',
    'менеджеру политика отдаёт только назначенные ему игры');
  await v.beat(page, 2900);

  const file = await v.finishStageMarks(stage, t0);
  await api.dispose();
  saveJson('video-swagger-marks.json', { clip: 'swagger', contentSeconds: file.contentSeconds });
  saveJson('video-swagger-evidence.json', evidence);
  console.log(JSON.stringify(evidence, null, 2));
  await browser.close();
  console.log('recorded', file.file, file.contentSeconds + 's of content');
})().catch((err) => { console.error(err); process.exit(1); });
