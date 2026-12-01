'use strict';
// REST API + JWT block: real HTTP calls (no mocks) plus Swagger UI screenshots.
// Produces 10-swagger.png, 11-api-401.png, 12-api-200.png and tools/out/api-evidence.json.
// Run: node defense/tools/05-api.js

const fs = require('fs');
const path = require('path');
const { chromium, request } = require('playwright');
const { BASE, OUT, ensureDirs, shot, saveJson } = require('./lib');

const ADMIN = { email: 'admin@muzloto.local', password: 'Admin2026!' };
const MANAGER = { email: 'manager1@muzloto.local', password: 'Manager2026!' };
const USER = { email: 'user@muzloto.local', password: 'User2026!' };

const evidence = { base: BASE, at: new Date().toISOString() };

const decode = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
const brief = (res, body) => ({ status: res.status(), contentType: res.headers()['content-type'] || '', body });

(async () => {
  ensureDirs();
  const api = await request.newContext({ baseURL: BASE, extraHTTPHeaders: { Accept: 'application/json' } });

  // --- 1. No token -> 401 -------------------------------------------------
  {
    const res = await api.get('/api/v1/events');
    evidence.noToken = {
      request: 'GET /api/v1/events',
      status: res.status(),
      wwwAuthenticate: res.headers()['www-authenticate'] || null,
      body: (await res.text()).slice(0, 200),
    };
  }

  // --- 2. Wrong password -> 401 ProblemDetails ---------------------------
  {
    const res = await api.post('/api/auth/login', { data: { email: USER.email, password: 'wrong-password' } });
    evidence.badLogin = brief(res, await res.json());
  }

  // --- 3. JWT issue + claims + lifetime ----------------------------------
  const login = async creds => {
    const res = await api.post('/api/auth/login', { data: creds });
    if (res.status() !== 200) throw new Error('login failed ' + res.status());
    return res.json();
  };
  const admin = await login(ADMIN);
  const manager = await login(MANAGER);
  const user = await login(USER);
  const adminClaims = decode(admin.accessToken);
  evidence.jwt = {
    tokenType: admin.tokenType,
    expiresAt: admin.expiresAt,
    claimKeys: Object.keys(adminClaims),
    nameIdentifier: adminClaims['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'],
    email: adminClaims['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress'],
    roles: adminClaims['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'],
    iat: adminClaims.iat ?? null, nbf: adminClaims.nbf, exp: adminClaims.exp,
    lifetimeSeconds: adminClaims.exp - (adminClaims.nbf ?? adminClaims.iat),
    underOneHour: adminClaims.exp - (adminClaims.nbf ?? adminClaims.iat) <= 3600,
    issuer: adminClaims.iss, audience: adminClaims.aud,
  };

  // --- 4. Authorized list (Admin) ----------------------------------------
  const auth = token => ({ Authorization: 'Bearer ' + token });
  const v1List = await api.get('/api/v1/events?page=1&pageSize=50', { headers: auth(admin.accessToken) });
  const v1Items = await v1List.json();
  evidence.v1List = {
    status: v1List.status(),
    count: v1Items.length,
    itemKeys: Object.keys(v1Items[0] || {}),
    first: v1Items[0],
  };

  // --- 5. Manager scope: only assigned games ------------------------------
  const mgrList = await api.get('/api/v1/events?page=1&pageSize=50', { headers: auth(manager.accessToken) });
  const mgrItems = await mgrList.json();
  evidence.managerScope = {
    status: mgrList.status(),
    adminCount: v1Items.length,
    managerCount: mgrItems.length,
    managerIds: mgrItems.map(x => x.id),
    managerGames: mgrItems.map(x => x.gameTitle + ' ' + x.startsAt.slice(0, 10)),
  };

  // --- 6. Role checks: 403 for Manager create, 403 for User list ----------
  const gameId = v1Items[0].gameId;
  const newSession = {
    gameId,
    startsAt: new Date(Date.now() + 40 * 86400e3).toISOString(),
    timeZoneId: 'Asia/Vladivostok',
    venue: 'Демо-бар «Пластинка», ул. Примерная, 1',
    capacity: 30,
    ticketPrice: 700,
    durationMinutes: 150,
    ageLimit: 18,
    salesOpen: true,
  };
  {
    const res = await api.post('/api/v1/events', { headers: auth(manager.accessToken), data: newSession });
    evidence.managerCreate = { status: res.status(), body: (await res.text()).slice(0, 200) };
    const res2 = await api.get('/api/v1/events', { headers: auth(user.accessToken) });
    evidence.userList = { status: res2.status(), body: (await res2.text()).slice(0, 200) };
    const res3 = await api.get('/api/v1/events', { headers: { Authorization: 'Bearer not.a.real.token' } });
    evidence.garbageToken = { status: res3.status() };
  }

  // --- 7. Validation -> 400 ProblemDetails -------------------------------
  {
    const res = await api.post('/api/v1/events', {
      headers: auth(admin.accessToken),
      data: { ...newSession, venue: '', capacity: 0, durationMinutes: 5000, ageLimit: 40 },
    });
    const body = await res.json();
    evidence.validation = {
      status: res.status(),
      contentType: res.headers()['content-type'],
      title: body.title,
      errors: body.errors,
      hasType: Boolean(body.type),
    };
  }

  // --- 8. Full CRUD of one session ---------------------------------------
  const created = await api.post('/api/v1/events', { headers: auth(admin.accessToken), data: newSession });
  const createdBody = await created.json();
  evidence.crud = {
    create: {
      status: created.status(),
      location: (created.headers()['location'] || '').replace(BASE, ''),
      id: createdBody.id,
      venue: createdBody.venue,
      capacity: createdBody.capacity,
    },
  };
  const newId = createdBody.id;
  {
    const res = await api.get(`/api/v1/events/${newId}`, { headers: auth(admin.accessToken) });
    evidence.crud.read = { status: res.status(), id: (await res.json()).id };
    const put = await api.put(`/api/v1/events/${newId}`, {
      headers: auth(admin.accessToken),
      data: { ...newSession, capacity: 25, venue: 'Демо-бар «Пластинка», зал 2' },
    });
    const putBody = await put.json();
    evidence.crud.update = { status: put.status(), capacity: putBody.capacity, venue: putBody.venue };
    const del = await api.delete(`/api/v1/events/${newId}`, { headers: auth(admin.accessToken) });
    evidence.crud.delete = { status: del.status(), body: (await del.text()).slice(0, 100) };
    const gone = await api.get(`/api/v1/events/${newId}`, { headers: auth(admin.accessToken) });
    evidence.crud.readAfterDelete = { status: gone.status() };
    const missing = await api.delete('/api/v1/events/11111111-1111-1111-1111-111111111111', { headers: auth(admin.accessToken) });
    evidence.crud.deleteMissing = { status: missing.status(), body: (await missing.text()).slice(0, 200) };
  }

  // --- 9. Capacity cannot drop below paid seats -> 409 --------------------
  {
    const sold = v1Items.filter(x => x.reserved > 0).sort((a, b) => b.reserved - a.reserved)[0];
    const res = await api.put(`/api/v1/events/${sold.id}`, {
      headers: auth(admin.accessToken),
      data: {
        gameId: sold.gameId, startsAt: sold.startsAt, timeZoneId: sold.timeZoneId,
        venue: sold.venue, capacity: 1, ticketPrice: sold.ticketPrice,
        durationMinutes: 150, ageLimit: sold.ageLimit, salesOpen: sold.salesOpen,
      },
    });
    evidence.capacityGuard = {
      session: sold.gameTitle + ' ' + sold.startsAt.slice(0, 10),
      soldSeats: sold.reserved,
      requestedCapacity: 1,
      status: res.status(),
      body: (await res.json()),
    };
  }

  // --- 10. v1 vs v2 contract difference ----------------------------------
  const target = v1Items.find(x => x.reserved > 0) || v1Items[0];
  const v1One = await api.get(`/api/v1/events/${target.id}`, { headers: auth(admin.accessToken) });
  const v2One = await api.get(`/api/v2/events/${target.id}`, { headers: auth(admin.accessToken) });
  const v1Json = await v1One.json();
  const v2Json = await v2One.json();
  const v2ListRes = await api.get('/api/v2/events?page=1&pageSize=5&search=', { headers: auth(admin.accessToken) });
  const v2List = await v2ListRes.json();
  evidence.contracts = {
    session: target.gameTitle + ' ' + target.startsAt.slice(0, 10),
    v1: { status: v1One.status(), keys: Object.keys(v1Json), body: v1Json },
    v2: { status: v2One.status(), keys: Object.keys(v2Json), body: v2Json },
    v2ListShape: { status: v2ListRes.status(), keys: Object.keys(v2List) },
  };
  fs.writeFileSync(path.join(OUT, 'api-v1-event.json'), JSON.stringify(v1Json, null, 2));
  fs.writeFileSync(path.join(OUT, 'api-v2-event.json'), JSON.stringify(v2Json, null, 2));
  {
    // The flat v1 body must be rejected by v2: location/seats are required there.
    const res = await api.post('/api/v2/events', { headers: auth(admin.accessToken), data: newSession });
    const body = await res.json();
    evidence.v2RejectsV1Body = { status: res.status(), errors: body.errors };
  }

  // --- 11. Swagger UI screenshots ---------------------------------------
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(BASE + '/swagger/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await shot(page, '10-swagger');

  const block = page.locator('.opblock').filter({ hasText: '/api/v1/events' }).first();
  await block.locator('.opblock-summary').click();
  await page.waitForTimeout(300);
  await block.locator('button.try-out__btn').click();
  await page.waitForTimeout(200);
  await block.locator('button.execute').click();
  await block.locator('.response-col_status', { hasText: '401' }).first().waitFor({ timeout: 10000 });
  await block.locator('.live-responses-table').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  // Only the server-response table: the generated curl line is not part of the evidence we need.
  const raw401 = block.locator('.live-responses-table').first();
  await raw401.screenshot({ path: path.join(__dirname, '..', 'screenshots', 'x-api-401-raw.png') });
  evidence.swagger401 = { statusShown: (await block.locator('.response-col_status').first().textContent()).trim() };

  // Authorize with the real token, then execute again -> 200.
  await page.locator('.auth-wrapper button.authorize').first().click();
  await page.waitForTimeout(300);
  await page.fill('#auth-bearer-value', admin.accessToken);
  await page.locator('.modal-ux button[aria-label="Apply credentials"]').click();
  await page.waitForTimeout(300);
  // Swagger UI keeps the dialog open after applying the credentials; close it before executing.
  await page.locator('.modal-ux button.btn-done').first().click();
  await page.waitForTimeout(400);
  await block.locator('button.execute').click();
  await block.locator('.response-col_status', { hasText: '200' }).first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  // Only the response area: the generated curl line would print the token.
  const raw200 = block.locator('.live-responses-table').first();
  await raw200.scrollIntoViewIfNeeded();
  await raw200.screenshot({ path: path.join(__dirname, '..', 'screenshots', 'x-api-200-raw.png') });
  evidence.swagger200 = { statusShown: (await block.locator('.response-col_status').first().textContent()).trim() };

  // Keep the token out of the materials: it only ever lived in this browser session.
  await browser.close();
  await api.dispose();

  saveJson('api-evidence.json', evidence);
  console.log(JSON.stringify({
    noToken: evidence.noToken.status,
    jwtLifetime: evidence.jwt.lifetimeSeconds,
    v1: evidence.v1List.status, managerScope: evidence.managerScope.managerCount,
    managerCreate: evidence.managerCreate.status, userList: evidence.userList.status,
    validation: evidence.validation.status, create: evidence.crud.create.status,
    location: evidence.crud.create.location, update: evidence.crud.update.status,
    delete: evidence.crud.delete.status, afterDelete: evidence.crud.readAfterDelete.status,
    capacityGuard: evidence.capacityGuard.status, v2RejectsV1: evidence.v2RejectsV1Body.status,
  }, null, 2));
})().catch(err => { console.error(err); process.exit(1); });
