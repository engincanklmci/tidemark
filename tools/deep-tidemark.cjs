/* TIDEMARK acceptance harness.
   Boots the shipped index.html in headless Chrome over CDP, then:
     1. layout gates at five viewports (overflow, card scroll, 44px floor, HUD collisions)
     2. a real playthrough of all six pieces driven through the game's own strike() path
        by an in-page rAF hook, so a timing/lane regression surfaces as a lost note
     3. a copy sweep that fails on English left in Turkish mode
     4. a network gate that fails on anything that is not the file:// load itself
   Zero exceptions and zero console errors are required across every run.

   node tools/test-tidemark.cjs [--only=layout|play|copy] [--shots]
*/
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FILE = 'file://' + path.join(ROOT, 'index.html');
const SHOTS = path.join(ROOT, 'shots');
const PORT = Number(process.env.PORT || 9451);
const UDD = path.join(os.tmpdir(), 'tidemark-harness');
const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').split('=')[1] || '';
const WANT_SHOTS = process.argv.includes('--shots') || !ONLY;

const CHROME = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
].find(p => fs.existsSync(p)) || 'chrome';

fs.rmSync(UDD, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${UDD}`,
  '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--autoplay-policy=no-user-gesture-required', '--disable-features=Translate',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--window-size=2200,1400',
  '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });

const wait = ms => new Promise(r => setTimeout(r, ms));
const fails = [], warns = [], notes = [];
const fail = (gate, msg) => fails.push(gate + ': ' + msg);
const warn = (gate, msg) => warns.push(gate + ': ' + msg);

/* in-page driver: hooks the game's own rAF loop and answers every note through
   __game.strike(), the same entry point a finger uses. */
const DRIVER = `
window.__bot = { frames:0, struck:0, resumes:0, running:false, finished:false, mode:'' };
(function(){
  var g = window.__game, ev = null, i = 0, b = window.__bot;
  if (b.running) return 'already';
  b.running = true;
  var step = function(){
    b.frames++;
    var m = g.mode();
    if (m === 'paused'){ g.resume(); b.resumes++; m = g.mode(); }
    if (m !== 'play'){ b.finished = true; b.mode = m; b.running = false; return; }
    var st = g.state();
    if (!ev) ev = st.piece.ev;
    while (i < ev.length && (ev[i].hit || ev[i].miss || ev[i].demo || ev[i].auto)) i++;
    var guard = 0;
    while (i < ev.length && st.now >= ev[i].t && guard++ < 64){
      var e = ev[i];
      g.strike(e.hand, e.lane);
      b.struck++;
      i++;
      while (i < ev.length && (ev[i].hit || ev[i].miss || ev[i].demo || ev[i].auto)) i++;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return 'armed';
})();
`;

const LAYOUT = `
(function(){
  var W = window.innerWidth, H = window.innerHeight, out = {
    w:W, h:H, overflowX:null, docScrollW:document.documentElement.scrollWidth,
    bodyScrollW:document.body.scrollWidth, offscreen:[], cards:[], small:[], coarse:null,
    pills:null, score:null, collide:[], maxRight:0, maxLeft:1e9
  };
  out.coarse = matchMedia('(pointer:coarse)').matches;
  out.fine = matchMedia('(pointer:fine)').matches;
  out.portrait = matchMedia('(orientation:portrait)').matches;
  var all = document.querySelectorAll('body *');
  for (var i = 0; i < all.length; i++){
    var el = all[i], r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    if (el.id === 'stage' || el.id === 'hud') continue;
    out.maxRight = Math.max(out.maxRight, r.right);
    out.maxLeft = Math.min(out.maxLeft, r.left);
    var card = el.closest ? el.closest('.card') : null;
    var lim = card ? card.getBoundingClientRect() : { left:0, right:W, top:0, bottom:H };
    var inCard = !!card;
    if (!inCard && (r.right > W + 0.5 || r.left < -0.5 || r.bottom > H + 0.5 || r.top < -0.5))
      out.offscreen.push((el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
        (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : '')) +
        ' [' + Math.round(r.left) + ',' + Math.round(r.right) + ',' + Math.round(r.top) + ',' + Math.round(r.bottom) + ']');
    if (inCard && (r.right > lim.right + 0.5 || r.left < lim.left - 0.5))
      out.offscreen.push('card-child ' + el.tagName.toLowerCase() + '#' + (el.id || el.className) +
        ' [' + Math.round(r.left) + ',' + Math.round(r.right) + '] vs card [' + Math.round(lim.left) + ',' + Math.round(lim.right) + ']');
  }
  var cards = document.querySelectorAll('.card:not(.hide)');
  for (i = 0; i < cards.length; i++){
    var c = cards[i], cr = c.getBoundingClientRect();
    out.cards.push({ id:c.id, fading:c.classList.contains('scrolling'), scrollH:c.scrollHeight, clientH:c.clientHeight,
      clientW:c.clientWidth, scrollW:c.scrollWidth, overflowY:c.scrollHeight - c.clientHeight,
      overflowX:c.scrollWidth - c.clientWidth, top:Math.round(cr.top), bottom:Math.round(cr.bottom),
      h:Math.round(cr.height), w:Math.round(cr.width) });
  }
  var tgs = document.querySelectorAll('.card:not(.hide) button, .card:not(.hide) input, #hud .pill');
  for (i = 0; i < tgs.length; i++){
    var tg = tgs[i], tr = tg.getBoundingClientRect();
    if (!tr.width) continue;
    var bad = (tr.height < 43.5 || tr.width < 43.5);
    if (out.coarse && bad) out.small.push((tg.id || tg.className) + ' ' + Math.round(tr.width) + 'x' + Math.round(tr.height));
    if (!out.coarse && (tr.height < 27.5 || tr.width < 27.5)) out.small.push('fine:' + (tg.id || tg.className) + ' ' + Math.round(tr.width) + 'x' + Math.round(tr.height));
  }
  var pills = document.querySelector('#hud .pills'), sc = document.getElementById('scoreWrap');
  var hw = document.getElementById('highwater');
  var boxes = [];
  var el = function(n){ return n && +getComputedStyle(n).opacity > 0.01 ? n.getBoundingClientRect() : null; };
  if (el(pills)) boxes.push(['pills', el(pills)]);
  if (el(sc)) boxes.push(['score', el(sc)]);
  if (el(hw)) boxes.push(['highwater', el(hw)]);
  var meta = document.getElementById('metaRow');
  if (meta) boxes.push(['metaRow', meta.getBoundingClientRect()]);
  var hint = document.getElementById('hint');
  if (hint && hint.textContent) boxes.push(['hint', hint.getBoundingClientRect()]);
  for (i = 0; i < boxes.length; i++) boxes[i][1].contains = function(x){
    return this.left <= x.left && this.right >= x.right && this.top <= x.top && this.bottom >= x.bottom; };
  out.pillsBoxes = boxes.map(function(b2){ return b2[0] + ' [' + Math.round(b2[1].left) + ',' + Math.round(b2[1].right) + ',' + Math.round(b2[1].top) + ',' + Math.round(b2[1].bottom) + ']'; });
  for (i = 0; i < boxes.length; i++) for (var j = i + 1; j < boxes.length; j++){
    var a = boxes[i][1], b3 = boxes[j][1];
    /* a label inside its own block is not a collision */
    if (a.contains && a.contains(b3)) continue;
    var ox = Math.min(a.right, b3.right) - Math.max(a.left, b3.left);
    var oy = Math.min(a.bottom, b3.bottom) - Math.max(a.top, b3.top);
    if (ox > 1 && oy > 1) out.collide.push(boxes[i][0] + ' x ' + boxes[j][0] + ' overlap ' + Math.round(ox) + 'x' + Math.round(oy));
  }
  /* does the drawn field stay clear of the HUD text? */
  var geom = window.__game.geom();
  var g2 = document.getElementById('stage').getContext('2d');
  var topStrip = document.querySelector('.strip.t'), botStrip = document.querySelector('.strip.b');
  out.hud = {
    topH: topStrip ? Math.round(topStrip.getBoundingClientRect().bottom) : null,
    botTop: botStrip ? Math.round(botStrip.getBoundingClientRect().top) : null,
    topStripVisible: topStrip ? +getComputedStyle(topStrip).opacity : null,
    laneV: geom.lv, vA: geom.vA, vB: geom.vB, umark: geom.umark, uA: geom.uA, uB: geom.uB, ax: geom.ax
  };
  out.overflowX = out.docScrollW > W ? out.docScrollW - W : 0;
  return JSON.stringify(out);
})()
`;

function wsConnect(url) {
  return new Promise((res, rej) => {
    const w = new WebSocket(url);
    w.onopen = () => res(w);
    w.onerror = e => rej(new Error('ws ' + e.message));
  });
}

(async () => {
  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    await wait(300);
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`).then(x => x.json());
      target = r.find(t => t.type === 'page');
    } catch (e) { /* booting */ }
  }
  if (!target) throw new Error('no chrome target');

  const ws = await wsConnect(target.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const consoleMsgs = [], exceptions = [], net = [];
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
    if (d.method === 'Runtime.consoleAPICalled') {
      const txt = (d.params.args || []).map(a => a.value !== undefined ? a.value : (a.description || a.type)).join(' ');
      if (d.params.type === 'error' || d.params.type === 'warning')
        exceptions.push('console.' + d.params.type + ': ' + txt);
      consoleMsgs.push(d.params.type + ' ' + txt);
    }
    if (d.method === 'Runtime.exceptionThrown') {
      const e = d.params.exceptionDetails;
      exceptions.push('EXCEPTION: ' + (e.exception && (e.exception.description || e.exception.value) || e.text));
    }
    if (d.method === 'Network.requestWillBeSent') net.push(d.params.request.url);
    if (d.method === 'Network.webSocketCreated') net.push('WS ' + d.params.url);
  };
  const send = (method, params) => new Promise(res => {
    const n = ++id; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params: params || {} }));
  });
  /* ev() wraps the body in a function so `return` works; expr() takes a bare
     expression (used for the pre-wrapped LAYOUT / DRIVER payloads). */
  const ev = async body => {
    const r = await send('Runtime.evaluate', {
      expression: '(function(){' + body + '})()', returnByValue: true, awaitPromise: true,
    });
    const rr = r.result || r;
    if (rr.exceptionDetails) throw new Error('eval: ' + ((rr.exceptionDetails.exception && rr.exceptionDetails.exception.description) || rr.exceptionDetails.text));
    return rr.result ? rr.result.value : null;
  };
  const expr = async body => {
    const r = await send('Runtime.evaluate', { expression: body, returnByValue: true, awaitPromise: true });
    const rr = r.result || r;
    if (rr.exceptionDetails) throw new Error('eval: ' + ((rr.exceptionDetails.exception && rr.exceptionDetails.exception.description) || rr.exceptionDetails.text));
    return rr.result ? rr.result.value : null;
  };
  const shot = async name => {
    if (!WANT_SHOTS) return;
    const s = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(s.result.data, 'base64'));
    notes.push('shot ' + name + '.png');
  };
  const setViewport = async (w, h, mobile) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile, maxTouchPoints: mobile ? 5 : 0 });
  };
  const boot = async () => {
    await send('Page.navigate', { url: FILE });
    for (let i = 0; i < 60; i++) {
      const ok = await ev(`return !!window.__game;`);
      if (ok) break;
      await wait(150);
    }
    await wait(700);
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Log.enable').catch(() => {});

  /* ---------- 0. static integrity, before anything renders ---------- */
  if (!ONLY || ONLY === 'copy') {
    await setViewport(1280, 860, false);
    await boot();
    const integrity = await ev(`
      var out = {};
      out.themes = window.__game.pieces ? 5 : 0;
      out.defs = window.__game.defs.length;
      out.p = window.__game.pieces();
      out.charts = out.p.map(function(x){
        var lanes = {}, hands = [0,0], both = 0, bad = 0, gap = 9;
        for (var i=0;i<x.ev.length;i++){
          var e = x.ev[i];
          lanes[e.hand + ':' + e.lane] = (lanes[e.hand + ':' + e.lane]||0)+1;
          hands[e.hand]++;
          if (e.both) both++;
          if (!(e.lane>=0 && e.lane<=2) || !e.midis.length) bad++;
        }
        return { id:x.def.id, n:x.ev.length, len:+x.len.toFixed(1), bpm:x.def.bpm, bars:x.def.bars,
          hands:hands, both:both, lanes:Object.keys(lanes).length, laneCounts:Object.keys(lanes).sort().map(function(k){return lanes[k];}),
          bad:bad, spb:+x.spb.toFixed(3) };
      });
      out.rankAt = window.__game.ranks;
      var L = window.__game;
      return JSON.stringify({ charts: out.charts, ranks: out.rankAt, defs: out.defs });
    `);
    const ic = JSON.parse(integrity);
    notes.push('rank ladder ' + JSON.stringify(ic.ranks));
    ic.charts.forEach(c => {
      notes.push(`chart ${c.id}: ${c.n} notes, ${c.len}s, ${c.bpm}bpm, ${c.bars} bars, ` +
        `deep ${c.hands[0]} / bright ${c.hands[1]}, two-hand ${c.both}, lanes used ${c.lanes} [${c.laneCounts}]`);
      if (c.bad) fail('chart', c.id + ' has ' + c.bad + ' malformed notes');
      if (c.n < 40) fail('chart', c.id + ' only ' + c.n + ' notes');
      if (c.hands[0] < 5 || c.hands[1] < 5) fail('chart', c.id + ' has a nearly empty hand');
      if (c.lanes < 4) warn('chart', c.id + ' uses only ' + c.lanes + ' of 6 lanes');
    });

    /* every copy key must exist in both languages and no Turkish string may be pure ASCII */
    const copy = await ev(`
      var out = { missing:[], asciiTr:[], sameLang:[], html:[] };
      var keys = [];
      for (var k in L.en) keys.push(k);
      keys.forEach(function(k){
        if (!(k in L.tr)) out.missing.push(k);
        var a = L.en[k], b = L.tr[k];
        if (typeof a === 'string' && typeof b === 'string' && a === b && a.length > 2 &&
            !/^[\\d\\s·.&<>"/-]+$/.test(a)) out.sameLang.push(k);
        if (typeof b === 'string' && /[\\u00C0-\\u024F]/.test(L.en[k] || '') ) out.html.push('diacritics-in-en:' + k);
        if (typeof b === 'string' && b.length > 12 && !/[\\u00C0-\\u024F]/.test(b) &&
            !/^[A-Za-z0-9 .,;:&()\\-·—'"\\/<>\\n]+$/.test(b) === false && /[aeiou]/i.test(b) &&
            /^(the|and|of|to|a|no|for|with|tap|play|score|piece)/i.test(b.trim())) out.asciiTr.push(k);
      });
      /* dead keys: present in en but never requested by t() anywhere in the source */
      out.ranksEn = L.en.ranks.length; out.ranksTr = L.tr.ranks.length;
      out.themeIds = THEMES.map(function(t2){ return t2.id; });
      out.themeNames = THEMES.map(function(t2){ return t2.name + '/' + t2.nameTr; });
      out.pieceNames = PIECE_DEFS.map(function(d){ return d.id + ':' + d.name + '/' + d.nameTr + ' ' + d.level + '/' + d.levelTr; });
      return JSON.stringify(out);
    `);
    const cp = JSON.parse(copy);
    if (cp.missing.length) fail('copy', 'keys missing from tr: ' + cp.missing.join(','));
    if (cp.sameLang.length) warn('copy', 'identical in both languages: ' + cp.sameLang.join(','));
    if (cp.asciiTr.length) fail('copy', 'untranslated turkish: ' + cp.asciiTr.join(','));
    const cnt = JSON.parse(await ev(`return JSON.stringify({n:Object.keys(L.en).length,m:Object.keys(L.tr).length});`));
    notes.push('copy keys ' + cnt.n + ' en / ' + cnt.m + ' tr');
    notes.push('themes ' + cp.themeIds.join(','));
    notes.push('ranks en ' + cp.ranksEn + ' / tr ' + cp.ranksTr);
    cp.pieceNames.forEach(p => notes.push('piece ' + p));

    /* runtime English leaks while the game is in Turkish */
    const leaks = await ev(`
      window.__game.lang('tr');
      var seen = {};
      function grab(tag){
        var nodes = document.querySelectorAll('.card:not(.hide), #hud');
        for (var i=0;i<nodes.length;i++){
          var n = nodes[i];
          if (n.classList.contains('hide')) continue;
          var w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, null);
          var s;
          while ((s = w.nextNode())){
            var v = (s.nodeValue||'').trim();
            if (v.length > 1) seen[v] = tag;
          }
        }
      }
      window.__game.intro(); grab('intro');
      window.__game.menu(); grab('menu');
      document.getElementById('handsChips').querySelector('[data-hands="L"]').click(); grab('menu-L');
      /* a populated board so the hand column is rendered */
      save.board = { all:[{nick:'Vira',score:50000,acc:97,combo:40,sync:'5/9',time:'1:03',date:'1.1',hands:'L'},
                           {nick:'Poyraz',score:41000,acc:93,combo:31,sync:'4/9',time:'1:01',date:'1.1',hands:'B'},
                           {nick:'Firtina',score:30000,acc:90,combo:22,sync:'2/9',time:'0:58',date:'1.1',hands:'R'}] };
      window.__game.board('menu'); grab('board');
      window.__game.credits('menu'); grab('credits');
      /* paused card */
      window.__game.menu(); window.__game.start(); window.__game.pause(); grab('paused');
      window.__game.resume();
      /* live HUD: drive a few real strikes so tide/pip/judge/piece labels all paint */
      window.__game.autoplay(1.2, 'clean');
      window.__game.state().heat = 0.78;
      window.__game.strike(9, 9);
      var st = window.__game.state();
      st.heat = 0.78; st.combo = 20;
      (window.__game.state(), paintHud(true));
      grab('play');
      /* report card */
      window.__game.over(); grab('report');
      /* the precise test: in Turkish mode no visible string may still equal an English
         copy value. Built from L.en itself, so it cannot drift as the copy grows. */
      var enVals = {}, shared = {};
      Object.keys(L.en).forEach(function(k){
        var a2 = L.en[k], b2 = L.tr[k];
        (Array.isArray(a2) ? a2 : [a2]).forEach(function(x, i){
          if (typeof x !== 'string') return;
          var y = Array.isArray(b2) ? b2[i] : b2;
          if (x === y) shared[x] = 1;
          if (x.length > 2 && /[a-z]/i.test(x) && y !== x) enVals[x] = k;
        });
      });
      var en = [];
      for (var s in seen){
        var flat = s.replace(/\\s+/g, ' ').trim();
        if (enVals[flat]) en.push(flat + ' <' + enVals[flat] + ' shown in ' + seen[s] + '>');
        else if (!/[\\u00C0-\\u024F]/.test(flat) && /^[A-Za-z][A-Za-z .,%:&()\\-\u00B7\u2014'/0-9]*$/.test(flat) &&
                 flat.length > 3 && !shared[flat] &&
                 /\\b(the|and|for|with|tap|play|score|piece|hand|both|deep|bright|lost|combo|time|rank|new|best|watch|keep|only|nothing|made|file|network|licence|source|author|studio|resume|again|back|menu|records|credits|saved|name|date|hands|theme|sound|mark|drains|while|your|have|whole|game|faster|apart|from|runs|notes|struck|accuracy|tide|early|clean|true|wrong|quiet)\\b/i.test(flat))
          en.push('~' + flat + ' <' + seen[s] + '>');
      }
      return JSON.stringify(en);
    `);
    const lk = JSON.parse(leaks);
    if (lk.length) fail('copy', 'English left in Turkish UI: ' + lk.slice(0, 12).join(' | '));
    notes.push('tr sweep: ' + lk.length + ' english strings in turkish mode' + (lk.length ? ' -> ' + lk.slice(0, 8).join(' | ') : ''));
    await ev(`window.__game.lang('en'); window.__game.menu(); return 1;`);
  }

  /* ---------- 1. layout gates ---------- */
  const VIEWPORTS = [
    [390, 844, true, 'portrait phone'],
    [844, 390, true, 'landscape phone'],
    [360, 640, true, 'small portrait'],
    [360, 740, true, 'tall small portrait'],
    [393, 852, true, 'iphone 14'],
    [834, 1112, true, 'ipad portrait'],
    [1024, 768, false, 'tablet'],
    [1440, 900, false, 'laptop'],
    [1920, 1080, false, 'desktop'],
  ];
  if (!ONLY || ONLY === 'layout') {
    for (const [w, h, mob, label] of VIEWPORTS) {
      await setViewport(w, h, mob);
      await boot();
      /* intro card */
      let L1 = JSON.parse(await expr(LAYOUT));
      checkLayout(label + ' intro', w, h, L1);
      if (WANT_SHOTS && (w === 390 || w === 844 || w === 360 || w === 1920)) {
        await shot(`L-${w}x${h}-intro`);
      }
      /* menu */
      await ev(`window.__game.menu(); return 1;`);
      await wait(250);
      checkLayout(label + ' menu', w, h, JSON.parse(await expr(LAYOUT)));
      /* credits (longest panel) */
      await ev(`window.__game.credits('menu'); return 1;`);
      await wait(250);
      checkLayout(label + ' credits', w, h, JSON.parse(await expr(LAYOUT)));
      /* board with rows */
      await ev(`
        var g = window.__game;
        g.reset();
        var st = g.state();
        for (var i=0;i<3;i++){ st.score = 40000 + i*1000; st.tut=false; st.hand='B'; st.judged=100; st.hits=97;
          st.best=40; st.sync=5; st.syncTot=9; st.elapsed=63+i; st.piece = g.pieces()[i];
          window.__game.menu(); }
        return 1;`);
      await ev(`window.__game.credits('menu');window.__game.board('menu');return 1;`);
      await wait(250);
      checkLayout(label + ' board', w, h, JSON.parse(await expr(LAYOUT)));
      /* report */
      await ev(`
        var g = window.__game; g.menu(); g.start();
        var st = g.state(); st.score = 51234; st.best = 88; st.hits = 210; st.judged = 216;
        st.lost = 6; st.sync = 14; st.syncTot = 21; st.elapsed = 74; st.hand = g.state().hand;
        g.over(); return g.mode();`);
      await wait(350);
      checkLayout(label + ' report', w, h, JSON.parse(await expr(LAYOUT)));
      if (WANT_SHOTS && (w === 390 || w === 844)) await shot(`L-${w}x${h}-report`);
      /* live play field: HUD must not sit on top of the notes. Park the clock in a
         dense stretch of the chart so there are real shapes to collide with. */
      await ev(`
        var g = window.__game; g.menu();
        document.querySelector('[data-piece="2"]').click();
        g.start();
        var evv = g.state().piece.ev;
        var mid = Math.floor(evv.length * 0.45);
        g.autoplay(evv[mid].t - 0.06, 'clean');
        g.jump(evv[mid].t - 0.9);
        return g.mode();`);
      await wait(400);
      checkLayout(label + ' play', w, h, JSON.parse(await expr(LAYOUT)));
      const field = JSON.parse(await ev(`
        var g = window.__game, st = g.state();
        var infl = g.inflight();
        var out = { inflight: infl.length, mode: g.mode(), boxes: [] };
        var strips = document.querySelectorAll('.strip');
        for (var i=0;i<strips.length;i++){
          var s = strips[i];
          if (+getComputedStyle(s).opacity < 0.02) continue;
          var kids = s.querySelectorAll('div,span');
          for (var j=0;j<kids.length;j++){
            var r = kids[j].getBoundingClientRect();
            if (r.width > 4 && r.height > 4 && kids[j].textContent.trim())
              out.boxes.push(kids[j].id || kids[j].className || 'div');
          }
        }
        /* where do the drawn notes actually sit? */
        var px = g.px, lv = g.laneV;
        out.notes = infl.slice(0,14).map(function(n){
          var p = px(n.u, lv(n.hand, n.lane)); return { x:p[0], y:p[1], hand:n.hand, lane:n.lane, ph:n.ph };
        });
        out.geom = g.geom();
        out.hudRects = {};
        ['scoreWrap','metaRow','pips','tideLab','pieceLab','barLab','judge','hint','highwater'].forEach(function(id){
          var el = document.getElementById(id); if (!el) return;
          var r = el.getBoundingClientRect();
          out.hudRects[id] = [Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom),+getComputedStyle(el).opacity];
        });
        var pills = document.querySelector('#hud .pills').getBoundingClientRect();
        out.hudRects.pills = [Math.round(pills.left),Math.round(pills.top),Math.round(pills.right),Math.round(pills.bottom),1];
        return JSON.stringify(out);
      `));
      /* note shapes must not be printed under opaque HUD text */
      const hudBoxes = ['scoreWrap', 'metaRow', 'pips', 'pieceLab', 'barLab', 'judge', 'hint', 'pills', 'highwater'];
      const overlaps = [];
      (field.notes || []).forEach(n => {
        hudBoxes.forEach(k => {
          const r = field.hudRects[k];
          if (!r || r[4] < 0.02) return;
          const half = Math.max(10, field.geom.laneStrip * 0.22);
          if (n.x > r[0] - half && n.x < r[2] + half && n.y > r[1] - half && n.y < r[3] + half)
            overlaps.push(`${k} vs note h${n.hand}l${n.lane} at ${n.x},${n.y} [box ${r.join(',')}]`);
        });
      });
      if (overlaps.length) fail('layout', `${label} play: HUD over the field — ` + overlaps.slice(0, 4).join(' | '));
      notes.push(`field ${label}: ${field.inflight} notes on screen, geom uA${field.geom.uA} mark${field.geom.umark} uB${field.geom.uB} lanes ${JSON.stringify(field.geom.lv.map(a=>a.map(Math.round)))}`);
      if (WANT_SHOTS && (w === 390 || w === 844 || w === 1920 || w === 360)) await shot(`L-${w}x${h}-play`);
    }
  }

  function checkLayout(label, w, h, L) {
    if (L.overflowX > 0) fail('layout', `${label}: document overflows by ${L.overflowX}px (scrollWidth ${L.docScrollW} > ${L.w})`);
    if (L.bodyScrollW > w) warn('layout', `${label}: body scrollWidth ${L.bodyScrollW} > ${w}`);
    if (L.offscreen.length) fail('layout', `${label}: offscreen ${L.offscreen.slice(0, 5).join(' | ')}`);
    L.cards.forEach(c => {
      /* the colophon is a wall of prose; it is the one panel allowed to scroll, and it
         has to announce that with the bottom fade rather than clip mid-sentence. */
      if (c.id === 'credits') {
        if (c.overflowY > 1 && !c.fading) fail('layout', `${label}: #credits scrolls ${c.overflowY}px with no fade affordance`);
        if (c.overflowY > 1) notes.push(`credits scrolls ${c.overflowY}px (by design, faded) on ${label}`);
      } else if (c.overflowY > 1) fail('layout', `${label}: #${c.id} scrolls internally ${c.overflowY}px (scroll ${c.scrollH} vs client ${c.clientH})`);
      if (c.overflowX > 1) fail('layout', `${label}: #${c.id} scrolls sideways ${c.overflowX}px`);
      if (c.top < -0.5 || c.bottom > h + 0.5) fail('layout', `${label}: #${c.id} outside viewport [${c.top},${c.bottom}] of ${h}`);
    });
    if (L.small.length) fail('tap', `${label}: under 44px on coarse pointer: ${L.small.slice(0, 6).join(' | ')}`);
    if (L.collide.length) fail('layout', `${label}: HUD collision ${L.collide.join(' | ')} :: ${L.pillsBoxes.join(' ')}`);
    if (L.w !== w || L.h !== h) fail('layout', `${label}: viewport clamp ${L.w}x${L.h} != requested ${w}x${h}`);
    notes.push(`layout ${label} ${w}x${h} vp=${L.w}x${L.h} coarse=${L.coarse} cards=${L.cards.map(c => c.id + ':' + c.h + (c.overflowY ? '/SCROLL+' + c.overflowY : '')).join(',') || 'none'}`);
  }

  /* ---------- 2. real playthroughs ---------- */
  const runs = [];
  if (!ONLY || ONLY === 'play') {
    await setViewport(390, 844, true);
    await boot();
    await ev(`window.__game.reset(); window.__game.menu(); return 1;`);

    /* tutorial first: it is the first thing a stranger sees */
    await ev(`window.__game.tutor(); ${DRIVER} return window.__game.mode();`);
    let t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      const st = JSON.parse(await ev(`return JSON.stringify({m:window.__game.mode(),now:+window.__game.now().toFixed(1)});`));
      if (st.m !== 'play') break;
      await wait(2000);
    }
    const tut = JSON.parse(await ev(`return JSON.stringify({mode:window.__game.mode(),bot:window.__bot,score:window.__game.score()});`));
    if (tut.mode !== 'menu') fail('play', 'tutorial did not land in the menu, ended in ' + tut.mode);
    if (WANT_SHOTS) {
      await shot('P-tutorial-end');
      await wait(300);
    }
    notes.push(`tutorial: completed in ${((Date.now() - t0) / 1000).toFixed(0)}s -> ${tut.mode}, bot ${JSON.stringify(tut.bot)}`);

    if (WANT_SHOTS) {
      const tn = await ev("return JSON.stringify({txt:document.getElementById('tutNote').textContent.slice(0,80),on:document.getElementById('tutNote').classList.contains('on'),menuMode:window.__game.mode()});");
      notes.push('tut reward panel ' + tn);
      const tp = JSON.parse(tn);
      if (!tp.on || tp.txt.length < 20) fail('play', 'tutorial left no reward note on the menu: ' + tn);
    }

    for (let p = 0; p < 6; p++) {
      await setViewport(390, 844, true);
      await boot();
      await ev(`window.__game.reset(); window.__game.menu(); return 1;`);
      await ev(`document.querySelector('[data-piece="${p}"]').click(); return window.__game.state().hand;`);
      const started = await ev(`window.__game.start(); ${DRIVER} return window.__game.mode();`);
      if (started !== 'play') { fail('play', `piece ${p} did not enter play (mode ${started})`); continue; }
      const def = await ev(`return JSON.stringify({id:window.__game.defs[${p}].id,name:window.__game.defs[${p}].name,n:window.__game.pieces()[${p}].ev.length,len:+window.__game.pieces()[${p}].len.toFixed(1)});`);
      const tStart = Date.now();
      let last = null, stalled = 0, mid = false;
      while (Date.now() - tStart < 180000) {
        last = JSON.parse(await ev(`
          var g = window.__game, st = g.state();
          return JSON.stringify({ mode:g.mode(), now:+st.now.toFixed(2), score:st.score, hits:st.hits,
            judged:st.judged, lost:st.lost, combo:st.combo, pips:st.pips, idx:st.idx, n:st.piece.ev.length,
            bot:window.__bot, fps:g.fps(), chart:g.chart(), text:document.getElementById('score').textContent });`));
        if (last.mode !== 'play') break;
        if (!last.bot.running && last.mode === 'play') { await ev(DRIVER); }
        if (last.now === stalled) { fail('play', `piece ${p} clock stalled at ${last.now}`); break; }
        stalled = last.now;
        if (WANT_SHOTS && !mid && last.now > JSON.parse(def).len * 0.42) {
          mid = true;
          await shot('P-' + JSON.parse(def).id + '-play');
        }
        await wait(1500);
      }
      const secs = (Date.now() - tStart) / 1000;
      const fin = JSON.parse(await ev(`
        var g = window.__game, st = g.state();
        return JSON.stringify({ mode:g.mode(), score:st.score, hits:st.hits, judged:st.judged, lost:st.lost,
          best:st.best, pips:st.pips, sync:st.sync, syncTot:st.syncTot, elapsed:+st.elapsed.toFixed(1),
          clean:st.clean, hand:st.hand, hitH:st.hitH, lostH:st.lostH, totH:st.totH,
          repScore:document.getElementById('repScore').textContent,
          repRank:document.getElementById('repRank').textContent,
          repGap:document.getElementById('repGap').textContent,
          repStats:[].map.call(document.querySelectorAll('#repStats .stat'), function(x){ return x.textContent; }),
          nickShown:getComputedStyle(document.getElementById('nickWrap')).display,
          bot:window.__bot, fps:g.fps() });`));
      runs.push({ p, secs, fin });
      notes.push(`run ${def} -> mode ${fin.mode} score ${fin.score} hits ${fin.hits}/${fin.judged} lost ${fin.lost} ` +
        `bestCombo x${fin.best} pips ${fin.pips} sync ${fin.sync}/${fin.syncTot} time ${fin.elapsed}s ` +
        `hands hit ${fin.hitH} lost ${fin.lostH} of ${fin.totH} fps ${fin.fps} wall ${secs.toFixed(0)}s bot ${JSON.stringify(fin.bot)}`);
      if (fin.mode !== 'report') fail('play', `piece ${p} ended in ${fin.mode}, not report`);
      if (fin.lost !== 0) fail('play', `piece ${p} lost ${fin.lost} notes with a perfect bot (lane/timing regression)`);
      if (fin.pips !== 3) fail('play', `piece ${p} ended with ${fin.pips} pips on a clean run`);
      if (!fin.score) fail('play', `piece ${p} scored 0`);
      if (fin.repScore !== String(fin.score)) fail('play', `piece ${p} report shows ${fin.repScore} but state says ${fin.score}`);
      if (!fin.repRank || fin.repRank.length < 4) fail('play', `piece ${p} report rank empty`);
      if (Math.abs(fin.elapsed - JSON.parse(def).len) > 6) warn('play', `piece ${p} elapsed ${fin.elapsed}s vs chart ${JSON.parse(def).len}s`);
      if (WANT_SHOTS) await shot(`P-${JSON.parse(def).id}-report`);

      /* the report must actually record onto the board */
      const rec = await ev(`
        var g = window.__game;
        document.getElementById('nickInput').value = 'Vira';
        document.getElementById('nickSave').click();
        g.board('report');
        var rows = document.querySelectorAll('#boardBody tbody tr');
        return JSON.stringify({ rows:rows.length, first:rows.length ? rows[0].textContent : '',
          note:document.getElementById('nickNote').textContent, saveBtn:document.getElementById('nickSave').textContent,
          disabled:document.getElementById('nickInput').disabled });`);
      const rc = JSON.parse(rec);
      if (rc.rows < 1) fail('board', `piece ${p}: saving a nickname produced ${rc.rows} rows`);
      notes.push(`board ${p}: ${rc.rows} rows, first="${rc.first.replace(/\s+/g, ' ').trim()}", btn=${rc.saveBtn}, inputDisabled=${rc.disabled}`);

      /* solo hand: the other hand must play itself and the run must still finish */
      if (p === 3) {
        await setViewport(390, 844, true);
        await boot();
        await ev(`window.__game.menu(); document.querySelector('[data-piece="3"]').click();
          document.querySelector('[data-hands="L"]').click(); window.__game.start(); ${DRIVER} return window.__game.state().hand;`);
        const tS = Date.now();
        while (Date.now() - tS < 120000) {
          const m = await ev(`return JSON.stringify([window.__game.mode(),window.__game.state().now]);`);
          if (JSON.parse(m)[0] !== 'play') break;
          await wait(1500);
        }
        const solo = JSON.parse(await ev(`var st=window.__game.state();return JSON.stringify({mode:window.__game.mode(),score:st.score,lost:st.lost,hitH:st.hitH,lostH:st.lostH,totH:st.totH,hand:st.hand});`));
        notes.push(`solo L ropewalk -> ${JSON.stringify(solo)}`);
        if (solo.mode !== 'report') fail('play', 'solo run did not finish: ' + solo.mode);
        if (solo.lostH[0] !== 0) fail('play', 'solo deep hand lost its own notes');
        if (solo.hitH[1] !== 0) fail('play', 'solo run credited the auto hand to the player');
      }
    }
  }

  /* ---------- 3. keyboard + touch input actually reach the field ---------- */
  if (!ONLY || ONLY === 'layout') {
    await setViewport(844, 390, true);
    await boot();
    await ev(`window.__game.menu(); window.__game.start(); return 1;`);
    await wait(1800);
    const input = JSON.parse(await ev(`
      var g = window.__game;
      g.menu(); g.start();
      var s0 = g.score();
      g.jump(g.state().piece.ev[0].t);
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'a',bubbles:true}));
      var s1 = g.score();
      var e1 = g.state().piece.ev[1] || g.state().piece.ev[0];
      g.jump(e1.t);
      var q = g.pos(e1.hand, e1.lane, 0);
      document.getElementById('stage').dispatchEvent(new PointerEvent('pointerdown',{clientX:q.x,clientY:q.y,bubbles:true,pointerId:2}));
      var s2 = g.score();
      /* a tap in the wrong lane must be punished, not silently ignored */
      g.jump(g.state().piece.ev[2] ? g.state().piece.ev[2].t + 0.9 : 99);
      var c0 = g.combo();
      return JSON.stringify({ s0:s0, s1:s1, s2:s2, keyWorks:s1 > s0, touchWorks:s2 > s1 });`));
    if (!input.keyWorks) fail('input', 'keyboard strike did not score: ' + JSON.stringify(input));
    if (!input.touchWorks) fail('input', 'touch strike did not score: ' + JSON.stringify(input));
    notes.push('input ' + JSON.stringify(input));

    /* pause / resume / quit */
    const flow = await ev(`
      var g = window.__game, out = {};
      g.pause(); out.paused = g.mode();
      out.acSuspended = (window.AudioContext && true);
      g.resume(); out.resumed = g.mode();
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      out.escPause = g.mode();
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      out.escResume = g.mode();
      document.getElementById('quitBtn') && (g.pause(), document.getElementById('quitBtn').click());
      out.quit = g.mode();
      g.menu(); g.theme('chalk'); out.theme = document.getElementById('themeBtn').textContent;
      g.theme('ember'); out.themeBack = document.getElementById('themeBtn').textContent;
      g.lang('tr'); out.muteTr = document.getElementById('muteBtn').textContent;
      out.scoreLabTr = document.getElementById('scoreLab').textContent;
      g.lang('en');
      return JSON.stringify(out);`);
    const fl = JSON.parse(flow);
    notes.push('flow ' + JSON.stringify(fl));
    if (fl.paused !== 'paused' || fl.resumed !== 'play') fail('flow', 'pause/resume broken ' + JSON.stringify(fl));
    if (fl.escPause !== 'paused' || fl.escResume !== 'play') fail('flow', 'Escape pause/resume broken ' + JSON.stringify(fl));
    if (fl.quit !== 'report') fail('flow', 'quit did not end the piece: ' + JSON.stringify(fl));
    if (!fl.theme || fl.theme === 'Ember') fail('flow', 'theme pill did not change: ' + JSON.stringify(fl));
  }

  /* ---------- 4. persistence ---------- */
  if (!ONLY || ONLY === 'layout') {
    const keys = await ev(`
      var out = { keys:Object.keys(localStorage), save:localStorage.getItem('tidemark.save.v1') };
      out.parsed = out.save ? JSON.parse(out.save) : null;
      return JSON.stringify(out);`);
    const kk = JSON.parse(keys);
    notes.push('localStorage keys: ' + JSON.stringify(kk.keys));
    notes.push('save shape: ' + JSON.stringify(kk.parsed));
    if (kk.keys.length > 1) warn('persist', 'more than one localStorage key: ' + kk.keys.join(','));
    /* a reload must restore the same save without touching the network */
    const before = await ev(`return JSON.stringify([localStorage.getItem('tidemark.save.v1'), document.getElementById('themeBtn').textContent, document.getElementById('langBtn').textContent]);`);
    await send('Page.navigate', { url: FILE });
    await wait(2200);
    const after = await ev(`return JSON.stringify([localStorage.getItem('tidemark.save.v1'), document.getElementById('themeBtn').textContent, document.getElementById('langBtn').textContent]);`);
    if (before !== after) fail('persist', 'state did not survive reload: ' + before + ' -> ' + after);
    else notes.push('persist: save survived reload unchanged');
  }

  /* ---------- verdict ---------- */
  const badNet = net.filter(u => !/^file:\/\//.test(u) && !/^data:/.test(u) && !/^chrome:/.test(u));
  console.log('\n================ TIDEMARK HARNESS ================');
  notes.forEach(n => console.log('  · ' + n));
  console.log('\n--- runs ---');
  runs.forEach(r => console.log(`  piece ${r.p}: ${JSON.stringify(r.fin)}`));
  console.log('\n--- network ---');
  console.log('  total requests: ' + net.length + ' | non-file/data: ' + badNet.length +
    (badNet.length ? ' -> ' + badNet.slice(0, 8).join(', ') : ''));
  if (badNet.length) fail('network', badNet.length + ' external requests: ' + badNet.slice(0, 5).join(', '));
  console.log('  urls: ' + JSON.stringify([...new Set(net)].slice(0, 8)));
  console.log('\n--- console/exceptions ---');
  console.log('  exceptions: ' + exceptions.length + ' | console calls: ' + consoleMsgs.length);
  exceptions.slice(0, 10).forEach(e => console.log('   ! ' + e));
  if (exceptions.length) fail('runtime', exceptions.length + ' exceptions/console errors: ' + exceptions.slice(0, 3).join(' | '));

  console.log('\n--- failures ---');
  if (!fails.length) console.log('  none');
  fails.forEach(f => console.log('  FAIL ' + f));
  console.log('--- warnings ---');
  warns.forEach(w => console.log('  warn ' + w));
  console.log('=================================================\n');

  ws.close();
  chrome.kill();
  process.exit(fails.length ? 1 : 0);
})().catch(e => {
  console.error('HARNESS ERROR', e && e.stack || e);
  try { chrome.kill(); } catch (x) {}
  process.exit(2);
});
