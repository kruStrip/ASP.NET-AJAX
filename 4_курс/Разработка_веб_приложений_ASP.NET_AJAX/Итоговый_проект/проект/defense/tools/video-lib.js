'use strict';
// Shared helpers for recording the defence videos.
//
// Every clip is a real Playwright recording of the isolated demo instance (http://localhost:5080).
// Two things are drawn *inside* the page so they end up in the recording itself (the CSP forbids inline
// <style>/style="" markup, but CSSOM writes from JavaScript are allowed and are what we use here):
//   * a fake pointer, because Playwright's videos do not capture the OS cursor;
//   * a bottom caption band in the МузЛото palette, so the text stays in sync with the actions.
// The .webm files are re-encoded to 1920x1080 / 30 fps H.264 by build-videos.sh.

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { BASE, ROOT } = require('./lib');

const RAW = path.join(ROOT, 'tools', 'out', 'video-raw');
const W = 1920;
const H = 1080;

// Runs before every page script on every navigation: restores the pointer position and the caption.
function initScript() {
  const store = window.sessionStorage;
  const CURSOR_ID = '__demo-cursor';
  const CAP_ID = '__demo-caption';

  const place = (c, x, y) => {
    c.style.left = (x - 3) + 'px';
    c.style.top = (y - 3) + 'px';
  };

  const ripple = (x, y) => {
    const r = document.createElement('div');
    Object.assign(r.style, {
      position: 'fixed', left: (x - 26) + 'px', top: (y - 26) + 'px', width: '52px', height: '52px',
      borderRadius: '50%', border: '3px solid #e3d473', zIndex: '2147483646', pointerEvents: 'none',
      opacity: '.95', transform: 'scale(.35)', transition: 'transform .38s ease-out, opacity .38s ease-out',
    });
    document.body.appendChild(r);
    requestAnimationFrame(() => {
      r.style.transform = 'scale(1.35)';
      r.style.opacity = '0';
    });
    setTimeout(() => r.remove(), 420);
  };

  const renderCaption = (payload) => {
    let el = document.getElementById(CAP_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = CAP_ID;
      document.body.appendChild(el);
    }
    el.textContent = '';
    const title = document.createElement('div');
    title.textContent = payload.text || '';
    Object.assign(title.style, {
      font: '700 33px/1.22 Arial, Helvetica, sans-serif', color: '#fff', letterSpacing: '-.01em',
    });
    el.appendChild(title);
    if (payload.sub) {
      const sub = document.createElement('div');
      sub.textContent = payload.sub;
      Object.assign(sub.style, {
        font: '400 21px/1.35 Arial, Helvetica, sans-serif', color: '#f2d4d5', marginTop: '5px',
      });
      el.appendChild(sub);
    }
    Object.assign(el.style, {
      position: 'fixed', left: '0', right: '0', bottom: '0', zIndex: '2147483000',
      padding: '17px 60px 19px', margin: '0', boxSizing: 'border-box',
      background: 'linear-gradient(90deg, rgba(78,0,1,.97) 0%, rgba(124,1,3,.93) 62%, rgba(92,0,2,.95) 100%)',
      borderTop: '3px solid #e3d473', textAlign: 'left', pointerEvents: 'none',
      boxShadow: '0 -10px 28px rgba(0,0,0,.38)',
    });
  };

  window.__demoCaption = (text, sub) => {
    const payload = { text: text || '', sub: sub || '' };
    store.setItem('__demo_caption', JSON.stringify(payload));
    if (document.body) renderCaption(payload);
  };

  const install = () => {
    if (!document.body) return;
    if (!document.getElementById(CURSOR_ID)) {
      const c = document.createElement('div');
      c.id = CURSOR_ID;
      Object.assign(c.style, {
        position: 'fixed', left: '-60px', top: '-60px', width: '30px', height: '40px',
        zIndex: '2147483647', pointerEvents: 'none',
        background: '#e3d473',
        clipPath: 'polygon(0 0, 0 82%, 21% 63%, 34% 100%, 52% 92%, 39% 56%, 64% 54%)',
        filter: 'drop-shadow(0 3px 5px rgba(0,0,0,.55))',
      });
      document.body.appendChild(c);
      try {
        const pos = JSON.parse(store.getItem('__demo_cursor') || 'null');
        if (pos) place(c, pos.x, pos.y);
      } catch { /* ignore */ }
      window.addEventListener('mousemove', (e) => {
        place(c, e.clientX, e.clientY);
        try { store.setItem('__demo_cursor', JSON.stringify({ x: e.clientX, y: e.clientY })); } catch { /* ignore */ }
      }, { passive: true });
      window.addEventListener('mousedown', (e) => ripple(e.clientX, e.clientY));
    }
    try {
      const cap = JSON.parse(store.getItem('__demo_caption') || 'null');
      if (cap && cap.text) renderCaption(cap);
    } catch { /* ignore */ }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
}

function ensureRaw() {
  fs.mkdirSync(RAW, { recursive: true });
}

/**
 * One recording context: video on, pointer + caption overlay injected.
 * opts: {width, height, storageState, initScripts[]} — extra init scripts run before the page's own scripts.
 */
async function openStage(browser, name, opts = {}) {
  const width = opts.width || W;
  const height = opts.height || H;
  const dir = path.join(RAW, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    recordVideo: { dir, size: { width, height } },
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    ...(opts.storageState ? { storageState: opts.storageState } : {}),
  });
  await ctx.addInitScript(initScript);
  for (const script of opts.initScripts || []) await ctx.addInitScript(script);
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept().catch(() => {}));
  return { ctx, page, dir };
}

