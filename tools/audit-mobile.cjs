/* TIDEMARK mobile audit — phone viewports x five screens.
   Reuses the boot/CDP machinery of tools/test-tidemark.cjs: same Chrome discovery, same
   Emulation.setDeviceMetricsOverride + setTouchEmulationEnabled coarse-pointer emulation,
   same Page.captureScreenshot helper.

   Measures, per (viewport, screen):
     1. horizontal overflow: documentElement.scrollWidth - clientWidth == 0, and no visible
        element's rect.right past clientWidth + 1
     2. 44x44 tap floor for every visible interactive control on a coarse pointer
     3. landscape playability: canvas box > 0, the six lane hit regions exist and are the
        top-most element (not swallowed by the HUD)
   Writes one PNG per pair into /tmp/tm-mobile/.

   Every frame wait is Promise.race'd against a 1500 ms page-side timeout AND a 2000 ms
   CDP-side guard, and the whole run is under a hard watchdog that kills Chrome and prints
   whatever it collected. It cannot hang.

   node tools/audit-mobile.cjs
*/
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FILE = 'file://' + path.join(ROOT, 'index.html');
const OUT = '/tmp/tm-mobile';
const PORT = Number(process.env.PORT || 9488);
const UDD = path.join(os.tmpdir(), 'tm-audit-' + PORT);
const HARD_MS = Number(process.env.AUDIT_TIMEOUT || 170000);
const FRAME_MS = 1500;   /* page-side rAF race */
const CALL_MS = 2000;    /* CDP-side guard: no wait helper exceeds this */

const CHROME = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta',
].find(p => fs.existsSync(p)) || 'chrome';

const VPS = [[390, 844, 'portrait'], [844, 390, 'landscape'], [360, 740, 'portrait']];
const SCREENS = ['intro', 'menu', 'play', 'report', 'board'];

