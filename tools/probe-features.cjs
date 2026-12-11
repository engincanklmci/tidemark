/* throwaway: measure the real behaviour of the features the gates are about to assert.
   node tools/probe-features.cjs */
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const FILE = 'file://' + path.join(ROOT, 'index.html');
const PORT = Number(process.env.PORT || 9488);
const UDD = path.join(os.tmpdir(), 'tm-probe-feat-' + PORT);
fs.rmSync(UDD, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${UDD}`,
  '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(...a);
/* count every WebAudio voice node the page creates, from before it parses */
const SPY = `window.__spy = { osc:0, src:0, gain:0 };
(function(){
  var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
  var co = C.prototype.createOscillator, cb = C.prototype.createBufferSource, cg = C.prototype.createGain;
  C.prototype.createOscillator = function(){ window.__spy.osc++; return co.apply(this, arguments); };
  C.prototype.createBufferSource = function(){ window.__spy.src++; return cb.apply(this, arguments); };
  C.prototype.createGain = function(){ window.__spy.gain++; return cg.apply(this, arguments); };
})();`;

(async () => {
  let t = null;
  for (let i = 0; i < 80 && !t; i++) {
    await wait(250);
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`).then(x => x.json()); t = r.find(x => x.type === 'page'); } catch (e) {}
  }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const pend = new Map();
  const exceptions = [];
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') {
      const e = d.params.exceptionDetails;
      exceptions.push(String((e.exception && (e.exception.description || e.exception.value)) || e.text));
    }
  };
  const send = (method, params) => new Promise(res => { const n = ++id; pend.set(n, res); ws.send(JSON.stringify({ id: n, method, params: params || {} })); });
  const ev = async body => {
    const r = await send('Runtime.evaluate', { expression: '(function(){' + body + '})()', returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return 'EVALERR ' + JSON.stringify(r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description);
    return r.result.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: SPY });
  await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate', { url: FILE });
  for (let i = 0; i < 60; i++) { if (await ev('return !!window.__game')) break; await wait(150); }
  await wait(600);

  /* ---- 1. keyboard surface ---- */
  log('\n### KEYBOARD (intro mode)');
  log(await ev(`
    window.__game.intro();
    window.dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',bubbles:true}));
    var afterSpace = window.__game.mode();
    var st = window.__game.state();
    return JSON.stringify({ afterSpace:afterSpace, tut:st.tut, cap:st.cap, now:+st.now.toFixed(2) });`));
  log(await ev(`
    var g = window.__game; g.intro();
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true}));
    var e1 = g.mode();
    g.intro();
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    return JSON.stringify({ withCodeEnter:e1, keyOnlyEnter:g.mode() });`));

  log('\n### ARROWS during play');
  log(await ev(`
    var g = window.__game; g.menu(); g.start();
    var out = {};
    out.keys = Object.keys(g).filter(function(k){ return /aim|cursor|sel/i.test(k); });
    ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].forEach(function(k){
      window.dispatchEvent(new KeyboardEvent('keydown',{key:k,code:k,bubbles:true}));
    });
    out.cursorAfter = (typeof g.cursor === 'function') ? JSON.stringify(g.cursor()) : 'no cursor api';
    out.stateAim = JSON.stringify(g.state().aim || null);
    out.mode = g.mode();
    return JSON.stringify(out);`));

  log('\n### MUTE via key');
  log(await ev(`
    var g = window.__game;
    var m0 = document.getElementById('muteBtn').textContent;
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'m',code:'KeyM',bubbles:true}));
    return JSON.stringify({ m0:m0, m1:document.getElementById('muteBtn').textContent,
      mutedExposed: typeof g.muted === 'function' ? g.muted() : String(g.muted) });`));

  /* ---- 2. voice scheduling while muted ---- */
  log('\n### VOICE SCHEDULING (autoplay with sound on, then muted)');
  log(await ev(`
    var g = window.__game;
    if (typeof g.muted === 'function' && g.muted()) window.dispatchEvent(new KeyboardEvent('keydown',{key:'m',bubbles:true}));
    g.menu(); g.start();
    window.__spy.osc = 0; window.__spy.src = 0;
    g.autoplay(4, 'clean');
    return JSON.stringify({ onOsc:window.__spy.osc, onSrc:window.__spy.src, score:g.score() });`));
  log(await ev(`
    var g = window.__game;
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'m',bubbles:true}));
    g.menu(); g.start();
    window.__spy.osc = 0; window.__spy.src = 0;
    g.autoplay(4, 'clean');
    return JSON.stringify({ muted:document.getElementById('muteBtn').textContent,
      offOsc:window.__spy.osc, offSrc:window.__spy.src, score:g.score() });`));

  /* ---- 3. tutorial timing ---- */
  log('\n### TUTORIAL progression (real time pump)');
  await ev(`window.__game.reset(); window.__game.menu(); window.__game.tutor(); return window.__game.mode();`);
  for (let i = 0; i < 16; i++) {
    const s = await ev(`var g=window.__game,st=g.state();var dm=st.piece?st.piece.ev.filter(function(x){return x.demo}):[];
      var d=0;for(var i=0;i<dm.length;i++)if(dm[i].hit)d++;
      var evv=st.piece?st.piece.ev:[];var caps=evv.filter(function(x){return x.cap}).map(function(x){return x.cap+'@'+x.t.toFixed(1)});
      return JSON.stringify({m:g.mode(),now:+st.now.toFixed(2),cap:st.cap,idx:st.idx,n:evv.length,judged:st.judged,
        demoHit:d+'/'+dm.length,score:st.score,caps:caps});`);
    log('  +' + (i * 2) + 's ' + s);
    if (JSON.parse(s).m !== 'play') break;
    await wait(2000);
  }

  /* ---- 4. credits ---- */
  log('\n### CREDITS EN');
  log(await ev(`
    var g = window.__game; g.lang('en'); g.menu(); g.credits('menu');
    var c = document.getElementById('credits'), txt = c.textContent;
    return JSON.stringify({ twoCurrents: txt.indexOf('TWO CURRENTS') >= 0,
      partials: txt.indexOf('PARTIALS PER WIRE') >= 0, studio: txt.indexOf('Upstate Interactive') >= 0,
      ai: /AI/i.test(txt), btns: [].map.call(c.querySelectorAll('button'), function(b){ return (b.id||b.className)+':'+b.textContent; }),
      dataLang: c.getAttribute('data-lang'), len: txt.length, head: txt.slice(0,90) });`));
  log('\n### CREDITS TR');
  log(await ev(`
    var g = window.__game; g.lang('tr'); g.credits('menu');
    var c = document.getElementById('credits'), txt = c.textContent;
    var ika = 'iki ak' + String.fromCharCode(0x131) + 'nt' + String.fromCharCode(0x131);
    var perde = 'perde i' + String.fromCharCode(0x15f) + 'aretine';
    return JSON.stringify({ hasIkiAinti: txt.indexOf(ika) >= 0, hasPerde: txt.indexOf(perde) >= 0,
      studio: txt.indexOf('Upstate Interactive') >= 0, ai: /zeka/i.test(txt),
      head: txt.slice(0, 90), btns: [].map.call(c.querySelectorAll('button'), function(b){ return b.textContent; }) });`));

  /* ---- 5. rank pill ---- */
  log('\n### RANK PILL');
  log(await ev(`
    var g = window.__game; g.lang('en'); g.menu(); g.start(); g.autoplay(6,'clean');
    var el = document.getElementById('rankPill') || document.querySelector('#hud .rankchip');
    return JSON.stringify({ exists:!!el, text:el ? el.textContent : null,
      opacity: el ? getComputedStyle(el).opacity : null, rankNow: g.rank(g.score()).name });`));

  /* ---- 6. reduced motion ---- */
  log('\n### REDUCED MOTION');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  log(await ev(`
    var g = window.__game; g.menu();
    return JSON.stringify({ mq: matchMedia('(prefers-reduced-motion: reduce)').matches,
      api: typeof g.reducedMotion === 'function' ? g.reducedMotion() : String(g.reducedMotion),
      motes: (typeof g.motes === 'function') ? JSON.stringify(g.motes()) : 'n/a' });`));
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });

  log('\nexceptions: ' + exceptions.length);
  exceptions.slice(0, 8).forEach(e => log(' ! ' + e));
  ws.close(); chrome.kill();
})().catch(e => { console.log('ERR', e && e.stack || e); try { chrome.kill(); } catch (x) {} process.exit(1); });
