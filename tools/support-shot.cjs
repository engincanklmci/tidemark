/* TIDEMARK support kartının gerçek kanıtı: menüden açılıyor, çift dilli, itch.io'ya gidiyor,
   360px'de taşırmıyor, dokunma hedefi >=44px, geri/Escape menüye dönüyor, ve hiçbir ağ isteği
   çıkmıyor. Headless Chrome + CDP, sayfa hedefine bağlı. Her iddia burada ölçülür; README'de değil.
   node tools/support-shot.cjs            (PORT, VPS, OUT ortam değişkenleriyle çalışır)
*/
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FILE = 'file://' + path.join(ROOT, 'index.html');
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const PORT = +(process.env.PORT || 9472);
const OUT = process.env.OUT || path.join(os.tmpdir(), 'tmsup');
const UDD = path.join(os.tmpdir(), 'tmsup-chrome-' + PORT);
const SLUG = process.env.SLUG || 'tidemark';
const HREF = 'https://engincanklmci.itch.io/' + SLUG;
const WANT = (process.env.VPS || 'phone-360,phone-390,phone-land,desktop').split(',');

const CHROME = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
].find(p => fs.existsSync(p));
if (!CHROME) { console.error('Chrome bulunamadı'); process.exit(2); }

fs.rmSync(UDD, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const chrome = cp.spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${UDD}`,
  '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars',
  '--autoplay-policy=no-user-gesture-required', 'about:blank',
], { stdio: 'ignore' });

const wait = ms => new Promise(r => setTimeout(r, ms));
const F = [];
const ok = (c, label, extra) => { if (!c) F.push(label + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); };
const shots = [];

(async () => {
  /* The PAGE endpoint carries Runtime/Page; /json/version is the browser one and has neither. */
  let url = null;
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
      const t = await r.json();
      url = t.webSocketDebuggerUrl;
      if (url) break;
    } catch (e) {}
    await wait(250);
  }
  if (!url) throw new Error('chrome başlamadı');
  const ws = new WebSocket(url);
  await new Promise(res => ws.addEventListener('open', res));

  let id = 0;
  const pending = new Map();
  const external = [];
  const errors = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Network.requestWillBeSent') {
      const u = m.params.request.url;
      if (!/^(file|data|about):/.test(u)) external.push(u);
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push(String((d.exception || {}).description || d.text || '').split('\n')[0]);
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push('console: ' + (m.params.args || []).map(a => a.value || a.description).join(' '));
    }
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const send = (method, params = {}, ms = 20000) => new Promise(res => {
    const i = ++id;
    const to = setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ __timeout: true }); } }, ms);
    pending.set(i, m => { clearTimeout(to); if (m.error) console.log('CDP', method, JSON.stringify(m.error)); res(m); });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', {
      expression: '(function(){try{' + expr + '}catch(e){return JSON.stringify({__err:String(e.message||e)})}})()',
      returnByValue: true, awaitPromise: true });
    if (r.__timeout) return { __err: 'evaluate timed out' };
    const inner = r.result || {};
    if (inner.exceptionDetails) return { __err: String((inner.exceptionDetails.exception || {}).description || '').split('\n')[0] };
    const v = inner.result ? inner.result.value : null;
    try { return JSON.parse(v); } catch (e) { return v; }
  };
  /* A real value, not a stringified one: ev() wraps in JSON, so plain reads go through json(). */
  const raw = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    return r.result && r.result.result ? r.result.result.value : null;
  };
  const shot = async name => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    if (r.result && r.result.data) {
      const p = path.join(OUT, name + '.png');
      fs.writeFileSync(p, Buffer.from(r.result.data, 'base64'));
      shots.push(p);
    }
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');

  const VPS = {
    'phone-360': [360, 640, 2], 'phone-390': [390, 844, 3],
    'phone-land': [844, 390, 3], 'desktop': [1440, 900, 1],
  };
  const rows = [];

  /* Taps go through the element's own .click(): Input.dispatchTouchEvent silently produced no
     events in one harness config, and a green run built on dead events proves nothing. */
  const tap = async elId => await ev(`
    var b=document.getElementById(${JSON.stringify(elId)});
    if(!b) return JSON.stringify({__err:'yok'});
    b.click(); return JSON.stringify({mode:window.__game.mode()});`);

  for (const name of WANT) {
    const [w, h, dpr] = VPS[name];
    const touch = dpr > 1;
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: touch });
    await send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
    await send('Page.navigate', { url: FILE });
    await send('Page.bringToFront');
    await wait(700);
    for (let i = 0; i < 40; i++) { if (await raw('!!window.__game')) break; await wait(150); }
    await ev('try{localStorage.clear()}catch(e){}return 1');
    await send('Page.navigate', { url: FILE });
    await wait(700);
    for (let i = 0; i < 40; i++) { if (await raw('!!window.__game')) break; await wait(150); }

    /* the menu has to be on screen before its action row means anything */
    await ev('window.__game.menu(); return 1');
    await wait(250);

    const btn = await ev(`
      var b=document.getElementById('supportBtn');
      if(!b) return JSON.stringify({btn:false});
      var r=b.getBoundingClientRect(), cs=getComputedStyle(b);
      var m=document.getElementById('menu'), de=document.documentElement;
      return JSON.stringify({btn:true,label:b.textContent.trim(),
        w:Math.round(r.width),h:Math.round(r.height),vis:cs.display!=='none',
        inMenu:!!(m&&m.contains(b)), row:!!(b.parentNode&&b.parentNode.classList.contains('acts')),
        siblings:b.parentNode?b.parentNode.children.length:0,
        menuOvf:Math.max(0,de.scrollWidth-window.innerWidth),
        menuScrolls:m.scrollHeight>m.clientHeight+1,
        menuFits:(function(){var c=m.getBoundingClientRect();return c.top>=-1&&c.bottom<=window.innerHeight+1})()});`);
    ok(btn && btn.btn, name + ': menüde Support butonu yok', btn);
    ok(btn && btn.vis, name + ': Support butonu görünmüyor', btn);
    ok(btn && btn.inMenu, name + ': Support butonu menü kartının dışında', btn);
    ok(btn && btn.row && btn.siblings === 5, name + ': Support butonu aksiyon satırına eklenmedi', btn && btn.siblings);
    ok(btn && btn.h >= (touch ? 44 : 28), name + ': Support butonu dokunma hedefinin altında', btn && btn.h);
    ok(btn && btn.menuOvf === 0, name + ': butonla birlikte menü yatay taşıyor', btn && btn.menuOvf);
    ok(btn && !btn.menuScrolls, name + ': beşinci buton menü kartını kaydırmaya zorladı', btn);
    ok(btn && btn.menuFits, name + ': menü kartı ekrandan taşıyor', btn);
    await shot(name + '-menu');

    /* open it with a real click on the real control */
    const opened = await tap('supportBtn');
    ok(opened && opened.mode === 'support', name + ': Support butonu kartı açmadı', opened);

    const open = await ev(`
      var c=document.getElementById('support'), a=document.getElementById('supLink');
      var de=document.documentElement, cr=c.getBoundingClientRect();
      var els=c.querySelectorAll('a,button'); var min=1e9, labels=[];
      for(var i=0;i<els.length;i++){ var r=els[i].getBoundingClientRect();
        if(r.width&&r.height) min=Math.min(min,Math.round(Math.min(r.width,r.height)));
        labels.push(els[i].textContent.trim()); }
      var cs=getComputedStyle(c);
      return JSON.stringify({
        mode:window.__game.mode(),
        visible:cs.display!=='none' && !c.classList.contains('hide'),
        menuHidden:document.getElementById('menu').classList.contains('hide'),
        openCards:[].map.call(document.querySelectorAll('.card:not(.hide)'),function(x){return x.id}),
        title:document.getElementById('supTitle').textContent.trim(),
        body:document.getElementById('supBody').textContent.trim(),
        note:document.getElementById('supNote').textContent.trim(),
        href:a.getAttribute('href'), target:a.getAttribute('target'), rel:a.getAttribute('rel'),
        linkText:a.textContent.trim(), label:document.getElementById('supportBtn').textContent.trim(),
        isAnchor:a.tagName==='A',
        srcLeak:[].map.call(document.querySelectorAll('[src],[srcset],[poster]'),function(n){
          return ['src','srcset','poster'].filter(function(at){
            var v=n.getAttribute(at); return v&&v.indexOf('itch.io')>=0; }).join('+');
        }).filter(Boolean),
        ovfX:Math.max(0,de.scrollWidth-window.innerWidth),
        fits:cr.top>=-1 && cr.bottom<=window.innerHeight+1,
        top:Math.round(cr.top), bottom:Math.round(cr.bottom),
        cardScrolls:c.scrollHeight>c.clientHeight+1, scrollH:c.scrollHeight, clientH:c.clientHeight,
        minTap:min===1e9?0:min, labels:labels,
        linkH:Math.round(a.getBoundingClientRect().height),
        linkW:Math.round(a.getBoundingClientRect().width),
        underline:getComputedStyle(a).textDecorationLine
      });`);
    ok(open && !open.__err, name + ': kart okunamadı', open);
    if (!open || open.__err) { rows.push({ vp: name, error: open }); continue; }

    ok(open.visible, name + ': Support kartı görünmüyor', open.mode);
    ok(open.mode === 'support', name + ': MODE support değil', open.mode);
    ok(open.menuHidden, name + ': menü kapanmadı (iki kart birlikte açık)', open.openCards);
    ok(open.openCards.length === 1 && open.openCards[0] === 'support',
      name + ': ekranda birden çok kart var', open.openCards);
    ok(open.isAnchor, name + ': bağış bağlantısı <a> değil (src tuzağı)', open.linkText);
    ok(open.href === HREF, name + ': href yanlış', open.href);
    ok(open.target === '_blank', name + ': target=_blank değil', open.target);
    ok(/noopener/.test(open.rel || '') && /noreferrer/.test(open.rel || ''),
      name + ': rel noopener noreferrer eksik', open.rel);
    ok(open.srcLeak.length === 0, name + ': itch.io bir kaynak niteliğinde', open.srcLeak);
    ok(open.ovfX === 0, name + ': yatay taşma', open.ovfX);
    ok(open.fits, name + ': kart ekrandan taşıyor', [open.top, open.bottom, h]);
    ok(!open.cardScrolls, name + ': kart içinde kendi kaydırma çubuğu', [open.scrollH, open.clientH]);
    ok(open.minTap >= (touch ? 44 : 28), name + ': kart içi dokunma hedefi 44px altı', open.minTap);
    ok(open.linkH >= (touch ? 44 : 28), name + ': bağlantı yüksekliği 44px altı', open.linkH);
    ok(open.body.length > 60, name + ': bağış metni boş', open.body);
    ok(!!open.title && !!open.note, name + ': başlık veya altnot boş');
    ok(/itch\.io/i.test(open.linkText), name + ': bağlantı metninde itch.io geçmiyor', open.linkText);
    ok(open.underline === 'none', name + ': bağlantı çizgili (buton dilinden kopuk)', open.underline);

    await shot(name + '-support-en');

    /* the language control is the real one in the HUD: switching while the card is on screen
       has to repaint the card, not just the chrome behind it */
    const langTap = await ev(`
      var en={label:document.getElementById('supportBtn').textContent.trim(),
        title:document.getElementById('supTitle').textContent.trim(),
        body:document.getElementById('supBody').textContent.trim(),
        note:document.getElementById('supNote').textContent.trim(),
        backLabel:document.getElementById('supBack').textContent.trim(),
        link:document.getElementById('supLink').textContent.trim()};
      document.getElementById('langBtn').click();
      var c=document.getElementById('support'), a=document.getElementById('supLink');
      var cr=c.getBoundingClientRect(), de=document.documentElement;
      var tr={label:document.getElementById('supportBtn').textContent.trim(),
        title:document.getElementById('supTitle').textContent.trim(),
        body:document.getElementById('supBody').textContent.trim(),
        note:document.getElementById('supNote').textContent.trim(),
        backLabel:document.getElementById('supBack').textContent.trim(),
        link:a.textContent.trim(), href:a.getAttribute('href'),
        mode:window.__game.mode(), open:!c.classList.contains('hide'),
        ovfX:Math.max(0,de.scrollWidth-window.innerWidth),
        fits:cr.top>=-1&&cr.bottom<=window.innerHeight+1,
        scrolls:c.scrollHeight>c.clientHeight+1, docLang:document.documentElement.lang};
      document.getElementById('langBtn').click();
      var back={title:document.getElementById('supTitle').textContent.trim(),
        body:document.getElementById('supBody').textContent.trim(),
        backLabel:document.getElementById('supBack').textContent.trim(),
        link:document.getElementById('supLink').textContent.trim(),
        lang:document.documentElement.lang};
      return JSON.stringify({en:en,tr:tr,back:back});`);
    ok(langTap && langTap.tr && !langTap.__err, name + ': dil okunamadı', langTap);
    let langBack = null;
    if (langTap && langTap.tr) {
      const same = ['title', 'body', 'note', 'link', 'backLabel'].filter(k => langTap.tr[k] === langTap.en[k]);
      ok(same.length === 0, name + ': çevirisi yapılmamış support alanı', same);
      ok(/^back|geri/i.test(langTap.en.backLabel || ''), name + ': geri butonu etiketi beklenmedik', langTap.en.backLabel);
      ok(/geri/i.test(langTap.tr.backLabel || ''), name + ': TR geri butonu çevrilmemiş', langTap.tr.backLabel);
      ok(langTap.tr.open && langTap.tr.mode === 'support', name + ': dil değişince kart kapandı', langTap.tr.mode);
      ok(/destekle|stüdyo/i.test(langTap.tr.title), name + ': TR başlık yanlış', langTap.tr.title);
      ok(/itch/i.test(langTap.tr.link), name + ': TR bağlantı metninde itch yok', langTap.tr.link);
      ok(langTap.tr.body.length > 60, name + ': TR bağış metni boş', langTap.tr.body);
      ok(langTap.tr.note.length > 10, name + ': TR altnot boş', langTap.tr.note);
      ok(langTap.tr.href === HREF, name + ': TR href değişti', langTap.tr.href);
      ok(langTap.tr.ovfX === 0, name + ': TR kartta yatay taşma', langTap.tr.ovfX);
      ok(langTap.tr.fits, name + ': TR kart ekrandan taşıyor');
      ok(!langTap.tr.scrolls, name + ': TR kartta kendi kaydırma çubuğu');
      ok(langTap.back.title === langTap.en.title && langTap.back.body === langTap.en.body &&
        langTap.back.link === langTap.en.link && langTap.back.backLabel === langTap.en.backLabel,
        name + ': EN’a dönüş kartı eski metne döndürmedi', langTap.back);
      ok(langTap.back.lang === 'en', name + ': EN’a dönüş html lang’ı bırakmadı', langTap.back.lang);
      ok(langTap.tr.docLang === 'tr', name + ': TR dil değişimi html lang’ı taşımıyor', langTap.tr.docLang);

      /* the entry button is behind the card, so its proof is the walk a player makes: switch the
         language on the open card, come back to the menu, and the row has to read Turkish — then
         the same trip in the other direction */
      langBack = await ev(`
        document.getElementById('langBtn').click();
        document.getElementById('supBack').click();
        var m=document.getElementById('menu'), c=document.getElementById('support');
        var out={labelTr:document.getElementById('supportBtn').textContent.trim(),
          mode:window.__game.mode(), menu:!m.classList.contains('hide'),
          supportHidden:c.classList.contains('hide')};
        document.getElementById('supportBtn').click();
        out.cardTitle=document.getElementById('supTitle').textContent.trim();
        out.cardOpen=!document.getElementById('support').classList.contains('hide');
        document.getElementById('langBtn').click();
        out.cardTitleEn=document.getElementById('supTitle').textContent.trim();
        document.getElementById('supBack').click();
        out.labelEn=document.getElementById('supportBtn').textContent.trim();
        out.mode2=window.__game.mode();
        return JSON.stringify(out);`);
      ok(langBack && !langBack.__err, name + ': dil dönüşü okunamadı', langBack);
      if (langBack && !langBack.__err) {
        ok(/Destek/i.test(langBack.labelTr), name + ': menüye dönünce buton TR olmadı', langBack.labelTr);
        ok(langBack.mode === 'menu' && langBack.menu && langBack.supportHidden,
          name + ': TR kartı Back ile kapanmadı', langBack);
        ok(/destekle|stüdyo/i.test(langBack.cardTitle) && langBack.cardOpen,
          name + ': TR kartı tekrar açılamadı', langBack.cardTitle);
        ok(langBack.cardTitleEn === langTap.en.title, name + ': açık kart EN’a dönerken boyanmadı',
          [langBack.cardTitleEn, langTap.en.title]);
        ok(langBack.labelEn === langTap.en.label, name + ': EN’a dönüş butonu döndürmedi', langBack.labelEn);
        ok(langBack.mode2 === 'menu', name + ': sonunda menüde kalınmadı', langBack.mode2);
      }
    }

    /* the TR card is the taller copy, so it is the one that gets the shutter on a phone */
    if (name === 'phone-360' || name === 'phone-390') {
      await ev("window.__game.lang('tr'); document.getElementById('supportBtn').click(); return 1");
      await wait(250);
      await shot(name + '-support-tr');
      await ev("window.__game.lang('en'); return 1");
      await wait(200);
    }

    const back = await tap('supBack');
    const backState = await ev(`
      return JSON.stringify({mode:window.__game.mode(),
        menu:!document.getElementById('menu').classList.contains('hide'),
        hidden:document.getElementById('support').classList.contains('hide'),
        cardOpen:document.body.classList.contains('cardOpen')});`);
    ok(back && back.mode === 'menu' && backState.menu && backState.hidden,
      name + ': Back menüye döndürmüyor', [back, backState]);

    await tap('supportBtn');
    await ev("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})); return 1");
    const esc = await ev(`
      return JSON.stringify({mode:window.__game.mode(),
        hidden:document.getElementById('support').classList.contains('hide'),
        menu:!document.getElementById('menu').classList.contains('hide')});`);
    ok(esc && esc.mode === 'menu' && esc.hidden && esc.menu, name + ': Escape kartı kapatmıyor', esc);

    /* the path a player actually walks: play a piece, read the report, leave it — the Support
       call has to still be there and still work. A card that only opens on a cold load is a mockup. */
    await ev(`
      window.__game.reset(); window.__game.lang('en');
      document.querySelector('[data-piece="0"]').click();
      window.__game.start(); return window.__game.mode();`);
    const playing = await raw('window.__game.mode()');
    ok(playing === 'play', name + ': parça başlamadı', playing);
    const afterRun = await ev('window.__game.over(); return window.__game.mode();');
    ok(afterRun === 'report', name + ': tur raporda bitmedi', afterRun);
    const afterState = await ev(`
      var c=document.getElementById('support'), m=document.getElementById('menu');
      return JSON.stringify({openCards:[].map.call(document.querySelectorAll('.card:not(.hide)'),function(x){return x.id}),
        supportHidden:c.classList.contains('hide'), menuHidden:m.classList.contains('hide')});`);
    ok(afterState.openCards.length === 1 && afterState.openCards[0] === 'report',
      name + ': raporda iki kart birlikte açık', afterState);
    const toMenu = await tap('repMenu');
    ok(toMenu && toMenu.mode === 'menu', name + ': rapordan menüye dönülemedi', toMenu);
    const lateTap = await tap('supportBtn');
    ok(lateTap && lateTap.mode === 'support', name + ': bir turdan sonra Support açılamadı', lateTap);
    const lateState = await ev(`
      var de=document.documentElement, c=document.getElementById('support'), cr=c.getBoundingClientRect();
      return JSON.stringify({ovfX:Math.max(0,de.scrollWidth-window.innerWidth),
        fits:cr.top>=-1&&cr.bottom<=window.innerHeight+1,
        scrolls:c.scrollHeight>c.clientHeight+1,
        openCards:[].map.call(document.querySelectorAll('.card:not(.hide)'),function(x){return x.id})});`);
    ok(lateState.ovfX === 0 && lateState.fits && !lateState.scrolls && lateState.openCards.length === 1,
      name + ': tur sonrası kartta taşma', lateState);
    await shot(name + '-support-after-run');
    await tap('supBack');

    rows.push({ vp: name, w, h, dpr, en: open.label, tr: (langBack && langBack.labelTr) || null,
      minTap: open.minTap, linkH: open.linkH, linkW: open.linkW, ovfX: open.ovfX, fits: open.fits,
      cardH: open.clientH, scrollH: open.scrollH, href: open.href, menuScrolls: btn.menuScrolls });
  }

  /* ---- static guarantees, independent of any viewport ---- */
  const inSrc = (SRC.match(/(?:^|[\s(])(?:src|srcset|poster)\s*=\s*["'][^"']*itch\.io/gim) || []);
  ok(inSrc.length === 0, 'bağış bağlantısı bir kaynak niteliğinde duruyor (ağ isteği açar)', inSrc.slice(0, 3));
  ok(SRC.includes(HREF), 'href kaynakta yok');
  const hrefLines = SRC.split('\n').filter(l => l.includes(HREF));
  ok(hrefLines.length === 1, 'bağış bağlantısı birden fazla yerde tanımlı', hrefLines.length);
  ok(hrefLines.every(l => /href="/.test(l) && !/(?:^|[\s(])(?:src|srcset|poster)\s*=/.test(l)),
    'bağış bağlantısı href dışında bir nitelikte duruyor', hrefLines.map(s => s.trim()));
  const anchorHrefs = (SRC.match(/<a\b[^>]*href\s*=\s*["'][^"']*["']/gim) || []);
  const extAnchors = anchorHrefs.filter(a => /https?:\/\//i.test(a));
  ok(extAnchors.length === 1 && /supLink/.test(extAnchors[0]),
    'dışa giden tek <a> supLink değil', extAnchors);
  ok((SRC.match(/url\(\s*["']?[^)]*itch\.io/gi) || []).length === 0, 'css url() itch.io çekiyor');
  const ids = (SRC.match(/\bid="([A-Za-z0-9_-]+)"/g) || []).map(s => s.split('"')[1]);
  const dup = Array.from(new Set(ids.filter((v, i) => ids.indexOf(v) !== i)));
  ok(dup.length === 0, 'tekrarlanan DOM id', dup);
  ok(/var MODE = "intro";\s*\/\*[^*]*support/.test(SRC), 'MODE yorum listesinde support yok');
  const hideLists = (SRC.match(/hide\(ui\.intro\);/g) || []).length;
  const hideSupport = (SRC.match(/hide\(ui\.support\)/g) || []).length;
  ok(hideSupport >= 6, 'kart kapatma listeleri support’ı saymıyor', { hideLists, hideSupport });
  const supKeys = ['supportBtn', 'supTitle', 'supBody', 'supLink', 'supNote'];
  const enBlock = SRC.slice(SRC.indexOf('var L = {'), SRC.indexOf('\ttr:{'));
  const trBlock = SRC.slice(SRC.indexOf('\ttr:{'), SRC.indexOf('var lang = save.lang'));
  supKeys.forEach(k => {
    ok(enBlock.includes(k + ':'), 'EN sözlükte ' + k + ' yok');
    ok(trBlock.includes(k + ':'), 'TR sözlükte ' + k + ' yok');
  });

  /* dictionary parity for every key, measured in the live page */
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: FILE });
  await wait(700);
  for (let i = 0; i < 40; i++) { if (await raw('!!(window.__game && window.L)')) break; await wait(150); }
  const dict = await ev(`
    var en=L.en, tr=L.tr, miss=[], ident=[];
    function flat(o,pre){ var out={}; for (var k in o){ var v=o[k];
      if (v && typeof v==='object'){ var sub=flat(v,pre+k+'.'); for (var s in sub) out[s]=sub[s]; }
      else out[pre+k]=typeof v==='string'?v:JSON.stringify(v); } return out; }
    var fe=flat(en,''), ft=flat(tr,'');
    for (var k in fe) if (!(k in ft)) miss.push('tr:'+k);
    for (var k2 in ft) if (!(k2 in fe)) miss.push('en:'+k2);
    var proper=/upstate|engincanklmci|MIT|TIDEMARK|KEYRING|github/i;
    for (var k3 in fe) if (k3 in ft && fe[k3]===ft[k3] && String(fe[k3]).length>1 &&
      !proper.test(fe[k3]) && !/^[A-Z0-9 .·×&%#:_\\/()-]+$/.test(fe[k3])) ident.push(k3);
    var sup=['supportBtn','supTitle','supBody','supLink','supNote'].filter(function(k){ return fe[k]===ft[k]; });
    return JSON.stringify({count:Object.keys(fe).length, miss:miss, ident:ident.slice(0,8), supIdent:sup});`);
    ok(dict && !dict.__err, 'sözlük okunamadı', dict);
  if (dict && !dict.__err) {
    ok(dict.miss.length === 0, 'bir dilde eksik sözlük anahtarı', dict.miss);
    ok(dict.ident.length === 0, 'EN ve TR aynı kullanıcı metnini taşıyor', dict.ident);
    ok(dict.supIdent.length === 0, 'support alanları çevrilmemiş', dict.supIdent);
  }

  ok(errors.length === 0, 'sayfada istisna / konsol hatası', errors.slice(0, 4));
  ok(external.length === 0, 'sayfa dışarı istek attı (zero-network iddiası kırıldı)', external.slice(0, 4));

  console.log(JSON.stringify(rows, null, 1));
  console.log('sözlük anahtarı:', dict && dict.count, 'eksik:', dict && dict.miss.length,
    'EN=TR:', dict && dict.ident.length ? dict.ident.join(',') : 0);
  console.log('harici istek:', external.length ? external.slice(0, 5) : 'yok');
  console.log('ekran görüntüleri:');
  shots.forEach(p => console.log('  ' + p));
  console.log('\nHATALAR:', F.length ? F.join(' ;; ') : 'yok');
  ws.close(); chrome.kill();
  process.exit(F.length ? 1 : 0);
})().catch(e => { console.error('FAIL', e.message); chrome.kill(); process.exit(1); });
