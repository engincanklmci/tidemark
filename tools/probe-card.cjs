/* throwaway: dump the vertical budget of a card so trim targets are measured, not guessed */
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const FILE = 'file://' + path.join(ROOT, 'index.html');
const PORT = Number(process.env.PORT || 9477);
const UDD = path.join(os.tmpdir(), 'tm-probe-' + PORT);
fs.rmSync(UDD, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${UDD}`,
  '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let t = null;
  for (let i = 0; i < 80 && !t; i++) { await wait(250); try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`).then(x => x.json()); t = r.find(x => x.type === 'page'); } catch (e) {} }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const pend = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
  const send = (method, params) => new Promise(res => { const n = ++id; pend.set(n, res); ws.send(JSON.stringify({ id: n, method, params: params || {} })); });
  const ev = async body => { const r = await send('Runtime.evaluate', { expression: '(function(){' + body + '})()', returnByValue: true, awaitPromise: true }); return r.result.result.value; };
  await send('Page.enable'); await send('Runtime.enable');
  const W = Number(process.argv[2] || 844), H = Number(process.argv[3] || 390);
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate', { url: FILE });
  for (let i = 0; i < 60; i++) { if (await ev('return !!window.__game')) break; await wait(150); }
  await wait(600);
  const which = process.argv[4] || 'menu';
  await ev(`var g=window.__game; g.menu(); ${which === 'report' ? "g.start(); var st=g.state(); st.score=51234;st.best=88;st.hits=210;st.judged=216;st.lost=6;st.sync=14;st.syncTot=21;st.elapsed=74; g.over();" : ''} ${which === 'credits' ? "g.credits('menu');" : ''} ${which === 'board' ? "g.board('menu');" : ''} ${which === 'intro' ? "g.intro();" : ''} return 1;`);
  await wait(400);
  console.log(await ev(`
    var c = document.querySelector('.card:not(.hide)');
    var cs = getComputedStyle(c);
    var out = [c.id + ' client ' + c.clientHeight + ' scroll ' + c.scrollHeight + ' maxH ' + cs.maxHeight + ' pad ' + cs.padding + ' display ' + cs.display + ' cols ' + cs.gridTemplateColumns];
    function walk(n, depth){
      for (var i=0;i<n.children.length;i++){
        var k = n.children[i], r = k.getBoundingClientRect();
        if (!r.height) continue;
        var st = getComputedStyle(k);
        out.push(Array(depth+1).join('  ') + (k.tagName.toLowerCase() + (k.id?'#'+k.id:'') + (k.className&&typeof k.className==='string'?'.'+k.className.trim().split(/\\s+/).join('.'):'')) + ' h' + Math.round(r.height) + ' mt' + st.marginTop + ' mb' + st.marginBottom + ' lh' + st.lineHeight + ' fs' + st.fontSize);
        if (depth < 2) walk(k, depth+1);
      }
    }
    walk(c, 1);
    return out.join('\\n');`));
  ws.close(); chrome.kill();
})().catch(e => { console.log('ERR', e.message); chrome.kill(); process.exit(1); });
