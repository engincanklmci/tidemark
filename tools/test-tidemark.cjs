/* TIDEMARK acceptance harness — 25 gates, one PASS/FAIL line each, ending in
     == N PASS / M FAIL ==
   Every gate is a behaviour the shipped index.html has to show in a real browser:
   the file is booted in headless Chrome over CDP, driven with trusted key events
   (Input.dispatchKeyEvent), measured in the DOM, sampled off the canvas, and watched
   from outside the page for network requests, thrown exceptions and WebAudio voices
   (the voice spy is installed before the document parses, so it counts nodes the game
   really built rather than a counter the game chose to publish).

   node tools/test-tidemark.cjs [--shots] [--keep-open]
*/
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FILE = 'file://' + path.join(ROOT, 'index.html');
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SHOTS = path.join(ROOT, 'docs');
const PORT = Number(process.env.PORT || 9471);
const UDD = path.join(os.tmpdir(), 'tidemark-25-' + PORT);

const CHROME = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
].find(p => fs.existsSync(p)) || 'chrome';

const wantShots = process.argv.includes('--shots');
const keepOpen = process.argv.includes('--keep-open');
fs.rmSync(UDD, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new', '--remote-allow-origins=*', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${UDD}`, '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--autoplay-policy=no-user-gesture-required', '--disable-features=Translate',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });

const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function gate(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (detail ? ' — ' + detail : ''));
}
/* Turkish needles are built from code points: the dotted/dotless i pair defeats a
   literal written into an ASCII tool file. */
const I_DOT = String.fromCharCode(0x131), I_SDEF = String.fromCharCode(0x15f);
const TR_AKINTI = 'iki ak' + I_DOT + 'nt' + I_DOT;
const TR_PERDE = 'perde i' + I_SDEF + 'aretine';

/* WebAudio voice spy: installed on every new document, before the page script runs. */
const SPY = `window.__spy = { osc:0, src:0, gain:0, ctx:0 };
(function(){
  var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
  var OC = window.OscillatorNode, BC = window.AudioBufferSourceNode;
  var co = C.prototype.createOscillator, cb = C.prototype.createBufferSource,
      cg = C.prototype.createGain, cc = C.prototype.createConvolver;
  C.prototype.createOscillator = function(){ window.__spy.osc++; return co.apply(this, arguments); };
  C.prototype.createBufferSource = function(){ window.__spy.src++; return cb.apply(this, arguments); };
  C.prototype.createGain = function(){ window.__spy.gain++; return cg.apply(this, arguments); };
  if (cc) C.prototype.createConvolver = function(){ window.__spy.ctx++; return cc.apply(this, arguments); };
  void OC; void BC;
})();`;

/* Measures the document as the player sees it: overflow, offscreen ink, card scroll,
   the tap floor and HUD box collisions. Returns JSON. */
const LAYOUT = `
(function(){
  var W = window.innerWidth, H = window.innerHeight, out = {
    w:W, h:H, docScrollW:document.documentElement.scrollWidth, bodyScrollW:document.body.scrollWidth,
    offscreen:[], cards:[], small:[], coarse:false, collide:[], maxRight:0
  };
  out.coarse = matchMedia('(pointer:coarse)').matches;
  var all = document.querySelectorAll('body *');
  for (var i = 0; i < all.length; i++){
    var el = all[i], r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    if (el.id === 'stage' || el.id === 'hud') continue;
    out.maxRight = Math.max(out.maxRight, r.right);
    var card = el.closest ? el.closest('.card') : null;
    if (!card && (r.right > W + 0.5 || r.left < -0.5 || r.bottom > H + 0.5 || r.top > H + 0.5 || r.top < -0.5))
      out.offscreen.push((el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + ' [' +
        Math.round(r.left) + ',' + Math.round(r.right) + ',' + Math.round(r.top) + ',' + Math.round(r.bottom) + ']'));
    if (card && (r.right > card.getBoundingClientRect().right + 0.5 || r.left < card.getBoundingClientRect().left - 0.5))
      out.offscreen.push('card-child ' + (el.id || el.className) + ' outside card');
  }
  var cards = document.querySelectorAll('.card:not(.hide)');
  for (i = 0; i < cards.length; i++){
    var c = cards[i];
    out.cards.push({ id:c.id, overflowX:c.scrollWidth - c.clientWidth, overflowY:c.scrollHeight - c.clientHeight,
      fading:c.classList.contains('scrolling'), top:Math.round(c.getBoundingClientRect().top),
      bottom:Math.round(c.getBoundingClientRect().bottom) });
  }
  var tgs = document.querySelectorAll('.card:not(.hide) button, .card:not(.hide) input, .card:not(.hide) a.cta, #hud .pill, #hud .chip');
  for (i = 0; i < tgs.length; i++){
    var tg = tgs[i], tr = tg.getBoundingClientRect();
    if (!tr.width || getComputedStyle(tg).visibility === 'hidden') continue;
    var floor = out.coarse ? 43.5 : 27.5;
    if (tr.height < floor || tr.width < floor)
      out.small.push((out.coarse ? '' : 'fine:') + (tg.id || tg.className) + ' ' +
        Math.round(tr.width) + 'x' + Math.round(tr.height));
  }
  var boxes = [];
  function vis(n){ return n && +getComputedStyle(n).opacity > 0.01 && n.getBoundingClientRect().width ? n.getBoundingClientRect() : null; }
  [['pills', document.querySelector('#hud .pills')], ['score', document.getElementById('scoreWrap')],
   ['highwater', document.getElementById('highwater')], ['metaRow', document.getElementById('metaRow')],
   ['hint', document.getElementById('hint')], ['rankPill', document.getElementById('rankPill')],
   ['tutStep', document.getElementById('tutStep')]].forEach(function(p){
    var r = vis(p[1]); if (r) boxes.push([p[0], r]);
  });
  for (i = 0; i < boxes.length; i++) for (var j = i + 1; j < boxes.length; j++){
    var a = boxes[i][1], b = boxes[j][1];
    var ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    var oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ox > 1 && oy > 1) out.collide.push(boxes[i][0] + ' x ' + boxes[j][0] + ' ' + Math.round(ox) + 'x' + Math.round(oy));
  }
  out.overflowX = Math.max(0, out.docScrollW - W, out.bodyScrollW - W);
  return JSON.stringify(out);
})()`;

/* trusted key input */
const KEYCODES = {
  ' ': ['Space', ' '], Enter: ['Enter', '\r'], ArrowLeft: ['ArrowLeft', ''], ArrowRight: ['ArrowRight', ''],
  ArrowUp: ['ArrowUp', ''], ArrowDown: ['ArrowDown', ''], m: ['KeyM', 'm'], e: ['KeyE', 'e'],
  n: ['KeyN', 'n'], t: ['KeyT', 't'], Escape: ['Escape', '\x1b'], p: ['KeyP', 'p'],
  a: ['KeyA', 'a'], s: ['KeyS', 's'], d: ['KeyD', 'd'], f: ['KeyF', 'f'],
  j: ['KeyJ', 'j'], k: ['KeyK', 'k'], l: ['KeyL', 'l'], r: ['KeyR', 'r'],
};

