'use strict';
// Shared helpers for the MuzLoto defence capture scripts.
// Everything here talks to the isolated demo instance only (http://localhost:5080).

const path = require('path');
const fs = require('fs');

const BASE = process.env.MUZLOTO_BASE || 'http://localhost:5080';
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'screenshots');
const ASSETS = path.join(ROOT, 'assets');
const OUT = path.join(ROOT, 'tools', 'out');

const ACCOUNTS = {
  admin: { login: 'admin@muzloto.local', password: 'Admin2026!' },
  manager: { login: 'manager1@muzloto.local', password: 'Manager2026!' },
  manager2: { login: 'manager2@muzloto.local', password: 'Manager2026!' },
  user: { login: 'user@muzloto.local', password: 'User2026!' },
};

function ensureDirs() {
  for (const d of [SHOTS, ASSETS, OUT]) fs.mkdirSync(d, { recursive: true });
}

async function login(page, who) {
  const acc = typeof who === 'string' ? ACCOUNTS[who] : who;
  await page.goto(BASE + '/account/login', { waitUntil: 'domcontentloaded' });
  await page.fill('input[name="Input.Login"]', acc.login);
  await page.fill('input[name="Input.Password"]', acc.password);
  await Promise.all([
    page.waitForLoadState('domcontentloaded'),
    page.click('form button[type="submit"]'),
  ]);
  const body = await page.textContent('body');
  if (/Неверный|неверн/i.test(body) && page.url().includes('/account/login')) {
    throw new Error('Login failed for ' + acc.login);
  }
}

async function logout(page) {
  await page.goto(BASE + '/account/logout', { waitUntil: 'domcontentloaded' });
}

/** Screenshot at a fixed 1440x900 viewport (16:10 desktop), full page optional. */
async function shot(page, name, opts = {}) {
  const file = path.join(SHOTS, name.endsWith('.png') ? name : name + '.png');
  await page.waitForTimeout(opts.settle ?? 250);
  await page.screenshot({ path: file, fullPage: opts.fullPage ?? false });
  console.log('  shot ->', path.relative(ROOT, file));
  return file;
}

/** Full-page shot without the sticky sidebar artifact: grow the viewport to the content height. */
async function shotFull(page, name) {
  const height = await page.evaluate(() =>
    Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
  const prev = page.viewportSize() || { width: 1440, height: 900 };
  await page.setViewportSize({ width: prev.width, height: Math.min(Math.max(height, prev.height), 4000) });
  await page.waitForTimeout(250);
  const file = await shot(page, name);
  await page.setViewportSize(prev);
  return file;
}

/** Record every request/response pair so the report can quote real evidence. */
function watchNetwork(page, sink) {
  page.on('response', async (res) => {
    try {
      const req = res.request();
      if (!req.url().startsWith(BASE)) return;
      const entry = {
        method: req.method(),
        url: req.url().replace(BASE, ''),
        status: res.status(),
        at: new Date().toISOString(),
      };
      const ct = res.headers()['content-type'] || '';
      if (ct.includes('application/json') || ct.includes('problem')) {
        entry.body = (await res.text()).slice(0, 800);
      }
      const loc = res.headers()['location'];
      if (loc) entry.location = loc.replace(BASE, '');
      sink.push(entry);
    } catch { /* response body already gone */ }
  });
}

function saveJson(name, data) {
  const file = path.join(OUT, name);
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  console.log('  json ->', path.relative(ROOT, file));
  return file;
}

module.exports = { BASE, ROOT, SHOTS, ASSETS, OUT, ACCOUNTS, ensureDirs, login, logout, shot, shotFull, watchNetwork, saveJson };