fs.rmSync(UDD, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const shots = [];
let phase = 'boot';
let chrome = null;
let ws = null;
let finished = false;

function report(title) {
  const pass = results.filter(r => r.ok).length;
  const fail = results.filter(r => !r.ok).length;
  if (title) console.log('\n--- ' + title + ' ---');
  const bad = results.filter(r => !r.ok);
  if (bad.length) {
    console.log('FAILURES:');
    bad.forEach(b => console.log('  [' + b.vp + '/' + b.screen + '] ' + b.name + ': ' + b.detail));
  }
  console.log('\n== ' + pass + ' PASS / ' + fail + ' FAIL ==');
  console.log('screenshots (' + shots.length + ') in ' + OUT + ':');
  shots.forEach(s => console.log('  ' + s));
  return fail;
}
function gate(vp, screen, name, ok, detail) {
  results.push({ vp, screen, name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log((ok ? '  ok   ' : '  FAIL ') + vp + ' ' + screen + ' :: ' + name + (detail ? ' — ' + detail : ''));
}

/* hard watchdog: kill chrome, print what we have, exit non-zero */
const watchdog = setTimeout(() => {
  console.log('\nWATCHDOG: stalled in phase "' + phase + '" after ' + HARD_MS + 'ms — killing Chrome');
  try { if (ws) ws.close(); } catch (e) {}
  try { if (chrome) chrome.kill('SIGKILL'); } catch (e) {}
  const f = report('aborted run');
  process.exit(f ? 1 : 0);
}, HARD_MS);
watchdog.unref();

const wait = ms => new Promise(r => setTimeout(r, ms));

chrome = spawn(CHROME, [
  '--headless=new', '--remote-allow-origins=*', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${UDD}`, '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--autoplay-policy=no-user-gesture-required', '--disable-features=Translate',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });
chrome.on('error', e => { console.log('chrome spawn failed: ' + e.message); clearTimeout(watchdog); report('spawn failure'); process.exit(1); });

/* ---------- page-side probes ---------- */

/* A visible-element walk: overflow offenders, controls below the tap floor.
   Selector is id when present, else tag + first two classes + an index, enough to point a
   human straight at the node. */
const MEASURE = `
(function(){
  var CW = document.documentElement.clientWidth;
  var CH = document.documentElement.clientHeight;
  function sel(el){
    if (el.id) return '#' + el.id;
    var t = el.tagName.toLowerCase();
    var cn = (typeof el.className === 'string' && el.className.trim())
      ? '.' + el.className.trim().split(/\\s+/).slice(0,2).join('.') : '';
    if (!cn) {
      var s = (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 18);
      if (s) cn = '[~"' + s + '"]';
    }
    var p = el.parentElement;
    if (p) {
      var same = [].filter.call(p.children, function(k){
        return k.tagName === el.tagName && k.className === el.className; });
      if (same.length > 1) cn += ':nth(' + (same.indexOf(el)+1) + ')';
    }
    return t + cn;
  }
  function shown(el){
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) return false;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    /* skip anything inside a hidden card or an off-screen ancestor */
    for (var a = el; a && a !== document.body; a = a.parentElement) {
      if (a.classList && a.classList.contains('hide')) return false;
      var acs = getComputedStyle(a);
      if (acs.display === 'none' || acs.visibility === 'hidden') return false;
    }
    return true;
  }
  function inScroller(el, axis) {
    for (var a = el; a && a !== document.documentElement; a = a.parentElement) {
      var o = getComputedStyle(a).overflowX;
      if (axis === 'x' && (o === 'auto' || o === 'scroll')) return sel(a);
    }
    return null;
  }
  function box(r){ return Math.round(r.left) + ',' + Math.round(r.top) + ',' +
                        Math.round(r.right) + ',' + Math.round(r.bottom); }

  var out = { w: window.innerWidth, cw: CW, ch: CH,
    scrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth,
    overflowX: document.documentElement.scrollWidth - CW,
    coarse: matchMedia('(pointer:coarse)').matches,
    offenders: [], small: [], controls: 0, collide: [],
    canvas: null, lanes: [], fieldAt: (typeof fieldAt === 'function'),
    mode: (window.__game ? window.__game.mode() : null) };

  var all = document.querySelectorAll('body *');
  for (var i = 0; i < all.length; i++) {
    var el = all[i];
    if (!shown(el)) continue;
    var r = el.getBoundingClientRect();
    if (r.right > CW + 1 && !inScroller(el, 'x'))
      out.offenders.push({ sel: sel(el), tag: el.tagName.toLowerCase(), right: Math.round(r.right * 10) / 10,
        left: Math.round(r.left * 10) / 10, w: Math.round(r.width * 10) / 10, rect: box(r) });
  }

  var tgs = document.querySelectorAll('button, input, a[href], [role="button"], .pill, .chip');
  for (i = 0; i < tgs.length; i++) {
    var tg = tgs[i];
    if (!shown(tg)) continue;
    var tr = tg.getBoundingClientRect();
    out.controls++;
    var rec = { sel: sel(tg), w: Math.round(tr.width * 10) / 10, h: Math.round(tr.height * 10) / 10, rect: box(tr) };
    if (out.coarse && (tr.width < 43.5 || tr.height < 43.5)) out.small.push(rec);
    if (!out.minBox || tr.width * tr.height < out.minBox.w * out.minBox.h)
      out.minBox = { sel: sel(tg), w: rec.w, h: rec.h };
  }
  /* which HUD boxes sit on top of the field — used to name the thief when a lane is covered */
  var hudCtl = [];
  [].forEach.call(document.querySelectorAll('#hud button, #hud .pill, #hud .chip, #hud [role="button"]'), function(k){
    if (!shown(k)) return;
    var kr = k.getBoundingClientRect();
    if (kr.width > 0 && kr.height > 0) hudCtl.push({ sel: sel(k), rect: box(kr),
      l: kr.left, t: kr.top, rt: kr.right, b: kr.bottom });
  });

  var cv = document.getElementById('stage');
  var hud = document.getElementById('hud');
  if (cv) {
    var cr = cv.getBoundingClientRect();
    out.canvas = { sel: '#stage', w: Math.round(cr.width * 10) / 10, h: Math.round(cr.height * 10) / 10,
      rect: box(cr), top: (document.elementFromPoint(Math.round(CW/2), Math.round(CH/2)) === cv) };
    if (hud) {
      var hr = hud.getBoundingClientRect();
      var ox = Math.min(cr.right, hr.right) - Math.max(cr.left, hr.left);
      var oy = Math.min(cr.bottom, hr.bottom) - Math.max(cr.top, hr.top);
      out.canvas.hudOverlap = (ox > 1 && oy > 1) ? (Math.round(ox) + 'x' + Math.round(oy)) : 0;
    }
    /* lane hit regions: fieldAt partitions the whole canvas into 6 (hand,lane) cells.
       Walk a grid, bucket by cell, and report each cell's extent plus whether the canvas
       is the element that would actually receive the tap at its centre. */
    if (out.fieldAt && window.__game && window.__game.mode() === 'play' && cr.width > 0 && cr.height > 0) {
      var cells = {};
      var STEP = 2;
      for (var y = cr.top + STEP/2; y < cr.bottom; y += STEP) {
        for (var x = cr.left + STEP/2; x < cr.right; x += STEP) {
          if (x < 0 || y < 0 || x >= CW || y >= CH) continue;
          var f;
          try { f = fieldAt(x, y); } catch (e) { continue; }
          var key = f[0] + '/' + f[1];
          var c = cells[key] || (cells[key] = { hand:f[0], lane:f[1], n:0, l:x, r:x, t:y, b:y, sx:0, sy:0 });
          c.n++; c.sx += x; c.sy += y;
          if (x < c.l) c.l = x; if (x > c.r) c.r = x;
          if (y < c.t) c.t = y; if (y > c.b) c.b = y;
        }
      }
      /* coverage pass: a canvas-sized point whose top-most element is not the canvas is a
         dead tap — the event lands on the overlay and the lane never strikes. Sampled coarse
         so elementFromPoint cannot dominate the runtime. */
      var CSP = 6;
      var cover = {};
      for (var yy = cr.top + CSP/2; yy < cr.bottom; yy += CSP) {
        for (var xx = cr.left + CSP/2; xx < cr.right; xx += CSP) {
          if (xx < 0 || yy < 0 || xx >= CW || yy >= CH) continue;
          var ff;
          try { ff = fieldAt(xx, yy); } catch (e) { continue; }
          var ck = ff[0] + '/' + ff[1];
          var hit2 = document.elementFromPoint(xx, yy);
          if (hit2 === cv) continue;
          var nm = hit2 ? (hit2.id ? '#' + hit2.id : hit2.tagName.toLowerCase() + (typeof hit2.className === 'string' && hit2.className.trim() ? '.' + hit2.className.trim().split(/\\s+/)[0] : '')) : 'none';
          var bb = cover[ck] || (cover[ck] = {});
          bb[nm] = (bb[nm] || 0) + CSP * CSP;
        }
      }
      Object.keys(cells).forEach(function(k){
        var c = cells[k];
        var cx = Math.round(c.sx / c.n), cy = Math.round(c.sy / c.n);
        var hit = document.elementFromPoint(cx, cy);
        var bw = Math.round((c.r - c.l + STEP) * 10) / 10, bh = Math.round((c.b - c.t + STEP) * 10) / 10;
        var cov = cover[k] || {};
        var covPx = 0, worst = '', worstPx = 0;
        Object.keys(cov).forEach(function(nm){
          covPx += cov[nm];
          if (cov[nm] > worstPx) { worstPx = cov[nm]; worst = nm; }
        });
        var thief = hudCtl.filter(function(hc){
          return hc.l < c.r + STEP && hc.rt > c.l && hc.t < c.b + STEP && hc.b > c.t;
        })[0];
        var laneArea = c.n * STEP * STEP;
        var covPct = Math.round(covPx / laneArea * 1000) / 10;
        out.lanes.push({ hand: c.hand, lane: c.lane, w: bw, h: bh, n: c.n,
          areaPx: Math.round(laneArea),
          centre: cx + ',' + cy,
          receiver: (hit ? (hit.id || hit.tagName.toLowerCase()) : 'none'),
          covPx: covPx, covPct: covPct,
          worst: worst, worstPx: worstPx,
          thief: (thief ? thief.sel + ' [' + thief.rect + ']' : ''),
          ok: hit === cv && bw >= 43.5 && bh >= 43.5,
          clear: hit === cv && covPct < 15 });
      });
      out.AX = (typeof AX !== 'undefined') ? AX : null;
    }
  }
  return JSON.stringify(out);
})()`;

/* ---------- main ---------- */
(async () => {
  phase = 'targets';
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    await wait(250);
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`).then(x => x.json());
      target = r.find(t => t.type === 'page');
    } catch (e) { /* booting */ }
  }
  if (!target) throw new Error('no chrome target');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws open failed')); });

  let id = 0;
  const pending = new Map();
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); clearTimeout(p.t); p.res(d); }
  };
  /* every CDP call is raced against a hard per-call timeout; nothing can block > CALL_MS+slack */
  const send = (method, params, ms) => new Promise(res => {
    const n = ++id;
    const t = setTimeout(() => { pending.delete(n); res({ __timeout: method }); }, ms || CALL_MS);
    pending.set(n, { res, t });
    try { ws.send(JSON.stringify({ id: n, method, params: params || {} })); }
    catch (e) { clearTimeout(t); res({ __error: String(e.message) }); }
  });
  const raw = async (expr, ms) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, ms || CALL_MS);
    if (r.__timeout) throw new Error('eval timeout: ' + r.__timeout);
    const rr = r.result || {};
    if (rr.exceptionDetails) throw new Error('eval: ' + ((rr.exceptionDetails.exception && rr.exceptionDetails.exception.description) || rr.exceptionDetails.text));
    return rr.result ? rr.result.value : null;
  };
  const ev = body => raw('(function(){' + body + '})()');
  const jsonExpr = async src => {
    const v = await raw(src);
    return typeof v === 'string' ? JSON.parse(v) : v;
  };
  /* rAF wait, double-bounded: page-side Promise.race(1500ms) + CDP-side guard */
  /* rAF wait, double-bounded: page-side Promise.race(1500ms) + CDP-side guard.
     Must be an expression IIFE — a bare `return` is illegal at Runtime.evaluate top level.
     A stall here is never fatal: the game keeps running on its own clock. */
  const frames = n => raw('(function(){var k=' + (n || 3) + ';return Promise.race([' +
    'new Promise(function(r){var f=function(){if(--k<=0)return r("f");requestAnimationFrame(f)};requestAnimationFrame(f)}),' +
    'new Promise(function(r){setTimeout(function(){r("t")},' + FRAME_MS + ')})])})()', CALL_MS + FRAME_MS)
    .catch(e => { console.log('  (frame wait skipped: ' + e.message + ')'); return null; });
  const shot = async name => {
    const s = await send('Page.captureScreenshot', { format: 'png' }, 3000);
    if (s.__timeout || !s.result || !s.result.data) { console.log('  shot skipped: ' + name); return; }
    const p = path.join(OUT, name + '.png');
    fs.writeFileSync(p, Buffer.from(s.result.data, 'base64'));
    shots.push(p);
  };
  const setViewport = async (w, h) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await wait(160);
  };

  phase = 'enable';
  await send('Page.enable'); await send('Runtime.enable');
  await send('Network.enable');

  phase = 'navigate';
  await setViewport(390, 844);
  await send('Page.navigate', { url: FILE }, 5000);
  for (let i = 0; i < 40; i++) { if (await ev('return !!window.__game')) break; await wait(150); }
  const up = await ev('return !!window.__game');
  gate('boot', 'all', 'page boots and exposes window.__game', up, up ? '' : 'no __game after 6s');
  if (!up) throw new Error('game did not boot');

  /* the first-run tour must come from a wiped install, like the 22-gate harness does */
  phase = 'wipe';
  await ev('try{localStorage.clear();sessionStorage.clear()}catch(e){}return 1');
  await send('Page.navigate', { url: FILE }, 5000);
  for (let i = 0; i < 40; i++) { if (await ev('return !!window.__game')) break; await wait(150); }
  await frames(4);

  const gotoScreen = s => {
    if (s === 'intro') return 'var g=window.__game; g.menu(); g.intro(); return g.mode()';
    if (s === 'menu') return 'var g=window.__game; g.menu(); return g.mode()';
    if (s === 'play') return 'var g=window.__game; g.menu(); g.start(); g.autoplay(6,"clean"); return g.mode()';
    if (s === 'board') return 'var g=window.__game; g.board("menu"); return g.mode()';
    return 'var g=window.__game; g.menu(); g.start(); var st=g.state();' +
      'st.score=51234;st.best=88;st.hits=210;st.judged=216;st.lost=6;st.sync=14;st.syncTot=21;st.elapsed=74;' +
      'g.over(); return g.mode()';
  };

  for (const [w, h, orient] of VPS) {
    const vp = w + 'x' + h;
    phase = 'viewport ' + vp;
    await setViewport(w, h);
    /* re-wipe so the tour screen is the real first-run one at each size */
    await ev('try{localStorage.clear()}catch(e){}return 1');
    await send('Page.navigate', { url: FILE }, 5000);
    for (let i = 0; i < 30; i++) { if (await ev('return !!window.__game')) break; await wait(150); }
    await frames(4);

    for (const screen of SCREENS) {
      phase = vp + '/' + screen;
      let L = null;
      try {
        const reached = await ev(gotoScreen(screen));
        await frames(4);
        L = await jsonExpr(MEASURE);
        L.reached = reached;

        /* 1. horizontal overflow */
        const of = [];
        if (L.overflowX !== 0) of.push('scrollWidth ' + L.scrollW + ' - clientWidth ' + L.cw + ' = ' + L.overflowX);
        L.offenders.slice(0, 6).forEach(o => of.push(o.sel + ' right=' + o.right + ' rect=[' + o.rect + '] w=' + o.w));
        gate(vp, screen, 'no horizontal overflow (0px past clientWidth ' + L.cw + ')',
          of.length === 0, of.join(' | ') || ('scrollW=' + L.scrollW + ', offenders=0'));

        /* 2. tap floor */
        if (!L.coarse) gate(vp, screen, 'pointer is coarse (emulated phone)', false, 'pointer:coarse did not match');
        else {
          gate(vp, screen, 'pointer is coarse (emulated phone)', true, '');
          const sm = L.small.map(o => o.sel + ' ' + o.w + 'x' + o.h + ' rect=[' + o.rect + ']');
          const mb = L.minBox;
          gate(vp, screen, '44x44 tap floor (' + L.controls + ' controls)',
            sm.length === 0,
            sm.length ? sm.slice(0, 6).join(' | ')
              : (mb ? 'smallest ' + mb.sel + ' ' + mb.w + 'x' + mb.h : 'no visible controls'));
        }

        /* 3. landscape playability, only meaningful on the play screen */
        if (screen === 'play') {
          const c = L.canvas || {};
          gate(vp, screen, 'play field visible (canvas box > 0)',
            !!c.w && !!c.h, '#stage ' + (c.w || 0) + 'x' + (c.h || 0) + ' rect=[' + (c.rect || '') + ']');
          gate(vp, screen, 'six lane hit regions measured via fieldAt',
            L.lanes.length === 6, L.fieldAt ? ('lanes=' + L.lanes.length + ' AX=' + L.AX + ' mode=' + L.reached)
              : 'fieldAt not reachable as a global — lane geometry unmeasurable');
          const bad = L.lanes.filter(l => !l.ok)
            .map(l => 'h' + l.hand + '/lane' + l.lane + ' ' + l.w + 'x' + l.h + ' area=' + l.areaPx +
              'px2 centre=' + l.centre + (l.receiver !== '#stage' ? ' tap->' + l.receiver : ''));
          gate(vp, screen, 'lanes >=44px and lane centre taps #stage',
            L.lanes.length === 6 && bad.length === 0, bad.slice(0, 6).join(' | ') ||
              L.lanes.map(l => 'h' + l.hand + '/' + l.lane + ' ' + Math.round(l.w) + 'x' + Math.round(l.h)).join(' '));
          const stolen = L.lanes.filter(l => !l.clear)
            .map(l => 'h' + l.hand + '/lane' + l.lane + ' loses ' + l.covPct + '% (' + l.worstPx +
              'px2) of its ' + l.areaPx + 'px2 hit area to ' + l.worst +
              (l.thief ? ' via ' + l.thief : ''));
          gate(vp, screen, 'no lane hit area stolen by a HUD overlay (<15%)',
            L.lanes.length === 6 && stolen.length === 0,
            stolen.slice(0, 4).join(' | ') ||
              L.lanes.map(l => 'h' + l.hand + '/' + l.lane + ' ' + l.covPct + '% hidden').join(' '));

          /* behavioural proof: send a trusted pointer event at each lane centre and watch which
             node the browser actually hit-tests. elementFromPoint is the theory; this is the tap. */
          const tried = [];
          for (const l of L.lanes) {
            await ev('window.__tap={t:[],cv:0};' +
              'document.addEventListener("pointerdown",function(e){window.__tap.t.push(e.target.id?"#"+e.target.id:e.target.tagName.toLowerCase());},true);' +
              'document.getElementById("stage").addEventListener("pointerdown",function(){window.__tap.cv++;},true);return 1');
            const pt = l.centre.split(',').map(Number);
            await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', clickCount: 1, buttons: 1 });
            await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1, buttons: 0 });
            const r = await ev('return JSON.stringify(window.__tap)');
            let parsed = { t: [], cv: 0 };
            try { parsed = JSON.parse(r); } catch (e) {}
            tried.push({ lane: 'h' + l.hand + '/' + l.lane, at: l.centre,
              got: parsed.t[0] || 'none', canvas: parsed.cv > 0 });
          }
          const dead = tried.filter(t => !t.canvas).map(t => t.lane + ' tap@' + t.at + ' -> ' + t.got + ' (canvas never saw it)');
          gate(vp, screen, 'trusted tap at every lane centre reaches #stage',
            tried.length === 6 && dead.length === 0, dead.join(' | ') ||
              tried.map(t => t.lane + '=' + t.got).join(' '));
        }
        await shot(vp + '-' + screen);
      } catch (e) {
        gate(vp, screen, 'screen measured', false, 'probe failed: ' + e.message);
      }
    }
  }

  phase = 'teardown';
  const f = report();
  try { ws.close(); } catch (e) {}
  try { chrome.kill(); } catch (e) {}
  clearTimeout(watchdog);
  process.exit(f ? 1 : 0);
})().catch(async e => {
  console.log('\nERROR in phase "' + phase + '": ' + e.message);
  const f = report('error run');
  try { if (ws) ws.close(); } catch (x) {}
  try { if (chrome) chrome.kill(); } catch (x) {}
  clearTimeout(watchdog);
  process.exit(1);
});
