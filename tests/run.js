/* Bubble Cursor browser tests: Chromium only, via Playwright for Node.
 * Run with ./run.sh (or `node tests/run.js` if `playwright` already resolves).
 * Serves the real plugin css/js unmodified from ../bubble-cursor/assets and
 * builds fixture pages on the fly. Not a real WordPress render. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const PORT = Number(process.env.BC_TEST_PORT || 9190);
const ASSETS = path.resolve(__dirname, '../bubble-cursor/assets');
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };

/* ---------------- fixture page ---------------- */
const DEFAULT_SETTINGS = {
  enableFluid: true, enableRing: true, enableDot: true, hideNativeCursor: false,
  hideOnTouch: true, dotColor: '#ffffff', ringColor: '#ffffff', hoverText: true, hoverLabel: '',
  hoverSelector: 'a[href], button:not(:disabled), input[type="submit"], input[type="button"], .elementor-button, [data-bubble-cursor-hover]',
  dotSize: 8, ringSize: 40, ringBorder: 1.5, cursorOpacity: 1, smokeOpacity: 1, smokeBlend: '',
  fluid: { DENSITY_DISSIPATION: 0.98, VELOCITY_DISSIPATION: 0.98 }
};

const HOSTILE_CSS = `
  *,*::before,*::after{box-sizing:border-box}
  button{all:unset} body[data-form-style] button{all:unset;display:inline-block;padding:10px}
  img,canvas,video{max-width:100%;height:auto}
  body div{position:relative}
  #header-outer{position:fixed;top:0;left:0;right:0;height:60px;z-index:9998;background:#222}
  a:hover{opacity:.7} html{scroll-behavior:smooth}`;

function page(o) {
  const settings = Object.assign({}, DEFAULT_SETTINGS, o.settings || {});
  Object.keys(settings).forEach((k) => { if (settings[k] === null) delete settings[k]; }); // null = key absent
  const json = JSON.stringify(settings);
  const attr = json.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const fluid = '<script src="/js/fluid-cursor.js"></script>';
  const main = '<script id="bubble-cursor-js" ' + (o.noAttr ? '' : 'data-bc-settings="' + attr + '" ') + 'src="/js/bubble-cursor.js"></script>';
  return `<!doctype html><html${o.rtl ? ' dir="rtl"' : ''} class="no-js"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#0b0b10;color:#ddd;font:16px sans-serif}${o.hostile === false ? '' : HOSTILE_CSS}
.tall{height:3000px}.hero{height:700px}a.lnk,button.btn{position:absolute;left:300px;top:200px;width:160px;height:50px;display:block}
.card{position:absolute;left:600px;top:200px;width:200px;height:120px;background:#333}</style>
<link rel="stylesheet" href="/css/bubble-cursor.css"></head>
<body${o.bodyClass ? ' class="' + o.bodyClass + '"' : ''} data-form-style="default">
<div id="header-outer"></div>
<div class="hero"><a class="lnk" href="#x" style="background:#444">Link</a>
<button class="btn" style="background:#444">Button</button>
<div class="card" data-bubble-cursor-text="Open">Card</div>
<a id="nolabel" href="#n" data-bubble-cursor-no-text style="position:absolute;left:1000px;top:200px;width:160px;height:50px;background:#444;display:block">No label</a>
<a id="emptytxt" href="#e" data-bubble-cursor-text="" style="position:absolute;left:1000px;top:300px;width:160px;height:50px;background:#444;display:block">Empty text</a></div><div class="tall"></div>
<a id="far" href="#y" style="position:absolute;left:300px;top:1800px;width:160px;height:50px;background:#444;display:block">Far link</a>
${o.rewrite === 'load' ? '<script>window.addEventListener("load",function(){setTimeout(function(){document.documentElement.className="theme-js loaded"},50)})</script>' : ''}
${o.rewrite === 'dcl' ? '<script>document.addEventListener("DOMContentLoaded",function(){document.documentElement.className="theme-js"})</script>' : ''}
${o.pre ? '<script>' + o.pre + '</script>' : ''}
${o.noGlobal ? '' : '<script>window.BubbleCursorSettings=' + json + ';</script>'}
${fluid}${main}${o.double ? fluid + main : ''}
</body></html>`;
}

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/page') {
        const o = JSON.parse(u.searchParams.get('o') || '{}');
        res.writeHead(200, { 'content-type': 'text/html' });
        return res.end(page(o));
      }
      const m = u.pathname.match(/^\/(js|css)\/([\w.-]+)$/);
      if (m) {
        const f = path.join(ASSETS, m[1], m[2]);
        if (fs.existsSync(f)) { res.writeHead(200, { 'content-type': MIME[path.extname(f)] }); return res.end(fs.readFileSync(f)); }
      }
      res.writeHead(404); res.end('nf');
    });
    srv.listen(PORT, '127.0.0.1', () => resolve(srv));
  });
}

/* ---------------- harness ---------------- */
let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else { failed++; failures.push(name); console.log('  FAIL ' + name + (detail !== undefined ? '  -> ' + JSON.stringify(detail) : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const approx = (a, b, t) => Math.abs(a - b) <= (t === undefined ? 2 : t);

async function open(browser, o, ctxOpts) {
  const ctx = await browser.newContext(ctxOpts || { viewport: { width: 1440, height: 800 } });
  const p = await ctx.newPage();
  p.errs = [];
  p.warns = [];
  p.on('pageerror', (e) => p.errs.push('pageerror: ' + e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') p.errs.push('console.error: ' + m.text());
    if (m.type() === 'warning' && /\[BubbleCursor\]/.test(m.text())) p.warns.push(m.text());
  });
  // o.holdMoves: headless Chromium sometimes sends a mousemove of its own right after load, which (correctly) shows the
  // cursor and makes a "nothing before the first move" check depend on timing. A capture listener registered before the
  // plugin swallows mousemoves until the test lets them through (window.__holdMoves = false).
  await p.addInitScript((hold) => {
    window.__holdMoves = !!hold;
    window.__heldMoves = 0;
    window.addEventListener('mousemove', (e) => { if (window.__holdMoves) { window.__heldMoves++; e.stopImmediatePropagation(); } }, true);
  }, !!(o && o.holdMoves));
  await p.addInitScript(() => {
    window.__draws = 0;
    window.__raf = 0;
    (function () { const r = window.requestAnimationFrame; window.requestAnimationFrame = function (cb) { window.__raf++; return r.call(window, cb); }; })();
    ['WebGLRenderingContext', 'WebGL2RenderingContext'].forEach((n) => {
      const C = window[n];
      if (!C) return;
      const orig = C.prototype.drawElements;
      C.prototype.drawElements = function () { window.__draws++; return orig.apply(this, arguments); };
    });
  });
  await p.goto('http://127.0.0.1:' + PORT + '/page?o=' + encodeURIComponent(JSON.stringify(o || {})));
  await p.waitForLoadState('load');
  await sleep(150);
  p.__ctx = ctx;
  return p;
}
const counts = (p) => p.evaluate(() => ({
  dot: document.querySelectorAll('.bc-dot').length,
  ring: document.querySelectorAll('.bc-ring').length,
  canvas: document.querySelectorAll('.bc-fluid-canvas').length
}));
const op = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return e ? parseFloat(getComputedStyle(e).opacity) : null; }, sel);
const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }, sel);
async function moveAround(p, x, y) {
  for (let i = 0; i < 6; i++) { await p.mouse.move(x + i * 3, y + i * 2); await sleep(20); }
}
/* wait until the ring centre is within 1px of (x,y); software GL makes rAF slow */
async function ringAt(p, x, y, ms) {
  const end = Date.now() + (ms || 6000);
  let r;
  while (Date.now() < end) { r = await box(p, '.bc-ring'); if (r && approx(r.cx, x, 1) && approx(r.cy, y, 1)) return r; await sleep(100); }
  return r;
}
const info = (p) => p.evaluate(() => ({ run: window.BubbleCursorFluid.isRunning(), sleep: window.BubbleCursorFluid.isSleeping() }));