/** Sign in once and reuse the cookie, so a clip can start straight on a signed-in page. */
async function storageFor(browser, who) {
  const { chromium: _c } = require('playwright');
  const { login } = require('./lib');
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'ru-RU' });
  const page = await ctx.newPage();
  await login(page, who);
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}

async function openStageSignedIn(browser, name, who, url) {
  const state = await storageFor(browser, who);
  const dir = path.join(RAW, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: 1,
    recordVideo: { dir, size: { width: W, height: H } },
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    storageState: state,
  });
  await ctx.addInitScript(initScript);
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept().catch(() => {}));
  if (url) await page.goto(BASE + url, { waitUntil: 'domcontentloaded' });
  return { ctx, page, dir };
}

async function caption(page, text, sub) {
  await page.evaluate(([t, s]) => window.__demoCaption(t, s), [text || '', sub || '']);
}

async function beat(page, ms) {
  await page.waitForTimeout(ms);
}

/** Smooth pointer travel to the centre of an element (with an optional offset in px). */
async function aim(page, selector, opts = {}) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error('aim: no box for ' + selector);
  const x = box.x + box.width / 2 + (opts.dx || 0);
  const y = box.y + box.height / 2 + (opts.dy || 0);
  await page.mouse.move(x, y, { steps: opts.steps || 26 });
  await page.waitForTimeout(opts.settle ?? 220);
  return { x, y };
}

async function clickAt(page, selector, opts = {}) {
  await aim(page, selector, opts);
  await page.mouse.down();
  await page.waitForTimeout(110);
  await page.mouse.up();
  await page.waitForTimeout(opts.pause ?? 450);
}

async function scrollTo(page, y, ms = 550) {
  await page.evaluate(([top, dur]) => new Promise((resolve) => {
    const start = window.scrollY;
    const delta = top - start;
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      window.scrollTo(0, start + delta * (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2));
      if (k < 1) requestAnimationFrame(step); else resolve();
    };
    requestAnimationFrame(step);
  }), [y, ms]);
}

/** Scroll so that the element sits in the middle of the viewport, smoothly. */
async function scrollToElement(page, selector, ms = 600) {
  const y = await page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return Math.max(0, window.scrollY + r.top - (window.innerHeight - r.height) / 2);
  });
  await scrollTo(page, y, ms);
}

/** Type into a field like a person would. */
async function typeInto(page, selector, text, opts = {}) {
  await clickAt(page, selector, { pause: 180 });
  if (opts.clear !== false) await page.keyboard.press('Control+A');
  await page.keyboard.type(text, { delay: opts.delay ?? 70 });
  await page.waitForTimeout(opts.pause ?? 250);
}

/** Temporarily outline an element so the viewer's eye goes there (Playwright selectors are allowed). */
async function highlight(page, selector, color = '#e3d473', ms = 2500) {
  await page.locator(selector).first().evaluate((el, [col, hold]) => {
    const prev = el.style.boxShadow;
    el.style.boxShadow = `0 0 0 4px ${col}, 0 0 26px 6px rgba(227,212,115,.45)`;
    el.style.transition = 'box-shadow .25s ease';
    setTimeout(() => { el.style.boxShadow = prev; }, hold);
  }, [color, ms]);
}

/**
 * Show the request URL in a small pill in the page's top-right corner — the recordings have no
 * browser chrome, so this is how a clip proves *which* address it opened (access-rights video).
 * Draw it after page.goto(): a navigation wipes the injected element.
 */
async function urlChip(page, label) {
  await page.evaluate((text) => {
    const id = '__demo-url';
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      document.body.appendChild(el);
    }
    el.textContent = text;
    Object.assign(el.style, {
      position: 'fixed', right: '34px', top: '20px', zIndex: '2147483200',
      font: '400 19px/1 ui-monospace, SFMono-Regular, Menlo, monospace',
      color: '#f0dfa8', background: 'rgba(24,0,1,.6)',
      border: '1px solid rgba(227,212,115,.55)', borderRadius: '999px',
      padding: '9px 16px', pointerEvents: 'none', letterSpacing: '.01em',
      maxWidth: '72vw', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
    });
  }, label);
}

/** Move the finished .webm of an already closed stage to video-raw/<name>.webm. */
function collectStage(stage) {
  const files = fs.readdirSync(stage.dir).filter((f) => f.endsWith('.webm'));
  if (!files.length) throw new Error('no recording in ' + stage.dir);
  const target = path.join(RAW, path.basename(stage.dir) + '.webm');
  fs.renameSync(path.join(stage.dir, files[0]), target);
  console.log('  video ->', path.relative(ROOT, target));
  return target;
}

/** Close a stage and hand back the recorded .webm path. */
async function finishStage(stage) {
  await stage.ctx.close();
  return collectStage(stage);
}

/**
 * Same as finishStage, but also reports how many seconds of the recording are real content:
 * the .webm starts when the context is created, so the part before `t0` (setup, navigation,
 * sign-in) is a lead-in that build-videos.sh cuts away.
 */
async function finishStageMarks(stage, t0) {
  const closeAt = Date.now();
  await stage.ctx.close();
  const file = collectStage(stage);
  return { file, contentSeconds: Number(((closeAt - t0) / 1000).toFixed(2)) };
}

module.exports = {
  W, H, RAW, ensureRaw, openStage, openStageSignedIn, storageFor,
  caption, beat, aim, clickAt, scrollTo, scrollToElement, typeInto, highlight, urlChip,
  collectStage, finishStage, finishStageMarks,
};