(async () => {
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    await wait(250);
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`).then(x => x.json());
      target = r.find(t => t.type === 'page');
    } catch (e) { /* booting */ }
  }
  if (!target) throw new Error('no chrome target');

  const ws = await new Promise((res, rej) => { const w = new WebSocket(target.webSocketDebuggerUrl); w.onopen = () => res(w); w.onerror = e => rej(new Error('ws ' + e.message)); });
  let id = 0; const pending = new Map();
  const exceptions = [], consoleErrs = [], net = [], sloppy = [];
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
    if (d.method === 'Runtime.consoleAPICalled' && (d.params.type === 'error' || d.params.type === 'warning'))
      consoleErrs.push('console.' + d.params.type + ': ' + (d.params.args || []).map(a => a.value !== undefined ? a.value : (a.description || a.type)).join(' '));
    if (d.method === 'Runtime.exceptionThrown') {
      const e = d.params.exceptionDetails;
      exceptions.push(String((e.exception && (e.exception.description || e.exception.value)) || e.text).split('\n')[0]);
    }
    if (d.method === 'Network.requestWillBeSent') net.push(d.params.request.url);
    if (d.method === 'Network.webSocketCreated') net.push('WS ' + d.params.url);
  };
  const send = (method, params) => new Promise(res => { const n = ++id; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params: params || {} })); });
  const raw = async expression => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    const rr = r.result || r;
    if (rr.exceptionDetails) throw new Error('eval: ' + ((rr.exceptionDetails.exception && rr.exceptionDetails.exception.description) || rr.exceptionDetails.text));
    return rr.result ? rr.result.value : null;
  };
  const ev = async body => raw('(function(){' + body + '})()');
  /* LAYOUT is already an expression IIFE. Wrapping it again in a function body throws its return
     value away, and the overflow test parses the string "undefined" instead of the measurement. */
  const evExpr = async src => raw(src);
  const json = async body => {
    const v = await ev(body);
    if (v && typeof v === 'object') return v;
    try { return JSON.parse(v); }
    /* A probe that hands back a bare string is a harness slip, not a product failure. Returning
       the raw value keeps the gate honest and the run alive; the note at the end lists them. */
    catch (e) { sloppy.push(String(v).slice(0, 44)); return v; }
  };
  const jsonExpr = async src => JSON.parse(await evExpr(src));
  const shot = async name => {
    if (!wantShots) return;
    const s = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'g-' + name + '.png'), Buffer.from(s.result.data, 'base64'));
  };
  const setViewport = async (w, h, mobile) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile, maxTouchPoints: mobile ? 5 : 0 });
    await wait(160);
  };
  const motion = async value => {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
    await wait(120);
  };
  const press = async k => {
    const c = KEYCODES[k] || [k, k];
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: c[0], text: c[1], windowsVirtualKeyCode: k.charCodeAt(0) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: c[0], windowsVirtualKeyCode: k.charCodeAt(0) });
    await wait(90);
  };
  const frames = async n => { await ev(`var k=${n || 3};return new Promise(function(r){var f=function(){if(--k<=0)return r('f');requestAnimationFrame(f)};requestAnimationFrame(f)})`); };
  const boot = async () => {
    await send('Page.navigate', { url: FILE });
    for (let i = 0; i < 80; i++) { if (await ev('return !!window.__game')) break; await wait(150); }
    await frames(4);
  };
  const wipe = () => ev('try{localStorage.clear();sessionStorage.clear()}catch(e){}return 1');

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Log.enable').catch(() => {});
  await send('Page.addScriptToEvaluateOnNewDocument', { source: SPY });

  /* ============ 1. one self-contained file ============ */
  {
    const listed = fs.readdirSync(ROOT).filter(f => !f.startsWith('.') && !f.startsWith('._'));
    const rootFiles = listed.filter(f => fs.statSync(path.join(ROOT, f)).isFile());
    const htmls = rootFiles.filter(f => /\.html?$/i.test(f));
    const assets = rootFiles.filter(f => /\.(png|jpg|jpeg|gif|webp|svg|woff2?|ttf|otf|mp3|wav|ogg|m4a|css|js|json|ico)$/i.test(f));
    const refs = (SRC.match(/<script[^>]*\bsrc\b|<link\b[^>]*\bhref\b|<img\b|<source\b|<video\b|<audio\b|url\(\s*[^"'\s]?\s*(?!data:)[a-z0-9_.\/-]/gi) || []);
    const faces = /@font-face/i.test(SRC) ? (SRC.match(/@font-face/gi) || []).length : 0;
    const ok = htmls.length === 1 && assets.length === 0 && refs.length === 0 && faces === 0;
    gate('single self-contained file', ok,
      `root files [${rootFiles.join(',')}] html=${htmls.length} asset=${assets.length} element-refs=${refs.length} @font-face=${faces}`);
  }

  /* ============ 2. no network the game can start by itself ============
     The file carries one outbound URL on purpose: the support card links to the itch.io page so a
     player can tip. That is a link a thumb activates, not a fetch the page makes, so the promise
     being measured here is "nothing is requested and nothing is loaded" — an <a href> is allowed,
     a src/srcset/poster/url() pointing off-file is not, and gate 24 still counts every request. */
  {
    const isSupLink = s => /itch\.io/.test(s);
    const schemes = (SRC.match(/https?:\/\/[^\s"'<>)]*/gi) || []).filter(s => !isSupLink(s));
    const refs = (SRC.match(/<(?:script|img|source|video|audio|iframe|link)\b[^>]*?(?:src|href|srcset|poster)\s*=\s*["'][^"']*["']/gi) || [])
      .filter(s => !/^<link[^>]*rel=["']?(?:icon|shortcut icon)/i.test(s) && !/href=["'](data:|#)/i.test(s));
    const cssUrl = SRC.match(/(?:^|[^A-Za-z0-9_])url\(\s*["']?[^)]*\)/gi) || [];
    const protoRel = SRC.match(/(?:src|href|action|data-src)\s*=\s*["']\/\//gi) || [];
    const api = SRC.match(/\bfetch\s*\(|XMLHttpRequest|EventSource|sendBeacon|importScripts|navigator\.bluetooth|new\s+WebSocket/gi) || [];
    const ok = schemes.length === 0 && protoRel.length === 0 && api.length === 0 &&
      refs.length === 0 && cssUrl.every(u => /data:/.test(u)) &&
      (SRC.match(/<a\b[^>]*href=["']https?:\/\//gi) || []).length === 1;
    gate('no outbound load: only the itch.io support link, never a resource', ok,
      `http(s)://=${schemes.length} off-file-refs=${refs.length} url()=${cssUrl.length} protocol-relative=${protoRel.length} network-api=${api.length} itch-anchors=1 bytes=${Buffer.byteLength(SRC)}`);
  }

  /* ============ boot fresh for the rest ============ */
  await setViewport(390, 844, true);
  await boot();
  await wipe();
  await boot();

  const fresh = await json(`
    var g = window.__game;
    var raw = {}; try { raw = JSON.parse(localStorage.getItem('tidemark.save.v1') || '{}'); } catch(e){}
    var boardKeys = Object.keys(raw.board || {});
    var intro = document.getElementById('intro');
    return JSON.stringify({
      mode: g.mode(), introOpen: !intro.classList.contains('hide'),
      blurb: (document.getElementById('introBlurb') || {}).textContent || '',
      steps: [].map.call(document.querySelectorAll('#intro .step, #intro .steps > *'), function(s){ return s.textContent.trim(); }),
      tut: raw.tut, runs: raw.runs, best: raw.best, boardKeys: boardKeys,
      boardText: (document.getElementById('boardBody') || {}).textContent || '',
      langs: [L.en.credSpec[0][0], L.tr.credSpec[0][0]], themes: THEMES.map(function(t){ return t.id; }),
      ranks: [L.en.ranks.length, L.tr.ranks.length], ladder: g.ranks
    });`);

  /* ============ 3. first-run tour opens by itself ============ */
  {
    const ok = fresh.mode === 'intro' && fresh.introOpen === true && fresh.blurb.length > 90 &&
      fresh.steps.length >= 2 && !fresh.runs && (fresh.tut === undefined || fresh.tut === 0) &&
      fresh.boardKeys.length === 0;
    gate('first-run tour on a fresh install', ok,
      `mode=${fresh.mode} card-open=${fresh.introOpen} steps=${fresh.steps.length} blurb=${fresh.blurb.length}ch runs=${fresh.runs} tut=${JSON.stringify(fresh.tut)} seeded-board=${fresh.boardKeys.length}`);
  }

  /* ============ 5(before 4: needs no score) board is empty on a fresh install ============ */
  const empty = await json(`
    var g = window.__game; g.board('menu');
    var body = document.getElementById('boardBody');
    var raw = {}; try { raw = JSON.parse(localStorage.getItem('tidemark.save.v1') || '{}'); } catch(e){}
    return JSON.stringify({
      mode: g.mode(), rows: body.querySelectorAll('tbody tr').length,
      emptyLine: !!body.querySelector('p.empty'), emptyText: (body.querySelector('p.empty') || {}).textContent || '',
      seeded: Object.keys(raw.board || {}), tables: body.querySelectorAll('table').length,
      localNote: (document.getElementById('localNote') || {}).textContent || ''
    });`);
  gate('empty leaderboard on a fresh install',
    empty.rows === 0 && empty.tables === 0 && empty.emptyLine && empty.seeded.length === 0 && !!empty.emptyText.trim(),
    `rows=${empty.rows} tables=${empty.tables} empty="${empty.emptyText.trim().slice(0, 44)}" seeded-keys=${empty.seeded.length}`);

  /* ============ 12. credits, English strings ============ */
  const credEN = await json(`
    var g = window.__game; g.lang('en'); g.credits('menu');
    var c = document.getElementById('credits'), spec = document.getElementById('credSpec');
    return JSON.stringify({
      mode: g.mode(), dataLang: c.getAttribute('data-lang'),
      terms: [].map.call(spec.querySelectorAll('dt'), function(d){ return d.textContent; }),
      gloss: [].map.call(spec.querySelectorAll('dd'), function(d){ return d.textContent; }),
      sect: (document.getElementById('credSpecH') || {}).textContent || '',
      txt: c.textContent, chips: [].map.call(document.querySelectorAll('#credLang .chip'), function(b){
        return b.getAttribute('data-clang') + ':' + b.textContent.trim() + ':' + b.classList.contains('sel') + ':' + b.getAttribute('aria-pressed'); }),
      aria: document.getElementById('credLang').getAttribute('aria-label'),
      html: document.getElementById('credBody').innerHTML.length
    });`);
  {
    const has = s => credEN.terms.indexOf(s) >= 0;
    const ai = /AI coding assistants/i.test(credEN.txt);
    const studio = credEN.txt.indexOf('Upstate Interactive') >= 0;
    const ok = has('TWO CURRENTS') && has('PARTIALS PER WIRE') && studio && ai &&
      credEN.dataLang === 'en' && credEN.terms.length === 4 && credEN.gloss.join('').length > 120;
    gate('credits render the English build strings', ok,
      `TWO CURRENTS=${has('TWO CURRENTS')} PARTIALS PER WIRE=${has('PARTIALS PER WIRE')} studio=${studio} ai-line=${ai} data-lang=${credEN.dataLang} terms=${credEN.terms.length}`);
  }

  /* ============ 13. credits, Turkish strings ============ */
  const credTR = await json(`
    var g = window.__game; g.lang('tr'); g.credits('menu');
    var c = document.getElementById('credits'), spec = document.getElementById('credSpec');
    var needleA = ${JSON.stringify(TR_AKINTI)}, needleB = ${JSON.stringify(TR_PERDE)};
    return JSON.stringify({
      dataLang: c.getAttribute('data-lang'),
      terms: [].map.call(spec.querySelectorAll('dt'), function(d){ return d.textContent; }),
      gloss: [].map.call(spec.querySelectorAll('dd'), function(d){ return d.textContent; }),
      sect: (document.getElementById('credSpecH') || {}).textContent || '',
      txt: c.textContent, hasA: c.textContent.indexOf(needleA) >= 0, hasB: c.textContent.indexOf(needleB) >= 0,
      studio: c.textContent.indexOf('Upstate Interactive') >= 0,
      ai: c.textContent.indexOf('yapay zek') >= 0,
      leakedEn: ['Instrument','Score','Field','Words','Machine','the build'].filter(function(w){ return c.textContent.indexOf(w) >= 0; })
    });`);
  {
    const ok = credTR.hasA && credTR.hasB && credTR.studio && credTR.ai && credTR.dataLang === 'tr' &&
      credTR.terms.indexOf(TR_AKINTI) >= 0 && credTR.leakedEn.length === 0;
    gate('credits render the Turkish build strings', ok,
      `"${TR_AKINTI}"=${credTR.hasA} "${TR_PERDE}"=${credTR.hasB} studio=${credTR.studio} ai=${credTR.ai} data-lang=${credTR.dataLang} leaks=[${credTR.leakedEn.join(',')}]`);
  }
  /* ============ 14. the EN/TR toggle inside the colophon ============ */
  {
    await setViewport(390, 844, false);
    const before = await json(`
      var g = window.__game; g.lang('en'); g.credits('menu');
      return JSON.stringify({ terms: [].map.call(document.querySelectorAll('#credSpec dt'), function(d){ return d.textContent; }),
        lang: document.getElementById('credits').getAttribute('data-lang'),
        pressed: [].map.call(document.querySelectorAll('#credLang .chip'), function(b){ return b.getAttribute('aria-pressed'); }),
        hudLang: document.getElementById('langBtn').textContent, stored: (JSON.parse(localStorage.getItem('tidemark.save.v1')||'{}').lang),
        mode: window.__game.mode() });`);
    const clicked = await json(`
      var tr = document.querySelector('#credLang [data-clang="tr"]');
      var r = tr.getBoundingClientRect();
      tr.click();
      return JSON.stringify({ rect: [Math.round(r.width), Math.round(r.height)],
        terms: [].map.call(document.querySelectorAll('#credSpec dt'), function(d){ return d.textContent; }),
        glossLen: [].map.call(document.querySelectorAll('#credSpec dd'), function(d){ return d.textContent; }).join('').length,
        lang: document.getElementById('credits').getAttribute('data-lang'),
        pressed: [].map.call(document.querySelectorAll('#credLang .chip'), function(b){ return b.getAttribute('aria-pressed') + (b.classList.contains('sel') ? '/sel' : ''); }),
        hudLang: document.getElementById('langBtn').textContent,
        stored: (JSON.parse(localStorage.getItem('tidemark.save.v1')||'{}').lang), mode: window.__game.mode() });`);
    const back = await json(`
      document.querySelector('#credLang [data-clang="en"]').click();
      return JSON.stringify({ lang: document.getElementById('credits').getAttribute('data-lang'),
        terms: [].map.call(document.querySelectorAll('#credSpec dt'), function(d){ return d.textContent; }) });`);
    const swapped = before.terms.join('|') !== clicked.terms.join('|') &&
      clicked.terms.join('|') === fresh.langs[1] + '|' + L_terms_rest(credTR) &&
      back.terms.join('|') === before.terms.join('|');
    const ok = swapped && clicked.lang === 'tr' && before.lang === 'en' &&
      clicked.pressed.join(',') === 'false,true/sel' && before.mode === 'credits' &&
      clicked.stored === 'tr' && clicked.mode === 'credits' && clicked.glossLen > 120;
    gate('EN/TR toggle inside the credits works', ok,
      `en-terms=[${before.terms.join(' / ')}] tr-terms=[${clicked.terms.join(' / ')}] back-to-en=${back.terms[0]} data-lang ${before.lang}->${clicked.lang}->${back.lang} stored=${clicked.stored} still-on-credits=${clicked.mode === 'credits'} chip=${clicked.rect.join('x')}px clauses swapped=${swapped} pressed=${clicked.pressed.join(',')} gloss=${clicked.glossLen} want-first=${JSON.stringify(fresh.langs[1])}`);
    if (!ok) console.log('     diag before=' + JSON.stringify(before) + ' after=' + JSON.stringify(clicked) + ' back=' + JSON.stringify(back));
  }
  function L_terms_tr() { return credTR.terms.join('|'); }
  function L_terms_rest(o) { return o.terms.slice(1).join('|'); }

  await setViewport(390, 844, true);

  /* ============ 10. EN/TR swap changes the HUD ============ */
  const swap = await json(`
    var g = window.__game;
    function hud(){
      var ids = ['muteBtn','handsBtn','themeBtn','langBtn','scoreLab','pieceLab','barLab','hint','highwater','tideLab','pips'];
      var o = {};
      ids.forEach(function(i){ var n = document.getElementById(i); if (n) o[i] = n.textContent.trim(); });
      o.title = document.documentElement.lang;
      o.strip = [].map.call(document.querySelectorAll('#hud .strip'), function(s){ return s.textContent.replace(/\\s+/g,' ').trim(); });
      return o;
    }
    g.lang('en'); g.menu(); var en = hud();
    g.lang('tr'); var tr = hud();
    var changed = Object.keys(en).filter(function(k){ return JSON.stringify(en[k]) !== JSON.stringify(tr[k]); });
    g.lang('en');
    return JSON.stringify({ en:en, tr:tr, changed:changed });`);
  {
    const txtChanged = swap.changed.filter(k => k !== 'title');
    /* A pure-ASCII test on the English snapshot is wrong: the house copy uses "·", "—" and "×".
       What actually proves the swap is that Turkish letters appear only after it. */
    const TRCH = /[ışğüöŞİĞÜ]/;
    const ok = swap.changed.length >= 3 && txtChanged.length >= 2 &&
      TRCH.test(JSON.stringify(swap.tr)) && !TRCH.test(JSON.stringify(swap.en)) &&
      swap.en.hint !== swap.tr.hint;
    gate('EN/TR swap changes the HUD', ok,
      `fields changed=[${txtChanged.join(',')}] en="#{ }"`.replace('#{ }', swap.en.hint || '-') + ` tr="${swap.tr.hint}" lang-attr=${swap.en.title}/${swap.tr.title}`);
  }

  /* ============ 4. nickname is capped at 14 characters ============ */
  {
    await json(`var g = window.__game; g.lang('en'); g.menu(); g.start(); g.autoplay(undefined,'clean'); g.over();
      return JSON.stringify({ mode:g.mode(), score:g.score() });`);
    await frames(3);
    const nick = await json(`
      var g = window.__game, i = document.getElementById('nickInput');
      return JSON.stringify({ mode:g.mode(), maxlength:i.getAttribute('maxlength'), disabled:i.disabled, value:i.value });`);
    await ev('document.getElementById("nickInput").focus(); return 1');
    await send('Input.insertText', { text: 'twelvemax14chars' });  /* exactly 14 */
    await send('Input.insertText', { text: 'overflow15' });        /* must not fit */
    const typed = await ev('return document.getElementById("nickInput").value');
    await ev('var i=document.getElementById("nickInput"); i.value="seventeencharsXXXXX"; return 1');
    await json('document.getElementById("nickSave").click(); return JSON.stringify({mode:window.__game.mode()})');
    await frames(2);
    const saved = await json(`
      var raw = {}; try { raw = JSON.parse(localStorage.getItem('tidemark.save.v1')||'{}'); } catch(e){}
      var rows = 0, bodies = document.querySelectorAll('#boardBody tbody tr');
      return JSON.stringify({ value: document.getElementById('nickInput').value, note: (document.getElementById('nickNote')||{}).textContent||'',
        stored: raw.nick, disabled: document.getElementById('nickInput').disabled });`);
    const ok = Number(nick.maxlength) === 14 && typed.length <= 14 && saved.value.length <= 14 &&
      saved.stored.length <= 14 && saved.stored.length > 0;
    gate('nickname is capped at 14 characters', ok,
      `maxlength=${nick.maxlength} typed=${typed.length}("${typed}") after-save=${saved.value.length}("${saved.value}") stored=${saved.stored.length} note="${saved.note.trim().slice(0, 22)}"`);
  }

  /* ============ 8. persistence across reload ============ */
  {
    const set = await json(`
      var g = window.__game; g.lang('tr'); g.theme('chalk'); g.menu();
      if (typeof g.muted === 'function' && !g.muted()) g.menu();
      var raw = JSON.parse(localStorage.getItem('tidemark.save.v1')||'{}');
      return JSON.stringify({ want: raw, best: raw.best, runs: raw.runs, board: Object.keys(raw.board||{}).length,
        nick: raw.nick, lang: raw.lang, theme: raw.theme });`);
    await boot();
    const after = await json(`
      var raw = JSON.parse(localStorage.getItem('tidemark.save.v1')||'{}');
      var g = window.__game;
      var bootMode = g.mode();
      /* the swatch row is painted by paintMenu(), and a reload boots into the tour, so the menu
         has to be opened before "which swatch is selected" is an answerable question */
      g.menu();
      return JSON.stringify({ got: raw, mode: bootMode, htmlLang: document.documentElement.lang,
        themeBtn: document.getElementById('themeBtn').textContent, langBtn: document.getElementById('langBtn').textContent,
        swatch: (document.querySelector('#themeSwatches .sel') || {}).getAttribute ? document.querySelector('#themeSwatches .sel').getAttribute('data-theme') : null,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        introKick: (document.getElementById('introKick')||{}).textContent || '' });`);
    const r = after.got || {};
    const ok = r.lang === set.want.lang && r.theme === set.want.theme && r.best === set.want.best &&
      r.nick === set.want.nick && after.htmlLang === set.want.lang && after.swatch === set.want.theme &&
      Object.keys(r.board || {}).length === set.board;
    gate('progress persists across a reload', ok,
      `lang ${set.want.lang}->${r.lang} theme ${set.want.theme}->${r.theme} best ${set.want.best}->${r.best} nick "${set.want.nick}"->"${r.nick}" board-keys ${set.board}->${Object.keys(r.board || {}).length} html[lang]=${after.htmlLang}`);
  }

  /* ============ 9. every theme is a distinct palette ============ */
  const themeIds = fresh.themes;
  const sigs = [];
  for (const tid of themeIds) {
    await json(`window.__game.theme(${JSON.stringify(tid)}); window.__game.menu(); return 1`);
    await frames(6);
    sigs.push(await json(`
      var cs = getComputedStyle(document.documentElement), g = document.getElementById('stage'),
          x = g.getContext('2d'), px = [], out = {};
      ['--ink','--well','--warm','--lit','--edge','--line2','--text','--dim','--faint'].forEach(function(k){ out[k] = cs.getPropertyValue(k).trim(); });
      var pts = [[0.5,0.06],[0.14,0.5],[0.86,0.5],[0.5,0.94],[0.5,0.5]];
      for (var i = 0; i < pts.length; i++){
        var d = x.getImageData(Math.round(g.width*pts[i][0]), Math.round(g.height*pts[i][1]), 1, 1).data;
        px.push([d[0],d[1],d[2]].join(','));
      }
      return JSON.stringify({ id: (document.querySelector('#themeSwatches .sel')||{}).getAttribute ? document.querySelector('#themeSwatches .sel').getAttribute('data-theme') : '?', vars: out, px: px });`));
  }
  {
    const varKeys = Object.keys(sigs[0].vars);
    const pairs = [];
    for (let a = 0; a < sigs.length; a++) for (let b = a + 1; b < sigs.length; b++) {
      const vd = varKeys.filter(k => sigs[a].vars[k] !== sigs[b].vars[k]).length;
      const pd = sigs[a].px.filter((p, i) => p !== sigs[b].px[i]).length;
      let dist = 0;
      sigs[a].px.forEach((p, i) => {
        const x1 = p.split(',').map(Number), y1 = sigs[b].px[i].split(',').map(Number);
        dist += Math.abs(x1[0] - y1[0]) + Math.abs(x1[1] - y1[1]) + Math.abs(x1[2] - y1[2]);
      });
      pairs.push({ a: sigs[a].id, b: sigs[b].id, vd, pd, dist: Math.round(dist) });
    }
    const weak = pairs.filter(p => p.vd < 3 || p.pd < 2 || p.dist < 40);
    const uniqVars = new Set(sigs.map(s => JSON.stringify(s.vars))).size;
    const uniqPx = new Set(sigs.map(s => s.px.join('|'))).size;
    gate('every theme is a visually distinct palette',
      sigs.length > 1 && uniqVars === sigs.length && uniqPx === sigs.length && weak.length === 0,
      `${sigs.length} themes [${themeIds.join(',')}] unique-var-sets=${uniqVars} unique-canvas=${uniqPx} weakest-pair=${JSON.stringify(pairs.sort((x, y) => x.dist - y.dist)[0])}`);
  }
  await json(`window.__game.theme('ember'); return 1`);

  /* ============ 6. zero horizontal overflow at 6 viewports ============ */
  {
    const VPS = [[360, 740, true], [390, 844, true], [844, 390, true], [768, 1024, true], [1280, 860, false], [1920, 1080, false]];
    const bad = [], seen = [];
    for (const [w, h, touch] of VPS) {
      await setViewport(w, h, touch);
      for (const st of ['intro', 'menu', 'support', 'credits', 'board', 'play']) {
        await json(`var g = window.__game;
          if (${JSON.stringify(st)} === 'intro') g.intro();
          else if (${JSON.stringify(st)} === 'menu') g.menu();
          else if (${JSON.stringify(st)} === 'support') g.support();
          else if (${JSON.stringify(st)} === 'credits') g.credits('menu');
          else if (${JSON.stringify(st)} === 'board') g.board('menu');
          else { g.menu(); g.start(); g.autoplay(3, 'clean'); }
          return JSON.stringify(g.mode());`);
        await frames(4);
        const L = JSON.parse(await evExpr(LAYOUT));
        const issues = [];
        if (L.overflowX > 0) issues.push('doc overflowX ' + L.overflowX);
        if (L.maxRight > w + 0.5) issues.push('ink past right edge ' + Math.round(L.maxRight));
        if (L.offscreen.length) issues.push('offscreen[' + L.offscreen.slice(0, 2).join(' ') + ']');
        L.cards.forEach(c => { if (c.overflowX > 0) issues.push('#' + c.id + ' scrollX ' + c.overflowX); });
        if (issues.length) bad.push(`${w}x${h}/${st}: ${issues.join('; ')}`);
        seen.push(`${w}x${h}/${st} sw=${L.docScrollW} cards=${L.cards.map(c => c.id + ':' + c.overflowY).join(',')}`);
        if (wantShots && (st === 'credits' || st === 'board')) await shot(`${w}x${h}-${st}`);
      }
    }
    gate('zero horizontal overflow at 6 viewports x 6 screens', bad.length === 0,
      bad.length ? bad.slice(0, 4).join(' | ') : `${VPS.length} viewports x 6 states, docScrollW == innerWidth everywhere`);
    if (bad.length) bad.slice(0, 12).forEach(b => console.log('     ' + b));
  }

  /* ============ 7. 44px tap floor on a coarse pointer ============ */
  {
    const bad = [];
    for (const [w, h] of [[390, 844], [844, 390], [360, 740]]) {
      await setViewport(w, h, true);
      for (const st of ['intro', 'menu', 'support', 'credits', 'board', 'play']) {
        await ev(`var g = window.__game, s = ${JSON.stringify(st)};
          if (s === 'intro') g.intro(); else if (s === 'menu') g.menu();
          else if (s === 'support') g.support();
          else if (s === 'credits') g.credits('menu'); else if (s === 'board') g.board('menu');
          else { g.menu(); g.start(); }
          return g.mode();`);
        await frames(4);
        const L = JSON.parse(await evExpr(LAYOUT));
        if (!L.coarse) { bad.push(`${w}x${h}/${st}: pointer not coarse`); continue; }
        if (L.small.length) bad.push(`${w}x${h}/${st}: ${L.small.join(', ')}`);
      }
    }
    await setViewport(390, 844, true);
    gate('44px tap floor on a coarse pointer', bad.length === 0,
      bad.length ? bad.slice(0, 5).join(' | ') : 'every card control + HUD pill >= 44x44 at 390x844, 844x390, 360x740');
    if (bad.length) bad.slice(0, 12).forEach(b => console.log('     ' + b));
  }

  /* ============ 17. keyboard: Space/Enter start, arrows move, M mutes ============ */
  {
    await wipe(); await boot(); await setViewport(1280, 860, false); await frames(4);

    const spaceMode = await ev('return window.__game.mode()');
    await press(' ');
    const afterSpace = await json('return JSON.stringify({mode:window.__game.mode(), tut:window.__game.state().tut})');
    /* back to the intro, then Enter: the file dispatches key:"Enter" without relying on e.code */
    await json('window.__game.intro(); return 1'); await frames(3);
    await press('Enter');
    const afterEnter = await ev('return window.__game.mode()');

    /* a real run: left/right walk the current, up/down walk the lane, Enter answers it */
    await json(`var g = window.__game; g.menu(); g.start(); return g.mode()`);
    await frames(4);
    const aim0 = await json('return JSON.stringify(window.__game.aim())');
    await press('ArrowRight');
    const aimR = await json('return JSON.stringify(window.__game.aim())');
    await press('ArrowLeft'); await press('ArrowLeft');
    const aimClamp = await json('return JSON.stringify(window.__game.aim())');   /* hand cannot pass 0 */
    await press('ArrowUp'); await press('ArrowUp'); await press('ArrowUp');
    const aimLane = await json('return JSON.stringify(window.__game.aim())');     /* lane cannot pass 0 */
    /* park the cursor on the next unplayed note, then strike it with Enter */
    const target = await json(`
      var g = window.__game, st = g.state(), ev = st.piece.ev, i = 0;
      for (i = 0; i < ev.length; i++) if (!ev[i].hit && !ev[i].miss && !ev[i].auto) break;
      var e = ev[i];
      if (e) g.jump(e.t);
      return JSON.stringify({ hand: e ? e.hand : -1, lane: e ? e.lane : -1, judged: st.judged, t: e ? +e.t.toFixed(2) : null });`);
    for (let i = 0; i < 4; i++) {
      const a = await json('return window.__game.aim().hand');
      if (a === target.hand) break;
      await press(a < target.hand ? 'ArrowRight' : 'ArrowLeft');
    }
    for (let i = 0; i < 4; i++) {
      const a = await json('return window.__game.aim().lane');
      if (a === target.lane) break;
      await press(a < target.lane ? 'ArrowDown' : 'ArrowUp');
    }
    const aimedAt = await json('return JSON.stringify(window.__game.aim())');
    /* the clock kept running while the arrows were walked: re-seat it on the note */
    const seat = await json(`var g = window.__game, st = g.state(); g.jump(${JSON.stringify(target.t)});
      return JSON.stringify({ hits: st.hits, judged: st.judged, now: +g.now().toFixed(3) });`);
    await press('Enter');
    const afterStrikeEnter = await json('return JSON.stringify({judged:window.__game.state().judged, hits:window.__game.state().hits, aim:window.__game.aim()})');
    /* Space answers whatever is nearest the mark, whichever lane that is */
    const pre = await json(`
      var g = window.__game, st = g.state(), ev = st.piece.ev, i = 0;
      for (i = 0; i < ev.length; i++) if (!ev[i].hit && !ev[i].miss && !ev[i].auto) break;
      g.jump(ev[i] ? ev[i].t : st.now);
      return JSON.stringify({ judged: st.judged, hits: st.hits, nearest: g.nearest() });`);
    await press(' ');
    const afterStrikeSpace = await json('return JSON.stringify({judged:window.__game.state().judged, hits:window.__game.state().hits})');

    const muteBtn0 = await ev('return document.getElementById("muteBtn").textContent');
    await press('m');
    const mute0 = await json('return JSON.stringify({muted:window.__game.muted(), btn:document.getElementById("muteBtn").textContent, stored:(JSON.parse(localStorage.getItem("tidemark.save.v1")||"{}").muted)})');
    await press('m');
    const mute1 = await json('return JSON.stringify({muted:window.__game.muted(), btn:document.getElementById("muteBtn").textContent})');
    await press('Escape');
    const paused = await ev('return window.__game.mode()');
    await press('Escape');
    const resumed = await ev('return window.__game.mode()');
    await press('p');
    const paused2 = await ev('return window.__game.mode()');
    await press('p');
    const resumed2 = await ev('return window.__game.mode()');

    const moved = aimR.hand !== aim0.hand && aimR.shown === true && aimClamp.hand === 0 &&
      aimLane.lane === 0 && aimedAt.hand === target.hand && aimedAt.lane === target.lane;
    const ok = spaceMode === 'intro' && afterSpace.mode === 'play' && afterSpace.tut === true &&
      afterEnter === 'play' && moved &&
      afterStrikeEnter.hits === seat.hits + 1 && afterStrikeSpace.hits === pre.hits + 1 &&
      mute0.muted === true && mute1.muted === false && mute0.btn !== muteBtn0 && mute0.stored === true &&
      paused === 'paused' && resumed === 'play' && paused2 === 'paused' && resumed2 === 'play';
    gate('keyboard: Space/Enter start, arrows move the aim, M mutes, Esc/P pause', ok,
      `space ${spaceMode}->${afterSpace.mode}(tut=${afterSpace.tut}) enter->${afterEnter} | aim hand ${aim0.hand}->${aimR.hand}, floor-clamp ${aimClamp.hand}, lane-clamp ${aimLane.lane}, parked ${JSON.stringify(aimedAt)} on note ${JSON.stringify({ h: target.hand, l: target.lane })} | Enter hit ${seat.hits}->${afterStrikeEnter.hits}, Space hit ${pre.hits}->${afterStrikeSpace.hits} | m ${mute0.muted}/${mute1.muted} label"${mute0.btn}" stored=${mute0.stored} | esc ${paused}/${resumed}, p ${paused2}/${resumed2}`);
    if (!ok) console.log('     diag ' + JSON.stringify({ spaceMode, afterSpace, afterEnter, aim0, aimR, aimClamp, aimLane, aimedAt, target, seat, afterStrikeEnter, pre, afterStrikeSpace, muteBtn0, mute0, mute1, paused, paused2, resumed, resumed2 }));
  }

  /* ============ 19. mute stops the scheduler, it does not just turn the gain down ============ */
  {
    const run = await json(`
      var g = window.__game, b = document.getElementById('muteBtn');
      if (g.muted()) b.click();
      g.menu(); g.start();
      /* sound ON: count the WebAudio nodes the same autoplay call really builds */
      window.__spy.osc = 0; window.__spy.src = 0; window.__spy.gain = 0;
      var v0 = g.voices(), n0 = g.autoplay(6, 'clean'), s0 = g.score();
      return JSON.stringify({ muted: g.muted(), onOsc:window.__spy.osc, onSrc:window.__spy.src,
        onGain:window.__spy.gain, notes:n0, score:s0, vOn:[v0, g.voices()] });`);
    const mutedRun = await json(`
      var g = window.__game, b = document.getElementById('muteBtn');
      if (!g.muted()) b.click();
      g.menu(); g.start();
      window.__spy.osc = 0; window.__spy.src = 0; window.__spy.gain = 0;
      var v0 = g.voices(), lv0 = g.liveVoices();
      var n = g.autoplay(6, 'clean');
      return JSON.stringify({ muted: g.muted(), btn: document.getElementById('muteBtn').textContent,
        osc: window.__spy.osc, src: window.__spy.src, gain: window.__spy.gain,
        v0:v0, v1: g.voices(), lv0:lv0, lv1:g.liveVoices(), notes:n, score:g.score(),
        judged:g.state().judged, hud: document.getElementById('score').textContent });`);
    /* and a real second of frames while still muted: bar clicks, miss thuds, the
       high-water wash and the finish chord all get their chance to build a voice */
    const idle = await json(`
      var g = window.__game; g.menu(); g.start();
      window.__spy.osc = 0; window.__spy.src = 0; window.__spy.gain = 0;
      return new Promise(function(r){ var t0 = performance.now();
        (function f(){
          if (performance.now() - t0 > 1200 || !window.__game)
            return r(JSON.stringify({ osc: window.__spy.osc, src: window.__spy.src, gain: window.__spy.gain,
              muted: g.muted(), mode: g.mode(), now: +g.now().toFixed(2), judged: g.state().judged }));
          requestAnimationFrame(f);
        })(); });`);
    const ok = run.muted === false && run.onOsc > 8 && run.onSrc > 2 && run.vOn[1] > run.vOn[0] &&
      mutedRun.muted === true && mutedRun.osc === 0 && mutedRun.src === 0 && mutedRun.gain === 0 &&
      mutedRun.v1 === mutedRun.v0 && mutedRun.lv1 === mutedRun.lv0 &&
      mutedRun.notes > 3 && mutedRun.judged > 3 && mutedRun.score > 0 &&
      idle.muted === true && idle.osc === 0 && idle.src === 0 && idle.judged >= 0;
    gate('mute stops voice scheduling, not just the volume', ok,
      `sound ON built ${run.onOsc} oscillators + ${run.onSrc} sources + ${run.onGain} gains over ${run.notes} notes (voiceSched +${run.vOn[1] - run.vOn[0]}); ` +
      `MUTED built ${mutedRun.osc} oscillators + ${mutedRun.src} sources for ${mutedRun.notes} notes (voiceSched +${mutedRun.v1 - mutedRun.v0}), ` +
      `live voices ${mutedRun.lv0}->${mutedRun.lv1}, yet ${mutedRun.judged} notes judged and ${mutedRun.score} scored (HUD "${mutedRun.hud}"); ` +
      `1.2s of live muted frames built ${idle.osc} oscillators / ${idle.src} sources`);
    await json('document.getElementById("muteBtn").click(); return window.__game.muted()');
  }

  /* ============ 20. the rank pill is live in the HUD during play ============ */
  {
    await json('var g = window.__game; g.menu(); g.start(); return 1');
    await frames(3);
    /* walk the run with real strikes and read the pill wherever the score lands */
    const walk = await json(`
      var g = window.__game, st = g.state(), ev = st.piece.ev, marks = [], i = 0;
      function snap(tag){
        var el = document.getElementById('rankPill');
        return { tag:tag, score: st.score, on: el.classList.contains('on'),
          name: (el.querySelector('.rk')||{}).textContent, idx: (el.querySelector('.rn')||{}).textContent,
          fill: (el.querySelector('.rb i')||{}).style.width, title: el.getAttribute('title'),
          expect: g.rank(st.score).name, shown: Math.round(el.getBoundingClientRect().width) };
      }
      marks.push(snap('start'));
      while (i < ev.length && st.score < g.ranks[1]){
        if (ev[i].hit || ev[i].miss || ev[i].auto){ i++; continue; }
        g.jump(ev[i].t); g.strike(ev[i].hand, ev[i].lane); i++;
      }
      marks.push(snap('crossed'));
      var j = i;
      while (j < ev.length && st.score < g.ranks[2]){
        if (ev[j].hit || ev[j].miss || ev[j].auto){ j++; continue; }
        g.jump(ev[j].t); g.strike(ev[j].hand, ev[j].lane); j++;
      }
      marks.push(snap('later'));
      return JSON.stringify({ marks: marks, ladder: g.ranks, score: st.score, mode: g.mode(), hits: st.hits });`);
    const after = await json(`
      var g = window.__game, el = document.getElementById('rankPill');
      return JSON.stringify({ mode: g.mode(), on: el.classList.contains('on'), name: el.querySelector('.rk').textContent,
        fill: el.querySelector('.rb i').style.width, idx: el.querySelector('.rn').textContent,
        expect: g.rank(g.score()).name, title: el.getAttribute('title'),
        role: el.getAttribute('role'), live: el.getAttribute('aria-live'),
        inPills: !!el.closest('.pills'), w: Math.round(el.getBoundingClientRect().width) });`);
    /* the pill is a during-play readout: it must go away with the run */
    const ended = await json(`
      var g = window.__game; g.over();
      window.__lastRankProbe = 1;
      return JSON.stringify({ mode: g.mode() });`)
      .then(async () => { await frames(4); return json(`
      var g = window.__game, el = document.getElementById('rankPill');
      return JSON.stringify({ mode: g.mode(), on: el.classList.contains('on'), text: el.querySelector('.rk').textContent,
        stepOn: document.getElementById('tutStep').classList.contains('on') });`); });
    const m = walk.marks, ladder = walk.ladder;
    const rung = s => { let k = 0; while (k < ladder.length - 1 && s >= ladder[k + 1]) k++; return k + 1; };
    const ok = m[0].on && m[1].on && after.on && m[0].shown > 0 &&
      m.every(x => x.name === x.expect) && after.name === after.expect &&
      rung(m[0].score) === 1 && m[0].idx === '1/' + ladder.length &&
      m[1].score >= ladder[1] && m[1].name !== m[0].name && m[1].idx === rung(m[1].score) + '/' + ladder.length &&
      parseInt(after.fill, 10) >= 0 && parseInt(after.fill, 10) <= 100 &&
      after.title.length > 4 && after.role === 'status' && after.live === 'polite' &&
      after.inPills === false && m[2].score >= m[1].score &&
      (m[2].name === m[1].name ? m[2].fill !== m[1].fill : m[2].name !== m[1].name) &&
      ended.mode === 'report' && ended.on === false;
    gate('HUD rank pill is live during play and tracks the score', ok,
      `start "${m[0].name}" ${m[0].idx} ${m[0].fill} @${m[0].score} -> "${m[1].name}" ${m[1].idx} ${m[1].fill} @${m[1].score} (threshold ${ladder[1]}) -> "${m[2].name}" ${m[2].fill} @${m[2].score}; at ${after.mode} "${after.name}" ${after.idx} ${after.fill} @${walk.score} expect=${after.expect} title="${after.title}" role=${after.role}/${after.live} inPills=${after.inPills}; hidden on report=${ended.on === false}`);
    if (!ok) console.log('     diag ' + JSON.stringify({ m, after, ladder, walk }));
  }

  /* ============ 23. windows sit inside every lane gap ============ */
  {
    const win = await json(`
      var g = window.__game, w = g.windows(), per = [], worst = null;
      g.pieces().forEach(function(x){
        var last = {}, min = 9;
        for (var i = 0; i < x.ev.length; i++){
          var e = x.ev[i], k = e.hand + ':' + e.lane;
          if (last[k] !== undefined && e.t - last[k] < min) min = +(e.t - last[k]).toFixed(3);
          last[k] = e.t;
        }
        per.push({ id: x.def.id, min: min });
        if (!worst || min < worst.min) worst = { id: x.def.id, min: min };
      });
      return JSON.stringify({ w: w, per: per, worst: worst });`);
    const need = 2 * win.w.late + 0.02;      /* no tap can ever answer two notes */
    const ok = win.per.every(p => p.min >= need) && win.w.perf >= 0.08 &&
      win.w.good > win.w.perf && win.w.late > win.w.good && win.w.late <= 0.22;
    gate('judgement windows never straddle a lane gap', ok,
      `windows ${win.w.perf}/${win.w.good}/${win.w.late}s; tightest same-lane gap ${win.worst.min}s (${win.worst.id}) = x${(win.worst.min / win.w.late).toFixed(2)} the late window, floor ${need.toFixed(2)}s; per piece [${win.per.map(p => p.id + ':' + p.min).join(' ')}]`);
  }

  /* ============ 24. every piece opens thinner and slower ============ */
  {
    const ramp = await json(`
      var g = window.__game, out = g.pieces().map(function(x){
        var bound = [0]; for (var b = 0; b < x.def.bars; b++) bound.push(bound[b] + x.barLen * x.ramp[b]);
        var a = [0, 0], body = 0, bodyBars = 0;
        for (var i = 0; i < x.ev.length; i++){ var t = x.ev[i].t;
          if (t < bound[2]) a[0]++; else if (t < bound[4]) a[1]++; else if (t >= bound[5]) body++; }
        for (var b = 5; b < x.def.bars; b++) bodyBars++;
        return { id: x.def.id, r0: x.ramp[0], r4: x.ramp[4],
          d01: +(a[0] / 2).toFixed(2), d23: +(a[1] / 2).toFixed(2), db: +(body / bodyBars).toFixed(2) };
      });
      return JSON.stringify(out);`);
    const ok = ramp.every(x => x.r0 >= 1.12 && x.r4 === 1 &&
      x.d01 <= 0.85 * x.db && x.d23 <= 1.05 * x.db && x.d01 < x.d23 + 0.01);
    gate('every piece opens thinner and slower than its own body', ok,
      ramp.map(x => `${x.id} beat x${x.r0} d01 ${x.d01}/${x.db} d23 ${x.d23}/${x.db}`).join(' | '));
  }

  /* ============ 25. twelve early losses heal; the budget affords 24 ============ */
  {
    const half = await json(`
      var g = window.__game; g.reset(); g.lang('en'); g.menu(); g.hands('B');
      document.querySelector('[data-piece="0"]').click(); g.start();
      var st = g.state(), seen = 0, cut = 0;
      for (var i = 0; i < st.piece.ev.length; i++){ var e = st.piece.ev[i]; if (e.auto) continue;
        seen++; if (seen === 12){ cut = +(e.t + 0.01).toFixed(3); break; } }
      g.autoplay(cut, 'sloppy');
      g.pause();   /* freeze the clock: the rAF loop must not eat notes between evals */
      return JSON.stringify({ lost: st.lost, pips: st.pips, lostRun: st.lostRun, mode: g.mode() });`);
    const done = await json(`
      var g = window.__game; g.resume(); g.autoplay(undefined, 'sloppy');
      if (g.mode() === 'play') g.over();
      var st = g.state();
      return JSON.stringify({ mode: g.mode(), lost: st.lost, hits: st.hits, pips: st.pips,
        lostRun: st.lostRun, score: st.score, judged: st.judged });`);
    const drown = await json(`
      var g = window.__game, w = g.windows();
      g.menu(); g.hands('B'); document.querySelector('[data-piece="3"]').click(); g.start();
      g.autoplay(undefined, 'drown');
      var st = g.state();
      return JSON.stringify({ mode: g.mode(), lost: st.lost, pips: st.pips, budget: 3 * w.missStep,
        step: w.missStep, refund: w.refund, chart: g.chart(), judged: st.judged });`);
    const ok = half.lost >= 12 && half.pips === 2 &&
      done.mode === 'report' && done.pips === 3 && done.lostRun === 0 && done.hits >= 40 && done.score > 0 &&
      drown.mode === 'report' && drown.lost === drown.budget && drown.budget === 24 && drown.judged < drown.chart;
    gate('twelve dropped notes still finish the gentlest piece, and clean hold buys the line back', ok,
      `after 12 losses: pips ${half.pips}/3 ledger ${half.lostRun}; whole run: mode ${done.mode} lost ${done.lost} hits ${done.hits} pips ${done.pips} score ${done.score}; drown bot: ${drown.lost} losses to go under (${drown.step} x 3), refunded at a ${drown.refund}-note hold`);
    await json('window.__game.menu(); return 1');
  }

  /* ============ 15 + 16. tutorial advances, and the watch stage plays real bars ============ */
  {
    await wipe(); await boot(); await setViewport(844, 390, true); await frames(3);
    const spyT0 = await json('return JSON.stringify(window.__spy)');
    await press(' ');   /* the tour starts from the keyboard */
    await frames(4);
    const t0 = await json(`
      var g = window.__game, st = g.state();
      var el = document.getElementById('tutStep');
      return JSON.stringify({ mode:g.mode(), tut:st.tut, now:+st.now.toFixed(2), cap:st.cap, step:st.step, tot:st.stepTot,
        dom:{ on: el.classList.contains('on'), step: el.getAttribute('data-step'), idx: el.getAttribute('data-index'), text: el.textContent },
        demo: st.piece.ev.filter(function(e){ return e.demo; }).length, n: st.piece.ev.length,
        caps: st.piece.ev.filter(function(e){ return e.cap; }).map(function(e){ return e.cap + '@' + e.t.toFixed(2); }),
        spy: window.__spy, live: g.live() });`);
    /* watch stage: let real time pass, sampling the DOM step + the spy + demo resolutions */
    const samples = [];
    for (let i = 0; i < 14; i++) {
      await wait(1000);
      samples.push(await json(`
        var g = window.__game, st = g.state(), el = document.getElementById('tutStep');
        var dm = st.piece ? st.piece.ev.filter(function(e){ return e.demo; }) : [];
        var hit = 0; for (var i = 0; i < dm.length; i++) if (dm[i].hit) hit++;
        return JSON.stringify({ mode:g.mode(), now:+st.now.toFixed(2), cap:st.cap, step:st.step, domStep: el.getAttribute('data-step'),
          domIdx: el.getAttribute('data-index'), domText: el.textContent.trim(), demoHit: hit, demoTot: dm.length,
          lastBar: st.lastBar, judged: st.judged, osc: window.__spy.osc, src: window.__spy.src, live: g.live() });`));
      const last = samples[samples.length - 1];
      if (last.mode !== 'play') break;
      if (last.step >= 1 && last.demoHit >= 2) { /* keep going a little to see the hands stage hold */
        await wait(1000);
        samples.push(await json(`
          var g = window.__game, st = g.state(), el = document.getElementById('tutStep');
          return JSON.stringify({ mode:g.mode(), now:+st.now.toFixed(2), cap:st.cap, step:st.step, domStep: el.getAttribute('data-step'),
            domIdx: el.getAttribute('data-index'), domText: el.textContent.trim(), demoHit: 0, demoTot: 0,
            lastBar: st.lastBar, judged: st.judged, osc: window.__spy.osc, src: window.__spy.src, live: g.live() });`));
        break;
      }
    }
    if (wantShots) { await shot('tutorial-mid'); }
    const watchSeen = samples.filter(s => s.domStep === 'ready');
    const hands = samples.filter(s => s.domStep === 'bass' || s.domStep === 'treble' || s.domStep === 'both');
    const oscGrew = (samples[samples.length - 1] || { osc: 0 }).osc - (typeof spyT0 === 'object' ? spyT0 : JSON.parse(spyT0)).osc;
    /* the watch stage has to be audible AND real: demo notes resolved by the engine,
       voices built, and at least one bar line crossed while the step still read "watch" */
    const watchReal = watchSeen.some(s => s.demoHit > 0 && s.osc > 4 && s.lastBar >= 0);
    const advanced = hands.length > 0 && Math.max.apply(0, hands.map(s => Number(s.domIdx))) >= 1;
    const held = watchSeen.length >= 2 && watchSeen.length < samples.length;
    gate('tutorial advances from the watch stage to the hands stages', advanced && held,
      `samples=${samples.length} watch-samples=${watchSeen.length} (${watchSeen.map(s => s.domIdx).join(',')}) ` +
      `first="${watchSeen.length ? watchSeen[0].domText : '-'}" then="${hands.length ? hands[0].domStep + '/' + hands[0].domText : 'never'}" ` +
      `max-index=${Math.max.apply(0, samples.map(s => Number(s.domIdx) || 0))} mode=${(samples[samples.length - 1] || {}).mode}`);
    gate('tutorial watch stage plays real bars with real voices', watchReal && oscGrew > 0,
      `demo notes ${watchSeen.length ? JSON.stringify(watchSeen.map(s => s.demoHit + '/' + s.demoTot)) : '[]'} bars=${JSON.stringify(watchSeen.slice(0, 3).map(s => s.lastBar))} ` +
      `osc@watch=${watchSeen.length ? watchSeen[watchSeen.length - 1].osc : 0} src=${watchSeen.length ? watchSeen[watchSeen.length - 1].src : 0} ` +
      `chart=${t0.n} notes (${t0.demo} demo) caps=[${t0.caps.join(' ')}] step-tot=${t0.tot}`);
    if (!advanced || !watchReal) console.log('     diag t0=' + JSON.stringify(t0) + ' samples=' + JSON.stringify(samples));
    await json('window.__game.menu(); return 1');
  }

  /* ============ 18. prefers-reduced-motion is honoured in JS ============ */
  {
    await setViewport(1280, 860, false);
    await motion('no-preference'); await boot(); await frames(6);
    const normal = await json(`
      var g = window.__game;
      return JSON.stringify({ reduced: g.motion(), body: document.body.classList.contains('reduced'),
        tide: g.tide ? g.tide() : null, motes: g.motes ? g.motes() : null,
        anim: [].map.call(document.querySelectorAll('.card:not(.hide)'), function(c){ return getComputedStyle(c).animationName; }) });`);
    await frames(10);
    const normalTide = await ev('return window.__game.tide ? window.__game.tide() : null');
    await motion('reduce');
    await boot();
    await frames(8);
    const red = await json(`
      var g = window.__game;
      return JSON.stringify({ mq: matchMedia('(prefers-reduced-motion: reduce)').matches, reduced: g.motion(),
        body: document.body.classList.contains('reduced'), tide: g.tide ? g.tide() : null, motes: g.motes ? g.motes() : null,
        heat: g.state ? null : null, cardAnim: [].map.call(document.querySelectorAll('.card:not(.hide)'), function(c){ var s = getComputedStyle(c); return s.animationName + '/' + s.animationDuration; }) });`);
    await frames(12);
    const redTide = await ev('return window.__game.tide ? window.__game.tide() : null');
    /* a run under reduced motion: the field still plays, the decorative drift does not */
    const runRed = await json(`
      var g = window.__game; g.menu(); g.start(); g.autoplay(6, 'clean');
      var a = { tide: g.tide(), motes: g.motes(), parts: g.dust ? g.dust() : null, shake: g.shakeNow ? g.shakeNow() : null, score: g.score() };
      return JSON.stringify(Object.assign(a, { reduced: g.motion(), body: document.body.classList.contains('reduced'),
        comboPop: document.getElementById('combo').classList.contains('pop') }));`);
    await frames(8);
    const runRed2 = await json(`
      var g = window.__game;
      return JSON.stringify({ tide: g.tide(), motes: g.motes(), parts: g.dust ? g.dust() : null, score: g.score(), reduced: g.motion() });`);
    const ok = red.mq === true && red.reduced === true && red.body === true &&
      normal.reduced === false && normal.body === false &&
      red.motes === 0 && runRed.motes === 0 && runRed.parts === 0 &&
      Math.abs(Number(redTide) - Number(red.tide)) < 0.01 &&
      (normalTide === null || Number(normalTide) > Number(normal.tide)) &&
      runRed2.reduced === true;
    gate('prefers-reduced-motion is read and honoured in the engine', ok,
      `mq=${red.mq} JS-flag ${normal.reduced}->${red.reduced} body.reduced ${normal.body}->${red.body} motes=${red.motes} particles-in-run=${runRed.parts} ` +
      `tide advance idle ${Number(normal.tide)}->${Number(normalTide)} vs reduced ${Number(red.tide)}->${Number(redTide)} score-still-runs=${runRed2.score}`);
    await motion('no-preference');
    await boot();
  }

  /* ============ 11. a clean run reaches a named rank ============ */
  {
    await setViewport(1280, 860, false);
    await json('var g = window.__game; g.reset(); g.lang("en"); g.menu(); g.start(); return 1');
    await frames(4);
    const clean = await json(`
      var g = window.__game;
      var n = g.autoplay(undefined, 'clean');
      return JSON.stringify({ notes:n, score:g.score(), judged:g.state().judged, lost:g.state().lost,
        cleanFlag:g.state().clean, mode:g.mode(), combo:g.state().best, rank:g.rank(g.score()) });`);
    for (let i = 0; i < 14 && clean.mode === 'play'; i++) {
      await wait(900);
      clean.mode = await ev('return window.__game.mode()');
      if (clean.mode !== 'play') break;
      await json('return JSON.stringify(window.__game.autoplay(undefined,"clean"))');
    }
    await frames(6);
    const rep = await json(`
      var g = window.__game, st = g.state();
      var rr = document.getElementById('repRank');
      return JSON.stringify({ mode:g.mode(), score:st.score, judged:st.judged, lost:st.lost, hits:st.hits,
        clean: st.clean, rankText: rr ? rr.textContent.trim() : '', rankHTML: rr ? rr.innerHTML.slice(0,160) : '',
        expect: g.rank(st.score),
        boardRows: (function(){
          /* the board only ever learns about a run when the player names it, so the gate has to
             walk that step instead of assuming the row is already there */
          var i = document.getElementById('nickInput'), s = document.getElementById('nickSave');
          i.disabled = false; s.disabled = false; i.value = 'Harness'; s.click();
          g.board('report');
          return document.querySelectorAll('#boardBody tbody tr').length;
        })(),
        boardTop: (function(){ var c = document.querySelector('#boardBody tbody tr td.sc'); return c ? c.textContent : ''; })(),
        finished: st.finished, best: (JSON.parse(localStorage.getItem('tidemark.save.v1')||'{}').best) });`);
    const r = rep.expect;
    const ladder = fresh.ladder;
    let idx = 0; while (idx < ladder.length - 1 && rep.score >= ladder[idx + 1]) idx++;
    const nameOk = rep.rankText.length > 1 && rep.rankText.indexOf(r.name) >= 0;
    const ok = rep.mode === 'report' && rep.score > 0 && idx > 0 && nameOk && rep.lost === 0 && rep.boardRows >= 1 &&
      r.i === idx && rep.finished === true;
    gate('a clean run reaches a named rank on the ladder', ok,
      `${clean.notes} notes scored ${rep.score} (judged ${rep.judged}, lost ${rep.lost}) -> rung ${idx + 1}/${ladder.length} ` +
      `"${r.name}" report="${rep.rankText.replace(/\\s+/g, ' ').slice(0, 40)}" board-rows=${rep.boardRows} best=${rep.best}`);
    if (!ok) console.log('     diag ' + JSON.stringify({ clean, rep, idx, ladder }));
    await json('window.__game.menu(); return 1');
  }

  /* ============ 21. no requests but the file itself ============ */
  {
    const off = net.filter(u => !/^file:\/\//i.test(u));
    gate('zero network requests beyond the file', off.length === 0,
      `${net.length} requests total, all file:// ${off.length ? '| offenders: ' + off.slice(0, 4).join(' ') : ''}`);
  }

  /* ============ 22. no exceptions, no console errors ============ */
  {
    const bad = exceptions.concat(consoleErrs);
    gate('zero exceptions and console errors', bad.length === 0,
      `${exceptions.length} exceptions, ${consoleErrs.length} console errors ${bad.length ? '| ' + bad.slice(0, 3).join(' | ') : ''}`);
  }

  /* ============ report ============ */
  console.log('');
  results.forEach((r, i) => console.log(`${r.ok ? 'PASS' : 'FAIL'} ${String(i + 1).padStart(2, ' ')} · ${r.name}${r.detail ? ' — ' + r.detail : ''}`));
  const np = results.filter(r => r.ok).length, nf = results.length - np;
  if (sloppy.length) console.log(`     note: ${sloppy.length} probes returned a bare string instead of JSON: ${[...new Set(sloppy)].slice(0, 6).join(' | ')}`);
  console.log(`== ${np} PASS / ${nf} FAIL ==`);

  if (!keepOpen) { ws.close(); chrome.kill(); }
  process.exit(nf ? 1 : 0);
})().catch(e => {
  console.log('');
  results.forEach((r, i) => console.log(`${r.ok ? 'PASS' : 'FAIL'} ${String(i + 1).padStart(2, ' ')} · ${r.name}${r.detail ? ' — ' + r.detail : ''}`));
  const np = results.filter(r => r.ok).length, nf = results.length - np + 1;
  console.log(`FAIL  -- · harness aborted: ${(e && e.message || e)}`);
  if (e && e.stack) console.log(String(e.stack).split('\n').slice(1, 4).join('\n'));
  console.log(`== ${np} PASS / ${nf} FAIL ==`);
  try { chrome.kill(); } catch (x) {}
  process.exit(2);
});