/* pixel diff between two PNG buffers using a canvas in a scratch page */
async function diffPixels(browser, a, b, skip) {
  const p = await browser.newPage();
  const r = await p.evaluate(async ([a64, b64, skip]) => {
    const load = (s) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = 'data:image/png;base64,' + s; });
    const [ia, ib] = await Promise.all([load(a64), load(b64)]);
    const w = ia.width, h = ia.height;
    const get = (im) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, w, h).data; };
    const da = get(ia), db = get(ib);
    let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (skip && x > skip.x - 120 && x < skip.x + 120 && y > skip.y - 120 && y < skip.y + 120) continue;
      const k = (y * w + x) * 4;
      if (Math.abs(da[k] - db[k]) + Math.abs(da[k + 1] - db[k + 1]) + Math.abs(da[k + 2] - db[k + 2]) > 24) n++;
    }
    return n;
  }, [a.toString('base64'), b.toString('base64'), skip]);
  await p.close();
  return r;
}

/* ---------------- tests ---------------- */
async function main() {
  const srv = await startServer();
  const browser = await chromium.launch();
  const desktop = { viewport: { width: 1440, height: 800 } };

  console.log('\n[1] baseline, visibility, hover and text states (desktop 1440x800, hostile host CSS)');
  {
    const p = await open(browser, { holdMoves: true });
    check('dot/ring/canvas created once', JSON.stringify(await counts(p)) === '{"dot":1,"ring":1,"canvas":1}', await counts(p));
    check('hidden before first move', (await op(p, '.bc-dot')) === 0 && (await op(p, '.bc-ring')) === 0);
    await p.evaluate(() => { window.__holdMoves = false; });
    await moveAround(p, 300, 300); await sleep(500);
    check('dot visible after mouse move', (await op(p, '.bc-dot')) === 1, await op(p, '.bc-dot'));
    check('ring visible after mouse move', (await op(p, '.bc-ring')) === 1);
    const d = await box(p, '.bc-dot'), r = await ringAt(p, 315, 310);
    check('dot tracks pointer', approx(d.cx, 315, 3) && approx(d.cy, 310, 3), d);
    check('ring eases onto pointer', approx(r.cx, 315, 1) && approx(r.cy, 310, 1), r);
    check('ring is 40px even with host * {box-sizing:border-box}', approx(r.w, 40, 0.5) && approx(r.h, 40, 0.5), r);
    await moveAround(p, 340, 220); await sleep(500);
    const rh = await box(p, '.bc-ring');
    check('hover over link: ring grows to 1.6x (64px)', approx(rh.w, 64, 1), rh);
    check('hover over link: dot hidden', (await op(p, '.bc-dot')) === 0);
    check('hover state is on the ring element', (await p.getAttribute('.bc-ring', 'data-bc-state')) === 'hover');
    await moveAround(p, 650, 250); await sleep(500);
    const rt = await box(p, '.bc-ring');
    check('text hover: "Open" label in ring', (await p.textContent('.bc-ring__label')) === 'Open');
    check('text hover: ring 2.25x (90px)', approx(rt.w, 90, 1), rt);
    check('text hover: label visible', (await op(p, '.bc-ring__label')) === 1);
    await moveAround(p, 1000, 500); await sleep(500);
    check('leaving element clears hover', (await box(p, '.bc-ring')).w < 41 && !(await p.getAttribute('.bc-ring', 'data-bc-state')));
    check('cursor sits above host #header-outer (z-index)', await p.evaluate(() => parseInt(getComputedStyle(document.querySelector('.bc-ring')).zIndex, 10) > 9998));
    const cv = await p.evaluate(() => { const c = document.querySelector('.bc-fluid-canvas'); const r = c.getBoundingClientRect(); return { w: r.width, h: r.height, iw: innerWidth, ih: innerHeight }; });
    check('canvas covers viewport (width/height 100%, not 100vw)', cv.w === cv.iw && cv.h === cv.ih, cv);
    check('no console errors / pageerrors', p.errs.length === 0, p.errs);
    check('no fallback warning when settings present', p.warns.length === 0, p.warns);
    await p.__ctx.close();
  }

  console.log('\n[2] finding 1: html className rewrite must not hide the cursor');
  for (const mode of ['load', 'dcl']) {
    const p = await open(browser, { rewrite: mode });
    await sleep(200);
    await moveAround(p, 300, 300); await sleep(400);
    check('rewrite@' + mode + ': dot visible', (await op(p, '.bc-dot')) === 1);
    check('rewrite@' + mode + ': ring visible', (await op(p, '.bc-ring')) === 1);
    await moveAround(p, 340, 220); await sleep(500);
    check('rewrite@' + mode + ': hover still works', (await box(p, '.bc-ring')).w > 60);
    check('rewrite@' + mode + ': no errors', p.errs.length === 0, p.errs);
    await p.__ctx.close();
  }
  {
    const p = await open(browser, { settings: { hideNativeCursor: true } });
    await moveAround(p, 300, 300); await sleep(300);
    await p.evaluate(() => { document.documentElement.className = ''; });
    await sleep(100);
    check('mid-session wipe: dot still visible', (await op(p, '.bc-dot')) === 1);
    check('mid-session wipe: markers re-asserted by MutationObserver', await p.evaluate(() => ['bc-active', 'bc-visible', 'bc-hide-native'].every((c) => document.documentElement.classList.contains(c))));
    await moveAround(p, 340, 220); await sleep(300);
    await p.evaluate(() => { document.documentElement.className = 'x'; });
    await sleep(100);
    check('mid-session wipe while hovering: hover state kept', (await p.getAttribute('.bc-ring', 'data-bc-state')) === 'hover' && await p.evaluate(() => document.documentElement.classList.contains('bc-hover')));
    await p.__ctx.close();
  }

  console.log('\n[3] finding 2: settings channel');
  {
    const p = await open(browser, { noGlobal: true, settings: { dotSize: 20, ringColor: '#ff0000' } });
    await moveAround(p, 300, 300); await sleep(300);
    const dw = (await box(p, '.bc-dot')).w;
    check('inline settings stripped: data-bc-settings still applies (dot 20px)', approx(dw, 20, 0.5), dw);
    check('ring colour from data attribute', await p.evaluate(() => getComputedStyle(document.querySelector('.bc-ring')).borderTopColor) === 'rgb(255, 0, 0)');
    check('no fallback warning', p.warns.length === 0, p.warns);
    await p.__ctx.close();
    const q = await open(browser, { noGlobal: true, noAttr: true });
    await moveAround(q, 300, 300); await sleep(300);
    check('neither channel: still renders with defaults', (await op(q, '.bc-dot')) === 1 && approx((await box(q, '.bc-dot')).w, 8, 0.5));
    check('neither channel: exactly one console.warn', q.warns.length === 1, q.warns);
    check('neither channel: no errors', q.errs.length === 0, q.errs);
    await q.__ctx.close();
  }

  console.log('\n[4] finding 3: hide_native');
  {
    const p = await open(browser, { settings: { hideNativeCursor: true } });
    await moveAround(p, 300, 300); await sleep(300);
    const after = await p.evaluate(() => getComputedStyle(document.body).cursor);
    check('native cursor hidden once dot/ring visible', after === 'none', after);
    // (Chromium may synthesise a mouse move at load, so "before first move" is
    // tested by the equivalent state: pointer leaves the window, dot/ring hide.)
    await p.evaluate(() => window.dispatchEvent(new MouseEvent('mouseout', { relatedTarget: null })));
    await sleep(100);
    const gone = await p.evaluate(() => ({ c: getComputedStyle(document.body).cursor, op: getComputedStyle(document.querySelector('.bc-dot')).opacity, cls: document.documentElement.classList.contains('bc-hide-native') }));
    check('native cursor returns whenever the custom one is not shown', gone.c !== 'none' && !gone.cls, gone);
    await p.__ctx.close();
    const r = await open(browser, { settings: { hideNativeCursor: true } }, { viewport: { width: 1440, height: 800 }, reducedMotion: 'reduce' });
    await moveAround(r, 300, 300); await sleep(300);
    check('reduced motion + hide_native: native cursor stays visible', (await r.evaluate(() => getComputedStyle(document.body).cursor)) !== 'none');
    check('reduced motion: nothing drawn', JSON.stringify(await counts(r)) === '{"dot":0,"ring":0,"canvas":0}');
    check('reduced motion: no bc-hide-native marker', !(await r.evaluate(() => document.documentElement.classList.contains('bc-hide-native'))));
    await r.__ctx.close();
    const f = await open(browser, { settings: { hideNativeCursor: true, enableDot: false, enableRing: false } });
    await moveAround(f, 300, 300); await sleep(300);
    check('followers disabled + hide_native: native cursor stays visible', (await f.evaluate(() => getComputedStyle(document.body).cursor)) !== 'none');
    await f.__ctx.close();
  }

  console.log('\n[5] finding 4: bfcache pagehide/pageshow (synthetic events, persisted:true)');
  {
    const p = await open(browser, {});
    await moveAround(p, 300, 300); await sleep(300);
    check('running before pagehide', (await info(p)).run);
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    await sleep(100);
    check('pagehide stops the engine and removes the canvas', !(await info(p)).run && (await counts(p)).canvas === 0);
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await sleep(300);
    check('persisted pageshow restarts the fluid sim on a fresh canvas', (await info(p)).run && (await counts(p)).canvas === 1, await counts(p));
    const d0 = await p.evaluate(() => window.__draws);
    await moveAround(p, 800, 400); await sleep(600);
    const r = await ringAt(p, 815, 410), d = await box(p, '.bc-dot');
    check('ring follows again after restore', approx(r.cx, 815, 1) && approx(r.cy, 410, 1), r);
    check('dot follows after restore', approx(d.cx, 815, 3), d);
    check('smoke draws again after restore', (await p.evaluate(() => window.__draws)) > d0);
    check('still exactly one of each', JSON.stringify(await counts(p)) === '{"dot":1,"ring":1,"canvas":1}');
    await p.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
    await sleep(100);
    check('extra pageshow while running does not duplicate', (await counts(p)).canvas === 1);
    check('no errors', p.errs.length === 0, p.errs);
    await p.__ctx.close();
  }

  console.log('\n[6] finding 6: once-only guard');
  {
    const p = await open(browser, { double: true });
    check('scripts included twice: one canvas/dot/ring', JSON.stringify(await counts(p)) === '{"dot":1,"ring":1,"canvas":1}', await counts(p));
    await p.evaluate(() => new Promise((res) => {
      let n = 0;
      ['/js/fluid-cursor.js', '/js/bubble-cursor.js'].forEach((s) => { const e = document.createElement('script'); e.src = s; e.onload = () => { if (++n === 2) res(); }; document.body.appendChild(e); });
    }));
    await sleep(200);
    check('scripts injected again after load: still one of each', JSON.stringify(await counts(p)) === '{"dot":1,"ring":1,"canvas":1}', await counts(p));
    check('no errors', p.errs.length === 0, p.errs);
    await p.__ctx.close();
  }

  console.log('\n[7] finding 7: touch devices vs touch-screen laptops');
  {
    const p = await open(browser, {}, { viewport: { width: 1440, height: 800 }, hasTouch: true });
    const mm = await p.evaluate(() => ({ anyHover: matchMedia('(any-hover: hover)').matches, anyFine: matchMedia('(any-pointer: fine)').matches }));
    console.log('       (Chromium hasTouch emulation reports ' + JSON.stringify(mm) + ' so the media-query gate alone says "touch-only"; the dormant mouse-wake path must cover it)');
    check('desktop + hasTouch: dormant (nothing drawn) until a mouse is used', JSON.stringify(await counts(p)) === '{"dot":0,"ring":0,"canvas":0}');
    await moveAround(p, 300, 300); await sleep(500);
    check('desktop + hasTouch: cursor created after first mouse move', JSON.stringify(await counts(p)) === '{"dot":1,"ring":1,"canvas":1}', await counts(p));
    check('desktop + hasTouch: dot visible after mouse move', (await op(p, '.bc-dot')) === 1);
    check('desktop + hasTouch: no errors', p.errs.length === 0, p.errs);
    await p.__ctx.close();
    for (const name of ['iPhone 13', 'Pixel 7', 'iPad (gen 7)', 'iPad Pro 11']) {
      const dev = Object.assign({}, devices[name]);
      delete dev.deviceScaleFactor; // keep software GL cheap
      const q = await open(browser, {}, dev);
      check(name + ': no cursor elements', JSON.stringify(await counts(q)) === '{"dot":0,"ring":0,"canvas":0}', await counts(q));
      await q.touchscreen.tap(120, 160); await sleep(150); await q.touchscreen.tap(200, 300); await sleep(300);
      check(name + ': still none after taps (taps are not a mouse)', JSON.stringify(await counts(q)) === '{"dot":0,"ring":0,"canvas":0}', await counts(q));
      check(name + ': no errors', q.errs.length === 0, q.errs);
      await q.__ctx.close();
    }
    const dev = Object.assign({}, devices['iPhone 13']); delete dev.deviceScaleFactor;
    const t = await open(browser, { settings: { hideOnTouch: false } }, dev);
    check('hideOnTouch=false forces the cursor on touch devices', (await counts(t)).dot === 1);
    await t.__ctx.close();
  }

  console.log('\n[8] finding 8: idle loop');
  {
    const p = await open(browser, { settings: { fluid: { DENSITY_DISSIPATION: 4, VELOCITY_DISSIPATION: 4 } } });
    const base = await p.screenshot();
    for (let i = 0; i < 40; i++) { await p.mouse.move(500 + Math.cos(i / 4) * 220, 450 + Math.sin(i / 4) * 150); await sleep(16); }
    const pos = { x: 500 + Math.cos(39 / 4) * 220, y: 450 + Math.sin(39 / 4) * 150 };
    await sleep(100);
    const live = await p.screenshot();
    const moving = await diffPixels(browser, base, live, pos);
    check('smoke is rendered while moving (pixels differ from baseline)', moving > 500, moving);
    check('loop awake while moving', !(await info(p)).sleep);
    await sleep(5000);
    check('loop sleeps after pointer idle + decay', (await info(p)).sleep && (await info(p)).run, await info(p));
    const d0 = await p.evaluate(() => window.__draws);
    await sleep(1500);
    const d1 = await p.evaluate(() => window.__draws);
    check('idle: zero draw calls in 1.5 s', d1 === d0, d1 - d0);
    const idle = await p.screenshot();
    check('idle: smoke layer cleared (back to baseline away from pointer)', (await diffPixels(browser, base, idle, pos)) < 200);
    const writes = await p.evaluate(() => new Promise((res) => {
      const ring = document.querySelector('.bc-ring'); let n = 0;
      new MutationObserver(() => n++).observe(ring, { attributes: true, attributeFilter: ['style'] });
      setTimeout(() => res(n), 1000);
    }));
    check('idle: ring transform not rewritten (converged)', writes === 0, writes);
    await moveAround(p, 200, 200); await sleep(300);
    check('mouse move wakes the loop', !(await info(p)).sleep);
    const d2 = await p.evaluate(() => window.__draws); await sleep(300);
    check('draws resume after wake', (await p.evaluate(() => window.__draws)) > d2);
    check('no errors', p.errs.length === 0, p.errs);
    await p.__ctx.close();
  }

  console.log('\n[9] finding 9: invalid hover selector');
  {
    const p = await open(browser, { settings: { hoverSelector: 'a[href, .x' } });
    await moveAround(p, 300, 300); await moveAround(p, 340, 220); await sleep(500);
    check('no pageerror from mouseover/mouseout', p.errs.length === 0, p.errs);
    check('one console.warn about the selector', p.warns.length === 1 && /invalid hover selector/.test(p.warns[0]), p.warns);
    check('falls back to default selector: link still triggers hover', (await p.getAttribute('.bc-ring', 'data-bc-state')) === 'hover');
    await p.__ctx.close();
  }

  console.log('\n[10] finding 10: CSS');
  {
    const p = await open(browser, { hostile: false });
    await moveAround(p, 300, 300); await sleep(400);
    const r = await box(p, '.bc-ring');
    check('ring is 40px without host box-sizing rule (same as hostile)', approx(r.w, 40, 0.5), r);
    await p.__ctx.close();
    const q = await open(browser, { settings: { ringSize: 100, ringColor: '#ff0000' } });
    await moveAround(q, 300, 300); await sleep(400);
    check('ringSize=100 renders 100px', approx((await box(q, '.bc-ring')).w, 100, 0.5));
    await moveAround(q, 340, 220); await sleep(500);
    check('hover size follows ring size (160px)', approx((await box(q, '.bc-ring')).w, 160, 1), await box(q, '.bc-ring'));
    check('hover fill derived from ring colour', await q.evaluate(() => getComputedStyle(document.querySelector('.bc-ring')).backgroundColor) === 'rgba(255, 0, 0, 0.12)', await q.evaluate(() => getComputedStyle(document.querySelector('.bc-ring')).backgroundColor));
    await moveAround(q, 650, 250); await sleep(500);
    check('text hover size follows ring size (225px)', approx((await box(q, '.bc-ring')).w, 225, 1));
    check('text hover fill = ring colour, label contrasts', await q.evaluate(() => { const r = document.querySelector('.bc-ring'); return getComputedStyle(r).backgroundColor === 'rgb(255, 0, 0)' && getComputedStyle(r.firstChild).color === 'rgb(255, 255, 255)'; }));
    check('no errors', q.errs.length === 0, q.errs);
    await q.__ctx.close();
  }

  console.log('\n[11] finding 11: WebGL context restore and filtering path');
  {
    const p = await open(browser, {});
    await moveAround(p, 300, 300); await sleep(300);
    const i0 = await p.evaluate(() => window.BubbleCursorFluid.info());
    check('WebGL2 path uses linear filtering without OES_texture_float_linear', i0 && i0.webgl2 && i0.linear && i0.bloom, i0);
    const ok = await p.evaluate(() => { const gl = document.querySelector('.bc-fluid-canvas').getContext('webgl2'); const e = gl && gl.getExtension('WEBGL_lose_context'); if (!e) return false; window.__lose = e; e.loseContext(); return true; });
    check('context lost (test hook available)', ok);
    await sleep(200);
    check('engine stops cleanly on loss', !(await info(p)).run);
    await p.evaluate(() => window.__lose.restoreContext());
    await sleep(500);
    check('webglcontextrestored rebuilds the sim', (await info(p)).run, await info(p));
    const d0 = await p.evaluate(() => window.__draws);
    await moveAround(p, 600, 400); await sleep(400);
    check('smoke draws after restore', (await p.evaluate(() => window.__draws)) > d0);
    check('no errors across loss/restore', p.errs.length === 0, p.errs);
    await p.__ctx.close();
  }

  console.log('\n[12] finding 5 (JS side): builder editors');
  {
    for (const [label, o] of [['body.elementor-editor-active', { bodyClass: 'elementor-editor-active' }]]) {
      const p = await open(browser, o);
      check(label + ': nothing created', JSON.stringify(await counts(p)) === '{"dot":0,"ring":0,"canvas":0}', await counts(p));
      await p.__ctx.close();
    }
    for (const q of ['vc_editable=true', 'elementor-preview=1', 'et_fb=1']) {
      const ctx = await browser.newContext(desktop); const p = await ctx.newPage();
      p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
      await p.goto('http://127.0.0.1:' + PORT + '/page?' + q + '&o=' + encodeURIComponent('{}'));
      await sleep(300);
      check('?' + q + ': nothing created', JSON.stringify(await counts(p)) === '{"dot":0,"ring":0,"canvas":0}', await counts(p));
      check('?' + q + ': no errors', p.errs.length === 0, p.errs);
      await ctx.close();
    }
  }

  console.log('\n[13] RTL, scrolled page, resize');
  {
    const p = await open(browser, { rtl: true });
    await moveAround(p, 500, 300); await sleep(400);
    const d = await box(p, '.bc-dot'), r = await ringAt(p, 515, 310);
    check('RTL: dot and ring at pointer', approx(d.cx, 515, 3) && approx(r.cx, 515, 1) && approx(r.cy, 310, 1), { d, r });
    check('RTL: no errors', p.errs.length === 0, p.errs);
    await p.__ctx.close();
    const s = await open(browser, {});
    await s.evaluate(() => window.scrollTo({ top: 1500, behavior: 'instant' }));
    await sleep(300);
    await moveAround(s, 340, 330); await sleep(500);
    check('scrolled: dot/ring follow viewport pointer', approx((await ringAt(s, 355, 340)).cy, 340, 1));
    const fl = await s.evaluate(() => { const r = document.getElementById('far').getBoundingClientRect(); return { x: r.left + 20, y: r.top + 20 }; });
    await moveAround(s, fl.x, fl.y); await sleep(500);
    check('scrolled: hover over far link', (await s.getAttribute('.bc-ring', 'data-bc-state')) === 'hover');
    check('scrolled: canvas still fixed to viewport', await s.evaluate(() => document.querySelector('.bc-fluid-canvas').getBoundingClientRect().top === 0));
    await s.setViewportSize({ width: 900, height: 700 });
    await sleep(700);
    const cv = await s.evaluate(() => { const c = document.querySelector('.bc-fluid-canvas'); return { cw: c.clientWidth, ch: c.clientHeight, w: c.width, h: c.height }; });
    check('resize 1440->900: canvas and framebuffer follow', cv.cw === 900 && cv.ch === 700 && cv.w === 900 && cv.h === 700, cv);
    await s.setViewportSize({ width: 1440, height: 800 });
    await sleep(700);
    const cv2 = await s.evaluate(() => { const c = document.querySelector('.bc-fluid-canvas'); return { w: c.width, h: c.height }; });
    check('resize back to 1440x800', cv2.w === 1440 && cv2.h === 800, cv2);
    await moveAround(s, 400, 400); await sleep(300);
    check('works after resize', (await op(s, '.bc-dot')) === 1 && (await info(s)).run);
    check('resize/scroll: no errors', s.errs.length === 0, s.errs);
    await s.__ctx.close();
  }

  console.log('\n[14] default hover label ("View"), per-element override, opt-outs');
  {
    const p = await open(browser, { settings: { hoverLabel: 'View' } });
    await moveAround(p, 340, 220); await sleep(500);
    check('link with no own text shows the default word', (await p.getAttribute('.bc-ring', 'data-bc-state')) === 'text' && (await p.textContent('.bc-ring__label')) === 'View', await p.textContent('.bc-ring__label'));
    check('default word: ring 2.25x (90px) and label visible', approx((await box(p, '.bc-ring')).w, 90, 1) && (await op(p, '.bc-ring__label')) === 1);
    await moveAround(p, 650, 250); await sleep(500);
    check('per-element data-bubble-cursor-text still wins ("Open")', (await p.textContent('.bc-ring__label')) === 'Open');
    await moveAround(p, 1040, 220); await sleep(500);
    check('data-bubble-cursor-no-text: plain hover, no word', (await p.getAttribute('.bc-ring', 'data-bc-state')) === 'hover' && (await p.textContent('.bc-ring__label')) === '', await p.textContent('.bc-ring__label'));
    await moveAround(p, 1040, 320); await sleep(500);
    check('data-bubble-cursor-text="" opts out: plain hover, no word', (await p.getAttribute('.bc-ring', 'data-bc-state')) === 'hover' && (await p.textContent('.bc-ring__label')) === '');
    await moveAround(p, 1000, 500); await sleep(500);
    check('leaving clears the default word', !(await p.getAttribute('.bc-ring', 'data-bc-state')) && (await p.textContent('.bc-ring__label')) === '');
    check('default label: no errors/warnings', p.errs.length === 0 && p.warns.length === 0, [p.errs, p.warns]);
    await p.__ctx.close();

    const e = await open(browser, { settings: { hoverLabel: '' } });
    await moveAround(e, 340, 220); await sleep(500);
    check('empty label: plain hover, no word', (await e.getAttribute('.bc-ring', 'data-bc-state')) === 'hover' && (await e.textContent('.bc-ring__label')) === '');
    await e.__ctx.close();

    const off = await open(browser, { settings: { hoverText: false, hoverLabel: 'View' } });
    await moveAround(off, 340, 220); await sleep(500);
    check('hoverText off: no word even with a label set', (await off.getAttribute('.bc-ring', 'data-bc-state')) === 'hover' && (await off.textContent('.bc-ring__label')) === '');
    await off.__ctx.close();

    const legacy = await open(browser, { settings: { hoverText: 'Go', hoverLabel: null } });
    await moveAround(legacy, 340, 220); await sleep(500);
    check('legacy hoverText string (older settings) is used as the label', (await legacy.textContent('.bc-ring__label')) === 'Go');
    await legacy.__ctx.close();

    const xss = await open(browser, { settings: { hoverLabel: '<img src=x onerror=alert(1)>' } });
    await moveAround(xss, 340, 220); await sleep(500);
    check('label is text, never HTML', (await xss.textContent('.bc-ring__label')) === '<img src=x onerror=alert(1)>' && (await xss.$$('.bc-ring__label img')).length === 0);
    await xss.__ctx.close();
  }

  console.log('\n[15] ring blend mode (mixBlend)');
  {
    const p = await open(browser, { settings: { mixBlend: 'difference' } });
    check('mixBlend difference reaches the ring', (await p.evaluate(() => getComputedStyle(document.querySelector('.bc-ring')).mixBlendMode)) === 'difference');
    await p.__ctx.close();
    const q = await open(browser, {});
    check('no mixBlend: ring stays normal', (await q.evaluate(() => getComputedStyle(document.querySelector('.bc-ring')).mixBlendMode)) === 'normal');
    await q.__ctx.close();
  }

  console.log('\n[16] reduced motion is live (emulateMedia toggled mid-visit)');
  {
    const p = await open(browser, { settings: { hideNativeCursor: true } });
    await moveAround(p, 300, 300); await sleep(500);
    check('before: native cursor hidden and follower drawn', (await p.evaluate(() => getComputedStyle(document.body).cursor)) === 'none' && (await op(p, '.bc-dot')) === 1);
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await sleep(400);
    check('reduce on: native cursor visible again', (await p.evaluate(() => getComputedStyle(document.body).cursor)) !== 'none', await p.evaluate(() => getComputedStyle(document.body).cursor));
    check('reduce on: no bc-hide-native marker', !(await p.evaluate(() => document.documentElement.classList.contains('bc-hide-native'))));
    check('reduce on: follower and canvas gone', JSON.stringify(await counts(p)) === '{"dot":0,"ring":0,"canvas":0}', await counts(p));
    check('reduce on: smoke engine stopped', !(await info(p)).run);
    await p.evaluate(() => { window.__raf = 0; window.__draws = 0; });
    await moveAround(p, 500, 400); await sleep(600);
    const q = await p.evaluate(() => ({ raf: window.__raf, draws: window.__draws }));
    check('reduce on: zero requestAnimationFrame and zero GL draws while moving', q.raf === 0 && q.draws === 0, q);
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    await sleep(500);
    check('reduce off: follower and canvas back', JSON.stringify(await counts(p)) === '{"dot":1,"ring":1,"canvas":1}', await counts(p));
    await moveAround(p, 400, 300); await sleep(500);
    check('reduce off: dot visible and native cursor hidden again', (await op(p, '.bc-dot')) === 1 && (await p.evaluate(() => getComputedStyle(document.body).cursor)) === 'none');
    check('reduce off: smoke running', (await info(p)).run);
    check('reduce toggling: no errors', p.errs.length === 0, p.errs);
    await p.__ctx.close();

    const r = await open(browser, { settings: { hideNativeCursor: true } }, { viewport: { width: 1440, height: 800 }, reducedMotion: 'reduce' });
    check('started reduced: nothing drawn', JSON.stringify(await counts(r)) === '{"dot":0,"ring":0,"canvas":0}');
    await r.emulateMedia({ reducedMotion: 'no-preference' });
    await sleep(500);
    await moveAround(r, 300, 300); await sleep(500);
    check('started reduced, then turned off: cursor starts', (await counts(r)).ring === 1 && (await op(r, '.bc-ring')) === 1);
    await r.__ctx.close();

    const c = await open(browser, { settings: { hideNativeCursor: true } }, { viewport: { width: 1440, height: 800 }, reducedMotion: 'reduce' });
    const cur = await c.evaluate(() => { document.documentElement.classList.add('bc-active', 'bc-hide-native'); return getComputedStyle(document.body).cursor; });
    check('CSS alone never hides the native cursor under reduced motion (stale marker)', cur !== 'none', cur);
    await c.__ctx.close();
  }

  console.log('\n[17] one-cursor stand-down (other cursor plugin flags)');
  {
    for (const flag of ['__fluxJellyActive', '__superCursorActive', '__sdcpJellyActive', '__sdcpDualActive']) {
      const p = await open(browser, { settings: { hideNativeCursor: true }, pre: 'window.' + flag + '=true' });
      await moveAround(p, 300, 300); await sleep(300);
      check(flag + ': nothing mounted', JSON.stringify(await counts(p)) === '{"dot":0,"ring":0,"canvas":0}', await counts(p));
      check(flag + ': native cursor untouched', (await p.evaluate(() => getComputedStyle(document.body).cursor)) !== 'none' && !(await p.evaluate(() => document.documentElement.classList.contains('bc-active'))));
      check(flag + ': one console.warn naming it', p.warns.length === 1 && p.warns[0].indexOf(flag) !== -1, p.warns);
      check(flag + ': does not claim __bubbleCursorBooted', !(await p.evaluate(() => window.__bubbleCursorBooted)));
      check(flag + ': no errors', p.errs.length === 0, p.errs);
      await p.__ctx.close();
    }
    const f = await open(browser, { pre: 'window.__fluxJellyActive=false;window.__sdcpDualActive=0' });
    check('falsy flags do not block the cursor', (await counts(f)).ring === 1 && f.warns.length === 0, f.warns);
    check('normal boot sets __bubbleCursorBooted', await f.evaluate(() => window.__bubbleCursorBooted === true));
    await f.__ctx.close();
    // Touch-only (dormant) boot with a sibling flag: nothing is mounted either.
    const t = await open(browser, { pre: 'window.__sdcpJellyActive=true' }, Object.assign({}, devices['iPhone 13']));
    check('touch device + sibling flag: nothing mounted', JSON.stringify(await counts(t)) === '{"dot":0,"ring":0,"canvas":0}');
    await t.__ctx.close();
  }

  console.log('\n[18] second-opinion audit regressions (1.3.2)');
  {
    const hide = { settings: { hideNativeCursor: true } };
    const hidden = (p) => p.evaluate(() => document.documentElement.classList.contains('bc-hide-native'));
    const shown = (p) => p.evaluate(() => { const d = document.querySelector('.bc-dot'), r = document.querySelector('.bc-ring'); return !!((d && d.hasAttribute('data-bc-visible')) || (r && r.hasAttribute('data-bc-visible'))); });
    const lose = 'window.__glfault=1;';

    // BC-01: a host script (PJAX/AJAX page swap) removes the follower: it is put back, the native cursor is never hidden for nothing.
    {
      const p = await open(browser, hide);
      await moveAround(p, 300, 300); await sleep(400);
      await p.evaluate(() => { document.querySelectorAll('.bc-dot, .bc-ring').forEach((e) => e.remove()); });
      await sleep(50);
      await moveAround(p, 340, 340); await sleep(500);
      const c = await counts(p);
      check('BC-01 removed follower is re-attached on the next move (one dot, one ring)', c.dot === 1 && c.ring === 1, c);
      check('BC-01 follower is visible again', await shown(p));
      check('BC-01 native cursor hidden only while the follower is in the page', !(await hidden(p)) || (await p.evaluate(() => { const d = document.querySelector('.bc-dot'); return !!(d && d.isConnected); })));
      await p.__ctx.close();
    }

    // BC-02: back/forward cache restore starts hidden until the mouse moves.
    {
      const p = await open(browser, hide);
      await moveAround(p, 300, 300); await sleep(400);
      check('BC-02 visible and native hidden before leaving', (await shown(p)) && (await hidden(p)));
      await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
      await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
      await sleep(400);
      check('BC-02 after a restore the native cursor is back until the mouse moves', !(await hidden(p)) && !(await shown(p)));
      await moveAround(p, 400, 400); await sleep(400);
      check('BC-02 first move shows the cursor again', (await shown(p)) && (await hidden(p)));
      await p.__ctx.close();
    }

    // BC-03: native zones (iframes, the WP admin bar, data-no-custom-cursor) keep the native cursor.
    {
      const p = await open(browser, hide);
      await p.evaluate(() => {
        const add = (html) => { const d = document.createElement('div'); d.innerHTML = html; document.body.appendChild(d.firstChild); };
        add('<div id="wpadminbar" style="position:absolute;left:100px;top:500px;width:200px;height:60px;background:#222;z-index:99999">bar</div>');
        add('<div id="nocur" data-no-custom-cursor="true" style="position:absolute;left:400px;top:500px;width:200px;height:60px;background:#222">zone</div>');
        add('<iframe id="fr" srcdoc="<body>x</body>" style="position:absolute;left:700px;top:500px;width:200px;height:100px;border:0;background:#888"></iframe>');
      });
      await moveAround(p, 300, 300); await sleep(400);
      check('BC-03 custom cursor shows on the page', (await shown(p)) && (await hidden(p)));
      for (const [name, x, y] of [['admin bar', 150, 520], ['data-no-custom-cursor zone', 450, 520], ['iframe', 750, 540]]) {
        await moveAround(p, x, y); await sleep(400);
        check('BC-03 ' + name + ': native cursor, follower stepped aside', !(await hidden(p)) && !(await shown(p)), { hidden: await hidden(p), shown: await shown(p) });
        await moveAround(p, 300, 300); await sleep(400);
        check('BC-03 ' + name + ': custom cursor returns after leaving', (await shown(p)) && (await hidden(p)));
      }
      await p.__ctx.close();
    }

    // BC-04: touch (compatibility mouse events on a hybrid) does not park the follower on the tap.
    {
      const p = await open(browser, {});
      await p.evaluate(() => {
        document.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true, clientX: 600, clientY: 400 }));
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: 600, clientY: 400, bubbles: true }));
      });
      await sleep(300);
      check('BC-04 compatibility mouse event right after a touch does not show the cursor', !(await shown(p)));
      await sleep(1100);
      await moveAround(p, 300, 300); await sleep(400);
      check('BC-04 a real mouse move afterwards does', await shown(p));
      await p.__ctx.close();
    }

    // BC-05: moving onto a target that opts out of the hover word clears the old word.
    {
      const p = await open(browser, {});
      await p.evaluate(() => {
        const mk = (id, left, attr) => { const d = document.createElement('div'); d.id = id; d.setAttribute('data-bubble-cursor-text', attr); d.style.cssText = 'position:absolute;left:' + left + 'px;top:500px;width:150px;height:100px;background:#555'; document.body.appendChild(d); };
        mk('t1', 100, 'Explore'); mk('t2', 250, '');
      });
      await moveAround(p, 160, 540); await sleep(400);
      check('BC-05 first target shows its word', (await p.textContent('.bc-ring__label')) === 'Explore');
      await moveAround(p, 330, 540); await sleep(400);
      check('BC-05 the next target (empty word) clears it', (await p.textContent('.bc-ring__label')) === '' && !(await p.getAttribute('.bc-ring', 'data-bc-state')), await p.textContent('.bc-ring__label'));
      await p.__ctx.close();
    }

    // BC-06: with the native cursor hidden, the follower keeps an edge that shows on any background.
    {
      const p = await open(browser, hide);
      await moveAround(p, 300, 300); await sleep(400);
      const sh = await p.evaluate(() => ({ dot: getComputedStyle(document.querySelector('.bc-dot')).boxShadow, ring: getComputedStyle(document.querySelector('.bc-ring')).boxShadow }));
      check('BC-06 dot and ring have an outline while the native cursor is hidden', sh.dot !== 'none' && sh.ring !== 'none', sh);
      const q = await open(browser, {});
      await moveAround(q, 300, 300); await sleep(400);
      const sh2 = await q.evaluate(() => ({ dot: getComputedStyle(document.querySelector('.bc-dot')).boxShadow, ring: getComputedStyle(document.querySelector('.bc-ring')).boxShadow }));
      check('BC-06 and none when the native cursor stays', sh2.dot === 'none' && sh2.ring === 'none', sh2);
      await p.__ctx.close(); await q.__ctx.close();
    }

    // BC-07: Bricks builder URL is an editor surface.
    {
      const p = await open(browser, {});
      await p.goto('http://127.0.0.1:' + PORT + '/page?o=' + encodeURIComponent('{}') + '&bricks=run');
      await sleep(300);
      check('BC-07 ?bricks=run mounts nothing', JSON.stringify(await counts(p)) === '{"dot":0,"ring":0,"canvas":0}', await counts(p));
      await p.__ctx.close();
    }

    // BC-09: a fullscreen element sits above the follower: the native cursor must be there.
    {
      const p = await open(browser, hide);
      await moveAround(p, 300, 300); await sleep(400);
      await p.evaluate(() => { Object.defineProperty(document, 'fullscreenElement', { configurable: true, get() { return document.body; } }); document.dispatchEvent(new Event('fullscreenchange')); });
      await moveAround(p, 340, 340); await sleep(400);
      check('BC-09 in fullscreen: native cursor back, follower hidden', !(await hidden(p)) && !(await shown(p)), { hidden: await hidden(p), shown: await shown(p) });
      await p.evaluate(() => { delete document.fullscreenElement; document.dispatchEvent(new Event('fullscreenchange')); });
      await moveAround(p, 380, 380); await sleep(400);
      check('BC-09 after leaving fullscreen the cursor returns', (await shown(p)) && (await hidden(p)));
      await p.__ctx.close();
    }

    // BC-13: a modal dialog or an open popover (browser top layer) sits above the follower: the native cursor must be there,
    // and closing it brings the follower back without a mouse move.
    {
      const p = await open(browser, hide);
      await p.evaluate(() => {
        const d = document.createElement('dialog');
        d.id = 'tdlg';
        d.style.cssText = 'width:300px;height:160px;padding:0';
        d.innerHTML = '<button id="tdlgb" style="margin:40px;padding:10px;display:block">In the dialog</button>';
        document.body.appendChild(d);
        const q = document.createElement('div');
        q.id = 'tpop';
        q.setAttribute('popover', 'manual');
        q.style.cssText = 'width:240px;height:120px;inset:auto;left:100px;top:100px;margin:0';
        q.innerHTML = '<div id="tpopl" style="margin:40px">In the popover</div>';
        document.body.appendChild(q);
      });
      await moveAround(p, 300, 300); await sleep(400);
      check('BC-13 precondition: custom cursor shows on the page', (await shown(p)) && (await hidden(p)));
      await p.evaluate(() => document.getElementById('tdlg').showModal());
      await sleep(100);
      const r = await p.evaluate(() => { const b = document.getElementById('tdlgb').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
      await moveAround(p, r.x, r.y); await sleep(500);
      check('BC-13 over a modal dialog: native cursor back, follower hidden', !(await hidden(p)) && !(await shown(p)), { hidden: await hidden(p), shown: await shown(p) });
      await p.evaluate(() => document.getElementById('tdlg').close());
      await sleep(400);
      check('BC-13 after the dialog closes the follower returns without a move', (await shown(p)) && (await hidden(p)), { hidden: await hidden(p), shown: await shown(p) });
      const ringBox = await ringAt(p, r.x + 15, r.y + 10, 3000);
      check('BC-13 and it returns under the pointer, not at the spot it left from', ringBox && Math.abs(ringBox.cx - (r.x + 15)) < 3 && Math.abs(ringBox.cy - (r.y + 10)) < 3, { ring: ringBox && [ringBox.cx, ringBox.cy], pointer: [r.x + 15, r.y + 10] });
      await p.evaluate(() => document.getElementById('tpop').showPopover());
      await sleep(100);
      const r2 = await p.evaluate(() => { const b = document.getElementById('tpopl').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
      await moveAround(p, r2.x, r2.y); await sleep(500);
      check('BC-13 over a popover: native cursor back, follower hidden', !(await hidden(p)) && !(await shown(p)), { hidden: await hidden(p), shown: await shown(p) });
      await p.evaluate(() => document.getElementById('tpop').hidePopover());
      await sleep(400);
      check('BC-13 after the popover closes the follower returns', (await shown(p)) && (await hidden(p)));
      await p.__ctx.close();
    }

    // BC-13b: a non-modal dialog nested in a modal one is still in the top layer: native cursor, follower aside.
    {
      const p = await open(browser, hide);
      await moveAround(p, 300, 300); await sleep(400);
      await p.evaluate(() => { const o = document.createElement('dialog'); o.id = 'odlg'; o.style.cssText = 'width:420px;height:260px;padding:0'; o.innerHTML = '<p style="margin:8px">outer</p><dialog id="idlg" style="position:static;margin:20px;width:300px;height:120px;padding:0"><button id="ibtn" style="margin:30px;padding:10px">Inside the inner dialog</button></dialog>'; document.body.appendChild(o); o.showModal(); document.getElementById('idlg').show(); });
      await sleep(150);
      const r = await p.evaluate(() => { const b = document.getElementById('ibtn').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
      await moveAround(p, r.x, r.y); await sleep(500);
      check('BC-13b inside a non-modal dialog nested in a modal one: native cursor back, follower hidden', !(await hidden(p)) && !(await shown(p)), { hidden: await hidden(p), shown: await shown(p) });
      await p.__ctx.close();
    }

    // BC-10: a shader that does not compile ends the smoke cleanly; dot and ring keep working.
    {
      const pre = "[window.WebGLRenderingContext,window.WebGL2RenderingContext].forEach(function(C){if(!C)return;var o=C.prototype.shaderSource;C.prototype.shaderSource=function(s){return o.call(this,s,'INVALID_SHADER');};});";
      const p = await open(browser, { pre });
      await moveAround(p, 300, 300); await sleep(500);
      const r = await p.evaluate(() => ({ run: window.BubbleCursorFluid.isRunning(), canvas: document.querySelectorAll('.bc-fluid-canvas').length, ring: document.querySelectorAll('.bc-ring').length }));
      check('BC-10 failed shaders: smoke not running, canvas removed', !r.run && r.canvas === 0, r);
      check('BC-10 dot and ring unaffected', r.ring === 1 && (await shown(p)));
      await p.__ctx.close();
    }

    // BC-11: a simulation framebuffer that is incomplete ends the smoke cleanly.
    {
      const pre = "[window.WebGLRenderingContext,window.WebGL2RenderingContext].forEach(function(C){if(!C)return;var t=C.prototype.texImage2D;C.prototype.texImage2D=function(){if(arguments.length===9)this.__w=arguments[3];return t.apply(this,arguments);};var c=C.prototype.checkFramebufferStatus;C.prototype.checkFramebufferStatus=function(){if(this.__w>4)return this.FRAMEBUFFER_INCOMPLETE_ATTACHMENT;return c.apply(this,arguments);};});";
      const p = await open(browser, { pre });
      await moveAround(p, 300, 300); await sleep(500);
      const r = await p.evaluate(() => ({ run: window.BubbleCursorFluid.isRunning(), canvas: document.querySelectorAll('.bc-fluid-canvas').length, ring: document.querySelectorAll('.bc-ring').length }));
      check('BC-11 incomplete framebuffers: smoke not running, canvas removed', !r.run && r.canvas === 0, r);
      check('BC-11 no uncaught error, dot and ring unaffected', p.errs.length === 0 && r.ring === 1, p.errs);
      await p.__ctx.close();
    }

    // BC-12: a context acquired but unusable (no renderable float format) is released, not left for the garbage collector.
    {
      const pre = "window.__lose=0;[window.WebGLRenderingContext,window.WebGL2RenderingContext].forEach(function(C){if(!C)return;var g=C.prototype.getExtension;C.prototype.getExtension=function(n){var e=g.apply(this,arguments);if(n==='WEBGL_lose_context'&&e&&!e.__w){var l=e.loseContext;e.loseContext=function(){window.__lose++;return l.apply(this,arguments);};e.__w=1;}return e;};C.prototype.checkFramebufferStatus=function(){return this.FRAMEBUFFER_UNSUPPORTED;};});";
      const p = await open(browser, { pre });
      await sleep(300);
      const r = await p.evaluate(() => ({ lose: window.__lose, run: window.BubbleCursorFluid.isRunning(), canvas: document.querySelectorAll('.bc-fluid-canvas').length }));
      check('BC-12 unusable context is released explicitly', r.lose >= 1 && !r.run && r.canvas === 0, r);
      await p.__ctx.close();
    }
  }

  await browser.close();
  srv.close();
  console.log('\nBrowser tests: ' + passed + ' passed, ' + failed + ' failed (Chromium only)');
  if (failed) { console.log('Failed: ' + failures.join('; ')); process.exit(1); }
}
main().catch((e) => { console.error(e); process.exit(2); });
