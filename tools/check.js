#!/usr/bin/env node
/* Run-through of the built app in a headless browser. Not part of the app: it needs Node and Playwright.

   node tools/check.js             every part, a few side by side
   node tools/check.js tempo       one part (the names are in PARTS at the end)

   Serves the repository root on a free port, drives the app at several phone sizes and exits non-zero on any failure.
   Rebuild first (python3 tools/build.py): this tests index.html and sw.js, not src/index.html. */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html':'text/html', '.js':'text/javascript', '.webmanifest':'application/manifest+json', '.png':'image/png', '.woff2':'font/woff2' };
let deploy = 0;   /* above 0, the server hands out a newer build: another cache name, and a mark on the page */
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if(p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if(!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ res.writeHead(404); res.end('not found'); return; }
  if(deploy && /^\/(sw\.js|index\.html)$/.test(p)){
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] });
    res.end(fs.readFileSync(f, 'utf8').replace("const CACHE = 'bwc-", "const CACHE = 'bwc-d" + deploy + '-').replace('<html ', '<html data-deploy="' + deploy + '" ')); return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

let failed = 0;
const ok = (cond, what) => { if(cond) console.log('  ok   ' + what); else { failed++; console.log('  FAIL ' + what); } };
const STORE = 'bwct.v2', DAY = 86400000;
const LV = { squat:'split', push:'decline', lunge:'walking', bridge:'single', back:'doorway', plank:'forearm', side:'side', pike:'pike', hinge:'sldl', row:'doorway', calf:'single', hollow:'tuck', rear:'angel' };
const IDS = { a:['squat', 'push', 'lunge', 'bridge', 'back', 'plank'], b:['side', 'pike', 'hinge', 'row', 'calf', 'hollow'] };
/* one saved session; reps is the same for every move, or a map by exercise */
const ses = (when, c, reps, more) => Object.assign({ ts:new Date(when).getTime(), c, dur:2300, rounds:3, hold:c === 'a' ? 40 : 20, rest:60, lv:Object.assign({}, LV), ids:IDS[c].slice(), partial:false,
  reps:Object.fromEntries(IDS[c].map(id => [id, Array.isArray(reps) ? (id === 'plank' ? [40, 40, 38] : id === 'hollow' ? [20, 20, 18] : reps.slice()) : (reps[id] || (id === 'plank' ? [40, 40, 38] : id === 'hollow' ? [20, 20, 18] : [9, 9, 9])).slice()])) }, more || {});
const saved = (h, s, w) => ({ s:Object.assign({ start:'strong', lv:Object.assign({}, LV), look:'full', lookV:1, figV:1, weekSet:1, week:{ body:(s && s.days) || 3, gym:0, ma:0, yoga:0, walk:0 } }, s || {}), h, w:w || {}, y:{} });   /* only bodyweight in the week, so that is what the start screen suggests */

/* A page with a clock that moves only when asked, so nothing depends on how busy the computer is. */
async function open(browser, url, o){
  const ctx = await browser.newContext(Object.assign({ viewport:{ width:o.w || 390, height:o.h || 844 }, serviceWorkers:o.sw ? 'allow' : 'block' }, o.ctx || {})), p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if(m.type() === 'error') p.errs.push(m.text()); });
  if(o.inset || o.side){ const c = await ctx.newCDPSession(p), b = o.inset || 0, s = o.side || 0; await c.send('Emulation.setSafeAreaInsetsOverride', { insets:{ bottom:b, bottomMax:b, left:s, leftMax:s, right:s, rightMax:s } }); }
  if(o.init) await p.addInitScript(o.init);
  const t0 = new Date(o.now || '2026-06-01T10:00:00');
  if(o.data || o.run) await p.addInitScript(([d, r]) => { if(!/^http/.test(location.href) || sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); if(d) localStorage.setItem('bwct.v2', JSON.stringify(d)); if(r) localStorage.setItem('bwct.run', JSON.stringify(r)); }, [o.data || null, o.run || null]);
  await p.clock.install({ time:new Date(t0.getTime() - 1000) }); await p.clock.pauseAt(t0); await p.goto(url); await p.clock.runFor(500);
  p.skip = async ms => { for(let t = 0; t < ms; t += 900) await p.clock.fastForward(Math.min(900, ms - t)); };   /* like wait, without drawing every frame */
  p.wait = ms => p.clock.runFor(ms); p.txt = id => p.textContent(id);
  p.tap = async (id, ms) => { await p.click(id); await p.wait(ms == null ? 1400 : ms); };   /* longer than the 1.2 seconds the main button stays shut after a step */
  p.tab = async v => { await p.click('#tab-' + (v === 'progress' ? 'log' : v)); await p.wait(100); if(v === 'progress'){ await p.click('#last .lnav [data-to="progress"]'); await p.wait(100); } };
  p.kind = async k => { await p.click('#kind-' + k); await p.wait(100); };
  p.store = k => p.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), k || STORE);
  p.run = async () => ((await p.store('bwct.run')) || {}).run;
  p.put = async fn => { const d = await p.store(); fn(d); await p.evaluate(d => localStorage.setItem('bwct.v2', JSON.stringify(d)), d); await p.reload(); await p.wait(500); };
  p.jump = async when => { await p.goto('about:blank'); await p.clock.pauseAt(new Date(when)); await p.goto(url); await p.wait(500); };   /* close the app and open it at another time */
  p.back = async () => { await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.wait(300); };
  p.inView = async id => { const r = await p.$eval(id, e => { const b = e.getBoundingClientRect(); return [b.top, b.bottom, innerHeight]; }); return r[0] >= 0 && r[1] <= r[2] + 0.5; };
  p.done = async name => { ok(p.errs.length === 0, (name || 'no console errors') + ' ' + p.errs.join(' | ')); await ctx.close(); };
  return p;
}
/* visible buttons of the timer panel that are cut off or lie under the tab bar */
const covered = p => p.evaluate(() => {
  const tabs = document.getElementById('tabs'), T = tabs.getBoundingClientRect(), fixed = getComputedStyle(tabs).position === 'fixed', end = fixed ? T.top : innerHeight;
  return [...document.querySelectorAll('#stage button, #stage label')].filter(b => b.offsetParent).filter(b => { const r = b.getBoundingClientRect(); return r.top < 0 || r.bottom > end + 0.5 || r.left < -0.5 || r.right > innerWidth + 0.5; }).map(b => (b.id || b.textContent) + ' ' + Math.round(b.getBoundingClientRect().bottom) + '>' + Math.round(end));
});
/* text in the panel under the contrast the size needs */
const faint = p => p.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently:true });
  const lum = d => { const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(d[0]) + 0.7152 * f(d[1]) + 0.0722 * f(d[2]); };
  const bad = [];
  document.querySelectorAll('#stage *').forEach(e => {
    if(!e.offsetParent || e.closest('.sr,button:disabled,[aria-hidden]') || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
    const st = getComputedStyle(e), up = []; for(let n = e; n; n = n.parentElement) up.unshift(getComputedStyle(n));
    cx.globalAlpha = 1; cx.fillStyle = '#fff'; cx.fillRect(0, 0, 1, 1); up.forEach(s => { cx.fillStyle = s.backgroundColor; cx.fillRect(0, 0, 1, 1); });
    if(e.id === 'awake' && document.documentElement.dataset.look === 'plain' && innerHeight > innerWidth){ cx.fillStyle = getComputedStyle(document.querySelector('#stage .top')).backgroundColor; cx.fillRect(0, 0, 1, 1); }   /* it lies over the band */
    const bg = lum(cx.getImageData(0, 0, 1, 1).data); cx.globalAlpha = up.reduce((o, s) => o * Number(s.opacity), 1); cx.fillStyle = st.color; cx.fillRect(0, 0, 1, 1); const fg = lum(cx.getImageData(0, 0, 1, 1).data);
    const c = (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05), px = parseFloat(st.fontSize), need = px >= 24 || px >= 18.66 && Number(st.fontWeight) >= 700 ? 3 : 4.5;
    if(c < need) bad.push((e.id || e.className || e.tagName) + ' "' + e.textContent.trim().slice(0, 16) + '" ' + c.toFixed(1));
  });
  return bad;
});

/* A whole session, and the screens around it, on one phone size. */
async function session(browser, url, w, h){
  console.log(`\n${w} x ${h}`);
  const p = await open(browser, url, { w, h, sw:1, now:'2026-06-01T23:40:00' }), { txt, tap, tab, wait, inView } = p;
  const s = async () => (await p.store()).s;
  ok(await p.isVisible('#startBox') && !(await p.isVisible('#go')), 'a first visit asks where you are starting, before anything else');
  ok(await p.$$eval('#startBox [data-start], #firstRestore', v => v.length === 4 && v.every(e => { const r = e.getBoundingClientRect(); return r.top >= 48 && r.bottom <= innerHeight && r.height >= 44; })), 'the three choices and Restore are all on the first screen');
  await p.click('#startBox [data-start="new"]'); await wait(100);
  let s0 = await s();
  ok(s0.lv.push === 'counter' && s0.lv.plank === 'knee' && s0.lv.pike === 'sofa' && s0.holds.a === 20 && !(await p.isVisible('#startBox')) && await inView('#go'), 'New to strength training sets the easiest levels with one tap');
  await tab('plan'); await p.click('#startBtn'); await wait(100); await p.click('#startBox [data-start="strong"]'); await wait(100); await p.click('#startBox [data-start="strong"]'); await wait(100);
  ok((await s()).lv.push === 'counter' && /Replace/.test(await txt('#startBox [data-start="strong"]')), 'later, setting starting levels asks first, and a bounced double tap does not replace them');
  await wait(600); await p.click('#startBox [data-start="strong"]'); await wait(100);
  s0 = await s(); ok(s0.lv.push === 'decline' && s0.lv.plank === 'forearm' && s0.holds.a === 40, 'a second tap sets the Trained levels');
  ok(await txt('#go') === 'Start workout' && await p.$$eval('#line li', v => v.length) === 6 && (await covered(p)).length === 0, 'the start screen shows the six moves of today, and the tab bar covers no button');
  await tab('plan');
  ok(await p.isVisible('#list') && !(await p.isVisible('#stage')) && !(await p.isVisible('#opts')), 'Plan tab shows the exercise list on its own');
  await p.evaluate(() => scrollTo(0, 50)); await tab('timer'); await tab('plan');
  ok(await p.evaluate(() => scrollY) === 50, 'a tab keeps its scroll position');
  await tab('timer');
  ok(await p.isVisible('#stage') && await p.isVisible('#days') && !(await p.isVisible('#list')), 'Timer tab shows the timer and the week');
  ok(await p.$eval('#stage', e => e.getBoundingClientRect().top) >= 48 && !(await p.isVisible('.brand')) && await p.evaluate(() => getComputedStyle(document.getElementById('tabs')).backdropFilter) === 'none', 'the top 48 px that iOS blurs stay empty on the Timer view, and nothing in the page is blurred');
  ok(await p.$$eval('#list select', v => v.length) === 6, 'six level pickers');
  for(const v of ['plan', 'log', 'progress', 'settings']){ await tab(v); await p.evaluate(() => scrollTo(0, 0)); ok(await p.evaluate(v => [...document.querySelectorAll('[data-v="' + v + '"] h2')].filter(e => e.offsetParent)[0].getBoundingClientRect().top, v) >= 48 && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), v + ' starts under the strip iOS blurs and does not scroll sideways'); }
  ok(await p.$$eval('#progBody .prow', v => v.length) === 12, 'Progress lists all twelve moves before the first session: ' + await p.$$eval('#progBody .prow', v => v.length));
  await tab('timer');

  await p.click('#go'); await p.click('#go'); await wait(1400);
  ok(await txt('#eyebrow') === 'Warm-up · 1 of 5', 'a double tap on Start does not skip the first warm-up move');
  await tap('#go'); await tap('#go');
  ok(await txt('#eyebrow') === 'Warm-up · 3 of 5', 'Next move goes through the warm-up one move at a time');
  await tap('#nextw');
  ok((await txt('#eyebrow')).startsWith('Round 1 of 3 · 1 of 6') && await txt('#go') === 'Done, start rest', 'Skip warm-up reaches the first set');
  await tap('#back'); ok(await txt('#eyebrow') === 'Warm-up · 3 of 5', 'and Back returns to the move it left'); await tap('#nextw');
  ok(await inView('#go') && await inView('#pause'), 'main button and Pause row are on screen during a set');
  const small = await p.$$eval('#stage button', bs => bs.filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.id));
  ok(small.length === 0, 'every timer button is at least 44 px tall ' + small.join(','));
  ok(/^Next: /.test(await txt('#nextUp')) && await txt('#aimT') === '8–12' && !(await p.isVisible('#rw')), 'the set screen shows the target and what comes next, and no counter');
  ok(await p.isVisible('#fig') && await p.evaluate(() => ['fgBody', 'fgLeg', 'fgArm'].every(id => /A/.test(document.getElementById(id).getAttribute('d')))) && await p.$eval('#fig', e => e.getBoundingClientRect().height) >= 60, 'the set screen shows the figure of the move, drawn with a body');
  await tap('#fig'); ok((await p.getAttribute('#show', 'class')).includes('solo') && await p.isVisible('#fig'), 'a tap on the figure does not hide it');

  // a set ends in a rest, where the reps are entered; bounced taps stay on the rest
  await p.click('#go'); await wait(600); await p.click('#go'); await wait(500); await p.click('#go'); await wait(1400);
  ok(/^Rest · next 2 of 6/.test(await txt('#eyebrow')) && await txt('#title') === 'Decline push-up' && (await p.run()).steps[(await p.run()).i].k === 'rest', 'Done starts the rest, and more taps within 1.2 seconds do not skip it');
  ok(await txt('#justT') === 'You did · Split squat' && await p.isVisible('#rw'), 'the rest asks for the reps just done');
  await tap('#repPlus', 100); ok((await p.run()).reps.squat[0] === 9, 'a tap on + in the rest changes the logged set');
  await tap('#repMinus', 100); await tap('#split', 100); await tap('#repMinus2', 100); await p.waitForTimeout(400);
  ok(await p.isVisible('#reps2') && await txt('#repUnit') === 'left' && await txt('#repUnit2') === 'right', 'L / R shows a counter for each side');
  ok(await p.evaluate(() => { const r = i => document.getElementById(i).getBoundingClientRect(), a = r('repN'), b = r('repN2'), u = r('repUnit'), in1 = r('repMinus').right <= a.left + 0.5 && a.right <= r('repPlus').left + 0.5; return Math.abs(a.top - b.top) < 3 && u.top >= a.bottom - 6 && in1 && r('repPlus2').right <= r('go').right + 0.5; }), 'the two counters line up, no number touches a button, and both fit the width');
  ok(await inView('#go') && await inView('#pause') && await p.evaluate(() => scrollY) === 0, 'main button and Pause row are on screen during a rest with two counters');
  let r = await p.run();
  ok(r.reps.squat[0] === 7 && r.lr.squat[0][0] === 8 && r.lr.squat[0][1] === 7, 'set saved as the weaker side, with both sides kept');

  // Easier then Harder is a no-op on logged reps; a skipped rest goes on where it was
  await p.skip(30000); const left = await txt('#digits');
  await tap('#go'); await tap('#back');
  ok(Math.abs(Number(left.split(':')[1]) - Number((await txt('#digits')).split(':')[1])) <= 3, 'Back to a skipped rest goes on where it was: ' + left + ' then ' + await txt('#digits'));
  await tap('#go'); await tap('#go');                  // push set done, rest before the lunge
  await tap('#back');                                  // back on the push set
  const before = JSON.stringify((await p.run()).reps);
  await tap('#easier'); await tap('#harder');
  ok(JSON.stringify((await p.run()).reps) === before && (await s()).lv.push === 'decline', 'Easier then Harder leaves logged reps and the level alone');

  // pause survives a step change; a double tap on Resume only resumes; two fast taps on Pause pause once
  await p.click('#pause'); await wait(80); await p.click('#pause'); await wait(600);
  ok(await txt('#clock') === 'Paused', 'a bounced tap on Pause leaves it paused');
  await tap('#back'); ok(await txt('#clock') === 'Paused' && await txt('#go') === 'Resume', 'Back while paused stays paused');
  await p.click('#go'); await p.click('#go'); await wait(1400);
  ok(await txt('#go') === 'Skip rest', 'double tap on Resume does not also skip the rest');
  await tap('#go'); await tap('#go');

  // skip an exercise for today (lunge is next)
  await p.click('#skipx'); await p.click('#skipx'); await wait(100);
  ok(/lunge/i.test(await txt('#title')), 'a bounced double tap on Skip does nothing');
  await wait(600); await tap('#skipx');
  ok(!/lunge/i.test(await txt('#title')), 'Skip, tapped twice, drops the exercise: next is ' + await txt('#title'));
  ok((await s()).lv.lunge === 'walking', 'skipping does not change the saved level');

  // reload mid-session, after midnight
  await p.jump('2026-06-02T00:20:00');
  ok(await txt('#go') === 'Resume' && await txt('#clock') === 'Paused', 'a reload resumes the session, paused');
  ok(await p.$$eval('#lastBody button', b => b.length) === 0, 'no advice buttons while a session runs');
  await tap('#go');

  // run the rest of the session: log sets, let timers run out
  let holdFixed = false;
  for(let i = 0; i < 80 && await txt('#go') !== 'Back to start'; i++){
    const g = await txt('#go');
    if(g === 'Skip rest' && !holdFixed && /^You held/.test(await txt('#justT'))){ holdFixed = true; await tap('#repMinus', 100); ok((await p.run()).reps.plank[0] === 35, 'a hold can be corrected in the rest after it, in fives'); await tap('#repPlus', 100); }
    if(g === 'Done, start rest' || g === 'Done, finish') await tap('#go'); else { await p.clock.fastForward(g === 'Skip rest' ? 61000 : 46000); await wait(400); }
  }
  ok(await txt('#eyebrow') === 'Circuit A done' && await p.isVisible('#res'), 'the session finishes on its own after the last plank');
  let d = await p.store(), e = d && d.h[0];
  ok(e && d.h.length === 1 && !e.partial && !e.light, 'one full session saved');
  ok(e && new Date(e.ts).getDate() === 1, 'filed under the day it started, not the day it ended');
  ok(e && e.reps.squat.length === 3 && e.reps.plank.every(v => v === 40) && e.rest === 60, 'reps for every round, full plank holds, rest time recorded');
  ok(e && e.skip && e.skip[0] === 'lunge' && e.lr && e.lr.squat, 'skip and per-side reps recorded');
  ok(await p.store('bwct.run') === null, 'the in-progress copy is removed at the end');
  ok(/skipped/.test(await txt('#lastBody')), 'Log shows the skipped exercise');
  const tot = Object.keys(e.reps).filter(k => k !== 'plank').reduce((n, k) => n + e.reps[k].reduce((x, y) => x + y, 0), 0);
  ok(await txt('#resN') === String(tot) && await p.$$eval('#facts li', v => v.length) <= 3 && !/fewer/.test(await txt('#stage')), 'the finish screen totals the reps, with at most three facts: ' + await txt('#facts'));
  await p.click('#feel button[data-f="3"]'); await wait(100);
  ok((await p.store()).h[0].feel === 3 && /felt hard/.test(await txt('#lastBody')), 'How did it feel is saved with the session');
  ok((await covered(p)).length === 0, 'the tab bar covers no button of the finish screen ' + (await covered(p)).join(', '));
  await tap('#toLog');
  ok(await p.evaluate(() => document.body.dataset.view) === 'log' && await p.isVisible('#lastBody'), 'Open Log goes to the session');
  await tab('timer'); await tap('#cool');
  ok(await txt('#eyebrow') === 'Cool-down · 1 of 4' && await txt('#go') === 'Next stretch' && await inView('#go'), 'Cool-down starts the first stretch');
  await tap('#go');
  for(let i = 0; i < 3; i++){ await p.clock.fastForward(46000); await wait(400); }
  ok(await txt('#eyebrow') === 'Cool-down done' && await txt('#resN') === String(tot) && (await p.store()).h.length === 1 && await p.store('bwct.run') === null, 'Cool-down ends on its own, saves nothing extra and shows the session again');
  ok(await p.$$eval('#progBody svg', v => v.length) === 6, 'Progress draws reps per week and a chart for each exercise done');
  ok(/1 session is not in a backup/.test(await txt('#bklast')), 'Backup shows what is not backed up');
  await tap('#go'); ok(await txt('#title') === 'Walk', 'past midnight, the day after strength suggests a walk'); await p.kind('body');
  ok(await txt('#go') === 'Start workout' && await txt('#title') === 'Circuit B' && (await s()).circ === 'b', 'Back to start, with the other circuit up next: ' + await txt('#title') + ', ' + await txt('#eyebrow'));
  ok(/1 of 3\s*strength/.test(await txt('#goals')) && await p.$$eval('#goals .s .pips i.on', n => n.length) === 1, 'This week counts the session');
  ok(await p.$('#lv-hollow') !== null && await p.$$eval('#list svg', v => v.length) === 6, 'circuit B has a figure for every exercise');

  // log: open, edit, note, month
  await tab('log');
  ok(await p.$$eval('#stats div', v => v.length) === 3 && (await txt('#stats')).startsWith('1session') && !/in a row/.test(await txt('#stats')), 'Log shows totals and no streak');
  await p.click('#histBody .hrow'); await wait(100);
  ok(await txt('#lastT') === 'Session' && /Back to the list/.test(await txt('#lastBody')), 'a session picked from the month opens');
  await p.click('#histBody .hrow'); await wait(100); ok(await txt('#lastT') === 'Log', 'and closes again');
  await p.click('.ses .ltools button:first-child'); await wait(200);
  await p.fill('#ed-note', 'left knee sore'); await p.fill('#ed-squat-0', '11'); await p.click('.ses .ltools button:first-child'); await wait(200);
  ok((await p.store()).h[0].reps.squat[0] === 11 && /11 · /.test(await txt('#lastBody')), 'Edit reps changes a saved number');
  ok((await p.store()).h[0].note === 'left knee sore' && /left knee sore/.test(await txt('#lastBody')) && /left knee sore/.test(await p.evaluate(() => window.bwcCsv())), 'a note is saved, shown and exported');
  ok((await p.evaluate(() => window.bwcCsv())).split('\r\n').length === 7, 'spreadsheet export has a row per exercise');
  ok(await p.$$eval('#cal .cd', v => v.length) === 30 && await p.$$eval('#cal .sq.on', v => v.length) === 1, 'Month shows the session on its day');

  // walks
  await tab('timer');
  ok(await txt('#walkT') === 'Walk today' && await p.isChecked('#walk-0') && await p.$$eval('#days .day[aria-pressed="true"]', v => v.length === 1 && v[0].classList.contains('today')), 'the walk choice opens on today, set to None');
  ok(await p.$$eval('#walkopt label', ls => ls.every(l => { const r = l.getBoundingClientRect(); return r.height >= 44 && r.width >= 44 && l.scrollWidth <= l.clientWidth; })), 'the walk choices are full-size buttons with their words in full');
  await p.click('#walk-30 + label'); await wait(200);
  ok((await p.store()).w['2026-06-02'] === 30 && /30 min/.test(await txt('#goals')) && (await txt('#days .today .wm')).startsWith('30'), 'one tap on 30 min logs a walk today');
  ok(await p.evaluate(() => { const d = document.querySelector('#days .today').getBoundingClientRect(), m = document.querySelector('#days .today .ci.on').getBoundingClientRect(); return Math.abs((d.left + d.right) / 2 - (m.left + m.right) / 2) <= 1; }), 'the mark sits in the middle of its day');
  await p.click('#walk-0 + label'); await wait(200);
  ok(Object.keys((await p.store()).w).length === 0 && await p.isChecked('#walk-0'), 'None takes the walk away');
  await p.click('#day-0'); await wait(100);
  ok(await txt('#walkT') === 'Walk on Mon 1' && Object.keys((await p.store()).w).length === 0 && await p.getAttribute('#day-0', 'aria-pressed') === 'true', 'tapping another day picks it and logs nothing');
  await p.click('#walk-45 + label'); await wait(200);
  ok((await p.store()).w['2026-06-01'] === 45 && /45 min/.test(await txt('#goals')) && (await txt('#day-0 .wm')).startsWith('45'), 'then 45 min logs the walk on that day');
  await p.back(); ok(await txt('#walkT') === 'Walk today' && await p.isChecked('#walk-0'), 'back in the app, the walk choice is for today again');

  // a longer session
  await tab('settings'); await p.click('#len-8 + label'); await tab('plan'); await p.click('#wk-body-p'); await p.click('#wk-body-p'); await wait(200);
  ok(await p.$$eval('#list select', v => v.length) === 8 && await p.$('#lv-push') !== null && /8 exercises/.test(await txt('#detail')), 'Exercises per round 8 adds two moves from the other circuit');
  ok(/of 5\s*strength/.test(await txt('#goals')) && await p.$$eval('#goals .s .pips i', n => n.length) === 5, 'Strength days a week changes the weekly target');
  await tab('timer'); await tap('#go'); await tap('#nextw');
  ok(await p.evaluate(() => getComputedStyle(document.getElementById('tabs')).position) === 'static', 'during a session the tabs move under the timer');
  ok((await txt('#eyebrow')).endsWith('1 of 8') && await p.$$eval('#rail div:first-child i', c => c.length) === 8, 'a longer session runs with 8 moves a round');
  await p.reload(); await wait(500);
  ok(await txt('#go') === 'Resume' && (await txt('#eyebrow')).endsWith('1 of 8'), 'and resumes with the same list after a reload');
  await tap('#go'); await tap('#end'); await tap('#end'); await tap('#go');
  await tab('settings'); await p.click('#len-6 + label'); await tab('plan'); await p.click('#weekB'); await p.click('#wk-body-m'); await p.click('#wk-body-m'); await wait(200);
  await tab('timer'); await p.kind('body'); await tap('#edit', 100); await p.click('#tc-a + label'); await wait(200); await tap('#edit', 100);

  // yoga
  await p.kind('yoga'); await tap('#go');
  ok(await txt('#eyebrow') === 'Yoga · 1 of 12' && await txt('#go') === 'Next pose' && await inView('#go') && await inView('#pause'), 'Yoga starts a 12-pose flow');
  await p.reload(); await wait(500);
  ok(await txt('#go') === 'Resume' && await txt('#eyebrow') === 'Yoga · 1 of 12', 'yoga resumes after a reload');
  for(let i = 0; i < 14 && await txt('#go') !== 'Back to start'; i++) await tap('#go');
  ok(Object.keys((await p.store()).y || {}).length === 0 && /not marked/.test(await txt('#detail')), 'yoga tapped through in a minute is not marked');
  await tap('#go'); await p.kind('yoga'); await tap('#go');
  for(let i = 0; i < 13 && await txt('#go') !== 'Back to start'; i++){ await p.clock.fastForward(61000); await wait(400); }
  ok(await txt('#eyebrow') === 'Yoga done' && Object.values((await p.store()).y || {})[0] >= 11 && /1\s*yoga/.test(await txt('#goals')), 'finished yoga is marked in This week');
  await tap('#go');

  // own moves, dark, sound, short warm-up, swap
  await tab('plan'); await p.click('#moves'); await p.selectOption('#mv-0', 'pike'); await wait(100);
  ok((await s()).custom.a[0] === 'pike' && await p.$('#mv-1') !== null && !(await p.$('#mv-5')), 'Change moves puts another move in a slot');
  await p.click('#movesStd'); await p.click('#moves'); await wait(100);
  ok(!(await s()).custom.a && await p.$('#lv-squat') !== null, 'Standard moves brings the list back');
  await tab('settings'); await p.click('#theme-dark + label'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(13, 21, 28)' && (await s()).theme === 'dark', 'Colours can be set to dark');
  await p.click('#theme-auto + label'); await p.click('#testSound'); await wait(100);
  ok(/two beeps/.test(await txt('#soundMsg')), 'Test sound says what to expect');
  await p.click('#warm-3 + label'); await wait(100); await tab('timer'); await p.kind('body');
  ok(/3 min warm-up/.test(await txt('#detail')), 'Warm-up can be 3 minutes');
  await tap('#go'); ok(await txt('#eyebrow') === 'Warm-up · 1 of 3', 'the short warm-up has three moves');
  await tap('#nextw'); await tap('#swapx');
  ok(await txt('#title') === 'Side lunge' && await txt('#swapx') === 'Swap back' && await inView('#go'), 'Swap trades the move for a similar one');
  await tap('#go'); await tap('#end'); await tap('#end');
  let hs = (await p.store()).h; const sw = hs[hs.length - 1];
  ok(hs.length === 2 && sw.partial && sw.reps.side[0] > 0 && sw.ids[0] === 'side', 'a swapped move is saved under its own name');
  ok(/1 of 3\s*strength/.test(await txt('#goals')), 'one set is not counted as a strength day');
  await tap('#go'); ok(await p.$('#lv-squat') !== null && !(await p.$('#lv-side')), 'the swap was for one session only');
  await tab('settings'); await p.click('#warm-5 + label'); await wait(100); await tab('log');
  const del = '.ses:not(.card ~ .none) .ltools button:last-child';
  await p.click(del); await wait(700); await p.click(del); await wait(200);
  ok((await p.store()).h.length === 1, 'the test session is deleted again');

  // timer styles: full-screen colour (the default), the plain panel and the card
  ok(await p.evaluate(() => document.documentElement.dataset.look) === 'full', 'Full is the timer style from the start');
  await tab('timer'); await p.kind('body'); await tap('#go'); await tap('#nextw'); await p.waitForTimeout(700);   /* real time: the colour fades in */
  ok(await p.evaluate(() => document.documentElement.dataset.fill) === 'work' && await p.evaluate(() => getComputedStyle(document.documentElement).backgroundColor === getComputedStyle(document.getElementById('go')).color), 'Full style: a set turns the whole page the work colour');
  if(h >= 760) ok(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1) && await inView('#tabs'), 'Full style: a tall phone shows the whole session on one screen, tabs included');
  await tab('plan');
  ok(await p.evaluate(() => !document.documentElement.dataset.fill && getComputedStyle(document.body).backgroundColor !== getComputedStyle(document.getElementById('tabs')).backgroundColor), 'Full style: other tabs keep the normal page colour');
  await tab('settings'); await p.click('#look-plain + label'); await wait(100); await tab('timer'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => { const st = getComputedStyle(document.getElementById('stage')), go = getComputedStyle(document.getElementById('go')), top = getComputedStyle(document.querySelector('#stage .top')); return !document.documentElement.dataset.fill && go.backgroundColor === top.backgroundColor && st.backgroundColor !== go.backgroundColor; }) && await inView('#pause'), 'Plain style: neutral panel, the phase colour on the band and the main button');
  await tap('#end'); await tap('#end'); await tap('#go');
  await tab('settings'); await p.click('#look-card + label'); await wait(100); await tab('timer');
  ok((await s()).look === 'card' && (await p.store()).h.length === 1 && await txt('#go') === 'Start workout', 'the Card style can be chosen, nothing saved from the try-out');
  await p.reload(); await wait(500);
  ok(await p.evaluate(() => document.documentElement.dataset.look) === 'card', 'a chosen style survives a reload');

  // offline, delete
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => 1)); await p.waitForTimeout(300);
  await p.context().setOffline(true); await p.reload(); await wait(500);
  await tab('log'); await p.click('#lastCard .hrow:has-text("Circuit A")'); await wait(100);   /* the yoga since is the newest, so the circuit is a row to open */
  ok(await txt('#go') === 'Start workout' && (await txt('#lastBody')).includes('skipped'), 'loads offline with its saved data');
  ok(await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('800 20px "Sofia Sans Extra Condensed"') && document.fonts.check('400 16px "Schibsted Grotesk"'); }), 'fonts load offline');
  const dl = '.ses:has-text("skipped") .ltools button:last-child'; await tab('log'); await p.click(dl); await p.click(dl); await wait(100);
  ok((await p.store()).h.length === 1, 'a bounced double tap on Delete session keeps the session');
  await wait(600); await p.click(dl); await wait(200);
  ok((await p.store()).h.length === 0 && !/skipped/.test(await txt('#lastBody')), 'Delete session, tapped twice, removes it');
  await p.done();
}

/* Every panel button on screen, readable text, and no scrolling, for each size, style and state. */
async function fits(browser, url, name, sizes, themes){
  console.log('\n' + name);
  const jobs = []; sizes.forEach(z => ['full', 'card', 'plain'].forEach(look => jobs.push({ z, look })));
  const one = async ({ z, look }) => {
    const [w, h, inset, side] = z, tag = w + 'x' + h + (side ? ' notch' : '') + ' ' + look, wide = w > h, dark = themes && look !== 'card';
    const hist = []; for(let i = 0; i < 7; i++) hist.push(ses(new Date(new Date('2026-05-11T10:00:00').getTime() + i * 2 * DAY), i % 2 ? 'b' : 'a', [9, 9, 8]));
    const p = await open(browser, url, { w, h, inset, side, now:'2026-06-01T10:00:00', ctx:{ reducedMotion:'reduce', colorScheme:dark ? 'dark' : 'light' }, data:saved(hist, { look, len:10, circ:'a' }) }), bad = [];
    const see = async (state, hold) => {
      await p.evaluate(() => scrollTo(0, 0));
      const c = wide && state === 'change today, 10 moves' ? [] : await covered(p); if(c.length) bad.push(state + ': cut off ' + c.join(', '));
      if(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) bad.push(state + ': scrolls sideways');
      if(hold && (wide || look === 'full' && h >= 760) && await p.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1)) bad.push(state + ': scrolls');
      if(state !== 'finish' && await p.evaluate(() => { const t = document.getElementById('title'); return t.scrollWidth > t.clientWidth + 1; })) bad.push(state + ': title cut');
      const f = await faint(p); if(f.length) bad.push(state + ': faint ' + f.join(', '));
      const s = await p.$$eval('#stage button', v => v.filter(b => b.offsetParent && (b.getBoundingClientRect().height < 43.5 || b.getBoundingClientRect().width < 43.5)).map(b => (b.id || b.textContent) + ' ' + Math.round(b.getBoundingClientRect().width) + 'x' + Math.round(b.getBoundingClientRect().height))); if(s.length) bad.push(state + ': small ' + s.join(', '));
    };
    await see('start, 10 moves'); await p.tap('#edit', 100); await see('change today, 10 moves'); await p.tap('#edit', 100);
    await p.put(d => { d.s.len = 6; }); await see('start');
    await p.tap('#edit', 100); await see('change today');
    for(const id of ['squat', 'push', 'lunge', 'back']) await p.tap('#line [data-id="' + id + '"]', 50);
    await p.click('#tr-1 + label'); await p.wait(100); await p.tap('#edit', 100); await p.tap('#go'); await see('warm-up', 1);
    await p.tap('#nextw'); await see('set', 1);   /* the longest name in both circuits */
    await p.tap('#go'); await p.wait(500); await see('rest', 1);
    if(!wide){ const f = await p.$eval('#fig', e => e.getBoundingClientRect().height); if(f < 48) bad.push('rest: figure only ' + Math.round(f) + ' px'); }
    await p.tap('#split', 100); await see('rest, two counters', 1);
    await p.tap('#pause', 500); await see('paused', 1); await p.tap('#pause', 500);
    await p.skip(48000); if(!(await p.evaluate(() => document.documentElement.dataset.soon))) bad.push('no last-ten-seconds colour'); await see('last ten seconds', 1);
    await p.tap('#go', 300); await see('get into position', 1); await p.wait(6000); await see('hold', 1);
    await p.skip(41000); await see('finish'); if(await p.txt('#go') !== 'Back to start') bad.push('did not finish');
    if(p.errs.length) bad.push(p.errs.join(' | '));
    ok(!bad.length, tag + ': every button on screen and readable in every state ' + bad.join(' ; ')); await p.context().close();
  };
  for(let i = 0; i < jobs.length; i += 3) await Promise.all(jobs.slice(i, i + 3).map(one));
}

/* The start screen: what today is, and changes for today only. */
async function today(browser, url){
  console.log('\ntoday');
  const at = async (now, h, s) => { const p = await open(browser, url, { now, data:saved(h, s) }), r = { eye:await p.txt('#eyebrow'), line:await p.txt('#today'), det:await p.txt('#detail'), s:(await p.store()).s, dl:await p.isVisible('#deload'), dt:await p.txt('#deloadT') }; await p.context().close(); return r; };
  let r = await at('2026-06-03T18:00:00', [ses('2026-06-03T08:00:00', 'a', [9, 9, 9])]); ok(r.eye === 'Done today' && /^Done for today\. Tomorrow: rest day\.$/.test(r.line), 'after a session: ' + r.line);
  r = await at('2026-06-06T10:00:00', [ses('2026-06-01T08:00:00', 'a', [9, 9, 9]), ses('2026-06-03T08:00:00', 'b', [9, 9, 9]), ses('2026-06-05T08:00:00', 'a', [9, 9, 9])]); ok(r.eye === 'Week done', 'week done: ' + r.line);
  r = await at('2026-06-04T10:00:00', [ses('2026-06-03T08:00:00', 'b', [9, 9, 9])]); ok(r.eye === 'Rest day' && /yesterday/.test(r.line), 'the day after: ' + r.line);
  r = await at('2026-06-05T10:00:00', [ses('2026-06-03T08:00:00', 'b', [9, 9, 9])]); ok(r.eye === 'Friday', 'a free day: ' + r.line);
  r = await at('2026-07-08T10:00:00', [ses('2026-06-03T08:00:00', 'b', [9, 9, 9])]); ok(r.eye === 'Welcome back' && /^2 rounds/.test(r.det) && (r.s.rounds === 3 || r.s.rounds == null), 'after five weeks away, 2 rounds for today only: ' + r.line);

  const p = await open(browser, url, { now:'2026-06-05T10:00:00', data:saved([ses('2026-06-01T08:00:00', 'b', [9, 9, 9]), ses('2026-06-03T08:00:00', 'a', { squat:[8, 8, 8] })], { circ:'a' }) }), { txt, tap } = p;
  const was = (await p.store()).s;
  await tap('#edit', 100); await tap('#line [data-id="squat"]', 100); await p.click('#tr-1 + label'); await p.wait(100);
  ok(await txt('#line [data-id="squat"]') === 'Put back', 'a move left out can be put back');
  await tap('#edit', 100); ok(/^1 round of 5 exercises · 3 min warm-up · 1 left out/.test(await txt('#detail')), 'Change today: ' + await txt('#detail'));
  await tap('#go'); await tap('#nextw'); ok(await txt('#eyebrow') === 'Round 1 of 1 · 1 of 5', 'the session runs with what was chosen');
  await p.reload(); await p.wait(500); ok(await txt('#eyebrow') === 'Round 1 of 1 · 1 of 5', 'and keeps it over a reload'); await tap('#go');
  for(let i = 0; i < 30 && await txt('#go') !== 'Back to start'; i++){ if(/^Done/.test(await txt('#go'))) await tap('#go'); else { await p.clock.fastForward(await txt('#go') === 'Skip rest' ? 61000 : 46000); await p.wait(400); } }
  const d = await p.store(), e = d.h[d.h.length - 1];
  ok(e.light === 'short' && e.rounds === 1 && !e.reps.squat && !e.partial && d.s.circ === 'b', 'saved as a short session, and the other circuit is next');
  ok(Object.keys(was.lv).every(k => was.lv[k] === d.s.lv[k]) && d.s.rounds === 3 && d.s.len === 6 && d.s.warm === 5 && !Object.keys(d.s.custom).length, 'no setting changed');
  ok(await p.$$eval('#nextBox [id^="up-"]', v => v.length) === 0, 'a short session gives no advice to change level');
  await tap('#go'); ok(!/left out/.test(await txt('#detail')) && /^3 rounds of 6/.test(await txt('#detail')), 'the next session is the usual one'); await p.done();

  const q = await open(browser, url, { now:'2026-12-20T10:00:00', data:saved([ses('2026-12-16T08:00:00', 'b', [9, 9, 9], { feel:3 }), ses('2026-12-18T08:00:00', 'a', [9, 9, 9], { feel:3 })]) });
  ok(await q.isVisible('#deload') && /felt hard/.test(await q.txt('#deloadT')), 'two hard sessions offer an easy week');
  await q.click('#deloadB'); await q.wait(100); ok((await q.store()).s.rounds === 2 && /easy week/.test(await q.txt('#detail')), 'an easy week sets 2 rounds');
  await q.jump('2026-12-21T10:00:00'); ok((await q.store()).s.rounds === 2, 'started on a Sunday, it covers the week after');
  await q.jump('2026-12-28T10:00:00'); ok((await q.store()).s.rounds === 3 && !(await q.isVisible('#deload')), 'and ends by itself on the Monday after that'); await q.done();
  const once = []; for(let i = 10; i > 0; i--) once.push(ses(new Date(new Date('2026-06-03T08:00:00').getTime() - i * 7 * DAY), i % 2 ? 'a' : 'b', [9, 9, 9]));
  r = await at('2026-06-05T10:00:00', once); ok(!r.dl, 'ten weeks with one session each do not offer an easy week');
}

/* What to change next, in one place, with Undo; and the charts. */
async function advice(browser, url){
  console.log('\nadvice');
  const top = { squat:[12, 12, 12], push:[15, 15, 15], lunge:[9, 9, 9], bridge:[9, 9, 9], back:[8, 8, 8], plank:[40, 40, 40] };
  const p = await open(browser, url, { w:430, h:873, inset:34, now:'2026-06-05T10:00:00', data:saved([ses('2026-06-01T08:00:00', 'b', { hollow:[20, 20, 20] }), ses('2026-06-03T08:00:00', 'a', top)], { holds:{ a:40, b:20 } }) }), { txt, wait } = p, s = async () => (await p.store()).s;
  ok(/3 moves are ready to move up/.test(await txt('#today')), 'the start screen says how many moves are ready: ' + await txt('#today'));
  await p.tab('log');
  ok((await p.$$eval('#nextBox [id^="up-"]', v => v.map(b => b.id))).sort().join() === 'up-hollow,up-plank,up-push,up-squat', 'each change is listed once');
  ok(/Decline close-grip push-up/.test(await txt('#nextBox')), 'after Decline comes the close-grip version, not the retired pike');
  const before = JSON.stringify([(await s()).lv, (await s()).holds]);
  await p.click('#applyAll'); await wait(100); let n = await s();
  ok(n.lv.squat === 'bulgarian' && n.lv.push === 'dclose' && n.lv.plank === 'taps' && n.holds.a === 20 && n.holds.b === 30 && n.lv.lunge === 'walking', 'one tap makes them all, in both circuits');
  ok(!(await p.$('#applyAll')) && !(await p.$('#nextBox [id^="up-"]')) && /Set for next time/.test(await txt('#nextBox')), 'and the list says they are set');
  await p.click('#undo'); await wait(100); n = await s(); ok(JSON.stringify([n.lv, n.holds]) === before && await p.$('#applyAll') !== null, 'Undo puts every level and hold back');
  await p.click('#up-squat'); await wait(100); ok((await s()).lv.squat === 'bulgarian' && (await s()).lv.push === 'decline', 'one change can be made alone');
  await p.tab('timer'); ok(!/undefined|NaN/.test(await txt('#today')), 'the start line follows: ' + await txt('#today')); await p.done();

  const one = async (h, st) => { const q = await open(browser, url, { now:'2026-06-20T10:00:00', data:saved(h, st) }); const r = { up:await q.$$eval('#nextBox [id^="up-"]', v => v.map(b => b.id)), box:await q.txt('#nextBox'), body:await q.txt('#lastBody'), svg:await q.$$eval('#progBody svg', v => v.length), prog:await q.txt('#progBody') }; r.bars = await q.$$eval('#progBody .prow', v => v.map(x => [x.querySelector('b').textContent, [...x.querySelectorAll('path.pb,path.po')].map(b => 34.5 - parseFloat(b.getAttribute('d').split('V')[1]))])); r.tall = await q.evaluate(() => { document.getElementById('tab-log').click(); document.querySelector('#last .lnav [data-to="progress"]').click(); return document.documentElement.scrollHeight; }); if(q.errs.length) ok(false, q.errs.join(' | ')); await q.context().close(); return r; };
  let r = await one([ses('2026-06-01T08:00:00', 'a', { squat:[0, 0, 7] })]); ok(!r.up.includes('up-squat'), 'one low round after two missed ones is no reason to step down');
  r = await one([ses('2026-06-01T08:00:00', 'a', { squat:[7, 6, 6] })]); ok(r.up.includes('up-squat') && /→ Squat/.test(r.box), 'under the range in every round offers the easier level');
  r = await one([ses('2026-06-01T08:00:00', 'a', { squat:[9, 6, 6] })]); ok(r.up.length === 1 && /rest 75 seconds/.test(r.box), 'reps that fall a lot offer a longer rest');
  const run4 = v => v.map((x, i) => ses('2026-06-0' + (1 + 2 * i) + 'T08:00:00', 'a', { squat:[x, x, x], push:[8 + i, 8, 8], lunge:[8 + i, 8, 8], bridge:[8 + i, 8, 8], back:[8 + i, 8, 8] }));
  r = await one(run4([9, 9, 8, 9])); ok((r.body.match(/No gain in four sessions/g) || []).length === 1 && r.body.split('lower each rep').length === 2, 'four sessions with no gain mark the move, and the tip is said once');
  r = await one(run4([8, 9, 11, 8])); ok(!/No gain/.test(r.body), 'a better session in between is a gain');
  r = await one([ses('2026-06-01T08:00:00', 'a', { squat:[9, 9, 9] }), ses('2026-06-03T08:00:00', 'a', { squat:[8, 0, 0] }, { partial:true, dur:300 })]); ok(/From .*1/.test(r.body), 'after a session ended early the advice comes from the last full one');
  const up = ses('2026-06-05T08:00:00', 'a', { squat:[6, 6, 6] }); up.lv.squat = 'bulgarian';
  r = await one([ses('2026-06-01T08:00:00', 'a', { squat:[11, 11, 11] }), ses('2026-06-03T08:00:00', 'a', { squat:[12, 12, 12] }), up], { lv:Object.assign({}, LV, { squat:'bulgarian' }) });
  const sq = r.bars.find(b => /Bulgarian/.test(b[0]))[1]; ok(sq.length === 3 && sq[2] > sq[1] && sq[1] > sq[0], 'a harder level with fewer reps still draws a taller bar');
  r = await one(run4([8, 9, 10, 11]).concat([ses('2026-06-10T08:00:00', 'b', [9, 9, 9])])); ok(r.svg === 13 && r.tall < 1800, 'Progress fits twelve charts and the weeks in ' + r.tall + ' px'); ok(/Since .*1/.test(r.prog) && /exercises stronger/.test(r.prog), 'and starts with what has changed');

  const both = ses('2026-06-01T08:00:00', 'a', [9, 9, 9]), two = ses('2026-06-03T08:00:00', 'b', { pike:[12, 12, 12] }); both.reps.pike = [12, 12, 12]; both.ids.splice(5, 0, 'pike');
  r = await one([both, two], { len:8 }); ok(r.up.filter(x => x === 'up-pike').length === 1 && r.body.split('Reached 12 in every round').length === 2, 'a move in both circuits gets its advice once, from the newer session');

  const old = ses('2026-06-01T08:00:00', 'a', { push:[12, 12, 12] }); old.lv.push = 'pike';
  const q = await open(browser, url, { now:'2026-06-03T10:00:00', data:saved([old], { circ:'a', lv:Object.assign({}, LV, { push:'pike' }) }) });
  ok(await q.$eval('#lv-push', e => e.value) === 'pike' && /Pike push-up/.test(await q.txt('#lastBody')), 'the retired push-up level still reads for someone who is on it');
  await q.tab('log'); await q.click('#up-push'); await q.wait(100); ok((await q.store()).s.lv.push === 'dclose' && !(await q.$('#lv-push option[value="pike"]')), 'and moves on to the new one');
  await q.tab('plan'); await q.click('#pc-a + label'); await q.wait(100);
  ok(await q.$('#lv-squat') !== null && (await q.store()).s.circ === 'a', 'Plan shows a circuit');
  await q.click('#pc-b + label'); await q.wait(100); ok(await q.$('#lv-hollow') !== null && await q.$$eval('#list svg', v => v.length) === 6 && (await q.store()).s.circ === 'a', 'Plan shows the other circuit without changing what is next');
  await q.selectOption('#lv-calf', 'both'); await q.wait(100); await q.click('#hold-30 + label'); await q.wait(100); let z = (await q.store()).s;
  ok(z.lv.calf === 'both' && z.holds.b === 30 && z.holds.a === 40, 'a level and a hold set there belong to that circuit');
  await q.click('#moves'); await q.selectOption('#mv-0', 'rear'); await q.wait(100); z = (await q.store()).s; ok(z.custom.b[0] === 'rear' && !z.custom.a, 'and so do its own moves'); await q.click('#moves');
  await q.click('#planNext'); await q.wait(100); ok((await q.store()).s.circ === 'b', 'Do circuit B next makes it the next one');
  await q.done();
}

/* A session that was left open, storage from earlier versions, and restoring a backup. */
async function kept(browser, url){
  console.log('\nkept');
  const go = async () => { const p = await open(browser, url, { now:'2026-06-03T10:00:00', data:saved([ses('2026-06-01T08:00:00', 'b', [9, 9, 9])], { warm:0 }) }); await p.tap('#go'); await p.skip(60000); await p.tap('#go'); await p.skip(20000); return p; };
  let p = await go(); await p.jump('2026-06-03T13:06:00'); let d = await p.store();
  ok(d.h.length === 2 && d.h[1].partial && d.h[1].reps.squat[0] > 0 && d.h[1].dur < 600 && await p.store('bwct.run') === null, 'left for three hours and reopened: saved up to the last set, with its real length');
  ok(/left this session open/.test(await p.txt('#facts')), 'and the screen says so'); await p.done();
  p = await go(); await p.clock.fastForward(14 * 3600000); await p.wait(500); d = await p.store(); ok(d.h.length === 2 && d.h[1].dur < 600 && await p.store('bwct.run') === null, 'left overnight with the app still open: the same'); await p.done();
  p = await go(); await p.clock.fastForward(20 * 60000); await p.wait(500); ok(await p.txt('#clock') === 'Paused' && /Decline/.test(await p.txt('#title')) && (await p.store()).h.length === 1, 'twenty minutes away: paused on the same step');
  await p.tap('#go'); await p.tap('#end'); await p.tap('#end'); await p.clock.fastForward(2 * DAY); await p.back(); ok(await p.txt('#go') === 'Start workout', 'an old finish screen gives way to the start screen'); await p.done();
  p = await go(); await p.jump('2026-07-20T10:00:00'); ok(await p.txt('#go') === 'Start workout' && (await p.store()).h.length === 1, 'a session left open for a month is dropped'); await p.done();

  /* what the version before this one wrote, session in progress included */
  const steps = []; for(let w = 0; w < 5; w++) steps.push({ k:'warm', w, dur:60 });
  for(let r = 0; r < 3; r++) for(let x = 0; x < 6; x++){ if(x === 5){ steps.push({ k:'set', r, x, dur:5 }, { k:'hold', r, x, dur:40 }); } else steps.push({ k:'work', r, x }); if(!(r === 2 && x === 5)) steps.push({ k:'rest', r, x, dur:60 }); }
  const t = new Date('2026-06-03T09:50:00').getTime(), i = steps.findIndex(s => s.k === 'rest' && s.x === 5);
  const run = { at:t, run:{ steps, c:'a', ids:IDS.a, rounds:3, i, t0:t - 5000, sp:0, pt:0, pa:null, extra:0, began:t - 900000, reps:{ squat:[9], push:[10], lunge:[8], bridge:[9], back:[9], plank:[40] }, alt:{}, lr:{ squat:[[9, 10]] }, skip:{}, lv0:Object.assign({}, LV), n:9, n2:null, lb:'', hf:0 } };
  const lv = Object.assign({}, LV, { push:'archer', back:'tablefeet' }); delete lv.rear;
  const old = { s:{ lv, holds:{ a:40, b:30 }, hold:40, circ:'a', rounds:3, rest:75, len:6, days:4, cues:'beeps', start:'strong', custom:{ b:['side', 'pike', 'hinge', 'row', 'squat'] }, look:'full', lookV:1, figV:1, big:0 }, h:[ses('2026-05-30T08:00:00', 'b', [9, 9, 9], { feel:2, note:'fine' }), ses('2026-06-01T08:00:00', 'a', [9, 9, 9], { lr:{ squat:[[9, 10], 0, 0] }, skip:['lunge'], from:{ push:'close' } })], w:{ '2026-06-02':45 }, y:{ '2026-05-31':12 } };
  old.h.forEach(h => { delete h.lv.rear; }); const copy = JSON.stringify([old.h, old.w, old.y, old.s.lv, old.s.holds, old.s.custom]);
  p = await open(browser, url, { now:'2026-06-03T10:00:00', data:old, run });
  ok(await p.txt('#go') === 'Resume' && /^Rest · next: round 2/.test(await p.txt('#eyebrow')) && await p.txt('#repN') === '40', 'a session in progress under the version before resumes, with the right number in the counter');
  await p.tap('#go'); await p.tap('#go'); await p.tap('#go'); await p.tap('#end'); await p.tap('#end'); d = await p.store();
  ok(d.h.length === 3 && d.h[2].reps.squat.length === 2 && d.h[2].reps.plank[0] === 40, 'and is saved'); d.h.pop(); delete d.s.lv.rear;
  ok(JSON.stringify([d.h, d.w, d.y, Object.fromEntries(Object.keys(old.s.lv).map(k => [k, d.s.lv[k]])), d.s.holds, d.s.custom]) === copy && d.s.rest === 75 && d.s.days === 4, 'history, walks, yoga, levels, holds, own moves and settings from the version before are untouched'); await p.done();

  const file = { name:'backup.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(old)) };
  p = await open(browser, url, { now:'2026-06-03T10:00:00' }); await p.setInputFiles('#bkfile', file); await p.waitForTimeout(300); await p.clock.fastForward(800); await p.waitForTimeout(600); await p.wait(500); d = await p.store();
  ok(d && d.h.length === 2 && d.s.lv.push === 'archer' && !(await p.isVisible('#startBox')), 'a backup can be restored from the first screen');
  ok(/Last backup/.test(await p.txt('#bklast')) && !/not in a backup/.test(await p.txt('#bklast')), 'and counts as backed up: ' + await p.txt('#bklast'));
  await p.tap('#go'); await p.setInputFiles('#bkfile', file); await p.waitForTimeout(500); await p.wait(300); ok(await p.isVisible('#pause') && (await p.run()) != null, 'a restore during a session is refused'); await p.done();

  /* every level key that has shipped still exists, and every level has a figure */
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), cut = (a, b) => html.slice(html.indexOf(a), html.indexOf(b));
  const { CIRC, MORE } = new Function(cut('const CIRC = {', 'const ALL') + ';return {CIRC, MORE}')(), { DEMO } = new Function(cut('/* FIG-START', '/* FIG-END') + ';return {DEMO}')();
  const all = CIRC.a.concat(CIRC.b, MORE), keys = Object.fromEntries(all.map(e => [e.id, e.levels.map(l => l.k)]));
  ok(Object.keys(SHIPPED).every(id => keys[id] && SHIPPED[id].split(' ').every(k => keys[id].includes(k))), 'every level key that has shipped still exists');
  const gaps = all.flatMap(e => e.levels.filter(l => !DEMO[e.id] || !DEMO[e.id][l.k]).map(l => e.id + '.' + l.k)); ok(!gaps.length, 'every level has a figure ' + gaps.join(', '));
}

/* A new build is picked up by an app that is never relaunched: the page reloads itself, but not in the middle of a session. */
async function update(browser, url){
  console.log('\nupdate');
  const ctx = await browser.newContext({ viewport:{ width:390, height:844 } }), p = await ctx.newPage();
  const mark = () => p.evaluate(() => document.documentElement.dataset.deploy || '0').catch(() => 'loading');
  const until = async (want, ms) => { for(let t = 0; t < ms; t += 250){ if(await mark() === want) return true; await p.waitForTimeout(250); } return false; };
  const ask = () => p.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
  await p.goto(url); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(500);
  await p.reload(); await p.waitForTimeout(500); await p.click('#startBox [data-start="strong"]');
  ok(await p.evaluate(() => !!navigator.serviceWorker.controller) && await mark() === '0', 'the app runs from its offline copy');
  await p.click('#walk-30 + label');   /* a chosen button keeps the focus, and must not count as typing */
  deploy = 1; await ask();
  ok(await until('1', 8000), 'a new build reloads the open app by itself');
  await p.waitForTimeout(500);
  await p.click('#go'); await p.waitForTimeout(300);
  deploy = 2; await ask(); await p.waitForTimeout(4000);
  ok(await mark() === '1' && await p.evaluate(() => document.body.classList.contains('running')), 'a new build does not reload the app during a session');
  await p.click('#end'); await p.waitForTimeout(700); await p.click('#end'); await p.waitForTimeout(700);
  if(await p.evaluate(() => document.getElementById('stage').classList.contains('fin'))) await p.click('#go');
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  ok(await until('2', 8000), 'it reloads once the session has ended');
  deploy = 0; await ctx.close();
}

/* The figure and the tempo: in time with the beeps, counting the reps, switching sides. */
async function tempo(browser, url){
  console.log('\ntempo');
  const p = await open(browser, url, { w:430, h:932, now:'2026-06-03T10:00:00', data:saved([], { tempo:1, big:1, warm:0, figV:0 }), init:() => {
    window.beeps = []; const st = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function(t){ window.beeps.push([Date.now(), Math.round(this.frequency.value)]); return st.call(this, t); }; } });
  const { txt, wait, tap } = p, body = () => p.getAttribute('#fgBody', 'd'), s = async () => (await p.store()).s, beeps = () => p.evaluate(() => window.beeps.splice(0));
  await p.click('#go'); await wait(700);
  ok(await txt('#go') === 'Switch legs' && await txt('#detail') === 'First leg · start with the left' && (await p.getAttribute('#show', 'class')).includes('solo') && await p.isVisible('#fig'), 'a figure that was tapped away under an old version is back, and a one-leg set starts on the first leg');
  const top = await body(); await beeps();
  ok(await txt('#tempoW') === '' && await txt('#aimR') === '0', 'three seconds to get set, no word yet');
  await wait(2500); ok(await txt('#tempoW') === 'Lower 3' && await p.isVisible('#tempoW') && await txt('#aimR') === '1', 'the low beep comes with the word Lower, a count, and rep 1');
  await wait(2700); const low = await body(); ok(await txt('#tempoW') === 'Lower 1' && low !== top, 'the figure lowers through the three seconds');
  await wait(400); ok(await txt('#tempoW') === 'Up', 'the high beep comes with the word Up');
  await wait(650); const up = await body(), y = d => Number(d.split(/[ML]/)[1].trim().split(' ')[1]);
  ok(Math.abs(y(up) - y(top)) < 2 && Math.abs(y(low) - y(top)) > 10, 'the figure is back up after the one second up');
  const t0 = (await p.run()).t0; await wait(22000);
  const b = (await beeps()).filter(x => x[1] === 440 || x[1] === 700), late = b.map(x => { const c = (x[0] - t0 - 3000) % 4000; return x[1] === 440 ? Math.min(c, 4000 - c) : Math.abs(c - 3000); });
  ok(b.length >= 12 && Math.max(...late) <= 60, 'every tempo beep is within 60 ms of its moment: worst ' + Math.max(...late) + ' ms of ' + b.length);
  ok(await txt('#aimR') === '7', 'the panel counts the reps: rep ' + await txt('#aimR') + ' after 29 seconds');
  await p.skip(23000); ok(await txt('#detail') === 'Second leg' && await txt('#go') === 'Done, start rest', 'after 12 reps it says to switch by itself');
  await p.reload(); await wait(500); ok(await txt('#detail') === 'Second leg', 'a reload keeps the second leg'); await tap('#go', 100);
  await p.skip(5000 + 9 * 4000 + 1900); await tap('#go'); let r = await p.run();
  ok(r.reps.squat[0] === 9 && r.lr.squat[0].join() === '12,9' && await p.isVisible('#reps2'), 'the counted reps are filled in for both legs: ' + JSON.stringify(r.lr.squat));
  await tap('#go'); ok(await txt('#go') === 'Done, start rest', 'a two-leg move has no switch'); await tap('#go'); await tap('#go');
  ok(/Walking lunge/.test(await txt('#title')) && await txt('#go') === 'Done, start rest', 'a move that changes legs every rep has no switch either');
  await tap('#pause', 1000); await beeps(); await wait(3000); ok((await beeps()).length === 0, 'no beeps while paused'); await tap('#pause', 0); await wait(9000);
  ok((await beeps()).length >= 2, 'and they go on after it'); await tap('#end'); await tap('#end'); await tap('#go');

  // slow levels bring their own tempo
  await p.put(d => { d.s.tempo = 0; d.s.lv.pike = 'slow'; d.s.circ = 'b'; }); await tap('#go'); ok(await txt('#go') === 'Done, start rest' && await txt('#tempoW') === '', 'no tempo with the beeps off');
  await tap('#go'); await tap('#go'); await wait(3000); ok(await txt('#tempoW') !== '' && await p.isVisible('#tempoW'), 'a slow level counts the lowering even with the beeps off'); await beeps();
  // the last ten seconds, and the beeps before a hold
  await tap('#go'); await p.skip(47500); ok(await p.evaluate(() => document.documentElement.dataset.soon) === undefined, 'no colour change with more than ten seconds left'); await wait(2000); ok(await p.evaluate(() => document.documentElement.dataset.soon) === '1', 'the last ten seconds of a rest change the colour');
  await tap('#plus', 300); ok(await p.evaluate(() => document.documentElement.dataset.soon) === undefined, 'and 15 seconds more take it back');
  for(let i = 0; i < 12 && await p.evaluate(() => !document.getElementById('justT').textContent.includes('calf raise')); i++) await tap('#go');
  await p.skip(50000); await beeps(); await wait(10500); const pos = (await beeps()).map(x => x[1]), on = await txt('#go'); await wait(6000); const hold = (await beeps()).map(x => x[1]);
  ok(on === 'Start hold now' && !pos.includes(988) && hold.includes(988), 'getting into position and starting the hold sound different: ' + pos + ' / ' + hold);

  // the large timer
  await p.tab('settings'); await p.click('#big-1 + label'); await wait(200); await p.tab('timer');
  ok((await p.getAttribute('#show', 'class')).includes('nums') && !(await p.isVisible('#fig')) && (await s()).big === 1 && await p.isVisible('#go'), 'Settings can show a large timer in place of the figure');
  await p.reload(); await wait(800); ok((await s()).big === 1 && (await p.getAttribute('#show', 'class')).includes('nums'), 'that choice stays after a reload');
  await p.tab('settings'); await p.click('#big-0 + label'); await wait(200); await p.tab('timer'); ok(await p.isVisible('#fig'), 'and Figure brings it back');
  await tap('#end'); await tap('#end'); await tap('#go'); await p.tab('plan');
  ok(await p.$$eval('#list svg.figsvg', v => v.length >= 6 && v.every(e => e.querySelectorAll('path.ko').length === 3)), 'Plan shows each move with the same figure');

  // swapping a row for the move without furniture, and an idle panel that leaves the page alone
  await p.tab('timer'); await tap('#edit', 100); for(const id of ['side', 'pike', 'hinge']) await tap('#line [data-id="' + id + '"]', 50); await tap('#edit', 100); await tap('#go');
  ok(await txt('#title') === 'Doorway row', 'moves left out do not appear'); await tap('#swapx'); ok(await txt('#title') === 'Reverse snow angel', 'Swap on a row gives a move that needs no furniture');
  await tap('#swapx'); ok(await txt('#title') === 'Doorway row', 'and gives it back'); await tap('#swapx');
  const n = await p.evaluate(() => { window.mut = 0; const o = new MutationObserver(l => { window.mut += l.length; }); ['title', 'detail', 'go', 'eyebrow', 'aim'].forEach(i => o.observe(document.getElementById(i), { childList:true, subtree:true, characterData:true, attributes:true })); return 1; });
  await wait(2000); ok(n && await p.evaluate(() => window.mut) === 0, 'nothing on the panel is rewritten while nothing changes');
  await tap('#go'); await tap('#end'); await tap('#end'); const e = (await p.store()).h.pop(); ok(e.reps.rear && e.reps.rear[0] > 0 && e.lv.rear === 'angel', 'and it is saved with its level');
  await p.done();
}

/* Things that went wrong once. */
async function again(browser, url){
  console.log('\nagain');
  const mon = '2026-06-05T10:00:00', at = (h, s, o) => open(browser, url, Object.assign({ w:430, h:873, inset:34, now:mon, data:saved(h, Object.assign({ warm:0 }, s)) }, o || {})), two = [ses('2026-06-01T08:00:00', 'b', [9, 9, 9]), ses('2026-06-03T08:00:00', 'a', [11, 11, 11])];
  const only = async (p, out) => { await p.tap('#edit', 50); for(const id of out) await p.tap('#line [data-id="' + id + '"]', 30); await p.click('#tr-1 + label'); await p.wait(50); await p.tap('#edit', 50); };
  let p = await at(two, { tempo:1 });
  await p.tap('#go'); await p.skip(8000); await p.tap('#go'); await p.skip(9000); await p.tap('#go');
  ok(await p.txt('#go') === 'Skip rest' && !(await p.isVisible('#aim')) && await p.$eval('#fig', e => e.getBoundingClientRect().height) > 60, 'tempo: the tiles of the set are gone in the rest');
  await p.tap('#go'); await p.skip(3000 - 1400 + 15 * 4000 + 600); await p.tap('#go'); ok((await p.run()).reps.push[0] === 15, 'tempo: Done right after the beep at the target counts the target');
  await p.tap('#go'); await p.tap('#go'); await p.tap('#go'); await p.skip(200000); await p.tap('#go'); ok((await p.run()).reps.bridge === undefined || (await p.run()).reps.bridge[0] <= 12, 'tempo: a set nobody ended does not log a hundred reps'); await p.done();
  p = await at(two, { tempo:1 }); await p.tap('#go', 0); await p.skip(3000 + 12 * 4000 + 1500);
  ok(await p.txt('#detail') === 'Second leg', 'tempo: it has switched by itself'); await p.tap('#go', 300); ok(await p.txt('#detail') === 'Second leg', 'and a tap that came a moment late does not end the set');
  await p.tap('#pause', 600); await p.tap('#go', 300); ok(await p.txt('#clock') !== 'Paused', 'but Resume always works'); await p.done();
  const weak = ses('2026-06-03T08:00:00', 'a', { squat:[8, 8, 7] }, { lr:{ squat:[[10, 8], [10, 8], [9, 7]] } });
  p = await at([two[0], weak], { tempo:1 }); await p.tap('#go', 0); ok(/start with the right/.test(await p.txt('#detail')), 'tempo: the weaker leg starts'); await p.skip(3000 + 8 * 4000 + 2500); await p.tap('#go', 0); await p.skip(5000 + 10 * 4000 + 2500); await p.tap('#go');
  ok((await p.run()).lr.squat[0].join() === '10,8', 'and its reps are saved as the right leg: ' + JSON.stringify((await p.run()).lr.squat)); await p.done();
  p = await at(two, { tempo:1 }); await only(p, ['plank', 'squat', 'lunge', 'bridge']); await p.tap('#go'); await p.tap('#go'); await p.tap('#go'); const shown = await p.txt('#repN'); await p.skip(20000); await p.tap('#go'); let h = (await p.store()).h;
  ok(shown === '11' && h[h.length - 1].reps.back[0] === 11, 'the last set saves the number on its counter'); await p.done();

  p = await at(two, {}); await p.tap('#go'); await p.tap('#go'); await p.tap('#back'); await p.tap('#swapx'); await p.tap('#go'); await p.tap('#end'); await p.tap('#end'); h = (await p.store()).h.pop();
  ok(h.reps.side[0] > 0 && !((h.reps.squat || [])[0] > 0), 'Back, Swap, Done logs the set once, under the new move'); ok(/A strength day needs/.test(await p.txt('#facts')), 'a session too short to count says so'); await p.done();
  p = await at(two, { lv:Object.assign({}, LV, { squat:'chair' }) }); await p.tap('#go'); await p.click('#harder'); await p.wait(120); await p.click('#harder'); await p.wait(600); ok((await p.store()).s.lv.squat === 'squat', 'a bounced double tap on Harder moves one level'); await p.done();
  p = await at(two, {}); await p.tap('#go'); await p.tap('#go'); await p.tap('#split', 100); await p.tap('#repMinus2', 100); const n2 = await p.txt('#repN2'); await p.tap('#split', 100); await p.tap('#split', 100); ok(n2 === await p.txt('#repN2'), 'the second number comes back after a slip on Same both sides'); 
  for(let i = 0; i < 6 && await p.txt('#go') !== 'Back to start'; i++){ await p.tap('#skipx', 600); await p.tap('#skipx', 600); }
  h = (await p.store()).h.pop(); ok(h.partial && await p.txt('#eyebrow') === 'Ended early' && (await p.store()).s.circ === 'a', 'skipping everything after one set is not a finished workout'); await p.done();
  p = await at(two, {}); for(let i = 0; i < 9; i++) await p.tap('#go'); await p.tap('#go'); for(let i = 0; i < 6 && await p.txt('#go') !== 'End hold'; i++) await p.tap('#go');
  await p.wait(3000); await p.clock.fastForward(300000); await p.wait(400); ok(await p.txt('#clock') === 'Paused' && await p.txt('#go') === 'Resume', 'a hold with the phone asleep is paused, not logged in full'); await p.done();

  p = await at(two, {}); await only(p, ['squat']); await p.reload(); await p.wait(400); ok(/^1 round of 5/.test(await p.txt('#detail')), 'Change today survives a reload: ' + await p.txt('#detail'));
  await p.kind('yoga'); await p.tap('#go'); await p.tap('#end'); await p.tap('#end'); await p.tap('#go'); await p.kind('body'); ok(/^1 round of 5/.test(await p.txt('#detail')), 'and a yoga flow'); await p.jump('2026-06-06T10:00:00'); ok(/^3 rounds of 6/.test(await p.txt('#detail')), 'and is gone the next day'); await p.done();

  p = await at([two[0], ses('2026-06-03T08:00:00', 'a', { squat:[12, 12, 12], push:[15, 15, 15] })], { circ:'a' }); await p.tap('#go'); await p.tap('#swapx');
  for(let i = 0; i < 80 && await p.txt('#go') !== 'Back to start'; i++) await p.tap('#go');
  ok(/Bulgarian/.test(await p.txt('#nextBox')), 'a level that is due stays due when the move was swapped for a day'); await p.tab('log'); await p.click('#applyAll'); await p.wait(100); await p.tab('timer'); ok(!/Same levels/.test(await p.txt('#facts')) && /Next time/.test(await p.txt('#facts')), 'the finish screen knows the changes made in Log: ' + await p.txt('#facts'));
  await p.tab('log'); const was = Number(await p.txt('#resN')); await p.click('.ses .ltools button:first-child'); await p.wait(100); const v = Number(await p.inputValue('#ed-push-0')); await p.fill('#ed-push-0', String(v - 3)); await p.click('.ses .ltools button:first-child'); await p.wait(200); ok(Number(await p.txt('#resN')) === was - 3, 'and the reps corrected there'); await p.done();
  p = await at(two, {}); await only(p, []); await p.tap('#go'); for(let i = 0; i < 20 && !/6 of 6/.test(await p.txt('#eyebrow')); i++) await p.tap('#go'); await p.tap('#skipx', 700); await p.tap('#skipx', 700); h = (await p.store()).h.pop();
  ok(!h.partial && /done/i.test(await p.txt('#eyebrow')) && (await p.store()).s.circ === 'b', 'one round with the last move skipped is a finished session'); await p.done();
  p = await at(two, { tempo:1 }); await p.tap('#go', 0); await p.skip(15000); await p.clock.fastForward(180000); await p.wait(300); ok((await p.run()).s1 === 99, 'asleep on the first leg: the target is not credited'); await p.done();
  p = await at(two, { tempo:1 }); await p.tap('#go', 0); await p.skip(3000 + 12 * 4000 + 1500); await p.tap('#end', 600); await p.tap('#end', 600); await p.tap('#go', 300); ok(await p.txt('#go') === 'Start workout', 'Back to start works right after a leg switch'); await p.done();
  const full = r => ses('2026-06-01T08:00:00', 'a', { squat:r }), later = (r, o) => ses('2026-06-04T08:00:00', 'a', { squat:r }, o);
  p = await at([full([12, 12, 12]), ses('2026-06-03T08:00:00', 'a', { squat:[0, 9, 8] }, { from:{ squat:'bulgarian' } }), later([9, 8, 0], { partial:true })]); ok(!(await p.$('#up-squat')), 'made easier, then a session ended early: still no way straight back up'); await p.done();
  p = await at([full([10, 10, 10]), later([11, 11], { light:'short', rounds:2 })]); await p.tab('log'); ok(/6 more reps to move up/.test(await p.txt('body')), 'after a short session the advice still comes from the last full one'); await p.done();
  p = await at([full([5, 5, 5]), later([4, 4], { light:'short', rounds:2 })]); ok(!!(await p.$('#up-squat')), 'and so does the offer to go easier'); await p.done();
  const eased = ses('2026-06-04T08:00:00', 'a', { squat:[0, 11, 10] }, { from:{ squat:'bulgarian' } }); p = await at([ses('2026-06-01T08:00:00', 'a', { squat:[12, 12, 12] }), eased]); ok(!(await p.$('#up-squat')) && await p.$('#was-squat') !== null, 'made easier halfway: no advice to go straight back up, only the way back'); await p.done();
  p = await at([ses('2026-04-20T08:00:00', 'a', { squat:[12, 12, 12] }), ses('2026-06-04T08:00:00', 'a', { squat:[6, 6] }, { light:'short', rounds:2 })]); ok(!(await p.$('#up-squat')), 'low reps after a break: no advice to go up'); await p.done();
  const novice = Object.assign({}, LV, { lunge:'chair' }), first = ses('2026-06-04T08:00:00', 'a', { lunge:[8, 8, 8], back:[15, 15, 15] }), b15 = ses('2026-06-02T08:00:00', 'b', { row:[15, 15, 15] }); first.lv = novice;
  p = await at([b15, first], { lv:novice, circ:'b' }); await p.tab('log'); const rows = await p.$$eval('#nextBox .nrow', v => v.map(r => [r.querySelector('b').textContent, r.querySelector('div span').textContent.slice(2)])); ok(rows.length === 3 && rows.every(x => x[0] !== x[1]) && /Circuit B[\s\S]*Circuit A/.test(await p.txt('#nextBox')), 'each change names two different things, under its circuit, the one up next first: ' + JSON.stringify(rows)); await p.done();
  p = await at(two, {}); await p.tab('plan'); await p.click('#startBtn'); await p.wait(200); ok(await p.$eval('#startBox', e => { const b = e.getBoundingClientRect(); return b.top >= 44 && b.top < 400; }), 'Set starting levels shows the choices'); await p.done();
  p = await at(two, {}); for(let i = 0; i < 3; i++) await p.tap('#go', i ? 1400 : 1400); await p.tap('#go'); await p.wait(300); ok(await p.isVisible('#cue') && (await p.txt('#cue')).length > 20, 'a rest says how to do the next move'); await p.done();
}

/* Level keys that have shipped: never rename or remove one, add new ones here. */
const SHIPPED = { squat:'chair squat split bulgarian pistol', push:'counter sofa floor close decline pike dclose archer', lunge:'chair reverse walking deficit slow', bridge:'bridge pause single thrust slideneg slide', back:'superman hold angel doorway tablebent table tablefeet', plank:'knee forearm taps long', side:'side cossack slow', pike:'sofa short pike raised slow', hinge:'morning chair sldl slow', row:'doorway tablebent table tablefeet', calf:'both single step slow', hollow:'deadbug tuck one hollow', rear:'angel pulldown' };

/* Every level of every move, in the set and in the rest before it: nothing drawn over anything else. */
async function moves(browser, url){
  console.log('\nmoves');
  const sizes = [[430, 932, 34], [430, 873, 34], [393, 793, 34], [390, 797, 34], [375, 647, 0], [932, 430, 21, 59], [844, 390, 21, 47], [667, 375, 0]];
  const jobs = []; sizes.forEach(z => ['a', 'b'].forEach(c => [0, 1, 2, 3, 4].forEach(i => jobs.push({ z, c, i, tempo:(i + (c === 'b' ? 1 : 0)) % 2 })))); const bad = {}; let seen = 0;
  const one = async ({ z, c, i, tempo }) => {
    const [w, h, inset, side] = z, lv = {}; Object.keys(SHIPPED).forEach(id => { const l = SHIPPED[id].split(' '); lv[id] = l[Math.min(i, l.length - 1)]; });
    const p = await open(browser, url, { w, h, inset, side, now:'2026-06-05T10:00:00', data:saved([ses('2026-06-01T08:00:00', 'a', [9, 9, 9]), ses('2026-06-02T08:00:00', 'b', [9, 9, 9])], { warm:0, circ:c, lv, tempo }) });
    await p.tap('#go', 60);
    for(let k = 0; k < 22; k++){
      const go = await p.txt('#go'); if(await p.txt('#eyebrow').then(t => /round 2/i.test(t))) break;
      for(const t of go === 'Skip rest' ? [0] : [0, 1300, 1100]){
        if(t) await p.skip(t, 30);
        const r = await p.evaluate(() => {
          const box = id => { const e = document.getElementById(id), b = e.getBoundingClientRect(); return b.width && b.height && !e.hidden && getComputedStyle(e).visibility !== 'hidden' ? b : null; }, out = [], over = (a, b, m) => a && b && a.left < b.right - 1 && b.left < a.right - 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > m;
          const dg = box('digits'); ['lvl', 'cue', 'rw', 'just'].forEach(i => { if(over(dg, box(i), 1)) out.push('digits over ' + i); });
          ['pause', 'back', 'end', 'go'].forEach(i => { const b = box(i); if(b && (b.bottom > innerHeight + 1 || b.right > innerWidth + 1)) out.push(i + ' off screen'); });
          const svg = document.getElementById('fig'), m = svg.getScreenCTM(), paths = [...svg.querySelectorAll('path')].filter(e => e.id !== 'fgProps' && e.id !== 'fgGhost');
          if(box('fig')) ['nextUp', 'setTime', 'tempoW'].forEach(i => { const b = box(i); if(!b) return; let n = 0; const inv = m.inverse(); for(let x = b.left + 1; x < b.right; x += 3) for(let y = b.top + 3; y < b.bottom - 3; y += 3){ const q = new DOMPoint(x, y).matrixTransform(inv); if(paths.some(e => e.isPointInFill(q))) n++; } if(n > 2) out.push('figure over ' + i + ' (' + n + ')'); });
          return out;
        });
        seen++; for(const x of r){ const key = w + 'x' + h + ' ' + (tempo ? 'tempo ' : '') + await p.txt('#title') + ' / ' + go + ': ' + x; bad[key] = 1; if(process.env.SHOTS) await p.screenshot({ path:process.env.SHOTS + '/' + key.replace(/[^\w]+/g, '-') + '.png' }); }
      }
      if(go === 'Skip rest') await p.skip(1400); await p.tap('#go', 60);
    }
    if(p.errs.length) bad['error: ' + p.errs[0]] = 1; await p.context().close();
  };
  await Promise.all([0, 1, 2, 3, 4, 5].map(async () => { while(jobs.length) await one(jobs.shift()); }));
  ok(!Object.keys(bad).length && seen > 1000, 'every level of every move at eight sizes: ' + seen + ' screens' + Object.keys(bad).map(k => '\n       ' + k).join(''));
}

/* The gym, guided sessions, food and the week plan: what is suggested, logged, advised, kept and restored. */
const WEEK = (body, gym, ma, yoga, walk) => ({ body, gym, ma, yoga, walk });
const gses = (when, sets, more) => Object.assign({ ts:new Date(when).getTime(), p:'full', d:'fa', dur:3000, ids:Object.keys(sets), sets, want:Object.fromEntries(Object.keys(sets).map(k => [k, sets[k].length])), partial:false }, more || {});
async function gym(browser, url){
  console.log('\ngym');
  const seed = (s, g) => Object.assign(saved([], Object.assign({ start:'new', glv:'new', week:WEEK(0, 3, 0, 0, 0) }, s)), { g:g || [] });
  const p = await open(browser, url, { now:'2026-06-01T10:00:00', data:seed({ warm:0 }) }), { txt, tap } = p, v = async id => (await txt(id)).trim();
  ok(await v('#title') === 'Full body A' && await v('#go') === 'Start workout' && await p.$$eval('#line li', l => l.length) === 7, 'gym in the week: the start screen offers Full body A');
  await tap('#go'); const first = await v('#title'), w0 = Number(await v('#repN2'));
  ok(await v('#eyebrow') === 'Exercise 1 of 7' && await p.isVisible('#reps2') && !(await p.isVisible('#reps')) && w0 > 0, 'the set shows the weight, not a rep counter: ' + first + ' ' + w0);
  await tap('#repPlus2'); const w1 = Number(await v('#repN2')); await tap('#go'); await tap('#repPlus'); const n1 = Number(await v('#repN'));
  let r = await p.run(); ok(w1 > w0 && Math.abs(Object.values(r.log)[0][0][0] - w1) < 0.01 && Object.values(r.log)[0][0][1] === n1, 'a set is logged with its weight, and the rest corrects the reps');
  await tap('#typeW', 100); await p.fill('#kgIn', '22,5'); await tap('#typeW', 100); r = await p.run(); ok(Math.abs(Object.values(r.log)[0][0][0] - w1) < 0.01 && r.gx[0].kg === 22.5 && /22\.5 kg/.test(await v('#detail')), 'a weight typed in the rest is for the next set, with a comma too; the set done keeps its own');
  await p.reload(); await p.wait(500); ok(await v('#go') === 'Resume' && await v('#repN2') === '22.5' && Number(await v('#repN')) === n1, 'a reload resumes the gym session with its numbers'); await tap('#go');
  await tap('#go'); await tap('#swapx'); ok(await v('#title') !== first && /Set 2 of/.test(await v('#detail')), 'Swap gives a similar exercise for the sets that are left: ' + await v('#title'));
  const swapped = await v('#title'); await tap('#laterx'); ok(await v('#title') !== swapped, 'Later moves on to the next exercise: ' + await v('#title'));
  const gone = await v('#title'); await tap('#skipx', 700); await tap('#skipx'); ok(await v('#title') !== gone, 'Skip drops one');
  let seen = []; for(let i = 0; i < 60 && await v('#go') !== 'Back to start'; i++){ if(await v('#eyebrow').then(t => /^Exercise/.test(t))) seen.push(await v('#title')); await tap('#go', 1250); }
  let d = await p.store(), g = d.g[0]; ok(seen[seen.length - 1] === swapped && !seen.includes(gone), 'the one moved comes back last, the skipped one does not');
  ok(d.g.length === 1 && !g.partial && g.d === 'fa' && d.s.gi === 1 && g.ids.length === 7 && await v('#resU') === 'Sets' && d.h.length === 0, 'saved as a gym session, and the other day is next');
  await tap('#feel [data-f="2"]', 100); d = await p.store(); ok(d.g[0].feel === 2, 'how it felt is saved');
  await tap('#toLog', 200); ok(/Full body A/.test(await v('#lastBody')) && await p.$$eval('#lastBody .chips.gc', l => l.length) === 7, 'Log shows it');
  await p.click('#lastBody .ltools button:first-child'); await p.wait(100); const id0 = g.ids[1]; await p.fill('#eg-' + id0 + '-0-r', '11'); await p.fill('#ed-note', 'seat 4'); await p.click('#lastBody .ltools button:first-child'); await p.wait(100); d = await p.store();
  ok(d.g[0].sets[id0][0][1] === 11 && d.g[0].note === 'seat 4', 'its sets and note can be edited'); ok(/"Full body A"/.test(await p.evaluate(() => bwcCsv())), 'and the spreadsheet has it');
  await p.tab('progress'); ok(await p.$$eval('#gymProg .prow', l => l.length) === 7, 'Progress has a row for each exercise'); await p.done('gym: no console errors');

  /* the rule for the weight, one case at a time, read from Plan */
  const at = async (g, s, now) => { const q = await open(browser, url, { now:now || '2026-06-03T10:00:00', data:seed(s, g) }); await q.tab('plan'); const o = await q.$eval('#gList li:first-child', li => [li.querySelector('output').textContent, li.querySelectorAll('.tg')[1].textContent]); await q.context().close(); return { w:Number(o[0]), t:o[1] }; };
  const three = (kg, a) => ({ legpress:a.map(n => [kg, n]) }), pick = { gpick:{ 'fa:0':'legpress' } }, all = [
    ['every set at the top', [gses('2026-06-01T10:00:00', three(60, [20, 20, 20]))], x => x.w > 60 && /go up/.test(x.t)],
    ['one set short', [gses('2026-06-01T10:00:00', three(60, [20, 20, 5]))], x => x.w === 60 && /Same weight/.test(x.t)],
    ['one set missing', [gses('2026-06-01T10:00:00', three(60, [20, 20]), { want:{ legpress:3 } })], x => x.w === 60],
    ['far under at once', [gses('2026-06-01T10:00:00', three(60, [2, 2, 2]))], x => x.w < 60 && /go down/.test(x.t)],
    ['an easy week changes nothing', [gses('2026-05-30T10:00:00', three(60, [20, 20, 20])), gses('2026-06-01T10:00:00', three(50, [10, 10]), { light:'easy' })], x => x.w > 60],
    ['four weeks away', [gses('2026-05-01T10:00:00', three(60, [20, 20, 20]))], x => x.w < 60 && x.w >= 50 && /break/.test(x.t)],
    ['set by hand since', [gses('2026-06-01T10:00:00', three(60, [20, 20, 20]))], x => x.w === 30, { gw:{ legpress:{ kg:30, ts:new Date('2026-06-02T10:00:00').getTime() } } }],
    ['pounds', [gses('2026-06-01T10:00:00', three(45.359, [20, 20, 20]))], x => x.w === 110, { unit:'lb' }]];
  for(const [name, g, good, s] of all){ const x = await at(g, Object.assign({}, pick, s)); ok(good(x), name + ': ' + x.w + ', ' + x.t); }
}
async function guided(browser, url){
  console.log('\nguided');
  /* the content itself: every key used exists, every session adds up, every figure draws */
  const src = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8'), C = new Function(src.slice(src.indexOf('/* FIG-START'), src.indexOf('/* CONTENT-END */')) + '; return { GX:Object.assign({}, GX_LOW, GX_UP), GPLANS, GWARM, POSES, YFLOWS, WC, WC_MOVES, WC_CALLS, FT, FT_MOVES, FT_CALLS, FOODS, MEALS, DIETS, DEMO, figPaths };')(), bad = [];
  const M = Object.assign({}, C.WC_MOVES, C.FT_MOVES), K = Object.assign({}, C.WC_CALLS, C.FT_CALLS), ids = new Set(), one = id => { if(ids.has(id)) bad.push('used twice: ' + id); ids.add(id); };
  C.GPLANS.forEach(q => q.days.forEach(d => { one(d.k); const all = d.slots.flatMap(s => s.x); if(new Set(all).size !== all.length) bad.push(d.k + ': one exercise in two slots'); d.slots.forEach(s => { s.x.concat(Object.values(s.lv)).forEach(x => { if(!C.GX[x]) bad.push(d.k + ': no ' + x); }); ['new', 'mid', 'strong'].forEach(l => { if(!s.x.includes(s.lv[l])) bad.push(d.k + ': ' + l + ' not a choice'); }); }); }));
  Object.keys(C.GX).forEach(k => { const e = C.GX[k]; if(!(e.lo < e.hi && e.rest >= 45 && e.start >= 0 && e.inc > 0)) bad.push(k + ': numbers'); });
  C.YFLOWS.forEach(f => { one(f.id); f.list.forEach(([m, s]) => { if(!C.POSES[m]) bad.push(f.id + ': no ' + m); if(!(s >= 15 && s <= 600)) bad.push(f.id + ': ' + s); }); });
  Object.keys(C.WC_MOVES).forEach(k => { if(C.FT_MOVES[k]) bad.push('move in both: ' + k); });
  [C.WC].concat(C.FT).forEach(st => { one(st.id); st.sessions.forEach(f => { one(f.id); f.list.forEach(i => { if(!M[i.m]) bad.push(f.id + ': no ' + i.m); if(!['warm', 'work', 'rest'].includes(i.ph) || !(i.dur >= 10)) bad.push(f.id + ': step ' + i.m); (i.calls || []).forEach(c => { if(!M[c] || !K[c]) bad.push(f.id + ': call ' + c); }); if(i.calls && !(i.every >= 3)) bad.push(f.id + ': every'); }); }); });
  const figs = []; [['gym', C.GX], ['pose', C.POSES], ['move', M]].forEach(([n, o]) => Object.keys(o).forEach(k => { const e = o[k]; if(!e.n || e.n.length > 26 || !e.cue || e.cue.length > 135) bad.push(n + ' ' + k + ': words'); if(!e.fig){ bad.push(k + ': no figure'); return; } figs.push(k); [0, 0.5, 1].forEach(u => [0, 0.3, 0.7].forEach(t => { if(/NaN|undefined/.test(JSON.stringify(C.figPaths(e.fig, u, t)))) bad.push(k + ': broken figure'); })); }));
  C.DIETS.forEach(([k]) => { if(C.FOODS.filter(f => f.d.includes(k)).length < 6 || C.MEALS.filter(f => f.d.includes(k)).length < 4) bad.push('few foods: ' + k); });
  ok(!bad.length && figs.length > 90, figs.length + ' new figures, and every session complete ' + bad.slice(0, 8).join(' ; '));
  /* saved in history or settings: never rename or remove one, only add */
  const keep = { days:'fa fb ua la ub lb psh pul leg ga gb gc', gx:'goblet legpress backsq frontsq dbrdl rdl deadlift trapdl hipthrust gluteb dblunge stepup bss legext legcurl calfm calfs cablecrunch pallof hangknee backext chestpress dbbench bench incdb fly pushup pulldown pullup cablerow dbrow barrow chestrow facepull shoulderm dbpress ohp latraise reardelt curl cablecurl hammer pushdown ohtri', flows:'y12 morning after desk balance evening strong long wc1 wc2 wc3 wc4 wc5 wc6 wc7 wc8 wc9 wc10 bx1 bx2 bx3 bx4 kb1 kb2 kb3 kb4 tc1 tc2 tc3 tc4 ka1 ka2 ka3 ka4', own:'own', styles:'wc bx kb tc ka', plans:'full ul ppl glutes' }, have = { days:[...ids], gx:Object.keys(C.GX), flows:[...ids], own:[...new Set([...fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').matchAll(/id:'(own)'/g)].map(m => m[1]))], styles:[C.WC].concat(C.FT).map(s => s.id), plans:C.GPLANS.map(q => q.k) };
  const lost = Object.keys(keep).flatMap(q => keep[q].split(' ').filter(x => !have[q].includes(x))); ok(!lost.length, 'every name saved in history still exists ' + lost.join(', '));

  const p = await open(browser, url, { now:'2026-06-01T10:00:00', data:saved([], { week:WEEK(0, 0, 2, 1, 0) }) }), { txt, tap } = p;
  ok(/Wing Chun/.test(await txt('#eyebrow')) && await txt('#go') === 'Start session', 'martial arts in the week: Wing Chun is offered first');
  const name = await txt('#title'), list = C.WC.sessions[0].list, call = list.findIndex(i => i.calls); await tap('#go');
  for(let i = 0; i < call; i++) await tap('#go'); await p.skip(3000); await p.wait(400);
  const said = new Set(); for(let i = 0; i < 12; i++){ said.add(await txt('#title')); await p.skip(list[call].every * 1000); await p.wait(250); }
  const names = list[call].calls.map(c => K[c]); ok([...said].filter(x => names.includes(x)).length >= Math.min(2, names.length), 'a called round names one technique after another: ' + [...said].join(', '));
  await p.reload(); await p.wait(500); ok(await txt('#go') === 'Resume', 'it resumes after a reload'); await tap('#go');
  await tap('#end'); await tap('#end'); let d = await p.store(); ok(!(d.x || []).length && /not marked/.test(await txt('#detail')), 'ended after two minutes, it is not logged'); await tap('#go');
  for(let k = 0; k < 2; k++){ if(k) await p.jump('2026-06-03T10:00:00'); ok(await txt('#title') === name, 'time ' + (k + 1) + ': ' + name); await tap('#go'); for(let i = 0; i < 80 && await txt('#go') !== 'Back to start'; i++){ await p.clock.fastForward(121000); await p.wait(300); } }
  d = await p.store(); ok(d.x.length === 2 && d.x[0].k === 'ma' && d.x[0].id === C.WC.sessions[0].id && !d.x[0].partial && await txt('#eyebrow') === 'Martial arts done', 'a finished session is logged');
  await p.jump('2026-06-05T10:00:00'); await p.kind('ma'); ok(await txt('#title') === C.WC.sessions[1].n, 'after two times the next one is offered');
  await tap('#edit', 100); await p.click('#pick [data-st="' + C.FT[0].id + '"]'); await p.wait(100); await p.click('#pick [data-flow]:last-child'); await p.wait(100); ok(await txt('#title') === C.FT[0].sessions[C.FT[0].sessions.length - 1].n && !(await p.isVisible('#pick')), 'Change today picks another style and session');
  await p.tab('log'); ok(/Wing Chun/.test(await txt('#histBody')) && await p.$$eval('#cal .tr', l => l.length) === 2, 'Log and the month show it');
  await p.click('#histBody .hrow'); await p.wait(100); const del = () => p.click('#lastBody .ltools button:last-child'); await del(); await p.wait(700); await del(); await p.wait(100); ok((await p.store()).x.length === 1, 'and it can be deleted'); await p.done('guided: no console errors');
}
/* Faults found in review of the gym, guided sessions and food: each was real once. */
async function gymfix(browser, url){
  console.log('\ngym, faults found once');
  const seed = (s, g, x) => Object.assign(saved([], Object.assign({ start:'new', glv:'new', warm:0, week:WEEK(0, 3, 0, 0, 0) }, s)), { g:g || [], x:x || [] });
  const go = (s, g, now, x) => open(browser, url, { now:now || '2026-06-03T10:00:00', data:seed(s, g, x) }), v = async (p, id) => (await p.txt(id)).trim(), D1 = '2026-06-01T10:00:00';
  const finish = async p => { for(let i = 0; i < 60 && await v(p, '#go') !== 'Back to start'; i++) await p.tap('#go', 1250); };
  let p = await go({ gpick:{ 'fa:0':'legpress' }, gw:{ legpress:{ kg:100, ts:Date.parse('2026-06-02T10:00:00') } } }), r, d;
  await p.tap('#go'); ok(await v(p, '#repN2') === '100', 'leg press opens at 100 kg'); await p.tap('#go'); await p.tap('#swapx'); const sw = await v(p, '#title');
  ok(/Leg press/i.test(await v(p, '#justT')) && await p.isVisible('#typeW') && Number(await v(p, '#repN2')) < 100, 'after Swap the rest still corrects the leg press reps, and the weight is the one for the new exercise');
  await p.tap('#back'); const w = Number(await v(p, '#repN2')); ok(await v(p, '#title') === sw && w < 100, 'Back does not put the leg press weight on ' + sw + ': ' + w);
  await p.tap('#go'); r = await p.run(); const id = r.gx[0].id; ok(id !== 'legpress' && !(r.log.legpress || []).some(Boolean) && r.log[id][0][0] < 100, 'the set done again counts once, for the new exercise');
  const was = r.log[id][0][0]; await p.tap('#typeW', 100); await p.fill('#kgIn', '12'); await p.skip(200000); await p.wait(600); r = await p.run();
  ok(!(await p.isVisible('#kgIn')) && r.log[id][0][0] === was && was !== 12 && await v(p, '#repN2') === '12', 'a weight still being typed when the rest ends goes to the next set, which it was typed for'); await p.done('swap: no errors');

  p = await go({}); await p.tap('#go'); await p.tap('#go'); await p.tap('#end'); await p.tap('#end'); d = await p.store();
  ok(d.g.length === 1 && d.g[0].n === 7 && !d.s.gi && /0 of 3/.test(await p.txt('#goals')), 'one set, then End: saved, but not a strength day, and the same day is offered again');
  await p.tab('log'); ok(/1 set$/i.test(await v(p, '#lastBody .lhead .r')), 'Log says 1 set'); await p.done();

  p = await go({}); await p.tap('#go'); const e0 = (await p.run()).gx[0].id; for(let i = 0; i < 9; i++) await p.tap('#go', 0).then(() => p.wait(0)).catch(() => {}); await p.wait(1400);
  r = await p.run(); if(r.steps[r.i].k === 'lift') await p.tap('#go'); await p.tap('#swapx'); await finish(p); d = await p.store(); ok(d.g[0].want[e0] === r.gx[0].sets || !d.g[0].sets[e0], 'an exercise swapped out keeps the number of sets planned: ' + JSON.stringify(d.g[0].want)); await p.done();

  /* advice, read from the start screen, the finish and Plan */
  const line = async (s, g, now) => { const q = await go(s, g, now), o = { line:await v(q, '#today'), tiles:await q.$$eval('#line li', l => l.map(z => z.textContent)), list:null }; await q.tab('plan'); o.list = await q.$$eval('#gList li', l => l.map(li => [li.querySelector('.pk b').textContent, Number(li.querySelector('output').textContent), li.querySelectorAll('.tg')[1].textContent])); await q.context().close(); return o; };
  const bench = { gpick:{ 'fa:0':'backsq' } }, sq = (when, a, more) => gses(when, { backsq:a }, more); let o;
  o = await line(Object.assign({ deload:{ week:'2026-06-01', rounds:3 } }, bench), [sq(D1, [[60, 10], [60, 10], [60, 10]])]); ok(/^Easy week/.test(o.line), 'an easy week never says more weight today: ' + o.line);
  o = await line(bench, [sq('2026-05-30T10:00:00', [[60, 5], [60, 5], [60, 5]]), sq(D1, [[60, 5], [60, 5], [60, 5]])]); ok(/Less weight today: Back squat/.test(o.line) && o.list[0][1] < 60, 'under the range twice: the start screen says less weight: ' + o.line);
  o = await line(bench, [sq('2026-05-30T10:00:00', [[60, 5], [55, 8], [55, 8]]), sq(D1, [[60, 5], [55, 8], [55, 8]])]); ok(o.list[0][1] < 60, 'too heavy each time and lowered part-way: the advice goes down: ' + o.list[0].slice(1).join(', '));
  o = await line(Object.assign({ gw:{ backsq:{ kg:70, ts:Date.parse('2026-05-31T10:00:00') } } }, bench), [sq('2026-05-30T10:00:00', [[60, 8], [60, 8], [60, 8]]), sq(D1, [[52.5, 8], [52.5, 8]], { light:'easy' })]); ok(o.list[0][1] === 70, 'a weight set by hand survives an easy session: ' + o.list[0][1]);
  const pull = { gp:'ul', gi:0 }, day = [], seen = await line(pull, day); const pi = seen.list.findIndex(x => /pull-up|pulldown/i.test(x[0])); ok(pi >= 0, 'upper day has a pull: ' + seen.list.map(x => x[0]).join(', '));
  const up = { gp:'ul', gi:0, gpick:{ ['ua:' + pi]:'pullup' } }, pu = (when, a) => gses(when, { pullup:a }, { p:'ul', d:'ua' });
  o = await line(up, [pu(D1, [[2.5, 8], [2.5, 8], [2.5, 8]])]); ok(o.list[pi][1] === 5, 'pull-ups with weight need no extra reps to go up: ' + o.list[pi].join(', '));
  o = await line(up, [pu('2026-05-30T10:00:00', [[2.5, 1], [2.5, 1], [2.5, 1]]), pu(D1, [[2.5, 1], [2.5, 1], [2.5, 1]])]); ok(o.list[pi][1] === 0, 'and the weight can come off again: ' + o.list[pi].join(', '));
  o = await line(up, [pu('2026-04-20T10:00:00', [[0, 8], [0, 8], [0, 8]])]); ok(o.list[pi][1] === 0 && !/Lighter/.test(o.list[pi][2]), 'after a break a pull-up does not go up: ' + o.list[pi].join(', '));
  o = await line({ unit:'lb', gpick:{ 'fa:0':'backsq' } }); ok(o.list.every(x => x[1] % 5 === 0) && o.list[0][1] === 45, 'pounds start on weights that exist: ' + o.list.map(x => x[1]).join(' '));
  o = await line({ unit:'lb', gpick:{ 'fa:0':'backsq' } }, [sq(D1, [[20, 13], [20, 13], [20, 13]])]); ok(o.list[0][1] === 50, 'and go up to one that exists: ' + o.list[0][1]);

  /* the warm-up length, editing, storage */
  p = await go({ warm:3 }); await p.tap('#go'); r = await p.run(); ok(r.steps.filter(s => s.k === 'warm').reduce((n, s) => n + s.dur, 0) === 180, 'a 3 minute warm-up is 3 minutes in the gym'); await p.done();
  p = await go({ unit:'lb' }, [sq(D1, [[62.5, 8], [62.5, 8]]), sq('2026-05-30T10:00:00', [[62.5, 8]])].sort((a, b) => a.ts - b.ts)); await p.tab('log'); const tool = n => p.click('#lastBody .ltools button:nth-child(' + n + ')');
  await tool(1); await p.wait(100); await p.fill('#eg-backsq-0-k', ''); await p.fill('#ed-note', 'hello'); await tool(1); await p.wait(100); d = await p.store(); let g = d.g[d.g.length - 1]; ok(JSON.stringify(g.sets.backsq) === '[[62.5,8],[62.5,8]]' && g.note === 'hello' && !/Heaviest/.test(await p.txt('#lastBody')), 'a note saved in pounds, with one box left empty, changes no weight');
  await tool(1); await p.wait(100); await p.fill('#eg-backsq-0-r', '0'); await p.fill('#eg-backsq-1-r', '0'); await tool(1); await p.wait(100); ok((await p.store()).g.length === 2, 'emptying every set does not delete the session'); await p.done();
  p = await go({}); await p.put(d => { d.g = [{ ts:5, p:'full', d:'fa', dur:9, ids:5, sets:{ goblet:[[10, 10]] }, want:{}, partial:false }]; d.x = [{ ts:9, k:'yoga', id:'y12', dur:700 }]; d.f = { '2026-06-03':{ p:20, v:1, w:1e9 } }; }); await p.tab('food'); await p.click('#fdVp'); await p.wait(100); d = await p.store(); ok(d.g.length === 1 && d.x.length === 1 && d.f['2026-06-03'].v === 2, 'one damaged entry does not take the others with it'); await p.done();
  p = await open(browser, url, { now:'2026-06-03T10:00:00' }); await p.click('#startBox [data-start="strong"]'); await p.wait(200); d = await p.store(); ok(d && d.s.start === 'strong' && d.s.glv === 'strong', 'the first choice sets the gym level too: ' + (d && d.s.start + ' ' + d.s.glv)); await p.done();
}
async function guidefix(browser, url){
  console.log('\nguided and the week, faults found once');
  const src = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8'), C = new Function(src.slice(src.indexOf('/* FIG-START'), src.indexOf('/* CONTENT-END */')) + '; return { WC, WC_MOVES, WC_CALLS, FT, FT_MOVES, FT_CALLS };')(), M = Object.assign({}, C.WC_MOVES, C.FT_MOVES), W = Object.assign({}, C.WC_CALLS, C.FT_CALLS), bad = []; let rounds = 0;
  /* every called round, from callAt() itself, for 40 start times */
  const fn = src.slice(src.indexOf('function callAt(s){'), src.indexOf('const doneTimes'));
  [C.WC].concat(C.FT).forEach(st => st.sessions.forEach(f => f.list.forEach((m, w) => { if(!m.calls) return; rounds++;
    for(let k = 0; k < 40; k++){ let now = 0; const at = new Function('movesOf', 'stepMs', 'run', fn + '; return callAt;')(() => f.list, () => now, { began:1780000000000 + k * 7919000, extra:0 }), got = []; let i = -1;
      for(now = 3000; now < m.dur * 1000; now += 250){ const c = at({ w, dur:m.dur }); if(c.i !== i){ i = c.i; got.push(c.key); if(now > (m.dur - 2) * 1000) bad.push(f.id + ' ' + w + ': changes at the end'); } }
      if(got.length >= m.calls.length && m.calls.some(x => !got.includes(x))) bad.push(f.id + ' ' + w + ': never ' + m.calls.filter(x => !got.includes(x))); if(got.some((x, j) => j && x === got[j - 1])) bad.push(f.id + ' ' + w + ': twice in a row'); } })));
  ok(rounds > 20 && !bad.length, rounds + ' called rounds name every technique, none twice in a row ' + [...new Set(bad)].slice(0, 6).join(' ; '));
  const half = []; [C.WC].concat(C.FT).forEach(st => st.sessions.forEach(f => f.list.forEach(m => { if(m.calls && /(foot|legs?) at half time/.test(m.cue || '') && !/leg|foot/.test(m.half || (M[m.m] || {}).half || '')) half.push(f.id + ' ' + m.n); }))); ok(!half.length, 'the word at half time matches the instruction ' + half.join(', '));

  /* what is said around half time, with a voice that only writes down */
  const f = C.WC.sessions.find(z => z.id === 'wc2'), at = f.list.findIndex(m => m.calls), m = f.list[at], hear = () => { window.said = []; window.SpeechSynthesisUtterance = function(t){ this.text = t; }; Object.defineProperty(window, 'speechSynthesis', { value:{ speak(u){ window.said.push([Date.now(), u.text]); }, cancel(){}, getVoices(){ return []; }, addEventListener(){}, speaking:false, pending:false, paused:false, resume(){} } }); };
  const wk = (body, gym, ma, yoga, walk, more) => Object.assign(saved([], Object.assign({ week:WEEK(body, gym, ma, yoga, walk), cues:'voice' }, more)), { g:[], x:[{ ts:Date.parse('2026-05-20T10:00:00'), k:'ma', id:'wc1', dur:900 }, { ts:Date.parse('2026-05-22T10:00:00'), k:'ma', id:'wc1', dur:900 }] });
  let p = await open(browser, url, { data:wk(0, 0, 2, 0, 0), init:hear }), d; ok(await p.txt('#title') === f.n, 'the second session is offered'); await p.tap('#go'); for(let i = 0; i < at; i++) await p.tap('#go'); const t0 = (await p.run()).t0;
  await p.skip(m.dur * 500 - 3000); await p.wait(8000); const said = await p.evaluate(() => window.said), h = (m.half || M[m.m].half), hi = said.map(z => z[1]).lastIndexOf(h); if(process.env.SAY) console.log(JSON.stringify(said.slice(-6)));
  ok(hi >= 0 && said[hi + 1] && Object.values(W).includes(said[hi + 1][1]) && said[hi + 1][0] - said[hi][0] >= 2400 && said[hi + 1][0] - said[hi][0] <= 4000, 'the call at half time comes after the prompt, not over it: ' + (hi < 0 ? 'no prompt' : said.slice(hi).map(z => z[1]).join(', '))); await p.done();

  p = await open(browser, url, { data:Object.assign(wk(0, 0, 3, 0, 0), { x:[310, 305].map((dur, i) => ({ ts:Date.parse('2026-05-2' + i + 'T10:00:00'), k:'ma', id:'wc1', dur, partial:true })) }) }); ok(await p.txt('#title') === C.WC.sessions[0].n, 'two sessions stopped after five minutes are not two times through'); await p.done();
  p = await open(browser, url, { now:'2026-06-02T10:00:00', data:Object.assign(wk(0, 0, 3, 0, 0), { x:[{ ts:Date.parse('2026-06-01T10:00:00'), k:'ma', id:'wc1', dur:900 }] }) }); ok(/^Rest day/.test(await p.txt('#eyebrow')), 'only martial arts planned: a rest day after one'); await p.done();
  p = await open(browser, url, { now:'2026-06-06T10:00:00', data:saved([ses('2026-06-05T08:00:00', 'a', [9, 9, 9])], { week:WEEK(3, 0, 0, 0, 3) }) }); ok(!/Rest day/.test(await p.txt('#eyebrow')) && !/rest/.test(await p.txt('#today')), 'strength suggested the day after strength is not called a rest day: ' + await p.txt('#eyebrow') + ', ' + await p.txt('#today')); await p.done();
  p = await open(browser, url, { now:'2026-06-02T10:00:00', data:Object.assign(saved([], { week:WEEK(1, 2, 0, 1, 0) }), { g:[gses('2026-06-01T10:00:00', { goblet:[[10, 10], [10, 10], [10, 10]] })] }) }); await p.kind('body'); ok(/yesterday/.test(await p.txt('#today')), 'a gym day counts as yesterday for the bodyweight line too'); await p.done();

  /* what is changed for today is for today */
  p = await open(browser, url, { data:Object.assign(saved([], { glv:'new', week:WEEK(0, 3, 2, 0, 0) }), { g:[], x:[] }) }); await p.tap('#edit', 100); await p.click('#line li:first-child button'); await p.wait(100); await p.tap('#edit', 100); ok(/1 left out/.test(await p.txt('#detail')), 'one exercise left out today');
  await p.jump('2026-06-02T10:00:00'); ok(await p.txt('#go') === 'Start workout' && !/left out/.test(await p.txt('#detail')), 'not left out the next day'); await p.tap('#edit', 100); await p.click('#line li:first-child button'); await p.wait(100); await p.tap('#edit', 100);
  await p.kind('walk'); await p.kind('gym'); ok(/1 left out/.test(await p.txt('#detail')), 'still left out after looking at another kind'); await p.done();
  p = await open(browser, url, { data:wk(0, 0, 2, 0, 0) }); const n0 = await p.txt('#title'); await p.tap('#edit', 100); await p.click('#pick [data-flow]:last-child'); await p.wait(100); ok(await p.txt('#title') !== n0, 'another session for today'); await p.jump('2026-06-03T10:00:00'); ok(await p.txt('#title') === n0, 'not for two days later'); await p.done();

  /* full storage */
  p = await open(browser, url, { data:wk(0, 0, 0, 2, 0), init:() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function(k, v){ if(window.full && k === 'bwct.v2') throw new Error('full'); return o.call(this, k, v); }; } }); await p.tap('#go'); await p.evaluate(() => { window.full = 1; });
  for(let i = 0; i < 40 && await p.txt('#go') !== 'Back to start'; i++){ await p.clock.fastForward(121000); await p.wait(300); } ok(/Could not save/.test(await p.txt('#detail')), 'a yoga session that could not be stored says so: ' + await p.txt('#detail')); await p.evaluate(() => { window.full = 0; }); await p.back(); d = await p.store(); ok(d.x.some(z => z.k === 'yoga') && /Marked/.test(await p.txt('#detail')), 'and is stored once there is room'); await p.done();

  /* restoring an old file */
  p = await open(browser, url, { data:Object.assign(saved([], { unit:'lb', gp:'ppl', bw:80, diet:'vegan', mst:C.FT[0].id }), { f:{ '2026-06-01':{ p:120, v:4, w:6 } } }) }); const o = saved([], {}); delete o.s.week; delete o.s.weekSet; o.f = { '2026-06-01':{ p:20, v:0, w:1 } };
  await p.setInputFiles('#bkfile', { name:'b.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(o)) }); await p.waitForTimeout(300); await p.clock.fastForward(800); await p.waitForTimeout(700); await p.wait(400); d = await p.store();
  ok(d.s.unit === 'lb' && d.s.gp === 'ppl' && d.s.bw === 80 && d.s.diet === 'vegan' && d.s.mst === C.FT[0].id && d.s.week.body === 3, 'settings an old file does not know stay as they are'); ok(JSON.stringify(d.f['2026-06-01']) === '{"p":120,"v":4,"w":6}', 'and food keeps the larger figure: ' + JSON.stringify(d.f['2026-06-01'])); await p.done();
}
/* The second review: buttons pressed at random, months of training, plans of every shape. */
async function gymmore(browser, url){
  console.log('\ngym, second review');
  const seed = (s, g) => Object.assign(saved([], Object.assign({ start:'strong', glv:'new', warm:0, week:WEEK(0, 3, 0, 0, 0) }, s)), { g:g || [], x:[] });
  const go = (s, g, now, data) => open(browser, url, { now:now || '2026-06-03T10:00:00', data:data || seed(s, g) }), v = async (p, id) => (await p.txt(id)).trim(), on = d => d + 'T10:00:00', all = (kg, n) => [[kg, n], [kg, n], [kg, n]];
  const finish = async p => { for(let i = 0; i < 60 && await v(p, '#go') !== 'Back to start'; i++) await p.tap('#go', 1250); };
  const pair = { gpick:{ 'fa:0':'goblet' } };

  /* Back, Swap, Later and Skip in any order */
  let p = await go(pair), d, r; await p.tap('#go'); await p.tap('#go'); await p.tap('#back'); await p.tap('#swapx'); const w0 = Number(await v(p, '#repN2')); await p.click('#repPlus2'); await p.wait(100); const w1 = Number(await v(p, '#repN2'));
  await p.tap('#typeW', 100); await p.fill('#kgIn', '40'); await p.tap('#typeW', 100); const w2 = Number(await v(p, '#repN2')); await p.tap('#go'); r = await p.run();
  ok(w1 > w0 && w2 === 40 && r.log[r.gx[0].id][0][0] === 40 && !(r.log.goblet || []).some(Boolean), 'after Back and Swap the weight buttons work: ' + [w0, w1, w2].join(' ')); await p.done();
  p = await go(pair); await p.tap('#go'); await p.tap('#go'); await p.tap('#back'); await p.tap('#laterx'); ok(/^Exercise 1 of 7/.test(await v(p, '#eyebrow')), 'after Later the count starts at 1: ' + await v(p, '#eyebrow'));
  let last = ''; for(let i = 0; i < 60 && !/Goblet/i.test(await v(p, '#title')); i++) await p.tap('#go', 1250); if((await p.run()).steps[(await p.run()).i].k === 'rest') await p.tap('#go', 1250);
  last = await v(p, '#eyebrow'); await p.tap('#swapx'); await finish(p); d = (await p.store()).g[0];
  ok(/^Exercise 7 of 7/.test(last), 'and the one put off is the last: ' + last); ok(!d.sets.goblet && Object.keys(d.sets).every(k => d.sets[k].length === d.want[k]), 'Back, Later, then Swap: no set is counted twice: ' + JSON.stringify(d.want)); await p.done();
  p = await go(pair); await p.tap('#go'); for(let i = 0; i < 4; i++){ await p.click('#repPlus2'); await p.wait(50); } const up = Number(await v(p, '#repN2')); await p.tap('#go'); for(let i = 0; i < 8; i++){ await p.tap('#swapx', 500); if((await p.run()).gx[0].id === 'goblet') break; }
  r = await p.run(); ok(r.gx[0].id === 'goblet' && r.gx[0].kg === up, 'swapped all the way round: still the weight used today, ' + up); await p.done();
  p = await go(pair); await p.tap('#go'); const rail = () => p.$eval('#rail', e => e.outerHTML), a0 = await rail(); await p.tap('#laterx'); const a1 = await rail(); await p.tap('#skipx', 700); await p.tap('#skipx'); const a2 = await rail(); ok(a0 !== a1 && a1 !== a2, 'the rail follows Later and Skip');
  ok(/^Exercise 1 of 6/.test(await v(p, '#eyebrow')), 'a skipped exercise is not counted: ' + await v(p, '#eyebrow')); await p.done();

  /* the last set says what to aim for */
  p = await go(pair, [gses(on('2026-06-01'), { goblet:all(10, 10) })]); await p.tap('#go'); for(let i = 0; i < 60 && await v(p, '#go') !== 'Done, finish'; i++) await p.tap('#go', 1250); ok(/\d+–\d+ reps/.test(await v(p, '#detail')), 'the last set shows the target: ' + await v(p, '#detail')); await p.done();

  /* advice */
  const line = async (s, g, now) => { const q = await go(s, g, now), o = { line:await v(q, '#today'), tiles:await q.$$eval('#line li', l => l.map(z => z.textContent)) }; await q.tab('plan'); o.list = await q.$$eval('#gList li', l => l.map(li => [li.querySelector('.pk b').textContent, Number(li.querySelector('output').textContent), li.querySelectorAll('.tg')[1].textContent])); await q.context().close(); return o; };
  const sq = { gpick:{ 'fa:0':'backsq' } }, one = (when, kg, n, more) => gses(on(when), { backsq:all(kg, n) }, more), other = when => gses(on(when), { deadlift:all(60, 5) }, { d:'fb' }); let o;
  o = await line(sq, [one('2026-06-01', 60, 10), other('2026-06-08'), other('2026-06-15')], on('2026-06-29')); ok(o.list[0][1] === 65, 'the gym every week or two, this exercise every four: it still goes up: ' + o.list[0].join(', '));
  o = await line(sq, [one('2026-06-01', 60, 10), other('2026-06-04'), other('2026-07-10')], on('2026-07-12')); ok(o.list[0][1] < 60, 'a real break counts for the second day back too: ' + o.list[0].join(', ')); ok(/^Lighter after a break: Back squat/.test(o.line), 'and the start screen says so: ' + o.line);
  o = await line(sq, [one('2026-03-02', 60, 10)].concat(['2026-03-16', '2026-03-30', '2026-04-13', '2026-04-27', '2026-05-11', '2026-05-25'].map(other)), on('2026-06-03')); ok(o.list[0][1] === 50 || o.list[0][1] === 52.5 || o.list[0][1] === 55, 'twelve weeks without this exercise: one step back: ' + o.list[0].join(', '));
  o = await line(sq, [other('2026-06-01')]); ok(/^First time for these/.test(o.line), 'a day of new exercises is not called the same weights: ' + o.line);
  const lb = x => Math.round(x / 2.20462 * 1000) / 1000, U = Object.assign({ unit:'lb' }, sq); for(const [a, b] of [[115, 125], [135, 145], [185, 195]]){ o = await line(U, [one('2026-06-01', lb(a), 10)]); ok(o.list[0][1] === b, a + ' lb goes up to ' + b + ': ' + o.list[0][1]); }
  o = await line(sq, [one('2026-06-01', lb(135), 8)]); ok(o.list[0][1] % 2.5 === 0, 'logged in pounds, shown in kg: a weight that exists: ' + o.list[0][1]); o = await line(U, [one('2026-06-01', 62.5, 8)]); ok(o.list[0][1] % 5 === 0, 'and the other way: ' + o.list[0][1]);
  o = await line(sq, [one('2026-06-01', 61.3, 8)]); ok(o.list[0][1] === 61.25, 'an odd weight in the unit in use is left alone: ' + o.list[0][1]);
  o = await line(Object.assign({ deload:{ week:'2026-06-01', rounds:3 } }, sq), [one('2026-05-30', 15, 8)]); ok(/15 kg/.test(o.tiles[0]), 'an easy week never makes a light bar heavier: ' + o.tiles[0]);
  const own = kg => Object.assign({ gw:{ backsq:{ kg, ts:Date.parse(on('2026-06-02')) } } }, sq); o = await line(own(70), [one('2026-06-01', 60, 8)], on('2026-08-10')); ok(o.list[0][1] < 60, 'a weight set by hand before a long break is lighter too: ' + o.list[0].join(', '));
  o = await line(own(30), [one('2026-06-01', 60, 8)], on('2026-08-10')); ok(o.list[0][1] < 30, 'and one lowered by hand does not go up: ' + o.list[0][1]);
  const src = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8'), inc = src.match(/const incU = [^\n]*/)[0], f = new Function('S', 'LB', inc + '; return incU;')({ unit:'kg' }, 2.20462), db = { kit:'db', inc:2 }; ok(f(db, 12.5) === 2.5 && f(db, 17.5) === 2.5 && f(db, 12) === 2 && f(db, 20) === 2, 'dumbbells in steps of 2.5 stay on them');
  p = await go(Object.assign({ deload:{ week:'2026-06-01', rounds:3 } }, sq), [one('2026-05-30', 60, 10)]); await p.tap('#go'); await finish(p); const res = await v(p, '#facts'); await p.tap('#go'); await p.tab('log'); const log = await v(p, '#lastBody'); ok(/After the easy week/.test(res) && /Easy week\. After it: 65 kg/.test(log) && !/Every set reached/.test(log), 'an easy session is not said to have reached anything'); await p.done();

  /* editing and numbers with a decimal */
  p = await open(browser, url, { w:375, h:647, now:on('2026-06-03'), data:seed(sq, [one('2026-06-01', 102.5, 10)]) }); await p.tab('progress'); ok(await p.$$eval('#gymProg .prow', l => l.every(e => { const R = e.getBoundingClientRect(); return [...e.children].every(c => { const g = document.createRange(); g.selectNodeContents(c); const b = g.getBoundingClientRect(); return !b.width || b.right <= R.right + 0.5; }); })), 'a weight like 102.5 stays inside its row in Progress');
  await p.tab('log'); await p.click('#lastBody .ltools button:nth-child(1)'); await p.wait(100); ok(await p.$eval('#eg-backsq-0-k', i => i.scrollWidth <= i.clientWidth), 'and fits its field when edited'); await p.done();
}
/* Every gym exercise, on its first set with everything there is to say and on a later one: the buttons stay on the screen. */
async function gymall(browser, url){
  console.log('\nevery gym exercise on screen');
  const src = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8'), GX = new Function(src.slice(src.indexOf('/* FIG-START'), src.indexOf('/* CONTENT-END */')) + '; return Object.assign({}, GX_LOW, GX_UP);')(), ids = Object.keys(GX), sizes = [[375, 647, 0], [390, 797, 34], [393, 793, 34], [390, 844, 34], [430, 873, 34], [430, 932, 0], [932, 430, 21, 59], [667, 375, 0]], bad = [];
  const work = async list => {
    const p = await open(browser, url, { now:'2026-06-03T10:00:00', ctx:{ reducedMotion:'reduce' }, data:Object.assign(saved([], { glv:'new', warm:0, week:WEEK(0, 3, 0, 0, 0) }), { g:[], x:[] }) }), c = await p.context().newCDPSession(p); await p.tap('#go'); const base = await p.store('bwct.run');
    for(const id of list) for(const later of [0, 1]){
      const q = JSON.parse(JSON.stringify(base)), g = q.run.gx[0], hist = later ? [gses('2026-06-01T10:00:00', { [id]:[[102.5, 12], [102.5, 12], [102.5, 12]] })] : []; g.id = id; g.x = [id, 'legpress', 'goblet']; g.kg = 102.5; if(later) q.run.i = q.run.steps.findIndex(t => t.k === 'lift' && t.x === 0 && t.r === 1);
      await p.evaluate(([q, h]) => { const d = JSON.parse(localStorage.getItem('bwct.v2')); d.g = h; const put = () => { localStorage.setItem('bwct.run', q); localStorage.setItem('bwct.v2', JSON.stringify(d)); }; window.addEventListener('pagehide', put); document.addEventListener('visibilitychange', put); }, [JSON.stringify(q), hist]); await p.reload(); await p.wait(300); await p.click('#pause'); await p.wait(300);
      if(!(await p.isVisible('#typeW')) || (await p.txt('#title')).trim() !== GX[id].n){ bad.push(id + ': not on its set'); continue; }
      for(const [w, h, b, side] of sizes){ await p.setViewportSize({ width:w, height:h }); await c.send('Emulation.setSafeAreaInsetsOverride', { insets:{ bottom:b, bottomMax:b, left:side || 0, leftMax:side || 0, right:side || 0, rightMax:side || 0 } });
        for(const look of ['full', 'card', 'plain']){ await p.evaluate(l => { document.documentElement.dataset.look = l; dispatchEvent(new Event('resize')); scrollTo(0, 0); }, look); await p.wait(50); const o = await covered(p); if(o.length) bad.push(id + (later ? ' later' : ' first') + ' ' + w + 'x' + h + ' ' + look + ': ' + o.join(', ')); } }
    }
    if(p.errs.length) bad.push(p.errs.join(' | ')); await p.context().close();
  };
  await Promise.all([0, 1, 2].map(k => work(ids.filter((x, i) => i % 3 === k)))); ok(ids.length > 40 && !bad.length, ids.length + ' exercises, eight sizes, three styles ' + bad.length + ' ' + bad.slice(0, 12).join(' ; '));
}
async function weekmore(browser, url){
  console.log('\nthe week, second review');
  const g1 = d => gses(d + 'T10:00:00', { goblet:[[10, 10], [10, 10], [10, 10]] }), m1 = d => ({ ts:Date.parse(d + 'T18:00:00'), k:'ma', id:'wc1', dur:900 }), data = (wk, h, g, x, more) => Object.assign(saved(h, Object.assign({ week:wk }, more)), { g, x });
  let p = await open(browser, url, { now:'2026-06-03T10:00:00', data:data(WEEK(1, 0, 2, 0, 0), [ses('2026-06-01T08:00:00', 'a', [9, 9, 9])], [], [m1('2026-06-02')]) }), d; ok(/^Rest day/.test(await p.txt('#eyebrow')) && /Wing Chun/.test(await p.txt('#eyebrow')), 'martial arts still due: a rest day, not the end of the week: ' + await p.txt('#eyebrow')); await p.done();
  p = await open(browser, url, { now:'2026-06-06T10:00:00', data:data(WEEK(0, 2, 2, 0, 0), [], [g1('2026-06-05')], [m1('2026-06-05')]) }); ok(!/^Rest day/.test(await p.txt('#eyebrow')) && await p.$eval('#kinds .on', b => b.dataset.k) === 'ma', 'two days for two sessions: no rest day: ' + await p.txt('#eyebrow')); await p.done();
  p = await open(browser, url, { now:'2026-06-01T23:58:00', data:data(WEEK(0, 3, 0, 0, 0), [], [], []) }); await p.kind('walk'); await p.wait(180000); await p.tap('#go', 100); await p.click('#go'); await p.wait(100); d = await p.store(); ok(!(await p.run()) && !Object.keys(d.w).length && /^Tuesday/.test(await p.txt('#eyebrow')), 'left open over midnight: the first tap shows the new day and starts nothing: ' + await p.txt('#eyebrow')); await p.wait(1500); await p.tap('#go'); ok(!!(await p.run()), 'the next one starts it'); await p.done();
  p = await open(browser, url, { now:'2026-06-29T10:00:00', data:data(WEEK(1, 2, 0, 0, 0), [ses('2026-06-01T08:00:00', 'a', [9, 9, 9])], [g1('2026-06-24'), g1('2026-06-26')], []) }); await p.kind('body'); ok(/Last circuit was 4 weeks ago/.test(await p.txt('#today')), 'back to the circuit after a month of gym: ' + await p.txt('#today')); await p.done();

  /* a circling move goes on in its second direction after a reload */
  p = await open(browser, url, { data:data(WEEK(0, 0, 3, 0, 0), [], [], []) }); await p.tap('#go'); for(let i = 0; i < 12 && !/circles/i.test(await p.txt('#title')); i++) await p.tap('#go'); const way = async () => { const s = []; for(let i = 0; i < 4; i++){ s.push(await p.$eval('#fig', e => e.innerHTML)); await p.wait(150); } return s; };
  ok(/circles/i.test(await p.txt('#title')), 'a circling move: ' + await p.txt('#title')); let r = await p.run(); await p.skip(r.steps[r.i].dur * 500 + 1500); r = await p.run(); const dir = () => p.evaluate(() => { const n = [...document.querySelectorAll('#fig path')].map(e => e.getAttribute('d')).join(); return n; });
  const turn = async () => { const pts = []; for(let i = 0; i < 12; i++){ pts.push((await dir()).match(/-?[\d.]+/g).map(Number)); await p.wait(120); } let best = 0, k = 0; pts[0].forEach((x, j) => { const s = Math.max(...pts.map(q => q[j])) - Math.min(...pts.map(q => q[j])); if(j % 2 === 0 && s > best && pts.every(q => q.length === pts[0].length)){ best = s; k = j; } }); let a = 0; for(let i = 1; i < pts.length; i++){ a += pts[i - 1][k] * pts[i][k + 1] - pts[i][k] * pts[i - 1][k + 1]; } const n = pts.length - 1; a += pts[n][k] * pts[0][k + 1] - pts[0][k] * pts[n][k + 1]; return Math.sign(a); };
  const before = await turn(); await p.reload(); await p.wait(500); await p.tap('#pause', 300); const after = await turn(); r = await p.run(); ok(r.hf && before && before === after, 'after a reload the figure still circles the second way: ' + before + ' ' + after); await p.done();

  /* an edit left open does not stay open through other sessions */
  p = await open(browser, url, { now:'2026-06-03T10:00:00', data:data(WEEK(0, 1, 2, 0, 0), [], [g1('2026-06-01')], []) }); await p.tab('log'); await p.click('#lastBody .ltools button:nth-child(1)'); await p.wait(100); ok(await p.isVisible('.edin'), 'editing a session'); await p.tab('timer'); await p.kind('ma'); await p.tap('#go'); await p.tap('#end', 700); await p.tap('#end'); await p.tap('#go'); await p.tab('log'); ok(!(await p.$('.edin')), 'closed by the next session'); await p.done();
  const b = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'); ok(b.includes("querySelector('.edin,.ednote')"), 'an update also waits for a note being written in a yoga or martial arts session');
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8')), px = f => { const d = fs.readFileSync(path.join(ROOT, f)); return d.readUInt32BE(16) + 'x' + d.readUInt32BE(20) + (d[25] & 4 ? ' see-through' : ''); }, touch = b.match(/apple-touch-icon" href="([^"]+)/)[1], sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  ok(m.name === 'Allround' && m.short_name === 'Allround' && b.includes('<title>Allround</title>') && b.includes('apple-mobile-web-app-title" content="Allround"'), 'one name everywhere'); ok(m.icons.every(i => px(i.src).startsWith(i.sizes) && sw.includes(i.src)) && px(touch).startsWith('180x180') && sw.includes(touch), 'the icons exist at the sizes given and work offline');
  /* moving to a newly added icon: an empty app, Restore on its first screen, and everything is there */
  const full = data(WEEK(1, 2, 2, 0, 0), [ses('2026-06-01T08:00:00', 'a', [9, 9, 9])], [g1('2026-06-02')], [m1('2026-06-03')]); full.f = { '2026-06-03':{ p:90, v:3, w:5 } }; full.w = { '2026-06-03':45 };
  p = await open(browser, url, { now:'2026-06-04T10:00:00' }); ok(await p.isVisible('#firstRestore'), 'a newly added app offers Restore first'); await p.setInputFiles('#bkfile', { name:'allround-backup.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(full)) }); await p.waitForTimeout(300); await p.clock.fastForward(800); await p.waitForTimeout(700); await p.wait(400);
  d = await p.store(); ok(d.h.length === 1 && d.g.length === 1 && d.x.length === 1 && d.w['2026-06-03'] === 45 && d.f['2026-06-03'].p === 90 && d.s.week.gym === 2 && !(await p.isVisible('#startBox')), 'and everything from the old one is there'); await p.done();
}
/* The gym: the next set's weight in a rest, plates, the first session, a stuck lift, the Next time card and the 30-minute day. */
async function more_gym(browser, url){
  console.log('\ngym: next set, plates, first session, stuck lifts, 30 minutes');
  const seed = (s, g, h) => Object.assign(saved(h || [], Object.assign({ start:'strong', glv:'strong', warm:0, week:WEEK(0, 3, 0, 0, 0) }, s)), { g:g || [], x:[] });
  const go = (s, g, now, o) => open(browser, url, Object.assign({ now:now || '2026-06-03T10:00:00', data:seed(s, g, (o || {}).hist) }, o)), v = async (p, id) => (await p.txt(id)).trim(), on = d => d + 'T10:00:00', J = JSON.stringify;
  const hit = async (p, id, n) => { for(let i = 0; i < n; i++) await p.click(id); await p.wait(50); }, finish = async p => { for(let i = 0; i < 80 && await v(p, '#go') !== 'Back to start'; i++) await p.tap('#go', 1250); };
  const sq = { gpick:{ 'fa:0':'backsq' } }, one = (when, a, more) => gses(on(when), { backsq:a }, more), all = (kg, n, k) => Array.from({ length:k || 3 }, () => [kg, n]); let p, r, d;

  /* two counters in a rest: the reps just done, and the weight for the next set */
  p = await go(sq, [one('2026-06-01', all(80, 9))]); await p.tap('#go'); await hit(p, '#repMinus2', 0); await p.tap('#go'); await hit(p, '#repMinus', 3);
  ok(await v(p, '#justT') === 'You did · 80 kg' && await v(p, '#justN') === 'Next set' && await p.isVisible('#justN') && !(await p.isVisible('#justB')), 'the rest says what each counter is about: ' + await v(p, '#just'));
  await hit(p, '#repMinus2', 1); r = await p.run(); ok(J(r.log.backsq) === '[[80,6]]' && r.gx[0].kg === 75 && await v(p, '#justT') === 'You did · 80 kg' && /75 kg · 20 \+ 5 \+ 2\.5 a side/.test(await v(p, '#detail')), 'less weight for the next set leaves the set that was done alone: ' + J(r.log.backsq) + ' ' + await v(p, '#detail'));
  const lefts = await p.evaluate(() => { const c = id => { const b = document.getElementById(id).getBoundingClientRect(); return b.left + b.width / 2; }; return [c('justT') - c('reps'), c('justN') - c('reps2')].map(Math.abs); }); ok(lefts.every(x => x < 2), 'each heading sits over its counter: ' + lefts.map(Math.round));
  await p.reload(); await p.wait(500); ok(await v(p, '#repN') === '6' && await v(p, '#repN2') === '75' && await v(p, '#go') === 'Resume', 'a reload in the rest keeps both'); await p.tap('#go');
  for(let i = 0; i < 2; i++){ await p.tap('#go'); await p.tap('#go'); const n = Number(await v(p, '#repN')); await hit(p, '#repPlus', 10 - n); }
  r = await p.run(); ok(J(r.log.backsq) === '[[80,6],[75,10],[75,10]]', '6 at 80, then 10 and 10 at 75: ' + J(r.log.backsq));
  const nx = r.gx[1].id, k0 = r.gx[1].kg; ok(/Back squat/.test(await v(p, '#justT')) && await p.isVisible('#typeW'), 'before a new exercise the heading names the one done, and Type weight is there: ' + await v(p, '#justT'));
  await hit(p, '#repPlus2', 2); r = await p.run(); ok(r.gx[1].kg > k0 && r.gx[0].kg === 75 && J(r.log.backsq) === '[[80,6],[75,10],[75,10]]' && !r.log[nx], 'the weight buttons then change only the new exercise: ' + k0 + ' to ' + r.gx[1].kg);
  await p.tap('#swapx'); r = await p.run(); const k1 = r.gx[1].kg; await hit(p, '#repPlus2', 1); r = await p.run(); ok(r.gx[1].id !== nx && r.gx[1].kg > k1 && Math.abs(Number(await v(p, '#repN2')) - r.gx[1].kg) < 0.01, 'and after Swap the one swapped in: ' + r.gx[1].id + ' ' + k1 + ' to ' + r.gx[1].kg);
  await finish(p); d = (await p.store()).g[1]; ok(J(d.sets.backsq) === '[[80,6],[75,10],[75,10]]', 'saved as it was done'); await p.done('rest: no errors');

  /* the rest ran out before the reps were corrected */
  p = await go(sq, [one('2026-06-01', all(80, 9))]); await p.tap('#go'); await p.tap('#go'); await p.skip(150000); await p.wait(400); ok(/^Set 2/.test(await v(p, '#detail')), 'the rest ran out: the next set'); await p.wait(1500); await p.tap('#back', 300);
  const left = await v(p, '#digits'); await hit(p, '#repMinus', 2); r = await p.run(); ok(/^0:(19|20)$/.test(left) && r.log.backsq[0][1] === 7 && r.log.backsq[0][0] === 80, 'Back returns to it with 20 seconds, and the reps can be put right: ' + left + ' ' + J(r.log.backsq)); await p.skip(20500); ok(/^Set 2/.test(await v(p, '#detail')), 'then the next set again'); await p.done();
  p = await open(browser, url, { now:on('2026-06-03'), data:saved([], { warm:0 }) }); await p.tap('#go'); await p.tap('#go'); await p.skip(60000); await p.wait(1500); await p.tap('#back', 300); ok(/^0:(19|20)$/.test(await v(p, '#digits')) && await p.isVisible('#repN'), 'the same in a circuit: ' + await v(p, '#digits')); await p.wait(300); await p.tap('#go'); await p.wait(1500); await p.tap('#back', 300); ok(/^0:1\d$/.test(await v(p, '#digits')), 'and a rest skipped by hand still goes on where it was: ' + await v(p, '#digits')); await p.done();

  /* read from two metres */
  for(const [w, h, b] of [[430, 873, 34], [430, 932, 0], [390, 844, 34], [390, 797, 34]]){
    p = await go(sq, [one('2026-06-01', all(80, 9))], '', { w, h, inset:b }); await p.tap('#go'); await p.tap('#go'); const m = () => p.evaluate(() => { const s = document.getElementById('show').getBoundingClientRect(), g = document.getElementById('digits'), q = g.getBoundingClientRect(), f = document.getElementById('fig').getBoundingClientRect(), d = document.getElementById('detail'), up = document.getElementById('drow') || d.parentNode; return { px:parseFloat(getComputedStyle(g).fontSize), over:q.right > f.left + 1 || q.right > innerWidth || q.top < up.getBoundingClientRect().bottom - 12 || q.bottom > document.getElementById('just').getBoundingClientRect().top + 12, dt:parseFloat(getComputedStyle(d).fontSize), f:f.width }; });
    const a = await m(), want = h >= 830 ? Math.min(w * 0.4, h * 0.18, 176) - 1 : 80; for(let i = 0; i < 40; i++) await p.click('#plus'); await p.wait(300); const l = await m(), long = await v(p, '#digits');
    ok(a.px >= want && !a.over && a.dt >= 20 && a.f > 60 && !l.over && long.length >= 5 && !(await covered(p)).length, w + 'x' + h + ': digits ' + Math.round(a.px) + ' px, the weight ' + Math.round(a.dt) + ' px, and ' + long + ' fits too: ' + J(l)); await p.done();
  }

  /* what to load */
  const src = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8'), cutOut = (a, b) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)); }, load = u => new Function('S', 'GX', cutOut('const LB = 2.20462;', 'const incU') + cutOut('const plates = ', 'const rampLift') + '; return (kg, kit) => plates(kit === "trap" ? GX.trapdl : { kit:kit || "bar" }, kg);')({ unit:u }, { trapdl:{ kit:'bar' } }), kg = load('kg'), lb = x => load('lb')(Math.round(x / 2.20462 * 1000) / 1000);
  for(const [a, b] of [[80, '20 + 10 a side'], [82.5, '20 + 10 + 1.25 a side'], [20, 'empty bar'], [21, ''], [15, ''], [81, ''], [102.5, '2 × 20 + 1.25 a side'], [142.5, '3 × 20 + 1.25 a side']]) ok(kg(a) === b, a + ' kg: ' + (kg(a) || 'nothing'));
  for(const [a, b] of [[45, 'empty bar'], [135, '45 a side'], [245, '2 × 45 + 10 a side'], [47, '']]) ok(lb(a) === b, a + ' lb: ' + (lb(a) || 'nothing')); ok(!kg(80, 'trap') && !kg(20, 'db'), 'none for a trap bar or dumbbells');
  p = await go(sq, [gses(on('2026-06-01'), { backsq:all(80, 8), bench:all(80, 8), barrow:all(30, 9) })]); await p.tap('#go'); ok(await v(p, '#repUnit2') === 'kg · 20 + 10 a side' && /8 easy reps at 40.kg, then 4 at 60.kg/.test(await v(p, '#cue')), 'on the set: ' + await v(p, '#repUnit2') + '; ' + await v(p, '#cue'));
  await p.tap('#typeW', 100); await p.fill('#kgIn', '81'); await p.tap('#typeW', 100); ok(await v(p, '#repUnit2') === 'kg', '81 kg cannot be made: only the unit'); for(let i = 0; i < 6; i++) await p.tap('#go');
  ok(/bench/i.test(await v(p, '#title')) && /5 easy reps at 47\.5.kg\.$/.test(await v(p, '#cue')), 'a heavy bench press second gets easy reps too: ' + await v(p, '#cue')); await p.tap('#go'); await p.tap('#go'); ok(!/Warm up/.test(await v(p, '#cue')), 'but only before its first set'); for(let i = 0; i < 4; i++) await p.tap('#go'); ok(/row/i.test(await v(p, '#title')) && !/Warm up/.test(await v(p, '#cue')), 'a light row does not');
  for(let i = 0; i < 60 && await v(p, '#go') !== 'Done, finish'; i++) await p.tap('#go', 1250); ok(/^(kg|kg added)$/.test(await v(p, '#repUnit2')), 'two counters on the last set: only the unit'); await p.done();
  const mins = async g => { const q = await go(sq, g), n = Number((await v(q, '#clock')).match(/\d+/)[0]); await q.context().close(); return n; }, m1 = await mins([gses(on('2026-06-01'), { backsq:all(80, 8), bench:all(80, 8) })]), m0 = await mins([gses(on('2026-06-01'), { backsq:all(80, 8), bench:all(35, 8) })]); ok(m1 === m0 + 1, 'the easy reps are in the time: ' + m0 + ' and ' + m1);

  /* the first session with an exercise */
  const gob = { glv:'new', gpick:{ 'fa:0':'goblet' } }; p = await go(gob); await p.tap('#go'); ok(/^First time: pick a weight you could lift for three more reps\. Hold the dumbbell/.test(await v(p, '#cue')) && /three more reps/.test(await v(p, '#say')), 'the first set says how to pick the weight, and says it aloud'); await p.tap('#go');
  const n0 = Number(await v(p, '#repN')); ok(await p.isVisible('#justN') && !(await p.isVisible('#justB')), n0 + ' reps, inside the range: nothing is suggested'); await hit(p, '#repPlus', 15 - n0); ok(await v(p, '#justB') === 'Make it 10 kg' && !(await p.isVisible('#justN')) && await p.$eval('#justB', b => b.getBoundingClientRect().height) >= 43.5, '15 at 8 kg: ' + await v(p, '#justB'));
  await hit(p, '#repPlus', 2); ok(await v(p, '#justB') === 'Make it 12 kg', '17 at 8 kg: ' + await v(p, '#justB')); r = await p.run(); ok(r.gx[0].kg === 8, 'nothing changes without a tap'); await p.tap('#justB', 100); r = await p.run(); ok(r.gx[0].kg === 12 && r.log.goblet[0][0] === 8 && await p.isVisible('#justN') && !(await p.isVisible('#justB')), 'a tap sets the next set, the first stays at 8');
  await p.tap('#go'); ok(!/First time/.test(await v(p, '#cue')), 'the second set goes back to how to do it'); await p.tap('#go'); await hit(p, '#repPlus', 12 - Number(await v(p, '#repN'))); const two = await v(p, '#justB'); await p.tap('#justB', 100); r = await p.run(); ok(two === 'Make it 14 kg' && r.gx[0].kg === 14, 'offered after every set: ' + two);
  await p.tap('#go'); await p.tap('#go'); ok(!(await p.isVisible('#justB')), 'not before another exercise'); await finish(p); d = (await p.store()).g[0]; ok(J(d.sets.goblet.map(s => s[0])) === '[8,12,14]', 'saved: ' + J(d.sets.goblet)); await p.done();
  p = await go({ glv:'new', gpick:{ 'fa:1':'chestpress', 'fa:0':'legpress' } }); await p.tap('#go'); await p.tap('#typeW', 100); await p.fill('#kgIn', '60'); await p.tap('#typeW', 100); await p.tap('#go'); await hit(p, '#repMinus', 5); ok(await v(p, '#justB') === 'Make it 45 kg', 'too heavy: ' + await v(p, '#justB')); await p.done();
  p = await go(Object.assign({}, gob, { unit:'lb', gpick:{ 'fa:0':'backsq' } })); await p.tap('#go'); await p.tap('#go'); await hit(p, '#repPlus', 12 - Number(await v(p, '#repN'))); const q5 = Number((await v(p, '#justB')).match(/[\d.]+/)[0]); ok(q5 > 45 && q5 % 5 === 0, 'pounds land on fives: ' + await v(p, '#justB')); await p.done();
  p = await go(sq, [one('2026-06-01', all(60, 6))]); await p.tap('#go'); ok(!/First time/.test(await v(p, '#cue')), 'nor is it called a first time'); await p.tap('#go'); await hit(p, '#repPlus', 9); ok(!(await p.isVisible('#justB')), 'an exercise with history never suggests'); await p.done();
  p = await go({ glv:'strong', gp:'ul', gi:0, gpick:{ 'ua:0':'bench' } }); await p.tap('#go'); for(let i = 0; i < 60 && !/pull-up/i.test(await v(p, '#title')); i++) await p.tap('#go', 1250); if(/^Rest/.test(await v(p, '#eyebrow'))) await p.tap('#go'); ok(/pull-up/i.test(await v(p, '#title')) && !/First time/.test(await v(p, '#cue')), 'nor a bodyweight move'); await p.done();

  /* a lift that is stuck */
  const rule = async (g, s, now) => { const q = await go(Object.assign({}, sq, s), g, now), o = { line:await v(q, '#today') }; await q.tab('plan'); [o.w, o.t] = await q.$eval('#gList li:first-child', li => [Number(li.querySelector('output').textContent), li.querySelectorAll('.tg')[1].textContent]); await q.tab('log'); o.box = await q.$('#nextBox') ? await v(q, '#nextBox') : ''; await q.tab('progress'); o.row = await v(q, '#gymProg .prow:has(b:text("Back squat")) .ps'); await q.context().close(); return o; };
  const four = [['2026-05-22', 8], ['2026-05-25', 8], ['2026-05-28', 8], ['2026-06-01', 8]], S4 = l => l.map(([a, n, more]) => one(a, all(80, n), more)); let o = await rule(S4(four));
  ok(o.w === 80 && /^No gain in four sessions: go down to 70 kg and build up\.$/.test(o.t) && /^Back squat is stuck: open Log\.$/.test(o.line) && /No gain in four sessions/.test(o.row) && /Back squat, 80.kg.*→.70.kgChange/.test(o.box), 'four equal sessions: ' + o.t + ' ' + o.line + ' ' + o.box);
  o = await rule(S4(four.slice(1))); ok(/^Same weight/.test(o.t) && !/stuck/.test(o.line) && /Same weights next time\./.test(o.box), 'three are not: ' + o.t + ' ' + o.line + ' ' + o.box);
  o = await rule(S4([['2026-05-22', 8], ['2026-05-25', 8], ['2026-05-28', 8]]).concat(one('2026-06-01', all(70, 8, 2), { light:'easy' }))); ok(/^Same weight/.test(o.t), 'an easy week does not count: ' + o.t); o = await rule(S4([['2026-05-20', 8], ['2026-05-22', 8]]).concat(one('2026-05-25', all(70, 8, 2), { light:'easy' }), S4([['2026-05-28', 8], ['2026-06-01', 8]]))); ok(/^No gain/.test(o.t), 'nor does it break the four: ' + o.t);
  o = await rule(S4(four.slice(0, 3)).concat(one('2026-06-01', [[80, 9], [80, 8], [80, 8]]))); ok(/^Same weight/.test(o.t), 'one more rep clears it: ' + o.t); o = await rule(S4(four.slice(0, 3)).concat(one('2026-06-01', all(80, 8, 2), { want:{ backsq:3 } }))); ok(/^Same weight: aim/.test(o.t), 'a set missing is not a plateau: ' + o.t);
  o = await rule(['2026-05-22', '2026-05-25', '2026-05-28', '2026-06-01'].map(a => gses(on(a), { backsq:all(20, 8) }))); ok(/^No gain in four sessions: lower each rep for 3 seconds\.$/.test(o.t) && /lower each rep for 3 seconds/.test(o.box) && !/Change/.test(o.box), 'no lighter bar: slower reps: ' + o.t);
  p = await go(sq, S4(four)); await p.tab('log'); await p.click('#gup-backsq'); await p.wait(100); d = await p.store(); ok(d.s.gw.backsq.kg === 70 && /Back squat, 80.kg→.70.kgSet for next time/.test(await v(p, '#nextBox')) && await p.evaluate(() => document.activeElement.id) === 'undo', 'Change sets it, with Undo: ' + await v(p, '#nextBox'));
  await p.click('#undo'); await p.wait(100); ok(!(await p.store()).s.gw.backsq && await p.isVisible('#gup-backsq'), 'Undo takes it back'); await p.click('#gup-backsq'); await p.wait(100); await p.tab('plan'); ok(/You set this weight/.test(await v(p, '#gList li:first-child')), 'Plan follows'); await p.click('#gw-backsq-p'); await p.wait(50); await p.tab('log'); ok(/→.75.kg/.test(await v(p, '#nextBox')), 'and a weight set in Plan shows in the card: ' + await v(p, '#nextBox')); await p.click('#undo'); await p.wait(100); ok((await p.store()).s.gw.backsq.kg === 75, 'Undo never takes back a weight set by hand since');
  await p.tab('plan'); await p.click('#gw-backsq-m'); await p.tab('timer'); await p.tap('#go'); ok(await v(p, '#repN2') === '70', 'the next session starts at it'); await finish(p); await p.tap('#go'); await p.tab('log'); ok(!/No gain/.test(await v(p, '#nextBox')) && !/No gain/.test(await v(p, '#lastBody .ses')), 'and it is not called stuck again at once'); await p.done('stuck: no errors');

  /* the Next time card with gym, circuits, both */
  const lift5 = { backsq:all(60, 10), bench:all(50, 10), barrow:all(40, 12), legcurl:all(30, 18), latraise:all(5, 18, 2), ohtri:all(10, 18, 2) }; p = await go(sq, [gses(on('2026-06-01'), lift5)]); await p.tab('log');
  ok(await p.$$eval('#nextBox .nrow', l => l.length) === 4 && /and 2 more$/.test(await v(p, '#nextBox')) && /Back squat, 60.kg→.65.kgSet for next time/.test(await v(p, '#nextBox')) && !(await p.$('#applyAll')), 'only gym history: four lines and the rest counted: ' + await v(p, '#nextBox')); await p.done();
  const H1 = [ses('2026-05-30T08:00:00', 'a', [30, 30, 30])]; p = await go(sq, S4(four), '', { hist:H1 }); await p.tab('log'); const card = await v(p, '#nextBox'), n1 = Number((await v(p, '#applyAll')).match(/\d+/)[0]), n2 = await p.$$eval('#nextBox [id^="up-"]', l => l.length); ok(n1 === n2 && card.indexOf('Circuit') < card.indexOf('Gym') && await p.isVisible('#gup-backsq'), 'circuits first, and "Make all" counts only those: ' + n1 + ' of ' + n2);
  await p.click('#applyAll'); await p.wait(100); d = await p.store(); ok(!d.s.gw.backsq && await p.isVisible('#gup-backsq'), 'it leaves the gym alone'); await p.click('#gup-backsq'); await p.wait(100); await p.click('#undo'); await p.wait(100); d = await p.store(); ok(!d.s.gw.backsq && J(d.s.lv) === J(LV), 'one Undo takes both back'); await p.done();
  p = await go(sq, S4(four.slice(1)), '', { hist:[ses('2026-05-30T08:00:00', 'a', [9, 9, 9])] }); await p.tab('log'); ok(/Same levels next time\./.test(await v(p, '#nextBox')), 'both, and nothing to change: ' + await v(p, '#nextBox')); await p.done(); p = await go(Object.assign({ deload:{ week:'2026-06-01', rounds:3 } }, sq), S4(four)); await p.tab('log'); ok(!/Back squat/.test(await v(p, '#nextBox')) && !/stuck/.test(await v(p, '#today')), 'an easy week shows no gym lines: ' + await v(p, '#nextBox')); await p.done();

  /* 30 minutes today */
  p = await go({ warm:5 }, [one('2026-06-01', all(80, 8))]); await p.tap('#edit', 100); ok(await p.$eval('#edC', e => e.getAttribute('aria-label')) === 'Time today' && await p.isVisible('#edC') && await p.isChecked('#tt-0'), 'Change today asks for the time'); await p.click('#tt-1 + label'); await p.wait(100);
  let t = await p.store('bwct.td'); const outs = await p.$$eval('#line li.out', l => l.length); await p.tap('#edit', 100); ok(t.short === 1 && outs === 3 && await v(p, '#detail') === '4 exercises · 8 sets · short day' && J(await p.$$eval('#line li b', l => l.map(b => b.textContent))) === '["Back squat","Barbell bench press","Barbell row","Seated leg curl"]', 'the trained Full body A: ' + await v(p, '#detail') + ', ' + await v(p, '#clock'));
  await p.tap('#edit', 100); await p.click('#line [data-id="latraise"]'); await p.wait(50); await p.tap('#edit', 100); await p.reload(); await p.wait(500); ok(/^5 exercises · 10 sets · short day/.test(await v(p, '#detail')), 'one put back stays, also after a reload: ' + await v(p, '#detail'));
  await p.tap('#go'); r = await p.run(); ok(r.light === 'short' && r.gx.length === 5 && r.gx.every(g => g.sets === 2) && r.steps.filter(s => s.k === 'warm').reduce((n, s) => n + s.dur, 0) === 180, 'two sets each and the 3-minute warm-up'); await p.reload(); await p.wait(500); await p.tap('#go'); await p.tap('#nextw'); await finish(p); d = await p.store(); let g = d.g[1];
  ok(g.light === 'short' && !g.partial && g.n === 5 && d.s.gi === 1 && !(await p.store('bwct.td')) && /1 of 3|2 of 3/.test(await v(p, '#goals')), 'saved as a short day, it counts, and the routine moves on'); ok(/Short day: your weights stay as they were/.test(await v(p, '#facts')), 'the finish says so: ' + await v(p, '#facts')); await p.tap('#toLog', 200); ok(/· short/.test(await v(p, '#lastBody')) && /Short day\. After it: 80 kg\./.test(await v(p, '#lastBody')) && !/Easy week/.test(await v(p, '#lastBody')), 'so does Log'); await p.tab('timer'); await p.tap('#go'); ok(!/short day/.test(await v(p, '#detail')) && /^7 exercises/.test(await v(p, '#detail')), 'the next day is a full one again: ' + await v(p, '#detail')); await p.done('short day: no errors');
  p = await go({ warm:0 }); await p.tap('#edit', 100); await p.click('#tt-1 + label'); await p.click('#tg-1 + label'); await p.wait(100); ok(await p.$$eval('#line li.out', l => l.length) > 0 && await p.isChecked('#tt-1'), 'another day keeps to 30 minutes'); await p.tap('#edit', 100); await p.tap('#go'); r = await p.run(); ok(r.steps[0].k === 'lift' && r.gx.length >= 3, 'no warm-up when it is off'); await p.done();
  p = await go({ warm:0 }); await p.tap('#edit', 100); await p.click('#tt-1 + label'); await p.click('#tt-0 + label'); await p.wait(100); await p.tap('#edit', 100); ok(await v(p, '#detail') === '7 exercises · 19 sets · no warm-up', 'Full puts everything back: ' + await v(p, '#detail')); await p.tap('#edit', 100); await p.click('#tt-1 + label'); await p.tap('#edit', 100); await p.jump(on('2026-06-04')); ok(/^7 exercises/.test(await v(p, '#detail')), 'it is for one day only'); await p.done();
  p = await go({ deload:{ week:'2026-06-01', rounds:3 } }, [one('2026-06-01', all(80, 8))]); await p.tap('#edit', 100); ok(!(await p.isVisible('#edC')), 'not offered in an easy week'); await p.done(); p = await go({}, [one('2026-05-01', all(80, 8))]); await p.tap('#edit', 100); ok(!(await p.isVisible('#edC')), 'nor after weeks away'); await p.done();
  const bad = []; for(const glv of ['new', 'mid', 'strong']) for(const [gp, days] of [['full', 2], ['ul', 4]]){ p = await go({ glv, gp, warm:5 }); for(let i = 0; i < days; i++){ await p.tap('#edit', 60); await p.click('#tg-' + i + ' + label'); await p.click('#tt-1 + label'); await p.wait(60); await p.tap('#edit', 60); const n = Number((await v(p, '#detail')).match(/^\d+/)[0]), m = Number((await v(p, '#clock')).match(/\d+/)[0]); if(n < 3 || m > 32 || m < 18) bad.push([glv, gp, i, n, m].join(' ')); } await p.context().close(); } ok(!bad.length, 'every day of every routine at three levels: at least three exercises, at most 32 minutes ' + bad.join('; '));
  const sh = (when, w, n) => one(when, all(w, n, 2), { light:'short' }); o = await rule([one('2026-06-01', all(80, 8)), sh('2026-06-03', 80, 10)], {}, on('2026-06-05')); ok(o.w === 80, 'a short day changes no weight: ' + o.w + ' ' + o.t);
  o = await rule([one('2026-06-01', all(80, 8)), sh('2026-06-08', 80, 10), sh('2026-06-15', 80, 10), sh('2026-06-22', 80, 10)], {}, on('2026-06-29')); ok(o.w === 85, 'but someone who always takes it still moves up: ' + o.w + ' ' + o.t); o = await rule([one('2026-06-01', all(80, 8)), one('2026-06-08', all(70, 10, 2), { light:'easy' }), one('2026-06-22', all(70, 10, 2), { light:'easy' })], {}, on('2026-06-29')); ok(o.w === 80, 'an easy week never does: ' + o.w);

  /* everything on screen, at every size */
  const GXs = new Function(src.slice(src.indexOf('/* FIG-START'), src.indexOf('/* CONTENT-END */')) + '; return Object.assign({}, GX_LOW, GX_UP);')(), bars = Object.keys(GXs).filter(id => GXs[id].kit === 'bar'), sizes = [[430, 932, 0], [430, 873, 34], [393, 793, 34], [390, 844, 34], [390, 797, 34], [375, 647, 0], [932, 430, 21, 59], [667, 375, 0]], off = [];
  const small = q => q.$$eval('#stage button, #stage .seg label', l => l.filter(b => b.offsetParent && (b.getBoundingClientRect().height < 43.5 || b.getBoundingClientRect().width < 43.5 || b.scrollWidth > b.clientWidth + 1)).map(b => (b.id || b.textContent) + ' small or cut')), over = q => q.evaluate(() => { const bx = i => { const e = document.getElementById(i), b = e.getBoundingClientRect(); return e.offsetParent && b.height ? b : null; }, out = [], ids = ['title', 'detail', 'lvl', 'digits', 'figBox', 'cue', 'aim', 'just', 'rw', 'rail', 'go', 'pause']; ids.forEach((a, i) => ids.slice(i + 1).forEach(b => { const x = bx(a), y = bx(b); if(x && y && x.left < y.right - 1 && y.left < x.right - 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 3) out.push(a + ' over ' + b); })); const u = document.getElementById('repUnit2'), g = document.createRange(); g.selectNodeContents(u); const a = g.getBoundingClientRect(); if(u.offsetParent) ['repMinus2', 'repPlus2'].forEach(i => { const b = bx(i); if(b && a.left < b.right && b.left < a.right) out.push('plates over ' + i); }); return out; });
  const sized = async ([w, h, inset, side]) => {
    for(const look of ['full', 'card', 'plain']){ const tag = w + 'x' + h + ' ' + look + ' ';
      const q = await go({ look, warm:5, gp:w === 375 ? 'ul' : 'full' }, [one('2026-06-01', all(80, 8))], '', { w, h, inset, side, ctx:{ reducedMotion:'reduce', colorScheme:look === 'plain' ? 'dark' : 'light' } }), see = async n => { const l = (await covered(q)).concat(await small(q), await faint(q)); if(await q.evaluate(() => document.documentElement.scrollWidth > innerWidth)) l.push('scrolls sideways'); if(l.length) off.push(tag + n + ': ' + l.join(', ')); };
      await q.tap('#edit', 60); await see('gym change'); await q.click('#tt-1 + label'); await q.wait(60); await see('30 min'); await q.tap('#edit', 60); await see('short start'); await q.context().close();
}
    const c = await go({ glv:'new', gpick:{ 'fa:0':'goblet' } }, [], '', { w, h, inset, side, ctx:{ reducedMotion:'reduce' } }), base = async n => { for(const look of ['full', 'card', 'plain']){ await c.evaluate(l => { document.documentElement.dataset.look = l; dispatchEvent(new Event('resize')); scrollTo(0, 0); }, look); await c.wait(50); const l = (await covered(c)).concat(await small(c), await over(c), await faint(c)); if(l.length) off.push(w + 'x' + h + ' ' + look + ' ' + n + ': ' + l.join(', ')); } };
    await c.tap('#go', 600); await base('first set'); await c.tap('#go', 600); await hit(c, '#repPlus', 9); await base('make it'); const run0 = await c.store('bwct.run');
    for(const [id, kg] of bars.map(b => [b, 142.5]).concat([['backsq', 177.5]])) for(const rest of [0, 1]){ const z = JSON.parse(J(run0)); z.run.gx[0] = Object.assign(z.run.gx[0], { id, x:[id, 'legpress'], kg }); z.run.log = { [id]:[[kg, 8]] }; z.run.steps.forEach(s => { if(s.x === 0 && s.r === 0) s.id = id; }); z.run.i = z.run.steps.findIndex(s => s.x === 0 && s.r === (rest ? 0 : 1) && s.k === (rest ? 'rest' : 'lift')); await c.evaluate(k => window.addEventListener('pagehide', () => localStorage.setItem('bwct.run', k)), J(z)); await c.reload(); await c.wait(200); await base(id + ' ' + kg + (rest ? ' rest' : ' set')); }
    if(c.errs.length) off.push(c.errs.join(' | ')); await c.context().close();
  };
  const jobs = sizes.slice(); await Promise.all([0, 1, 2].map(async () => { while(jobs.length) await sized(jobs.shift()); })); ok(bars.length > 7 && !off.length, 'the new states and ' + bars.length + ' barbell lifts with a long line of plates, eight sizes, three styles ' + off.length + ' ' + off.slice(0, 12).join(' ; '));
}

/* Yoga and martial arts: the voice that coaches, what a rest shows, both legs, the words at half time, closer figures; and the plate drawn as a ring. */
async function more_mat(browser, url){
  console.log('\nmartial arts and yoga: voice, rests, half time, figures');
  const src = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8'), C = new Function(src.slice(src.indexOf('/* FIG-START'), src.indexOf('/* CONTENT-END */')) + ';' + src.slice(src.indexOf('const STYLES = [WC]'), src.indexOf('const flowMin')) + '; return { FLOWS, MOVES_MA, CALLS_MA, GX, WC, FT, WC_MOVES, FT_MOVES, figPaths, figView, figTop, solve };')();
  const L = Object.values(C.FLOWS).flatMap(f => f.list.map((m, i) => ({ f, m, i }))), rounds = L.filter(z => z.m.calls), bad = [], rest = m => m.key === 'rest' || m.key === 'ft_rest';

  /* content: which rounds change sides at half time */
  const leg = k => /^(kick|side|kb_(teep|low|knee|check|12k|12n|tc)|ka_maegeri)$/.test(k), kicks = rounds.filter(z => z.m.calls.some(leg)), turns = rounds.filter(z => z.m.calls.filter(c => c === 'turn').length * 2 === z.m.calls.length);
  ok(kicks.length > 12 && kicks.every(z => /leg|foot/.test(z.m.half)), kicks.length + ' called rounds with a kick or knee change legs at half time ' + kicks.filter(z => !/leg|foot/.test(z.m.half)).map(z => z.f.id + ' ' + z.i));
  ok(turns.length === 3 && turns.every(z => z.m.half === ''), 'a round that turns every other call has no prompt to swap'); ok(rounds.filter(z => z.f.st === 'bx').every(z => !z.m.half), 'boxing stays on one side');
  const r5 = L.find(z => /^Round 5/.test(z.m.n)).m; ok(r5.half === 'Other foot forward.' && /front foot at half time/.test(r5.cue) && ['kb_12k', 'kb_12n', 'kb_tc', 'kb_free', 'kb_round'].every(k => C.MOVES_MA[k].half === 'Other foot forward.'), 'the last Wing Chun round and the kickboxing combinations change feet'); ok(L.every(z => z.m.cue.length <= 135), 'every cue is short enough');

  /* figures */
  const near = 'guard punch chain tan pak bong fook wu gaan jum biu lap tanda pakda lapda bonglap huen palm stan sfook swu'.split(' '), pts = d => [...(d || '').matchAll(/([ML])\s*(-?[\d.]+) (-?[\d.]+)|A[^A-Za-z]*?(-?[\d.]+) (-?[\d.]+)(?=[A-Za-z]|$)/g)].map(m => m[1] ? [+m[2], +m[3]] : [+m[4], +m[5]]);
  near.forEach(k => { const d = C.WC_MOVES[k].fig, b = d.zoom; if(!b){ bad.push(k + ': no zoom'); return; } for(let u = 0; u <= 1; u += 0.1) for(let t = 0; t < 1; t += 0.1){ const q = C.figPaths(d, u, t); pts(q.gf).concat(pts(q.gl), pts(q.arm)).forEach(([x, y]) => { if(x < b[0] + 1 || x > b[0] + b[2] - 1 || y < b[1] + 1 || y > b[1] + b[3] - 1) bad.push(k + ': hand at ' + x + ' ' + y); }); if(C.solve(d, u, t).H[1] - 9 < b[1]) bad.push(k + ': head cut'); } });
  ['stance', 'hold', 'turn', 'step', 'kick', 'side', 'pushup'].forEach(k => { if(C.WC_MOVES[k].fig.zoom) bad.push(k + ': should show the whole body'); }); ok(!bad.length, near.length + ' hand techniques are drawn from the hips up, hands and head inside the picture ' + [...new Set(bad)].slice(0, 5).join(' ; ')); bad.length = 0;
  Object.keys(C.GX).filter(k => C.GX[k].kit === 'bar').forEach(k => { const d = C.GX[k].fig, y0 = C.figView(d)[1]; [0, 0.25, 0.5, 0.75, 1].forEach(u => { const q = C.solve(d, u, 0), g = C.figPaths(d, u, 0).gf, top = Math.min(...[...g.matchAll(/M(-?[\d.]+) (-?[\d.]+)a([\d.]+)/g)].map(m => +m[2] - +m[3]), ...pts(g).map(z => z[1])); if(top < y0 + 1) bad.push(k + ' ' + u + ': plate cut, ' + top + ' above ' + y0); if(!q.S) bad.push(k); }); }); ok(!bad.length, 'no barbell plate is cut at the top of the picture ' + bad.join(' ; '));

  /* a voice that writes down what is said and when */
  const hear = () => { window.said = []; window.hushed = 0; window.SpeechSynthesisUtterance = function(t){ this.text = t; }; Object.defineProperty(window, 'speechSynthesis', { configurable:true, value:{ speak(u){ window.said.push([Date.now(), u.text]); }, cancel(){ window.hushed++; }, getVoices(){ return []; }, addEventListener(){}, speaking:false, pending:false, paused:false, resume(){} } }); };
  const still = { reducedMotion:'reduce' }, base = (id, n, s) => Object.assign(saved([], Object.assign({ week:C.FLOWS[id].k === 'ma' ? WEEK(0, 0, 3, 0, 0) : WEEK(0, 0, 0, 3, 0), mst:C.FLOWS[id].st || 'wc' }, s || {})), { g:[], x:Array.from({ length:n }, (_, i) => ({ ts:Date.parse('2026-05-0' + (i + 1) + 'T10:00:00'), k:C.FLOWS[id].k, id, dur:C.FLOWS[id].list.reduce((t, m) => t + m.dur, 0) })) });
  const pick = async (p, id) => { await p.tap('#edit', 100); await p.click('#pick [data-flow="' + id + '"]'); await p.wait(100); }, said = p => p.evaluate(() => window.said);
  const whole = async (id, n, s) => { const p = await open(browser, url, { ctx:still, init:hear, data:base(id, n, s) }); await pick(p, id); await p.tap('#go', 0); await p.wait((C.FLOWS[id].list.reduce((t, m) => t + m.dur, 0) + 5) * 1000); const a = await said(p), end = await p.txt('#go'); if(end !== 'Back to start') bad.push(id + ' did not finish'); await p.done(id + ' from start to end'); return a; };
  const halves = new Set(L.map(z => z.m.half).filter(Boolean)), timing = (id, a) => {   /* nothing over a half-way prompt, and every line has time to be said */
    const o = []; a.forEach(([t, w], i) => { const b = a[i + 1]; if(halves.has(w)){ if(b && b[0] - t < 2000) o.push(b[1].slice(0, 20) + ' ' + (b[0] - t) + ' ms after ' + w); if(i && t - a[i - 1][0] < 1900) o.push(a[i - 1][1].slice(0, 20) + ' ' + (t - a[i - 1][0]) + ' ms before ' + w); } else if(b && b[0] - t < Math.min(w.length * 70, 60000) - 300) o.push('no time for "' + w.slice(0, 40) + '": ' + (b[0] - t) + ' ms'); });
    ok(!o.length && a.length > 10, id + ': ' + a.length + ' lines, none over a half-way prompt or cut off by the next ' + o.slice(0, 5).join(' ; ')); };
  const [w1, w3, w10, k4, yo, y3] = await Promise.all([whole('wc1', 0), whole('wc1', 2), whole('wc10', 0), whole('kb4', 0), whole('morning', 0), whole('morning', 2)]), T = a => a.map(z => z[1]), wc = k => C.WC_MOVES[k], all = T(w1); if(process.env.SAY) console.log(T(w1).concat(T(k4), T(yo)).join('\n'));
  ok(all[0] === 'First steps. March in place. ' + wc('march').cue && all.includes('Rest. Next, tan sau. ' + wc('tan').cue) && T(k4).includes('Rest. Next, called round: one two low kick, one two knee, elbow.') && all.includes('Tan sau.') && all.includes('Next, pak sau.') && all.includes('Pak sau. ' + wc('pak').cue), 'on a new install the voice names and explains each drill, a rest announces the next one, and after a rest only the name is said');
  ok(all.includes('Rest. Next, training stance.') === false && all.includes('Training stance. ' + wc('stance').cue.replace('Training stance. ', '')) && !/yee jee/i.test(all.join()), 'a name an English voice cannot say is said in English, once');
  const ca = all.indexOf('Called round. Get ready.'); ok(all[ca - 1] === 'Rest. Next, called round: punch, tan sau, pak sau. ' + wc('round').cue && all.slice(ca + 1, -2).length > 12 && all.slice(ca + 1).filter(t => !['Punch', 'Tan sau', 'Pak sau', 'Swap your lead hand.'].includes(t)).join('|') === 'Easy minute. ' + wc('easy').cue + '|Session done.', 'the rest before a called round names the calls, and in the round only calls are said');
  if(process.env.SAY) console.log('---\n' + T(w3).join('\n')); ok(!all.some(t => /^Next, rest/.test(t)) && !all.some((t, i) => i && /^Rest\. /.test(all[i - 1]) && /^Next/.test(t)) && new Set(all.filter(t => /^Next, /.test(t))).size === all.filter(t => /^Next, /.test(t)).length, 'the next move is announced once: not again at the end of a rest that has named it, and never a rest');
  const cues = L.map(z => z.m.cue.slice(-24)), told = a => T(a).filter(t => cues.some(q => t.includes(q))); ok(told(w1).length > 8 && !told(w3).length && T(w3).includes('Rest. Next, tan sau.') && T(w3).includes('First steps. March in place.'), 'the third time only names are said'); ok(told(yo).length > 5 && !told(y3).length && T(yo).some(t => /^Next, /.test(t)), 'the same in yoga');
  timing('wc1', w1); timing('wc10', w10); timing('kb4', k4); timing('morning', yo); ok(T(w10).filter(t => t === 'Called round. Get ready.').length === 5 && T(w10).includes('Rest. Next, called round. ' + C.FLOWS.wc10.list[7].cue), 'with more than four calls the round is announced without the list');

  /* the switch */
  let p = await open(browser, url, { w:375, h:647, ctx:still, init:hear, data:base('wc1', 0) }), d;
  if(!(await p.$('#seeb'))) await p.evaluate(() => { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'See moves'; document.getElementById('edit').before(b); });
  const row = () => p.$$eval('#stage .minor button', v => v.filter(b => b.offsetParent).map(b => { const r = b.getBoundingClientRect(); return [b.textContent, r.width >= 44 && r.height >= 44 && b.scrollWidth <= b.clientWidth && r.right <= innerWidth && Math.round(r.top)]; })), r3 = await row();
  ok(r3.length === 3 && r3[2][0] === 'Voice: on' && r3.every(z => z[1] && z[1] === r3[0][1]), 'See moves, Change today and Voice: on fit in one row at 375 px: ' + r3.map(z => z.join(' ')).join(', '));
  ok(await p.evaluate(() => { const s = document.getElementById('stage'), g = document.getElementById('gv'), a = s.offsetHeight; g.hidden = true; const b = s.offsetHeight; g.hidden = false; return a === b; }), 'and the switch adds no height');
  await p.tap('#gv', 100); d = await p.store(); ok(d.s.gv === 0 && await p.txt('#gv') === 'Voice: off' && await p.getAttribute('#gv', 'aria-pressed') === 'false' && !(await said(p)).length, 'one tap turns the voice off, and that is saved'); await p.tap('#gv', 100); ok((await p.store()).s.gv === 1 && T(await said(p)).join() === 'Voice on.', 'the next turns it on and says so');
  await p.tap('#edit', 100); ok(!(await p.isVisible('#gv')), 'not shown while Change today is open'); await p.tap('#edit', 100); const seen = []; for(const k of ['body', 'gym', 'yoga', 'walk', 'ma']){ await p.kind(k); if(await p.isVisible('#gv')) seen.push(k); } ok(seen.join() === 'yoga,ma', 'only for yoga and martial arts: ' + seen);
  await p.put(q => { q.s.cues = 'off'; }); ok(!(await p.isVisible('#gv')), 'not with Cues off'); await p.done();
  p = await open(browser, url, { init:() => { delete window.speechSynthesis; delete Window.prototype.speechSynthesis; }, data:base('wc1', 0) }); ok(!(await p.evaluate(() => 'speechSynthesis' in window)) && !(await p.isVisible('#gv')), 'not on a phone without speech'); await p.done();
  const silent = async (s, what) => { const a = await whole('wc1', 0, s); ok(!a.length, what + ' ' + T(a).slice(0, 3).join(' | ')); }; await Promise.all([silent({ cues:'off' }, 'Cues off: silent'), silent({ cues:'voice', gv:0 }, 'the switch off: silent from start to end, even with Cues on Voice')]);
  p = await open(browser, url, { ctx:still, init:hear, data:saved([], { warm:0, cues:'beeps', gv:1 }) }); for(let i = 0; i < 6; i++) await p.tap('#go', 3000); ok(!(await said(p)).length, 'a circuit with Beeps still says nothing'); await p.done();

  /* paused, resumed, reloaded */
  p = await open(browser, url, { ctx:still, init:hear, data:base('wc1', 0) }); await p.tap('#go'); await p.tap('#go'); const n0 = (await said(p)).length; await p.tap('#pause', 500); await p.tap('#back'); await p.wait(20000); ok((await said(p)).length === n0, 'nothing is said while paused'); await p.tap('#pause', 500); ok(/^First steps\.|^March in place/.test(T(await said(p)).pop()) || (await said(p)).length === n0, 'and Resume says where you are: ' + T(await said(p)).pop());
  await p.wait(41000); ok(T(await said(p)).pop() === 'Next, arm circles.', 'six seconds before the end the next move is named'); await p.reload(); await p.wait(500); await p.tap('#go', 1500); ok(!T(await said(p)).some(t => /^Next/.test(t)), 'and not again after a reload'); await p.done();
  p = await open(browser, url, { ctx:still, data:base('wc1', 0, { gv:'x' }) }); ok(await p.txt('#gv') === 'Voice: on', 'an unknown setting counts as on'); await p.put(q => { q.s.gv = 0; }); const o = saved([], {}); delete o.s.gv;
  await p.setInputFiles('#bkfile', { name:'b.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(o)) }); await p.waitForTimeout(300); await p.clock.fastForward(800); await p.waitForTimeout(700); await p.wait(400); ok((await p.store()).s.gv === 0, 'a backup too old to know the switch leaves it alone'); await p.done();

  /* a rest shows what comes next; the half-way prompt is written; the figure keeps its size through a called round */
  const box = p => p.evaluate(() => { const f = document.getElementById('fig'); return f.getAttribute('viewBox') + (f.classList.contains('zoom') ? ' ' + getComputedStyle(f).overflowX : ''); }), body = p => p.evaluate(() => document.getElementById('fgArm').getAttribute('d')), to = async (p, i) => { while((await p.run()).i < i) await p.tap('#go', 450 + 850); };
  p = await open(browser, url, { ctx:still, data:base('wc1', 0) }); const tiles = await p.$$eval('#line svg', v => v.map(s => s.getAttribute('viewBox') + ' ' + getComputedStyle(s).overflowX)); ok(tiles.filter(t => t === C.WC_MOVES.tan.fig.zoom.join(' ') + ' hidden').length === 4, 'the tiles show the hands up close: ' + tiles.join(', '));
  await p.tap('#go'); const W1 = C.FLOWS.wc1.list, ti = W1.findIndex(m => m.key === 'tan'), ri = W1.findIndex(m => m.calls); await to(p, ti - 1); const rs = [await p.txt('#eyebrow'), await p.txt('#title'), await p.txt('#detail'), await p.txt('#cue'), await p.txt('#go'), await p.getAttribute('#stage', 'class')], rb = [await box(p), await body(p)];
  ok(rs[0] === 'Rest · next ' + (ti + 1) + ' of ' + W1.length && rs[1] === 'Tan sau' && rs[2] === 'This comes next.' && rs[3] === wc('tan').cue && rs[4] === 'Skip rest' && /\brest\b/.test(rs[5]), 'a rest names and explains the next drill: ' + rs.slice(0, 3).join(' / ')); await p.tap('#go'); ok(rb[0] === await box(p) && rb[1] === await body(p) && /hidden$/.test(rb[0]), 'and shows its figure: ' + rb[0]);
  ok(await p.txt('#detail') === 'Then pak sau', 'the drill says what follows'); await p.wait(28800); const h1 = await p.txt('#detail'), m1 = await p.$eval('#fig', e => e.classList.contains('mir')); await p.wait(3500); const h2 = await p.txt('#detail'); await p.wait(2000); ok(h1 === 'Switch arms.' && h2 === h1 && m1 && await p.txt('#detail') === 'Then pak sau', 'the half-way prompt is written for five seconds: ' + h1);
  await to(p, ri - 1); ok(await p.txt('#title') === 'Called round' && await p.txt('#detail') === 'Punch · Tan sau · Pak sau', 'before a called round the rest lists the calls'); const sizes = new Set([await box(p)]); await p.tap('#go'); for(let i = 0; i < 12; i++){ sizes.add(await box(p)); await p.skip(3500); await p.wait(250); } ok(sizes.size === 1 && /hidden$/.test([...sizes][0]), 'the figure keeps one size from call to call'); await p.done();
  p = await open(browser, url, { ctx:still, data:base('wc10', 0) }); await pick(p, 'wc10'); await p.tap('#go'); const W10 = C.FLOWS.wc10.list, r1 = W10.findIndex(m => m.calls), r4 = W10.findIndex(m => /^Round 4/.test(m.n)); await to(p, r1 - 1); ok(await p.txt('#detail') === '8 techniques, called out', 'more than four calls are counted'); await to(p, r4 - 1); const s4 = new Set([await box(p)]); await p.tap('#go'); for(let i = 0; i < 14; i++){ s4.add(await box(p)); await p.skip(5800); await p.wait(250); } ok(s4.size === 1 && !/hidden/.test([...s4][0]), 'with a step or a kick among the calls the whole body shows throughout: ' + [...s4]); await p.done();
  p = await open(browser, url, { ctx:still, data:base('kb2', 0) }); await pick(p, 'kb2'); await p.tap('#go'); const K2 = C.FLOWS.kb2.list, btn = []; for(let i = 0; i < K2.length; i++){ btn.push(K2[i].key + ' ' + await p.txt('#go')); if(i < K2.length - 1) await p.tap('#go'); } ok(btn.includes('ft_rest Skip rest') && btn.includes('ft_calf Next stretch') && btn.includes('ft_hip Next stretch') && btn[btn.length - 1] === 'ft_breathe Finish' && !btn.some(t => /Skip rest/.test(t) && !/^ft_rest/.test(t)), 'stretches read Next stretch, only a rest reads Skip rest'); await p.done();
  p = await open(browser, url, { ctx:still, data:base('morning', 0) }); await pick(p, 'morning'); await p.tap('#go'); const Y = C.FLOWS.morning.list, yi = Y.findIndex(m => m.half); await to(p, yi); await p.skip(Y[yi].dur * 500 - 1500); await p.wait(1200); ok(await p.txt('#detail') === Y[yi].half, 'in yoga too: ' + Y[yi].half); await p.done();
  const ring = await (async () => { const q = await open(browser, url, { data:base('wc1', 0) }); await q.tap('#go'); const r = await q.evaluate(([a, b]) => { const f = (d, x, y) => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'path'); e.setAttribute('d', d); document.getElementById('fig').append(e); const v = e.isPointInFill(new DOMPoint(x, y)); e.remove(); return v; }; return [a, b].map(([d, x, y, o, i]) => [f(d, x, y), !f(d, x, y - (i + 3) / 2), !f(d, x + (i + 3) / 2, y), f(d, x, y - (o + i) / 2), f(d, x + (o + i) / 2, y), !f(d, x, y - o - 0.5)].every(Boolean)); }, [[C.figPaths(C.GX.rdl.fig, 0, 0).gf, 118, 69, 15, 11.4], [C.figPaths(C.GX.deadlift.fig, 0, 0).gf, 117, 118, 14, 10.5]]); await q.context().close(); return r; })(); ok(ring.every(Boolean), 'a barbell plate is an open ring with a hub ' + ring);

  /* a plate is wider than a hand: it must keep clear of the words over the figure */
  const bars = Object.keys(C.GX).filter(k => C.GX[k].kit === 'bar'); let shots = 0; const lift = { now:'2026-06-03T10:00:00', data:Object.assign(saved([], { glv:'new', warm:0, week:WEEK(0, 3, 0, 0, 0) }), { g:[], x:[] }) }; p = await open(browser, url, lift); await p.tap('#go'); const b0 = await p.store('bwct.run'); await p.done();
  for(const id of bars){ const q = JSON.parse(JSON.stringify(b0)), g = q.run.gx[0]; g.id = id; g.x = [id, 'legpress', 'goblet']; g.kg = 60; p = await open(browser, url, Object.assign({ run:q }, lift)); await p.tap('#pause', 300); if((await p.txt('#title')) !== C.GX[id].n) bad.push(id + ': not on screen');
    for(const [w, h] of [[430, 932], [430, 873], [390, 797], [375, 647], [844, 390], [667, 375]]){ await p.setViewportSize({ width:w, height:h }); for(const ms of [300, 700, 700, 700]){ await p.wait(ms); shots++; const n = await p.evaluate(() => { const f = document.getElementById('fig'), m = f.getScreenCTM().inverse(), ps = [...f.querySelectorAll('path')].filter(e => e.id !== 'fgProps' && e.id !== 'fgGhost'), o = []; ['nextUp', 'setTime'].forEach(i => { const e = document.getElementById(i), b = e.getBoundingClientRect(); if(!b.width || getComputedStyle(e).visibility === 'hidden') return; let n = 0; for(let x = b.left + 1; x < b.right; x += 3) for(let y = b.top + 3; y < b.bottom - 3; y += 3) if(ps.some(z => z.isPointInFill(new DOMPoint(x, y).matrixTransform(m)))) n++; if(n > 2) o.push(i + ' ' + n); }); return o; }); if(n.length) bad.push(id + ' ' + w + 'x' + h + ': figure over ' + n.join(', ')); } } await p.context().close(); }
  ok(!bad.length && shots > 200, 'plates keep clear of the set time and the next exercise: ' + shots + ' screens ' + [...new Set(bad)].slice(0, 12).join(' ; ')); bad.length = 0;

  /* the rests with the most to say, at every size and style */
  const loud = [...new Set(['wc7', 'wc9', 'wc10', 'kb2', 'kb4', 'ka3', 'bx3'].flatMap(id => { const l = C.FLOWS[id].list, r = l.map((m, i) => i).filter(i => rest(l[i])), len = i => l[i + 1].cue.length + 3 * l[i + 1].n.length; return [r.reduce((a, b) => len(a) >= len(b) ? a : b), r.find(i => l[i + 1].key === 'pushup')].filter(i => i != null).map(i => id + ' ' + i); }))]; let n = 0;
  await Promise.all([0, 1, 2].map(async k => { for(const z of loud.filter((x, i) => i % 3 === k)){ const [id, i] = z.split(' '), q0 = await open(browser, url, { ctx:still, data:base(id, 0) }); await pick(q0, id); await q0.tap('#go'); const st = await q0.store('bwct.run'); st.run.i = +i; await q0.context().close();
    const q = await open(browser, url, { ctx:still, data:base(id, 0), run:st }), c = await q.context().newCDPSession(q); await q.tap('#pause', 300); if((await q.txt('#title')) !== C.FLOWS[id].list[+i + 1].n) bad.push(z + ': not on screen');
    for(const [w, h, b, side] of TALL.concat(SMALL, WIDE)){ await q.setViewportSize({ width:w, height:h }); await c.send('Emulation.setSafeAreaInsetsOverride', { insets:{ bottom:b, bottomMax:b, left:side || 0, leftMax:side || 0, right:side || 0, rightMax:side || 0 } });
      for(const look of ['full', 'card', 'plain']){ await q.evaluate(l => { document.documentElement.dataset.look = l; dispatchEvent(new Event('resize')); scrollTo(0, 0); }, look); await q.wait(250); n++; const x = await covered(q), g = await q.evaluate(() => { const r = i => document.getElementById(i).getBoundingClientRect(), o = [], f = r('fig'), d = r('digits'), u = r('cue'), t = document.getElementById('title'); if(f.height < 48) o.push('figure ' + Math.round(f.height)); if(f.left < d.right - 1 && d.left < f.right - 1 && Math.min(f.bottom, d.bottom) - Math.max(f.top, d.top) > 3) o.push('figure over digits'); if(u.bottom > innerHeight || (u.height && u.bottom > r('go').top + 1 && u.right > r('go').left && innerWidth < innerHeight)) o.push('cue'); if(t.scrollWidth > t.clientWidth + 1) o.push('title cut'); return o; }); if(x.length || g.length) bad.push(z + ' ' + w + 'x' + h + ' ' + look + ': ' + x.concat(g).join(', ')); } }
    if(q.errs.length) bad.push(q.errs[0]); await q.context().close(); } })); ok(!bad.length && n > 200, 'the longest rests fit at every size and style: ' + n + ' screens ' + bad.slice(0, 6).join(' ; '));
}

/* Today: walks that stay logged, the session picker, sessions added by hand, finish screens, tomorrow, See moves. */
async function more_today(browser, url){
  console.log('\ntoday, more');
  const data = (wk, o, s) => Object.assign(saved([], Object.assign({ week:wk }, s)), { g:[], x:[] }, o), M = (when, id, more) => Object.assign({ ts:Date.parse(when), k:'ma', id, dur:900 }, more), R = (n, kg, reps) => Array.from({ length:n }, () => [kg, reps]);
  const W = WEEK(1, 2, 2, 1, 5), day = '2026-06-01'; let p, d;

  /* 4A: a logged walk is safe */
  p = await open(browser, url, { data:data(W) }); await p.kind('walk');
  ok(await p.txt('#go') === 'Log 30 min walk' && await p.$$eval('#edr label[for^="twm"]', v => v.map(e => e.textContent).join()) === '15 min,30 min,45 min,60 min', 'a walk starts at 30 of 15, 30, 45 and 60 minutes');
  const at = await p.$eval('#go', e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await p.mouse.click(...at); await p.wait(600); await p.mouse.click(...at); await p.wait(600); d = await p.store();
  ok(d.w[day] === 30 && !(await p.isVisible('#go')) && await p.txt('#detail') === '30 minutes logged today' && await p.txt('#today') === '1 of 5 walks this week.', 'one tap logs it, and a second tap in the same place 0.6 s later does not take it away: ' + await p.txt('#today'));
  ok(await p.$eval('#detail', e => getComputedStyle(e, '::before').borderBottomWidth) === '3px' && await p.txt('#walkRm') === 'Remove walk', 'with a tick, and a small Remove walk'); await p.wait(800);
  await p.click('#walkRm'); await p.wait(100); ok(await p.txt('#walkRm') === 'Remove?', 'Remove walk asks first'); await p.wait(200); await p.click('#walkRm'); await p.wait(100); ok((await p.store()).w[day] === 30, 'a bounced second tap does not remove it');
  await p.wait(3500); ok(await p.txt('#walkRm') === 'Remove walk', 'after three seconds it asks again'); await p.click('#walkRm'); await p.wait(100); ok((await p.store()).w[day] === 30, 'and a late tap only asks');
  await p.wait(600); await p.click('#walkRm'); await p.wait(600); ok(!(await p.store()).w[day] && await p.txt('#go') === 'Log 30 min walk' && !(await p.isVisible('#walkRm')), 'a second tap after half a second removes it');
  await p.tap('#go', 600); await p.click('#twm-45 + label'); await p.wait(500); ok(await p.txt('#go') === 'Change to 45 min' && (await p.store()).w[day] === 30, 'another length brings the main button back'); await p.tap('#go', 600); ok((await p.store()).w[day] === 45 && !(await p.isVisible('#go')), '30 becomes 45');
  await p.click('#twm-15 + label'); await p.wait(500); await p.tap('#go', 600); ok((await p.store()).w[day] === 15 && await p.$eval('#walk-15', e => e.checked), 'and 15, which the week card shows too'); await p.click('#walk-60 + label'); await p.wait(100); ok((await p.store()).w[day] === 60 && await p.txt('#detail') === '60 minutes logged today' && !(await p.isVisible('#go')), 'a length chosen under the days shows at the top'); await p.click('#walk-0 + label'); await p.wait(100); ok(!(await p.store()).w[day] && await p.isVisible('#go'), 'None there takes it away'); await p.done('walk: no console errors');
  p = await open(browser, url, { now:'2026-06-01T23:58:00', data:data(W, { w:{ [day]:30 } }) }); await p.kind('walk'); await p.wait(180000); await p.click('#walkRm'); await p.wait(700); if(await p.isVisible('#walkRm')){ await p.click('#walkRm'); await p.wait(700); } ok((await p.store()).w[day] === 30, 'left open over midnight, Remove walk does not touch yesterday'); await p.done();

  /* 4B: the picker */
  const twice = [M('2026-05-11T10:00:00', 'wc1'), M('2026-05-12T10:00:00', 'wc1'), M('2026-05-13T10:00:00', 'wc2')];
  for(const [w, h, inset] of [[430, 873, 34], [430, 932, 34]]){ p = await open(browser, url, { w, h, inset, data:data(W, { x:twice }) }); await p.kind('ma'); await p.tap('#edit', 500);
    ok(!(await p.isVisible('#go')) && !(await p.isVisible('#title')) && (await covered(p)).length === 0 && await p.evaluate(() => { const b = document.getElementById('edit').getBoundingClientRect(); return b.bottom < document.getElementById('tabs').getBoundingClientRect().top && document.getElementById('pick').scrollHeight <= document.getElementById('pick').clientHeight + 1; }), w + ' x ' + h + ': the ten sessions and Done are all above the tab bar, with no Start and no title');
    const g = await p.evaluate(() => ({ st:[...document.querySelectorAll('#pick .stys button')].map(b => { const r = b.getBoundingClientRect(); return [b.textContent, Math.round(r.width), Math.round(r.top)]; }), rows:[...document.querySelectorAll('#pick .pk1')].map(b => ({ t:b.textContent, h:b.getBoundingClientRect().height, ds:!!b.querySelector('.ds'), on:b.className.includes('on') || b.getAttribute('aria-pressed') === 'true' })) }));
    ok(g.st.map(s => s[0]).join() === 'Wing Chun,Boxing,Kickboxing,Tai chi,Karate' && Math.max(...g.st.map(s => s[1])) - Math.min(...g.st.map(s => s[1])) <= 1 && new Set(g.st.map(s => s[2])).size === 2, 'five equal styles in two rows of three');
    ok(g.rows.length === 10 && g.rows.every(r => r.h >= 43.5 && r.ds === r.on) && g.rows.filter(r => r.ds).length === 1 && /done 2×13 min/.test(g.rows[0].t), 'rows of 44 px, times done before the minutes, and only the chosen one described: ' + g.rows[0].t);
    await p.click('#pick .pk1:nth-of-type(4)'); await p.wait(500); ok(await p.isVisible('#go') && await p.isVisible('#title') && await p.txt('#edit') === 'Change today', 'a tap picks one and closes the list: ' + await p.txt('#title')); await p.done(); }

  /* 8: a session done without the app */
  const G1 = gses('2026-05-29T10:00:00', { goblet:R(3, 10, 12) });
  p = await open(browser, url, { w:375, h:647, now:'2026-06-03T10:00:00', data:data(WEEK(0, 2, 2, 0, 0), { g:[G1, gses('2026-06-01T10:00:00', { goblet:R(3, 12, 10) }, { d:'fb' })] }) });
  ok(await p.txt('#addSes') === 'Add a session', 'Add a session is a button under the days'); await p.click('#day-3'); await p.wait(100); ok(!(await p.isVisible('#addSes')), 'not for a day still to come');
  await p.click('#day-1'); await p.wait(100); ok(await p.txt('#addSes') === 'Add a session on Tue 2', 'another day is named: ' + await p.txt('#addSes')); await p.tap('#addSes', 500);
  const seg = await p.$$eval('#addForm label, #addForm button, #addForm input[type=text]', v => v.filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return { t:e.textContent || e.placeholder, w:r.width, h:r.height, cut:e.tagName !== 'INPUT' && e.scrollWidth > e.clientWidth + 1, out:r.right > innerWidth }; }));
  ok(seg.map(s => s.t).join() === 'Martial arts,Yoga,Gym,Bodyweight,Wing Chun,Boxing,Kickboxing,Tai chi,Karate,Other,30 min,45 min,60 min,90 min,Note, if you like,Save session,Cancel' && seg.every(s => s.w >= 43.5 && s.h >= 43.5 && !s.cut && !s.out), 'what, style, minutes, note, Save and Cancel, all big enough at 375 px ' + seg.filter(s => s.w < 43.5 || s.h < 43.5 || s.cut || s.out).map(s => s.t).join());
  const wo = await p.$$eval('#walkopt label', v => v.map(e => [e.getBoundingClientRect().width, e.scrollWidth > e.clientWidth + 1])); ok(wo.length === 5 && wo.every(x => x[0] >= 43.5 && !x[1]), 'the five walk choices stay 44 px wide at 375 px: ' + wo.map(x => Math.round(x[0])).join());
  ok(await p.evaluate(() => !!document.querySelector('.edin,.ednote')), 'an update waits while the block is open'); await p.click('label[for="adk-yoga"]'); await p.wait(100); ok(!(await p.isVisible('#adS')), 'a style only for martial arts'); await p.click('#adNo'); await p.wait(500); ok(!(await p.isVisible('#addForm')) && await p.isVisible('#addSes') && await p.evaluate(() => !document.querySelector('.edin,.ednote')) && !(await p.store()).x.length, 'Cancel closes it and saves nothing');
  await p.tap('#addSes', 500); await p.fill('#adNote', 'Sticky hands'); await p.back(); ok(await p.isVisible('#addForm') && await p.txt('#addT') === 'Add a session on Tue 2' && await p.inputValue('#adNote') === 'Sticky hands', 'leaving the app and coming back keeps what was filled in'); await p.click('#adSave'); await p.wait(500); d = await p.store();
  ok(d.x.length === 1 && d.x[0].add > d.x[0].ts && JSON.stringify(Object.assign({}, d.x[0], { add:undefined })) === JSON.stringify({ ts:Date.parse('2026-06-02T12:00:00'), k:'ma', id:'own', own:1, dur:3600, st:'wc', note:'Sticky hands' }), 'saved with the guided sessions, at noon of that day: ' + JSON.stringify(d.x[0]));
  ok(/1 of 2\s*martial/i.test(await p.txt('#goals')) && await p.$eval('#day-1', e => /martial/i.test(e.getAttribute('aria-label') + e.innerHTML)), 'a class on Tuesday counts 1 of 2 and marks the day');
  await p.tap('#addSes', 500); await p.click('label[for="ads-other"]'); await p.click('label[for="adm-90"]'); await p.click('#adSave'); await p.wait(500); d = await p.store(); ok(d.x.length === 2 && d.x[1].ts === d.x[0].ts + 1 && !('st' in d.x[1]) && d.x[1].dur === 5400, 'a second one on the same day has a time of its own');
  await p.tab('progress'); let t = await p.txt('#flowProg'); ok(/Wing Chun0 of 10 sessions done twice · 1 class60min/.test(t) && /Other martial arts1 class90min/.test(t), 'Progress counts the minutes, not towards done twice: ' + t); await p.tab('log'); t = await p.txt('#lastBody'); ok(/Martial arts class/.test(t) && /Wing Chun class|All sessions/.test(await p.txt('#last')), 'Log names it: ' + t.slice(0, 80));
  await p.reload(); await p.wait(500); ok((await p.store()).x.length === 2, 'kept over a reload'); await p.done('own session: no console errors');
  p = await open(browser, url, { now:'2026-06-03T10:00:00', data:data(WEEK(0, 0, 1, 0, 1)) }); const s0 = await p.$eval('#kinds .on', b => b.dataset.k); await p.click('#day-1'); await p.tap('#addSes', 500); await p.click('#adSave'); await p.wait(500); ok(s0 === 'ma' && await p.$eval('#kinds .on', b => b.dataset.k) === 'walk', "a class on Tuesday changes Wednesday's suggestion"); await p.done();

  p = await open(browser, url, { now:'2026-06-03T10:00:00', data:data(WEEK(1, 2, 0, 0, 1), { g:[G1] }, { gi:1 }) }); const shot = async () => { await p.kind('gym'); const l = await p.txt('#line'); await p.tab('progress'); const g = await p.$$eval('#progBody .card:not(#flowProg)', v => v.map(e => e.textContent).join()); await p.tab('timer'); return l + g; }, b0 = await shot(); await p.evaluate(() => localStorage.removeItem('bwct.td')); await p.reload(); await p.wait(500);
  await p.tap('#addSes', 500); await p.click('label[for="adk-gym"]'); await p.click('#adSave'); await p.wait(500); d = await p.store();
  ok(d.x[0].k === 'gym' && d.x[0].id === 'own' && d.g.length === 1 && d.s.gi === 1 && !Object.keys(d.s.gw || {}).length && await p.txt('#eyebrow') === 'Done today' && /^Done for today\. Tomorrow: /.test(await p.txt('#today')), 'a gym day added by hand is today done: ' + await p.txt('#today')); ok(await shot() === b0, 'and moves no weight, no gym day and no Progress row');
  await p.jump('2026-06-04T10:00:00'); await p.kind('gym'); ok(await p.txt('#eyebrow') === 'Rest day', 'the day after is a rest day for strength: ' + await p.txt('#eyebrow'));
  await p.tab('log'); ok(/Gym, not logged here/.test(await p.txt('#lastBody')) && /60 min/.test(await p.txt('#lastBody')), 'Log: ' + (await p.txt('#lastBody')).slice(0, 60)); await p.click('#lastBody .ltools button:nth-child(1)'); await p.wait(100); await p.fill('#lastBody .ednote', 'Hotel gym'); await p.click('#lastBody .ltools button:nth-child(1)'); await p.wait(200); ok((await p.store()).x[0].note === 'Hotel gym', 'its note can be edited');
  const full = await p.store(); await p.done(); p = await open(browser, url, { now:'2026-06-04T10:00:00' }); await p.setInputFiles('#bkfile', { name:'b.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(full)) }); await p.waitForTimeout(300); await p.clock.fastForward(800); await p.waitForTimeout(700); await p.wait(400); d = await p.store(); ok(d.x.length === 1 && d.x[0].own === 1 && d.x[0].k === 'gym' && d.x[0].note === 'Hotel gym', 'a backup brings it back'); ok(/Gym, not logged here|gym/i.test(await p.evaluate(() => window.bwcCsv())), 'and the spreadsheet has it');
  await p.tab('log'); await p.click('#lastBody .ltools button:last-child'); await p.wait(600); await p.click('#lastBody .ltools button:last-child'); await p.wait(200); ok(!(await p.store()).x.length, 'Delete session removes it'); await p.done();
  p = await open(browser, url, { now:'2026-06-03T10:00:00', data:data(WEEK(1, 0, 0, 1, 0), { y:{ '2026-06-03':12 } }) }); await p.tap('#addSes', 500); await p.click('label[for="adk-yoga"]'); await p.click('label[for="adm-45"]'); await p.click('#adSave'); await p.wait(500); d = await p.store(); ok(d.y['2026-06-03'] === 45 && d.x[0].k === 'yoga' && !d.x[0].st, 'yoga keeps the larger of the minutes'); await p.tab('log'); ok(/Yoga class/.test(await p.txt('#lastBody')), 'as a yoga class'); await p.tab('timer');
  await p.tap('#addSes', 500); await p.click('label[for="adk-body"]'); await p.click('#adSave'); await p.wait(500); d = await p.store(); ok(d.x.length === 2 && !d.h.length && await p.txt('#eyebrow') === 'Done today' && /1 of 1\s*(body|strength)/i.test(await p.txt('#goals')), 'a bodyweight session with no history of its own is today done'); await p.tap('#addSes', 500); await p.kind('yoga'); await p.tap('#go'); ok(!(await p.isVisible('#ownBox')) && await p.evaluate(() => !document.querySelector('.ednote')), 'hidden and closed while a session runs'); await p.done('own yoga and body: no console errors');
  p = await open(browser, url, { data:data(W) }); await p.tap('#addSes', 500); await p.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; }); await p.click('#adSave'); await p.wait(500); ok(await p.isVisible('#addForm') && /Could not save/.test(await p.txt('#addT')) && !/1 of 2\s*martial/i.test(await p.txt('#goals')), 'storage full: it says so and shows nothing as done'); await p.context().close();

  /* 9A: more than last time, in Log and on the finish screen */
  const card = async (a, b, more) => { const q = await open(browser, url, { now:'2026-06-04T10:00:00', data:data(W, { g:[gses('2026-05-01T10:00:00', { goblet:R(3, 40, 5) }), ...a.map((x, i) => gses('2026-05-2' + i + 'T10:00:00', ...[].concat(x))), gses('2026-06-03T10:00:00', b, more)] }) }); await q.tab('log'); const s = await q.txt('#lastBody'); await q.context().close(); return s; };
  for(const [what, want, a] of [['a rep more in every set', '+3 reps. ', [[{ goblet:R(3, 20, 8) }], { goblet:R(3, 20, 9) }]], ['one rep more', '+1 rep. ', [[{ goblet:R(3, 20, 8) }], { goblet:[[20, 9], [20, 8], [20, 8]] }]], ['more weight', '+2 kg. ', [[{ goblet:R(3, 20, 12) }], { goblet:R(3, 22, 8) }]], ['the same', '', [[{ goblet:R(3, 20, 8) }], { goblet:R(3, 20, 8) }]], ['fewer sets', '', [[{ goblet:R(3, 20, 8) }], { goblet:R(2, 20, 12) }]], ['less weight', '', [[{ goblet:R(3, 20, 8) }], { goblet:R(3, 18, 12) }]], ['another exercise', '', [[{ legpress:R(3, 20, 8) }], { backsq:R(3, 20, 12) }]], ['an easy week', '', [[{ goblet:R(2, 20, 8) }], { goblet:R(2, 20, 12) }, { light:'easy' }]]]){
    const s = await card(...a), got = (s.match(/\+\d[^.]*(\.\d+)?[^.]*\. /) || [''])[0].replace(/\u00a0/g, ' '); ok(got === want, 'Log, ' + what + ': ' + (got || 'nothing claimed')); }
  { const s = await card([{ goblet:R(3, 20, 8) }], { goblet:R(3, 20, 9) }), l = await card([{ goblet:R(3, 20, 8) }].concat([[{ goblet:R(2, 20, 5) }, { light:'easy' }]]), { goblet:R(3, 20, 9) }); ok(/\+3.reps/.test(s) && /\+3.reps/.test(l), 'an easy week in between is passed over'); }
  const facts = q => q.$$eval('#facts > *', v => v.map(e => e.textContent)), play = async (o, s) => { const q = await open(browser, url, { now:'2026-06-03T10:00:00', data:data(W, o, Object.assign({ warm:0, gpick:{ 'fa:0':'backsq' }, glv:'strong' }, s)) }); await q.kind('gym'); await q.tap('#go'); for(let i = 0; i < 70 && await q.txt('#go') !== 'Back to start'; i++){ if(/^Rest/.test(await q.txt('#eyebrow')) && await q.isVisible('#repPlus')) await q.click('#repPlus'); await q.tap('#go', 1300); } await q.wait(2000); return q; };
  p = await play({ g:[gses('2026-05-29T10:00:00', { backsq:R(3, 80, 6), bench:R(3, 60, 6), legcurl:R(3, 30, 10) })] }); let f = (await facts(p)).map(x => x.replace(/\u00a0/g, ' ')); ok(f.length === 3 && /^More than last time.*\+3 reps; .*\+3 reps; 1 more$/.test(f[0]) && !f.some(x => /^This week/.test(x)) && /^TomorrowMartial arts$/.test(f[2]), 'gym finish: ' + f.join(' | '));
  await p.tap('#go'); ok(await p.txt('#today') === 'Done for today. Tomorrow: martial arts.' && await p.txt('#go') === 'Start workout' && await p.$eval('#go', e => getComputedStyle(e).backgroundColor) !== await p.$eval('#kinds .on', e => getComputedStyle(e).backgroundColor), 'the start screen says what comes tomorrow and Start is quiet'); await p.kind('body'); ok(!/^Done for today/.test(await p.txt('#today')) && !(await p.getAttribute('#stage', 'class')).includes('did'), 'not when a kind is picked by hand: ' + await p.txt('#today')); await p.done('gym finish: no console errors');
  p = await play({ g:[gses('2026-05-29T10:00:00', { backsq:R(3, 80, 6), bench:R(3, 60, 6) })] }, { deload:{ from:'2026-06-01', rounds:3 }, deloadAt:Date.parse('2026-06-01') }); f = await facts(p); if((await p.store()).g.pop().light) ok(!f.some(x => /^More|\+/.test(x)), 'an easy week claims nothing: ' + f.join(' | ')); await p.done();

  /* 9B: martial arts and yoga */
  const flow = async (k, o, s) => { const q = await open(browser, url, { now:'2026-06-03T10:00:00', data:data(W, o, s) }); await q.kind(k); await q.tap('#go'); for(let i = 0; i < 80 && await q.txt('#go') !== 'Back to start'; i++){ await q.clock.fastForward(121000); await q.wait(300); } await q.wait(2000); return q; };
  for(const [k, o, want] of [['ma', {}, /^Next timeThe same session once more \| Wing Chun0 of 10 sessions done twice \| TomorrowGym, Full body A$/], ['ma', { x:[M('2026-05-20T10:00:00', 'wc1')] }, /^Next timeThe centreline, \d+ min \| Wing Chun1 of 10 sessions done twice \| Tomorrow/], ['yoga', { x:[{ ts:Date.parse('2026-06-01T10:00:00'), k:'yoga', id:'y12', dur:720 }, { ts:Date.parse('2026-05-31T10:00:00'), k:'yoga', id:'y12', dur:7200 }] }, /^Yoga\d\d minutes this month \| Tomorrow/]]){
    p = await flow(k, o); f = (await facts(p)).map(x => x.replace(/\u00a0/g, ' ')).join(' | '); d = await p.store(); const e = d.x[d.x.length - 1];
    ok(want.test(f) && await p.txt('#resN') === String(Math.round(e.dur / 60)) && await p.txt('#resU') === 'Minutes' && (await p.txt('#resC')).length > 3 && !(await p.isVisible('#feel')) && !(await p.isVisible('#rail')), k + ' finish: ' + await p.txt('#resN') + ' minutes, ' + f); await p.tap('#toLog'); const lt = await p.txt('#lastBody'); ok(lt.includes(k === 'ma' ? (o.x ? 'First steps' : 'First steps') : 'Everyday flow') && await p.evaluate(() => document.body.dataset.view) === 'log', 'Open Log lands on it: ' + lt.slice(0, 40)); await p.done(k + ' finish: no console errors'); }
  p = await open(browser, url, { data:data(W) }); await p.kind('ma'); await p.tap('#go'); await p.skip(60000); await p.tap('#end', 700); await p.tap('#end'); ok(!(await p.isVisible('#resN')) && !(await p.isVisible('#toLog')) && !(await p.store()).x.length, 'under five minutes the plain screen stays'); await p.done();

  /* 9C: tomorrow is what the app shows tomorrow, for three weeks of doing as it says */
  for(const [name, wk] of [['1 body, 2 gym, 2 martial, 1 yoga, 2 walks', WEEK(1, 2, 2, 1, 2)], ['3 body, 3 walks', WEEK(3, 0, 0, 0, 3)], ['4 gym, 3 martial', WEEK(0, 4, 3, 0, 0)]]){
    p = await open(browser, url, { now:'2026-06-01T18:00:00', data:data(wk) }); let n = 0, sun = 0; const bad = [];
    for(let i = 0; i < 15; i++){
      const dk = new Date(Date.parse('2026-06-01T12:00:00') + i * DAY).toLocaleDateString('en-CA'), k = await p.$eval('#kinds .on', b => b.dataset.k), e = await p.txt('#eyebrow'); if(!/^(Rest|Week)/.test(e)) await p.put(d => { const at = dk + 'T17:00:00'; if(k === 'gym'){ d.g.push(gses(at, { goblet:R(3, 10, 9) })); d.s.gi = (d.s.gi || 0) + 1; } else if(k === 'body'){ d.h.push(ses(at, 'a', [9, 9, 9])); d.s.circ = d.s.circ === 'b' ? 'a' : 'b'; } else if(k === 'walk') d.w[dk] = 30; else d.x.push(Object.assign(M(at, k === 'ma' ? 'wc1' : 'y12'), { k })); });
      const said = ((await p.txt('#today')).match(/^Done for today\. Tomorrow: (.*)\.$/) || [])[1]; await p.jump(new Date(Date.parse('2026-06-01T18:00:00') + (i + 1) * DAY)); if(!said) continue; n++; if(i % 7 === 6) sun++;
      const k2 = await p.$eval('#kinds .on', b => b.dataset.k), e2 = await p.txt('#eyebrow'), t2 = await p.txt('#title'), is = /^(Rest day|Week done)/.test(e2) ? 'rest day' : k2 === 'gym' ? 'gym, ' + t2 : k2 === 'body' ? 'circuit ' + t2.slice(-1) : { ma:'martial arts', yoga:'yoga', walk:'walk' }[k2]; if(is !== said) bad.push(dk + ' said ' + said + ', was ' + is);
    }
    ok(n >= 5 && !bad.length, name + ': ' + n + ' evenings, ' + sun + ' of them Sundays, tomorrow as said ' + bad.join('; ')); await p.done();
  }
  p = await open(browser, url, { now:'2026-06-07T18:00:00', data:data(WEEK(1, 2, 0, 0, 0), { g:[gses('2026-06-07T10:00:00', { goblet:R(3, 10, 9) })] }) }); let said = await p.txt('#today'); await p.jump('2026-06-08T10:00:00'); ok(/^Done for today\. Tomorrow: /.test(said) && /rest day/.test(said) === /^(Rest day|Week done)/.test(await p.txt('#eyebrow')), 'Sunday to Monday: ' + said + ' ' + await p.txt('#eyebrow')); await p.done();

  /* 11: See moves */
  p = await open(browser, url, { now:'2026-06-05T10:00:00', data:data(WEEK(2, 2, 2, 1, 2), { h:[ses('2026-06-01T08:00:00', 'a', { squat:[9, 8, 8] })], g:[gses('2026-06-01T18:00:00', { goblet:[[80, 8], [80, 8], [80, 7]] })] }, { circ:'a', big:1 }) }); const cls = () => p.getAttribute('#stage', 'class'), wait = p.wait;
  for(const [k, n] of [['body', 6], ['gym', 5], ['ma', 8], ['yoga', 8]]){
    await p.kind(k); await wait(500); const start = await p.txt('#title'), tiles = await p.$$eval('#line .tl', v => v.length); await p.click('#seeb'); await wait(500); let c = Number((await p.txt('#eyebrow')).match(/^1 of (\d+)$/)[1]), names = [], bad = []; const y = await p.$eval('#go', e => Math.round(e.getBoundingClientRect().top));
    ok(tiles > 3 && c >= n && await p.isDisabled('#pkPrev') && !(await p.isVisible('#kinds')) && !(await p.isVisible('#line')) && !(await p.isVisible('#edit')) && !(await p.isVisible('#seeb')) && await p.txt('#go') === 'Back to today', k + ': See moves opens at 1 of ' + c + (await p.isVisible('#detail') ? ': ' + await p.txt('#detail') : ''));
    for(let i = 1; i <= c; i++){ names.push(await p.txt('#title')); if(await p.txt('#eyebrow') !== i + ' of ' + c || (await p.txt('#cue')).length < 8 || !(await p.isVisible('#cue')) || !(await p.isVisible('#fig')) || await p.$eval('#fig', e => e.innerHTML.length) < 200 || await p.isVisible('#detail') !== (k === 'body' || k === 'gym')) bad.push(i + ' ' + names[i - 1]); if(Math.abs(await p.$eval('#go', e => Math.round(e.getBoundingClientRect().top)) - y) > 1) bad.push('the buttons moved at ' + i); if(i < c){ await p.click('#pkNext'); await wait(500); } }
    ok(!bad.length && new Set(names).size === c && await p.isDisabled('#pkNext'), k + ': every move once, with a figure and its cue, and the buttons stay put ' + bad.join('; ')); if(k === 'yoga') ok(c > 6, 'more poses than the six tiles: ' + c);
    await p.click('#pkPrev'); await wait(500); ok(await p.txt('#eyebrow') === (c - 1) + ' of ' + c, 'Previous goes back'); await p.click('#pkPrev'); await wait(100); await p.click('#pkPrev'); await wait(500); ok(await p.txt('#eyebrow') === (c - 2) + ' of ' + c, 'a bounced tap moves one'); await p.click('#fig'); await wait(500); ok(await p.txt('#eyebrow') === (c - 2) + ' of ' + c, 'a tap on the figure does nothing');
    await p.click('#go'); await p.click('#go'); await wait(500); ok(!(await p.run()) && await p.txt('#title') === start && !(await cls()).includes('peek') && await p.isVisible('#kinds'), 'a double tap on Back to today starts nothing');
    const pic = await p.$eval('#fig', e => e.innerHTML); await wait(1500); ok(!(await p.isVisible('#fig')) && await p.$eval('#fig', e => e.innerHTML) === pic, 'and no figure goes on moving');
    const lab = await p.getAttribute('#line li:nth-child(4) .tl', 'aria-label'); await p.click('#line li:nth-child(4) .tl'); await wait(500); ok('See ' + await p.txt('#title') === lab, 'a tile opens it at its own move: ' + lab); await p.click('#go'); await wait(500);
  }
  await p.kind('body'); await wait(500); await p.click('#seeb'); await wait(500); const bd = (await p.txt('#detail')).replace(/\u00a0/g, ' '); ok(/8–12 reps.* · last time 9 · 8 · 8$/.test(bd), 'circuit: reps and last time: ' + bd);
  await p.tab('plan'); await p.tab('timer'); await wait(100); ok(!(await cls()).includes('peek'), 'another tab closes it'); await p.click('#seeb'); await wait(500); await p.back(); ok(!(await cls()).includes('peek'), 'so does leaving the app'); await wait(500); await p.click('#edit'); await wait(500); ok(!(await p.isVisible('#seeb')) && !(await p.$('#line .tl')), 'not while Change today is open'); await p.click('#edit'); await wait(500);
  await p.kind('walk'); ok(!(await p.isVisible('#seeb')) && !(await p.$('#line .tl')), 'not for a walk'); await p.kind('gym'); await wait(500); const g3 = await p.$eval('#line li:nth-child(3) .tl', e => e.getAttribute('aria-label')); await p.click('#line li:nth-child(3) .tl'); await wait(500); ok('See ' + await p.txt('#title') === g3 && await p.txt('#eyebrow') !== '1 of 5', 'the third tile opens the third move: ' + g3);
  const mv = async q => { const a = await q.$eval('#fig', e => e.innerHTML); for(let i = 0; i < 6; i++){ await q.wait(400); if(await q.$eval('#fig', e => e.innerHTML) !== a) return true; } return false; }; ok(await mv(p), 'the figure moves'); await p.click('#go'); await wait(500); await p.tap('#go'); ok(!!(await p.run()), 'Start works again after 400 ms'); await p.done('See moves: no console errors');
  p = await open(browser, url, { ctx:{ reducedMotion:'reduce' }, data:data(W) }); await p.click('#seeb'); await p.wait(500); ok(await p.isVisible('#fig') && !(await mv(p)), 'with reduced motion it is a still picture'); await p.done();
  p = await open(browser, url, { now:'2026-06-01T23:59:00', data:data(W) }); await p.click('#seeb'); await p.wait(120000); await p.click('#pkNext'); await p.wait(500); ok(!(await p.getAttribute('#stage', 'class')).includes('peek'), 'a new day closes it'); await p.done();
  p = await open(browser, url, { w:375, h:647, data:data(W) }); await p.evaluate(() => { if(document.getElementById('gv')) return; const b = document.createElement('button'); b.id = 'gv'; b.textContent = 'Voice: on'; document.getElementById('edit').after(b); }); await p.kind('ma'); await p.wait(300); const row = await p.$$eval('#seeb, #edit, #gv', v => v.map(e => { const r = e.getBoundingClientRect(); return [e.textContent, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), e.scrollWidth > e.clientWidth]; })); ok(row.length === 3 && new Set(row.map(r => r[2])).size === 1 && row.every(r => r[3] >= 44 && r[4] >= 44 && r[4] < 60 && !r[5] && r[1] + r[3] <= 375), 'See moves, Change today and Voice: on share one row at 375 px: ' + row.map(r => r[0] + ' ' + r[3]).join(', ')); await p.done();

  /* every new state, at every size, in every style */
  const jobs = []; [[TALL, 1], [SMALL, 0], [WIDE, 0]].forEach(([l, dk]) => l.forEach(z => ['full', 'card', 'plain'].forEach(look => jobs.push({ z, look, dk:dk && look !== 'card' }))));
  const one = async ({ z, look, dk }) => {
    const [w, h, inset, side] = z, bad = [], q = await open(browser, url, { w, h, inset, side, now:'2026-06-03T10:00:00', ctx:{ reducedMotion:'reduce', colorScheme:dk ? 'dark' : 'light' }, data:data(WEEK(1, 2, 2, 1, 5), { x:twice, g:[gses('2026-05-29T10:00:00', { goblet:R(3, 22, 9), incdb:R(3, 20, 8) })] }, { look }) });
    const see = async (state, long) => {
      await q.evaluate(() => scrollTo(0, 0)); const c = long ? [] : await covered(q); if(c.length) bad.push(state + ': cut off ' + c.join(', ')); const f = await faint(q); if(f.length) bad.push(state + ': faint ' + f.join(', '));
      const o = await q.evaluate(() => { const out = [], bx = id => { const e = document.getElementById(id), r = e.getBoundingClientRect(); return e.offsetParent && r.height ? r : null; }, ids = ['kinds', 'eyebrow', 'title', 'detail', 'today', 'edr', 'line', 'figBox', 'cue', 'res', 'facts', 'pick', 'go', 'seeb', 'walkRm', 'pkPrev', 'toLog', 'week']; if(document.documentElement.scrollWidth > innerWidth) out.push('scrolls sideways');
        for(let a = 0; a < ids.length; a++) for(let b = a + 1; b < ids.length; b++){ const x = bx(ids[a]), y = bx(ids[b]); if(x && y && x.left < y.right - 1 && y.left < x.right - 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 3) out.push(ids[a] + ' over ' + ids[b]); }
        document.querySelectorAll('#stage button, #stage .seg label, #ownBox button, #ownBox label, #walkopt label').forEach(e => { if(!e.offsetParent) return; const r = e.getBoundingClientRect(); if(r.width < 43.5 || r.height < 43.5) out.push('small ' + (e.id || e.textContent)); if(e.scrollWidth > e.clientWidth + 1) out.push('text cut ' + (e.id || e.textContent)); }); return out; }); if(o.length) bad.push(state + ': ' + o.join(', ')); if(await q.$$eval('#line .tl', v => v.some(e => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)'))) bad.push(state + ': a tile is painted over');
      if((bad.length || process.env.ALL) && process.env.SHOTS) await q.screenshot({ path:process.env.SHOTS + '/' + (w + 'x' + h + ' ' + look + ' ' + state).replace(/[^\w]+/g, '-') + '.png' });
    };
    for(const k of ['body', 'gym', 'ma', 'yoga']){ await q.kind(k); await q.wait(300); await see(k + ' start'); await q.click('#seeb'); await q.wait(450); const c = Number((await q.txt('#eyebrow')).split(' ')[2]); for(let i = 0; i < c; i++){ await see('see ' + k + ' ' + (i + 1)); if(w < h && await q.$eval('#fig', e => e.getBoundingClientRect().height) < 84) bad.push('small figure, ' + k + ' ' + (i + 1)); if(i < c - 1){ await q.click('#pkNext'); await q.wait(450); } } await q.click('#go'); await q.wait(450); }
    for(const k of ['ma', 'yoga']){ await q.kind(k); await q.tap('#edit', 450); await see(k + ' change', 1); await q.tap('#edit', 450); }
    await q.kind('walk'); await q.tap('#go', 500); await see('walk logged'); await q.click('#walkRm'); await q.wait(100); await see('walk armed'); await q.wait(3500); await q.click('#twm-60 + label'); await q.wait(100); await see('walk, another length');
    await q.kind('ma'); await q.tap('#go'); for(let i = 0; i < 80 && await q.txt('#go') !== 'Back to start'; i++){ await q.clock.fastForward(121000); await q.wait(300); } await q.wait(2000); await see('martial finish'); await q.tap('#go'); await q.evaluate(() => localStorage.removeItem('bwct.td')); await q.reload(); await q.wait(500); if(!(await q.getAttribute('#stage', 'class')).includes('did')) bad.push('not shown as done'); await see('done today');
    await q.tap('#addSes', 500); await see('adding a session'); if(q.errs.length) bad.push(q.errs.join(' | ')); ok(!bad.length, w + 'x' + h + (side ? ' notch ' : ' ') + look + ': See moves, pickers, walks, finish and done today ' + bad.slice(0, 8).join(' ; ')); await q.context().close();
  };
  for(let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map(one));
}

/* Log with one open session and a month you can tap, Progress with one headline and a history per exercise, and Plan for the gym. */
async function more_plan(browser, url){
  console.log('\nlog, progress and plan');
  const NOW = '2026-06-20T10:00:00', at = (d, h) => d + 'T' + (h || '08:00:00'), m1 = (d, id) => ({ ts:Date.parse(at(d, '18:00:00')), k:'ma', id:id || 'wc1', dur:900 }), gA = (d, sets, more) => gses(at(d), sets, more), gB = (d, sets, more) => gses(at(d), sets, Object.assign({ d:'fb' }, more));
  const sq3 = (kg, r) => ({ backsq:[[kg, r], [kg, r], [kg, r]] }), data = (h, g, x, s, w, more) => Object.assign(saved(h, s, w), { g, x }, more), go = (d, o) => open(browser, url, Object.assign({ now:NOW, data:d }, o)), top = (p, q) => p.$eval(q, e => e.getBoundingClientRect().top), n = (p, q) => p.$$eval(q, v => v.length), dbl = async (p, q) => { await p.click(q); await p.wait(700); await p.click(q); await p.wait(150); };

  /* ---- Log ---- */
  const cA = ses(at('2026-06-10'), 'a', [9, 9, 9], { feel:3, from:{ squat:'squat' } }), cB = ses(at('2026-06-12'), 'b', [9, 9, 9], { note:'slept badly' });
  const many = () => data([ses(at('2026-05-04'), 'a', [8, 8, 8]), cA, cB], [gA('2026-06-15', sq3(60, 8)), gB('2026-06-17', { rdl:[[70, 8], [70, 8]] })], [m1('2026-06-17'), m1('2026-06-19')], { week:WEEK(1, 2, 2, 0, 2) }, { '2026-06-17':45, '2026-06-18':30 }, { f:{ '2026-06-17':{ p:126, v:0, w:0 }, '2026-06-16':{ p:80, v:0, w:0 } } });
  let p = await go(many(), { w:430, h:873 }), d; await p.tab('log');
  ok(await n(p, '#lastBody>.ses') === 1 && /First steps/i.test(await p.txt('#lastBody>.ses .lhead')) && await n(p, '#lastCard .hrow') === 4 && await n(p, '#lastCard .ses') === 0, 'Log: the newest session is open, the other four are rows');
  ok(await p.evaluate(() => { const y = q => document.querySelector(q).getBoundingClientRect().top; return y('#nextBox') < y('#lastBody>.ses') && y('#lastBody>.ses') < y('#lastCard') && y('#lastCard') < y('#calBox') && y('#calBox') < y('#stats'); }) && await top(p, '#calBox') < 1500, 'the order is next time, newest, last time, month, totals, and the month starts at ' + Math.round(await top(p, '#calBox')) + ' px');
  ok(await p.$$eval('#lastCard .hrow', v => v.every(b => b.getBoundingClientRect().height >= 59.5)) && await p.$eval('#lastBody>.ses .ltools', e => { const [a, b] = [...e.children].map(x => x.getBoundingClientRect()); return e.children.length === 2 && Math.abs(a.width - b.width) < 1 && Math.abs(a.top - b.top) < 1; }), 'rows are 60 px, and Edit and Delete are two equal buttons side by side');
  const row = t => p.locator('#lastCard .hrow', { hasText:t });
  ok(/level changed/.test(await row('Circuit A').textContent()) && /felt hard/.test(await row('Circuit A').textContent()) && !/level changed/.test(await row('Circuit B').textContent()), 'a row says when a level was changed in that session');
  await row('Circuit A').click(); await p.wait(100); ok(await row('Circuit A').getAttribute('aria-expanded') === 'true' && await p.isVisible('#was-squat') && /more rep/.test(await p.txt('#lastCard .ses')) && await n(p, '#lastCard .ses .ltools button') === 2, 'a tap opens it in place, with advice, Back to and both buttons');
  let y0 = await top(p, '#lastCard .hrow:last-of-type'); await row('Full body A').click(); await p.wait(100); ok(await n(p, '#lastCard .ses') === 1 && await row('Circuit A').getAttribute('aria-expanded') === 'false' && await row('Full body A').getAttribute('aria-expanded') === 'true', 'another row closes it');
  await row('Circuit A').click(); await p.wait(100); await p.locator('#lastCard .ses .ltools button').first().scrollIntoViewIfNeeded(); await p.wait(50); y0 = await row('Circuit A').boundingBox(); await p.locator('#lastCard .ses .ltools button').first().click(); await p.wait(100);
  ok(await p.isVisible('#lastCard #ed-squat-0') && Math.abs((await row('Circuit A').boundingBox()).y - y0.y) < 2, 'editing keeps the row open and where it was'); await p.fill('#ed-squat-0', '7'); await p.locator('#lastCard .ses .ltools button').first().click(); await p.wait(100); d = await p.store();
  ok(d.h[1].reps.squat[0] === 7 && await row('Circuit A').getAttribute('aria-expanded') === 'true' && !(await p.$('.edin')), 'and saves it'); await row('Circuit A').click(); await p.wait(100); ok(await n(p, '#lastCard .ses') === 0, 'a second tap closes it');
  await row('Circuit B').click(); await p.wait(100); await p.locator('#lastCard .ses .ltools button').last().click(); await p.wait(700); await p.locator('#lastCard .ses .ltools button').last().click(); await p.wait(150); d = await p.store(); ok(d.h.length === 2 && !d.h.some(h => h.c === 'b') && await n(p, '#lastCard .hrow') === 3 && await n(p, '#lastCard .ses') === 0, 'a folded session can be deleted, with two taps');

  /* the month */
  ok(await n(p, '#cal span.cd') + await n(p, '#cal button.cd') === 30 && await n(p, '#cal button.cd') === 6 && await p.$$eval('#cal button.cd', v => v.every(b => b.getBoundingClientRect().width >= 43.5 && b.getBoundingClientRect().height >= 44)), 'only days with something on them are buttons, 44 px each');
  ok(/^Strength 3Martial arts 2Walks 2 · 75 min$/.test(await p.txt('#calKey')), 'the month in one line, only what is above zero: ' + await p.txt('#calKey')); ok(await n(p, '#histBody .hrow') === 5, 'with no day picked the list is the month: ' + await n(p, '#histBody .hrow'));
  await p.click('#cd-17'); await p.wait(100); let t = await p.$$eval('#histBody .hrow', v => v.map(e => e.textContent)); ok(t.length === 4 && /First steps/.test(t[0]) && /Full body B/.test(t[1]) && t[2] === 'Walk, 45 minutes' && t[3] === 'Protein 126 g' && await p.getAttribute('#cd-17', 'aria-pressed') === 'true', 'a day shows its two sessions, the walk and the protein: ' + t.join(' | '));
  await p.evaluate(() => document.querySelector('#cd-17').scrollIntoView()); await p.wait(50); y0 = await p.evaluate(() => scrollY); await p.click('#histBody .hrow:nth-child(2)'); await p.wait(100); ok(await p.txt('#lastT') === 'Session' && /Full body B/i.test(await p.txt('#lastBody')) && await p.evaluate(() => scrollY) === 0 && await n(p, '#lastBody>.ses') === 1, 'a session of that day opens');
  await p.click('#lastBack'); await p.wait(100); ok(await p.txt('#lastT') === 'Log' && await p.getAttribute('#cd-17', 'aria-pressed') === 'true' && Math.abs(await p.evaluate(() => scrollY) - y0) < 2, 'Back to the list restores the day and the place on the page');
  await p.click('#cd-17'); await p.wait(50); ok(await n(p, '#histBody .hrow') === 5 && !(await p.isVisible('#calAll')), 'a second tap goes back to the whole month'); await p.click('#cd-16'); await p.wait(50); ok(await p.txt('#histBody') === 'Protein 80 g', 'a day with only food'); await p.click('#calAll'); await p.wait(50); ok(await n(p, '#histBody .hrow') === 5, 'and so does Whole month');
  await p.click('#calPrev'); await p.wait(50); ok(await n(p, '#histBody .hrow') === 1 && /Circuit A/.test(await p.txt('#histBody')), 'the month before has its own list'); await p.click('#histBody .hrow'); await p.wait(100); await p.click('#lastBack'); await p.wait(100); ok(/May/.test(await p.txt('#calT')), 'and is still shown after a session was opened from it');
  await p.click('#histBody .hrow'); await p.wait(100); await dbl(p, '#lastBody .ltools button:last-child'); ok((await p.store()).h.length === 1 && await p.txt('#histBody') === 'Nothing logged this month.' && await p.txt('#lastT') === 'Log' && await p.txt('#calKey') === '', 'deleted from there, the month says nothing was logged'); await p.click('#calNext'); await p.wait(50); ok(await n(p, '#histBody .hrow') === 5, 'and forward again');
  await p.tab('food'); await p.click('#fpr-0 + label'); await p.tab('log'); await p.click('#cd-17'); await p.wait(50); ok(!/Protein/.test(await p.txt('#histBody')) && await n(p, '#cal button.cd') === 5, 'no protein in the month when it is not counted'); await p.done('log: no console errors');

  /* the end of a session lands on it; a session running leaves the rows alone */
  p = await go(many(), { w:375, h:647 }); await p.kind('gym'); await p.tap('#go'); await p.tab('log'); ok(await n(p, '#lastBody button:not(.hrow)') === 0, 'during a session the log has rows, no edit or delete'); await p.tab('timer'); await p.tap('#nextw'); await p.tap('#go'); await p.tap('#end', 700); await p.tap('#end'); await p.tap('#toLog', 200);
  ok(await p.$eval('#lastBody>.ses', e => { const r = e.getBoundingClientRect(); return r.top >= 48 && r.top < innerHeight - 250; }) && /Sat.*20|20.*Sat/.test(await p.txt('#lastBody>.ses .lhead')), 'Open Log lands on the session that just ended, open'); await p.done();
  p = await go(data([], [], [], {}, { '2026-06-18':30 })); await p.tab('log'); ok(/Walks show in the month below\./.test(await p.txt('#lastBody')) && await p.isVisible('#calBox') && !(await p.isVisible('#stats')), 'only walks: they are pointed to, and the totals stay away'); await p.done();
  p = await open(browser, url, { now:'2027-01-05T10:00:00', data:data([ses('2026-12-30T08:00:00', 'a', [9, 9, 9], { feel:2, light:'easy', from:{ squat:'squat' } }), ses('2027-01-02T08:00:00', 'b', [9, 9, 9])], [], [], {}), w:390 }); await p.tab('log');
  ok(/2026/.test(await p.txt('#lastCard .hrow')) && !/2027/.test(await p.txt('#lastBody>.ses .lhead')) && await p.$eval('#lastCard .hrow', b => b.getBoundingClientRect().height) <= 84, 'a date from last year says so, and its row stays tidy'); await p.done();

  /* ---- Progress ---- */
  const gym = [gA('2026-05-01', { backsq:[[60, 8], [60, 8]], pullup:[[0, 5]], db1:[[10, 8]] }), gA('2026-05-08', sq3(65, 8)), gA('2026-05-12', { backsq:[[70, 9]], pullup:[[0, 8]] }), gA('2026-06-15', { backsq:[[62.5, 8]] }, { light:'easy' }), gA('2026-06-18', { backsq:[[62.5, 8]] })]; delete gym[0].sets.db1; gym[0].ids.pop();
  p = await go(data([], gym, [], { week:WEEK(0, 3, 0, 0, 0) })); await p.tab('progress');
  ok(await p.$eval('#progBody', e => e.firstChild.id) === 'since' && /2 of 2 exercises stronger/.test(await p.txt('#since')) && /Biggest gain: Back squat, 60 to 70 kg|Biggest gain: Pull-up, 5 to 8 reps/.test(await p.txt('#since')), 'gym only: one headline first, not lowered by a break or an easy week: ' + await p.txt('#since'));
  ok(await n(p, '#progBody .dash') === 0 && /Sets per week/.test(await p.txt('#weeks')) && await p.txt('#weeks .wkt b') === '2', 'and the sets of the week, without circuits'); await p.click('[data-m="g:backsq"]'); await p.wait(50); t = await p.$$eval('.pdet .pf', v => v.map(e => e.textContent));
  ok(/^First60 kg, /.test(t[0]) && /^Best70 kg × 9, /.test(t[1]) && t[2] === 'Now62.5 kg' && await p.$$eval('.pcl span', v => v.map(e => e.textContent).join()) === '70 kg,60 kg' && await n(p, '.pdet .psr') === 5 && await p.getAttribute('[data-m="g:backsq"]', 'aria-expanded') === 'true', 'a tap on an exercise opens its history: ' + t.join(' | '));
  const lastRow = await p.txt('.pdet .psr:nth-last-child(1)'); ok(/60 kg/.test(lastRow) && /8 · 8/.test(lastRow) && /easy week/.test(await p.txt('.pdet')), 'with its last sessions: ' + lastRow);
  y0 = await top(p, '[data-m="g:pullup"]'); await p.click('[data-m="g:pullup"]'); await p.wait(50); const b1 = await p.locator('[data-m="g:pullup"]').boundingBox(); ok(await n(p, '.pdet') === 1 && await p.getAttribute('[data-m="g:backsq"]', 'aria-expanded') === 'false' && b1.y >= 0 && b1.y < 800 && /First5 reps/.test(await p.txt('.pdet')) && /Best8 reps/.test(await p.txt('.pdet')) && !/0 kg|undefined|NaN/.test(await p.txt('.pdet')), 'another closes it, stays on the screen, and pull-ups without weight speak of reps');
  await p.click('.pdet .psr'); await p.wait(150); ok(await p.evaluate(() => document.body.dataset.view) === 'log' && await p.txt('#lastT') === 'Session' && /May/.test(await p.txt('#calT')) && /Pull-up/.test(await p.txt('#lastBody')), 'a session row opens it in Log, in its own month'); await p.click('#lastBack'); await p.wait(150); ok(await p.evaluate(() => document.body.dataset.view) === 'progress' && await n(p, '.pdet') === 1, 'and Back returns to the open exercise');
  ok(await p.$$eval('#gymProg button.prow svg', v => v.every(e => /sessions?, first .*latest/.test(e.getAttribute('aria-label')))), 'the bars keep their spoken labels'); await p.click('[data-m="g:pullup"]'); await p.wait(50); ok(await n(p, '.pdet') === 0, 'a second tap closes it'); await p.done('progress, gym only: no console errors');

  const up = (i, r) => { const z = ses('2026-05-' + String(2 + i * 4).padStart(2, '0') + 'T08:00:00', i % 2 ? 'b' : 'a', [r, r, r]); if(i < 2) z.lv.squat = 'squat'; return z; }, hs = [0, 1, 2, 3, 4, 5].map(i => up(i, 8 + (i >> 1)));
  p = await go(data(hs, [], [])); await p.tab('progress'); ok(/of 12 exercises stronger/.test(await p.txt('#since')) && !/at home/.test(await p.txt('#since')) && await p.txt('#progSub') === 'Each bar is a session. Higher is better. Tap for more.' && await n(p, '.dash') === 1 && await p.$eval('.dash', e => e.parentNode.textContent.startsWith('Circuit A')), 'circuits only: the headline, and the dashed line explained once where it is');
  ok(await p.$$eval('#progBody .prow', v => v.every(r => r.querySelectorAll('.pb').length <= 1 && (!r.querySelector('.pb') || !r.querySelector('.pb').nextElementSibling || r.querySelector('.pb').nextElementSibling.classList.contains('pt')))), 'one bar style: the latest dark, the earlier ones grey'); ok(await p.txt('#weeks .wkt b') === '0' && /Best of 12 weeks 36/.test(await p.txt('#weeks')), 'sets per week counts holds too: ' + await p.txt('#weeks'));
  await p.click('[data-m="b:squat"]'); await p.wait(50); t = await p.txt('.pdet'); ok(/FirstSquat, /.test(t) && /Best10 reps each leg at this level, /.test(t) && /NowSplit squat/.test(t) && await p.$$eval('.pcl span', v => v.map(e => e.textContent).join()) === 'Split squat,Squat', 'a move of the circuit: first, best and now, with the level names beside the line: ' + t.slice(0, 120)); await p.done();
  p = await go(data(hs, gym, [])); await p.tab('progress'); t = await p.txt('#since'); ok(/of 14 exercises stronger/.test(t) && /in the gym: /.test(t) && /at home: /.test(t), 'both: one count, and a gain of each: ' + t); await p.done();
  p = await go(data([ses(at('2026-06-18'), 'a', [9, 9, 9])], [], [])); await p.tab('progress'); ok(!(await p.$('#since')), 'one session: no headline yet'); await p.click('[data-m="b:push"]'); await p.wait(50); ok(await n(p, '.pdet .pch') === 0 && await n(p, '.pdet .psr') === 1 && await n(p, '#progBody div.prow') === 6, 'one session has a row and no line, and a move not done yet does not open'); await p.done();
  p = await go(data([], gym, [], { unit:'lb', week:WEEK(0, 3, 0, 0, 0) }), { w:375, h:647, ctx:{ colorScheme:'dark' } }); await p.tab('progress'); await p.click('[data-m="g:backsq"]'); await p.wait(50); ok(/ lb/.test(await p.txt('.pdet')) && !/ kg/.test(await p.txt('#progBody')) && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'in pounds, at 375 px'); await p.done();
  const big = [], bigG = []; for(let i = 0; i < 1300; i++){ const w = new Date(Date.parse(NOW) - (1300 - i) * 1.2 * DAY).toISOString().slice(0, 19); if(i % 2) big.push(ses(w, i % 4 === 1 ? 'a' : 'b', [8, 9, 9])); else bigG.push(gses(w, { backsq:[[60 + i / 20 | 0, 8], [60, 8]], bench:[[50, 9]], rdl:[[70, 8]] })); }
  p = await go(data(big, bigG, [])); const real = async f => { const a = process.hrtime.bigint(); await f(); return Number(process.hrtime.bigint() - a) / 1e6; };
  const m0 = await real(async () => { await p.tab('progress'); await p.click('[data-m="g:backsq"]'); await p.wait(50); }); ok(m0 < 4000 && await n(p, '.pdet .psr') === 6, '1,300 sessions: Progress and one history open in ' + Math.round(m0) + ' ms'); await p.tab('log'); const m2 = await real(async () => { await p.click('#lastCard .hrow'); await p.wait(50); }); ok(m2 < 2500, 'and a row in Log in ' + Math.round(m2) + ' ms'); await p.done();

  /* ---- Plan ---- */
  const strong = { week:WEEK(1, 2, 2, 1, 2), glv:'strong' }; p = await go(data([], [], [], strong), { w:430, h:873, inset:34 }); await p.tab('plan'); await p.click('#pk-gym + label'); await p.wait(50);
  ok(!(await p.isVisible('#weekSet')) && await p.txt('#weekRow') === '1Body2Gym2Martial1Yoga2Walk' && !(await p.isVisible('#weekNote')) && await p.txt('#gpRow') === 'Full body, 2 different days' && !(await p.isVisible('#gPlans')) && !(await p.isVisible('#gUnit')), 'Plan: the week and the routine are one row each');
  ok(await p.evaluate(() => { const r = document.querySelector('#gList li').getBoundingClientRect(), t = document.getElementById('tabs').getBoundingClientRect().top; return r.top > 0 && r.bottom <= t + 60 && document.querySelector('#gList .stp').getBoundingClientRect().bottom <= t; }), 'the first gym exercise and its weight are on the first screen');
  await p.click('#weekB'); await p.wait(50); ok(await p.isVisible('#wk-gym-p') && await p.txt('#weekB') === 'Done' && !(await p.isVisible('#weekRow')), 'Change opens the steppers'); for(let i = 0; i < 2; i++) await p.click('#wk-gym-p'); await p.click('#wk-ma-p'); await p.click('#weekB'); await p.wait(50); ok(/^14Gym/.test((await p.txt('#weekRow')).replace(/^1Body/, '1')) && !(await p.isVisible('#weekSet')) && /hard days/.test(await p.txt('#weekNote')) && await p.isVisible('#weekNote'), 'Done closes them, and a warning stays');
  ok(/Full body suits 2 or 3 gym days\. For 4, use Upper and lower\./.test(await p.txt('#gpTip')) && (await p.store()).s.gp === 'full', 'four gym days on Full body: a tip, nothing changed by itself'); await p.click('#gpUL'); await p.wait(50); ok((await p.store()).s.gp === 'ul' && !(await p.isVisible('#gpTip')) && /^Upper and lower/.test(await p.txt('#gpRow')), 'and one tap to use the other');
  await p.click('#gpB'); await p.wait(50); ok(await p.isVisible('#gPlans') && await p.isVisible('#gLv') && await p.isVisible('#gUnit'), 'Change opens routines, experience and units'); await p.click('#gPlans [data-p="full"]'); await p.wait(50); ok(!(await p.isVisible('#gPlans')) && (await p.store()).s.gp === 'full' && await p.isVisible('#gpB') && await top(p, '#gpB') >= 48, 'choosing one closes it');
  await p.click('#pk-ma + label'); await p.wait(50); ok(await n(p, '#plan-ma .card') === 1 && await n(p, '#plan-ma .stys button') === 5, 'martial arts: five styles, one shown'); await p.click('#pst-bx'); await p.wait(50); ok(/^Boxing/i.test(await p.txt('#plan-ma .card')) && (await p.store()).s.mst === 'wc', 'a tap on a style only shows it'); await p.click('#plan-ma .card [data-flow]'); await p.wait(100); ok((await p.store()).s.mst === 'bx' && await p.evaluate(() => document.body.dataset.view) === 'timer', 'a tap on a session sets it up'); await p.done('plan: no console errors');

  /* setup and rest */
  const NOTE = 'Rack hole 14, wide grip!'; p = await go(data([], [gA('2026-06-15', sq3(60, 8))], [], strong), { w:375, h:647 }); await p.tab('plan'); await p.click('#pk-gym + label'); await p.click('#sb-backsq'); await p.wait(50); ok(await n(p, '.sups') === 1 && /^Next, kgwith the bar$/.test(await p.$eval('#gw-backsq-p', b => b.closest('.opt').firstChild.textContent)), 'Setup and rest opens under its exercise');
  const mins = async () => Number((await p.txt('#clock')).match(/\d+/)[0]); await p.fill('#sn-backsq', '  ' + NOTE + ' and more'); await p.$eval('#sn-backsq', i => i.blur()); for(let i = 0; i < 6; i++) if(await p.isEnabled('#sr-backsq-p')) await p.click('#sr-backsq-p'); const usual = (await p.store()).s.grest.backsq; while(await p.isEnabled('#sr-backsq-p')) await p.click('#sr-backsq-p'); d = await p.store(); ok(d.s.gnote.backsq.length <= 24 && usual > 120 && d.s.grest.backsq === 240, 'a note of up to 24 characters and a rest up to 240 seconds: ' + JSON.stringify([d.s.gnote, d.s.grest]));
  await p.fill('#sn-backsq', NOTE); await p.click('#sb-bench'); await p.wait(50); while(await p.isEnabled('#sr-bench-m')) await p.click('#sr-bench-m'); await p.fill('#sn-bench', '<b>Seat 4</b>'); await p.click('#sb-bench'); await p.wait(50); ok((await p.store()).s.grest.bench === 30 && /<b>Seat 4<\/b> · 30 s/.test(await p.txt('#sb-bench')) && await p.txt('#sb-backsq span') === NOTE + ' · 240 s', 'and down to 30, each shown on its closed button as plain text');
  const long = await (async () => { await p.tab('timer'); await p.kind('gym'); return mins(); })(); await p.reload(); await p.wait(500); await p.kind('gym'); d = await p.store(); ok(d.s.gnote.backsq === NOTE && d.s.grest.bench === 30 && await mins() === long, 'both survive a reload, and the length counts them: ' + long + ' min'); ok(await p.evaluate(() => window.bwcCsv().split('\r\n')[1].split(',').some(v => v === '240' || v === '"240"')), 'the spreadsheet too');
  const fitsNow = async w => { const c = await covered(p), f = await p.evaluate(() => { const e = document.getElementById('detail'), r = e.getBoundingClientRect(); return e.scrollWidth <= e.clientWidth + 1 && r.right <= innerWidth && r.bottom <= document.getElementById('lvl').getBoundingClientRect().top + 1; }); ok(!c.length && f && await p.evaluate(() => scrollY === 0), 'the note fits ' + w + ' ' + c.join(', ')); };
  await p.tap('#go'); await p.tap('#nextw'); ok((await p.txt('#detail')).replace(/\u00a0/g, ' ') === 'Set 1 of 3 · ' + NOTE, 'the set shows the setup: ' + await p.txt('#detail')); await fitsNow('on a set at 375 x 647'); let r = await p.run(); ok(r.steps.filter(s => s.k === 'rest' && s.x === 0).every(s => s.dur === 240) && r.steps.filter(s => s.k === 'rest' && s.x === 1).every(s => s.dur === 30), 'and each exercise has its own rest');
  await p.tap('#go'); ok(!/Rack/.test(await p.txt('#detail')), 'the rest before the same exercise leaves it out'); await p.tap('#go'); await p.tap('#go'); await p.tap('#go'); await p.tap('#go'); ok(/<b>Seat/.test(await p.txt('#detail')) && await n(p, '#detail b') === 0, 'the rest before a new exercise shows the next setup: ' + await p.txt('#detail')); await fitsNow('in a rest');
  await p.tap('#go'); await p.tap('#swapx'); r = await p.run(); const sw = r.gx[1].id; ok(sw !== 'bench' && !/Seat/.test(await p.txt('#detail')), 'after Swap the note of the other exercise is gone'); await p.tap('#laterx'); r = await p.run(); ok(r.steps.slice(r.i).filter(s => s.k === 'rest' && s.x === 1).every(s => s.dur !== 30), 'and the rests that follow are the new exercise\'s own'); await p.tap('#end', 700); await p.tap('#end'); await p.tap('#go');
  const keep = await p.store(); await p.setInputFiles('#bkfile', { name:'b.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify({ s:Object.fromEntries(Object.entries(keep.s).filter(([k]) => !/^(gnote|grest)$/.test(k))), h:[], w:{}, y:{} })) }); await p.waitForTimeout(300); await p.clock.fastForward(800); await p.waitForTimeout(700); await p.wait(400); d = await p.store(); ok(d.s.gnote.backsq === NOTE && d.s.grest.bench === 30, 'an older backup leaves both as they are');
  await p.put(z => { z.s.gnote = { backsq:5, nope:'x', bench:'  a  ' }; z.s.grest = { backsq:500, bench:61, rdl:90, nope:60 }; }); await p.kind('gym'); await p.tab('plan'); await p.click('#pk-gym + label'); await p.wait(50); ok(/a · 120 s/.test(await p.txt('#sb-bench')) && await p.txt('#sb-backsq span') === '150 s', 'damaged values are dropped: ' + await p.txt('#sb-bench') + ', ' + await p.txt('#sb-backsq')); await p.done('setup: no console errors');

  /* the longest note on every set and rest of a day, at the sizes with the least room */
  const src = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8'), ids = Object.keys(new Function(src.slice(src.indexOf('/* FIG-START'), src.indexOf('/* CONTENT-END */')) + '; return Object.assign({}, GX_LOW, GX_UP);')()), bad = [];
  await Promise.all([[375, 647, 'full', 'fa'], [375, 647, 'card', 'fb'], [390, 797, 'full', 'fb'], [393, 793, 'plain', 'fa'], [430, 873, 'full', 'fb'], [667, 375, 'full', 'fa'], [844, 390, 'card', 'fb']].map(async ([w, h, look, day]) => {
    const q = await go(data([], [], [], { week:WEEK(1, 2, 2, 1, 2), glv:'new', look, warm:0, gi:day === 'fb' ? 1 : 0, gnote:Object.fromEntries(ids.map(k => [k, 'Bench hole 14, wide grip'])) }), { w, h, ctx:{ reducedMotion:'reduce' } }); await q.kind('gym'); await q.tap('#go');
    for(let i = 0; i < 50 && (await q.txt('#go')) !== 'Back to start'; i++){
      const c = await covered(q), o = await q.evaluate(() => { const b = id => document.getElementById(id).getBoundingClientRect(), d = b('detail'), out = []; ['lvl', 'digits', 'figBox', 'cue', 'aim', 'rw', 'go'].forEach(k => { const r = b(k); if(document.getElementById(k).offsetParent && r.height && d.height && d.left < r.right - 1 && r.left < d.right - 1 && Math.min(d.bottom, r.bottom) - Math.max(d.top, r.top) > 3) out.push(k); }); if(document.documentElement.scrollWidth > innerWidth || d.right > innerWidth) out.push('too wide'); return out; });
      if(c.length || o.length){ bad.push(w + 'x' + h + ' ' + look + ' step ' + i + ' ' + await q.txt('#detail') + ': ' + c.concat(o).join(', ')); if(process.env.SHOTS) await q.screenshot({ path:process.env.SHOTS + '/note-' + w + 'x' + h + '-' + i + '.png' }); } await q.tap('#go', 1250);
    }
    await q.context().close();
  })); ok(ids.length > 40 && !bad.length, 'a full note fits every set and rest, seven sizes and styles ' + bad.length + ' ' + bad.slice(0, 6).join(' ; '));

  p = await go(data([], [], [], strong)); await p.tab('settings'); t = await p.$$eval('#opts .card', v => v.map(c => c.querySelector('.grp').textContent + ': ' + [...new Set([...c.querySelectorAll('input')].map(i => i.name))].join())); ok(t.join(' | ') === 'Bodyweight circuits: rounds,len,rest,restUp,alt | Before and after: warm,autoCool', 'Settings says what belongs to the circuits: ' + t.join(' | ')); await p.done();

  /* four gym days on Full body: a day between them where the week allows, and all four still fit */
  const week4 = async (gp, first, wk) => { const g = [], out = []; for(let i = first; i < 7; i++){ const day = '2026-06-0' + (1 + i), q = await open(browser, url, { now:at(day, '10:00:00'), data:data([], g.slice(), [], { week:WEEK(0, 4, 0, 0, 0), gp }) }), e = await q.txt('#eyebrow'); if(/day/.test(e) && !/^(Rest|Week|Done)/.test(e)){ out.push(day.slice(-1)); g.push(gses(at(day), sq3(60, 8), { p:gp, d:gp === 'ul' ? 'ua' : 'fa' })); } await q.context().close(); } return out.join(''); };
  let w4 = await week4('full', 0); ok(w4 === '1357', 'from Monday: Monday, Wednesday, Friday, Sunday: ' + w4); w4 = await week4('full', 2); ok(w4.length === 4, 'started on Wednesday all four still fit: ' + w4); w4 = await week4('ul', 0); ok(w4 === '1234', 'Upper and lower days still follow each other: ' + w4);
  p = await open(browser, url, { now:at('2026-06-02', '10:00:00'), data:data([ses(at('2026-06-01'), 'a', [9, 9, 9])], [], [], { week:WEEK(4, 0, 0, 0, 0) }) }); ok(!/^Rest/.test(await p.txt('#eyebrow')), 'and four days at home are as before'); await p.done();
}
/* Where the improvements of December 2026 meet: each was built and checked by itself first. */
async function joined(browser, url){
  console.log('\nwhere the parts meet');
  const NOW = '2026-06-20T10:00:00', data = (g, x, s) => Object.assign(saved([], Object.assign({ start:'strong', glv:'strong', warm:0, week:WEEK(0, 2, 2, 1, 0) }, s)), { g, x }), go = (d, o) => open(browser, url, Object.assign({ now:NOW, data:d }, o));
  const old = [gses('2026-06-15T08:00:00', { backsq:[[60, 8], [60, 8], [60, 8]], bench:[[40, 8], [40, 8], [40, 8]], row:[[20, 8], [20, 8], [20, 8]] })];
  /* three small buttons in one row, on every size, and none of them while the moves are shown */
  for(const [w, h] of [[430, 873], [375, 647], [667, 375]]){
    const p = await go(data(old, []), { w, h }); await p.kind('ma');
    const b = await p.$$eval('.minor button', v => v.filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return { id:e.id, y:Math.round(r.top), h:r.height, cut:e.scrollWidth > e.clientWidth + 1 }; }));
    ok(b.map(x => x.id).join() === 'seeb,edit,gv' && new Set(b.map(x => x.y)).size === 1 && b.every(x => x.h >= 44 && !x.cut), w + ' x ' + h + ': See moves, Change today and Voice share a row, nothing cut');
    await p.tap('#seeb', 600); ok(!(await p.isVisible('#gv')) && await p.isVisible('#pkNext') && !(await p.isVisible('#edit')), 'while the moves are shown there is only Previous and Next'); await p.tap('#go', 200); ok(await p.isVisible('#gv') && await p.isVisible('#edit'), 'and the three are back after it'); await p.done();
  }
  /* the rest before a new exercise: plates and a setup of your own, one of them, never neither */
  for(const [note, kg, want, not] of [[{}, 40, /10 a side/, /pin/], [{ bench:'pin 4' }, 40, /10 a side/, /undefined/], [{ bench:'pin 4' }, 20, /pin\s4/, /empty bar/], [{}, 20, /empty bar/, /pin/]]){
    const p = await go(data([gses('2026-06-15T08:00:00', { backsq:[[60, 8]], bench:[[kg, 7], [kg, 7], [kg, 7]] })], [], { gnote:note }), { w:430, h:873 }); await p.kind('gym'); await p.tap('#go');
    for(let i = 0; i < 8 && !/next exercise/i.test(await p.txt('#eyebrow')); i++) await p.tap('#go');
    const t = await p.txt('#detail'); ok(want.test(t) && !not.test(t), (note.bench || 'no setup') + ', ' + kg + ' kg: ' + t); await p.done();
  }
  /* a rest time of your own is used in the session and in its length */
  let p = await go(data(old, [])), a = await (await p.kind('gym'), p.txt('#clock')); await p.done(); p = await go(data(old, [], { grest:{ backsq:240, bench:240, row:240 } })); await p.kind('gym'); const b = await p.txt('#clock'); ok(parseInt(b.replace(/\D/g, '')) > parseInt(a.replace(/\D/g, '')), 'longer rests make the day longer: ' + a + ', ' + b);
  await p.tap('#go'); await p.tap('#go'); ok((await p.run()).steps.find(s => s.k === 'rest').dur === 240, 'and are kept in the session'); await p.done();
  /* a session added by hand: once in the month list, with its minutes once, and never a weight */
  p = await go(data(old, [{ ts:Date.parse('2026-06-18T12:00:00'), k:'gym', id:'own', own:1, dur:3600 }, { ts:Date.parse('2026-06-19T12:00:00'), k:'ma', id:'own', own:1, st:'wc', dur:2700, note:'class' }]), { w:430, h:873 }); await p.tab('log');
  const rows = await p.$$eval('#histBody .hrow', v => v.map(e => e.textContent)), own = rows.filter(t => /60|45/.test(t)); ok(rows.length === 3 && own.length === 2 && own.every(t => (t.match(/60|45/g) || []).length === 1), 'sessions added by hand stand in the month once, minutes once: ' + rows.join(' | '));
  await p.tab('progress'); ok(!/undefined|NaN/.test(await p.txt('#progBody')), 'and Progress reads them'); await p.done();
}
/* Faults a last review found in the improvements of December 2026. */
async function again2(browser, url){
  console.log('\nfaults found in the last review');
  const NOW = '2026-06-20T10:00:00', A = (k, ...r) => r.map(n => [k, n]), D = h => Date.parse(h), dt = d => '2026-0' + d + 'T08:00:00';
  const data = (g, x, s, w) => Object.assign(saved([], Object.assign({ start:'strong', glv:'strong', warm:0, week:WEEK(0, 3, 1, 1, 0), gp:'full', gi:0 }, s), w), { g:g || [], x:x || [] }), go = (d, o) => open(browser, url, Object.assign({ now:NOW, data:d, w:430, h:873 }, o));
  const foc = p => p.evaluate(() => { const e = document.activeElement; return e === document.body || !e.offsetParent && e.type !== 'radio' ? '' : (e.id || e.dataset.h || e.textContent); });
  let p, d, t;
  /* one weight for next time, wherever it is written */
  p = await go(data([gses(dt('5-01'), { backsq:A(80, 10, 10, 10) })]), { now:'2026-06-03T10:00:00' }); await p.tab('log'); t = await p.txt('#lastBody>.ses'); ok(/Next time 70 kg\. Lighter after a break/.test(t) && !/85/.test(t), 'after a break the session card names the lighter weight too'); await p.done();
  p = await go(data([gses(dt('6-18'), { backsq:A(80, 10, 10, 10), bench:A(60, 8, 8, 8), barrow:A(50, 10, 10, 10), legcurl:A(30, 12, 12), latraise:A(6, 12, 12), ohtri:A(10, 12, 12), hangknee:A(0, 10, 10) })], [], { gw:{ backsq:{ kg:75, ts:D(dt('6-19')) } } })); await p.kind('gym'); t = await p.txt('#today'); ok(/^Weight you set: Back squat\.$/.test(t), 'a weight set by hand is called that on Today: ' + t); await p.tab('log'); t = await p.txt('#lastBody>.ses'); ok(/Next time 75 kg\. You set this weight/.test(t) && !/80 kgEvery set|go up to 85/.test(t), 'and in Log'); await p.done();
  /* the first session finds the weight */
  for(const [sets, want] of [[[[20, 6], [16, 10], [16, 10]], '16'], [[[20, 6], [16, 6], [12, 10]], '12'], [[[10, 12], [20, 6]], '20']]){
    p = await go(data([gses(dt('6-18'), { goblet:sets })])); await p.tab('progress'); t = await p.txt('[data-m="g:goblet"]'); await p.tab('log'); const l = await p.txt('#lastBody>.ses'); ok(want === '20' ? !/stay at/.test(l) : new RegExp('stay at ' + want + ' kg').test(l), 'first session ' + sets.map(s => s.join('x')).join(', ') + ': ' + l.slice(-60)); await p.done();
  }
  /* stuck: not while the sets come closer to the target; short words when there are several */
  const four = (id, k, ...r) => r.map((x, i) => gses(dt('6-' + (10 + i * 2)), { [id]:A(k, ...x) }));
  p = await go(data(four('backsq', 80, [12, 12, 7], [10, 10, 8], [10, 10, 9], [11, 10, 9]))); await p.tab('log'); t = await p.txt('#last'); ok(!/No gain/.test(t) && /1 more rep/.test(t), 'one rep short of going up is not stuck'); await p.done();
  const st = [10, 12, 14, 16].map(n => gses(dt('6-' + n), { backsq:A(80, 8, 8, 8), bench:A(60, 8, 8, 8), barrow:A(50, 10, 10, 10) }));
  for(const [w, h] of [[430, 873], [375, 647], [667, 375]]){ p = await go(data(st), { w, h }); await p.kind('gym'); ok(await p.$eval('#today', e => /^3 lifts are stuck: open Log\.$/.test(e.textContent.trim()) && e.offsetParent && e.scrollWidth <= e.clientWidth + 1), w + ' px: three stuck lifts in one line, not cut: ' + await p.txt('#today')); if(w === 430){ await p.tap('#go'); for(let i = 0; i < 60 && !(await p.isVisible('#feel')); i++) await p.tap('#go'); ok(/stuck: open Log/.test(await p.txt('.stage')) && !/Same weights/.test(await p.txt('.stage')), 'and the finish screen says so too'); } await p.done(); }
  /* rests after Swap; a weight picked in a rest before a set done once already */
  p = await go(data([], [], { grest:{ chestpress:240 } })); await p.kind('gym'); await p.tap('#go'); for(let i = 0; i < 12; i++){ d = await p.run(); if(d.gx[d.steps[d.i].x].id === 'bench' && d.steps[d.i].k === 'lift') break; await p.tap('#go'); }
  for(let i = 0; i < 5 && !/chest press/i.test(await p.txt('#title')); i++) await p.tap('#swapx'); d = await p.run(); t = d.steps.slice(d.i + 1).filter(q => q.k === 'rest' && q.x === d.steps[d.i].x).map(q => q.dur); ok(d.gx[d.steps[d.i].x].id === 'chestpress' && t.length > 1 && t.every(q => q === 240), 'after Swap the rest of the new exercise runs: ' + t); await p.done();
  p = await go(data([gses(dt('6-18'), { backsq:A(80, 8, 8, 8) })])); await p.tap('#go'); await p.tap('#go'); await p.tap('#go'); await p.tap('#go'); await p.tap('#back'); await p.tap('#back'); const w0 = Number(await p.txt('#repN2')); await p.tap('#repPlus2'); const w1 = Number(await p.txt('#repN2')); await p.tap('#go'); const w2 = Number(await p.txt('#repN2')); ok(w0 === 80 && w1 > w0 && w2 === w1, 'a weight picked in a rest holds for a set that was done once: ' + [w0, w1, w2]); await p.done();
  /* going back over sets already done: each keeps its own weight, reps and rest */
  { const one = () => data([gses(dt('6-18'), { backsq:A(80, 8, 8, 8) })], [], { grest:{ legpress:240 } }), kg = async p => Number(await p.txt('#repN2')), sw = async (p, q) => { for(let i = 0; i < 5; i++){ await p.tap('#swapx'); if(q.test(await p.txt('#title'))) return; } };
    p = await go(one()); await p.kind('gym'); await p.tap('#go'); await p.tap('#go'); await p.tap('#repPlus2'); await p.tap('#go'); const k2 = await kg(p); await p.tap('#go'); await p.tap('#back'); await p.tap('#back'); await p.tap('#repPlus2'); await p.tap('#back'); await p.tap('#go'); const k3 = await kg(p); await p.tap('#go'); ok(k2 > 80 && k3 === k2 && await kg(p) === k2, 'back past a pick, a set done before has its own weight: ' + [k2, k3, await kg(p)]); await p.done();
    p = await go(one()); await p.kind('gym'); await p.tap('#go'); await p.tap('#go'); await sw(p, /leg press/i); await p.tap('#back'); await p.tap('#go'); d = await p.run(); ok(d.steps[d.i].k === 'rest' && d.steps[d.i].dur === 240, 'a set done again as another exercise has the rest of that one: ' + d.steps[d.i].dur); await p.done();
    p = await go(one()); await p.kind('gym'); await p.tap('#go'); await p.tap('#go'); await p.tap('#repPlus'); await p.tap('#repPlus'); await p.tap('#repPlus2'); await p.tap('#go'); await p.tap('#go'); for(let i = 0; i < 3; i++) await p.tap('#back'); const l0 = JSON.stringify((await p.run()).log.backsq); await sw(p, /back squat/i); await p.tap('#go'); ok(JSON.stringify((await p.run()).log.backsq) === l0, 'swapped all the way round, a set keeps its weight and reps: ' + l0); await p.done(); }
  p = await go(data([], [])); await p.kind('gym'); await p.tab('plan'); const s1 = await p.isVisible('#gList'); await p.tab('timer'); await p.kind('ma'); await p.tab('plan'); ok(s1 && !(await p.isVisible('#gList')) && await p.evaluate(() => scrollY) === 0, 'Plan opens on the kind picked on Today, at its top'); await p.done();
  /* the gym without the app is no break */
  p = await go(data([gses(dt('5-01'), { backsq:A(80, 8, 8, 8) })], ['5-10', '5-20', '5-30', '6-10', '6-18'].map(q => ({ ts:D('2026-0' + q + 'T12:00:00'), k:'gym', id:'own', own:1, dur:3600, add:D('2026-0' + q + 'T20:00:00') })))); t = await p.txt('.stage'); ok(!/Welcome back|Lighter|lighter/.test(t) && /80/.test(await p.txt('#line')), 'gym sessions added by hand are no break: the weight stays 80'); await p.done();
  /* voice */
  const hear = () => { window.said = []; window.SpeechSynthesisUtterance = function(t){ this.text = t; }; Object.defineProperty(window, 'speechSynthesis', { configurable:true, value:{ speak(u){ window.said.push(u.text); }, cancel(){}, getVoices(){ return []; }, addEventListener(){}, speaking:false, pending:false, paused:false, resume(){} } }); };
  p = await go(data([], [], { yf:'y12' }), { init:hear }); await p.kind('yoga'); await p.tap('#seeb', 600); ok(/^1 of 12$/i.test((await p.txt('#eyebrow')).trim()), 'See moves has all 12 poses, the lying rest too: ' + await p.txt('#eyebrow')); await p.tap('#go', 600); await p.tap('#go'); for(let i = 0; i < 12 && !/fold/i.test(await p.txt('#title')); i++) await p.tap('#go');
  { const at = async () => { const r = await p.run(); return r.steps.length - r.i; }; for(let i = 0; i < 30 && await at() > 2; i++) await p.tap('#go'); await p.evaluate(() => { window.said.length = 0; }); for(let i = 0; i < 200 && await at() > 1; i++) await p.wait(1000); t = await p.evaluate(() => window.said.join(' | ')); ok(/lying rest/i.test(t), 'and it is announced: ' + t); await p.skip(12000); await p.tap('#pause'); await p.evaluate(() => { window.said.length = 0; }); await p.tap('#go'); t = await p.evaluate(() => window.said.join(' | ')); ok(/lying rest/i.test(t) && !/^Rest\.$/.test(t), 'and named on Resume: ' + t); } await p.done();
  p = await go(data([], [], { yf:'y12' }), { init:hear }); await p.kind('yoga'); await p.tap('#go'); for(let i = 0; i < 12 && !/low lunge/i.test(await p.txt('#title')); i++) await p.tap('#go'); { const quiet = []; for(const s of [27, 4, 20]){ await p.skip(s * 1000); await p.tap('#pause', 200); await p.evaluate(() => { window.said.length = 0; }); await p.tap('#go', 50); if(!(await p.evaluate(() => window.said.length))) quiet.push(s); } ok(!quiet.length, 'every Resume uses the voice, so an iPhone lets it speak after a reload'); } await p.done();
  /* restore and backup */
  const own = (k, ms, add, more) => Object.assign({ ts:D('2026-06-16T12:00:00') + ms, k, id:'own', own:1, dur:3600, add:D(add) }, more), put = async (p, o) => { await p.setInputFiles('#bkfile', { name:'b.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(o)) }); await p.waitForTimeout(300); await p.clock.fastForward(800); await p.waitForTimeout(700); await p.wait(400); };
  const mine = own('gym', 0, '2026-06-17T09:00:00', { note:'mine' }), file = data([], [own('ma', 0, '2026-06-16T20:00:00', { st:'wc' }), own('yoga', 1, '2026-06-16T21:00:00')]);
  p = await go(data([], [mine])); await put(p, file); d = await p.store(); ok(d.x.length === 3 && d.x.some(x => x.note === 'mine') && new Set(d.x.map(x => x.ts)).size === 3, 'a restore keeps a session added by hand on a day the file has others for'); await put(p, data([], [mine])); d = await p.store(); ok(d.x.length === 3, 'and does not double it later: ' + d.x.length); await p.done();
  p = await go(data([], [own('gym', 0, '2026-06-20T09:30:00')]), { init:() => localStorage.setItem('bwct.bk', String(Date.parse('2026-06-20T09:00:00'))) }); await p.tab('settings'); t = await p.evaluate(() => document.body.innerText); ok(/1 session is not in a backup/i.test(t), 'one added today for an earlier day counts as not backed up'); await p.done();
  /* Log and Progress */
  p = await go(data([], [own('gym', 0, '2026-06-16T20:00:00')])); await p.tab('progress'); ok(/Finish a session and your reps show here/.test(await p.txt('#progBody')), 'Progress is not blank with only a gym session added by hand'); await p.done();
  { const g = [gses(dt('6-18'), { backsq:A(80, 8) }), gses(dt('6-18'), { backsq:A(82.5, 8) })], x = [{ ts:D(dt('6-17')), k:'ma', id:'wc1' }, { ts:D(dt('6-16')), k:'ma', id:'wc1', dur:'600' }]; p = await go(data(g, x)); await p.tab('progress'); await p.click('[data-m="g:backsq"]'); await p.wait(100); t = await p.$eval('#progBody', e => e.innerHTML); ok(!/NaN|undefined/.test(t) && /10\s*min/.test(await p.$eval('#progBody', e => e.innerText.replace(/\n/g, ' '))), 'two sessions at one time and one without a length do no harm'); await p.done(); }
  p = await go(data([gses(dt('6-18'), { backsq:A(80, 8, 8, 8) })], [], { yf:'y12' })); await p.tab('progress'); await p.click('[data-m="g:backsq"]'); await p.wait(100); await p.click('.pdet .psr'); await p.wait(100); ok(await p.txt('#lastBack') === 'Back to Progress', 'a session opened from Progress leads back there'); await p.click('#lastBack'); await p.wait(100); ok(await foc(p) !== '', 'with the focus on something'); await p.click('.pdet .psr'); await p.wait(100); await p.tab('timer'); await p.kind('yoga'); await p.tap('#go'); await p.skip(330000); await p.wait(500); await p.tap('#end', 700); await p.tap('#end'); await p.tap('#toLog', 200); ok(await p.txt('#lastBack') === 'Back to the list', 'but one just finished leads to the list'); await p.done();
  /* focus and names for VoiceOver */
  p = await go(data([gses(dt('6-18'), { backsq:A(80, 8, 8, 8) })], [])); const key = async (q, ms) => { await p.focus(q); await p.keyboard.press('Enter'); await p.wait(ms || 500); return foc(p); };
  ok(await key('#addSes') === 'adk-ma', 'Add a session moves the focus into the form'); ok(await key('#adNo') === 'addSes', 'and Cancel back'); ok(await p.getAttribute('#edR', 'aria-label') === 'Day', 'the choice of gym day is called Day'); await p.kind('walk'); ok(await p.getAttribute('#edR', 'aria-label') === 'How long', 'and the walk length How long');
  await p.tab('log'); ok(/Delete this session/.test(await key('#lastBody .ltools button:last-child')), 'the first tap on Delete keeps the focus on it'); await p.wait(4500); ok(/^Delete session$/.test(await foc(p)), 'also when it takes the question back'); ok(/Save/.test(await key('#lastBody .ltools button:first-child')), 'Edit moves it to Save'); ok(/Edit/.test(await key('#lastBody .ltools button:first-child')), 'and Save back to Edit');
  await p.click('#histBody .hrow'); await p.wait(100); ok(/^\d+$/.test(await key('#lastBack')), 'Back to the list goes to the row it came from'); await p.done();
  for(const w of [320, 375, 390]){ p = await open(browser, url, { data:saved([]), w, h:700 }); await p.tab('plan'); const v = await p.$$eval('.lvrow', v => v.filter(e => e.offsetParent).map(e => [e.getBoundingClientRect().height, e.scrollWidth - e.clientWidth])); ok(v.length > 5 && v.every(x => x[0] < 30 && x[1] <= 1), w + ' px: the level and its dashes stay on one line'); await p.done(); }
}
async function week(browser, url){
  console.log('\nweek and food');
  const G1 = w => gses(w, { goblet:[[10, 10]] }), M1 = w => ({ ts:new Date(w).getTime(), k:'ma', id:'wc1', dur:900 });
  const kind = async (now, wk, h, g, x, w) => { const p = await open(browser, url, { now, data:Object.assign(saved(h, { week:wk }, w), { g, x }) }), r = await p.$eval('#kinds .on', b => b.dataset.k); await p.context().close(); return r; };
  const W3 = WEEK(1, 2, 2, 1, 2), b = d => ses(d + 'T08:00:00', 'a', [9, 9, 9]);
  for(const [what, want, args] of [
    ['Monday, nothing done', 'gym', ['2026-06-01T10:00:00', W3, [], [], []]],
    ['the day after the gym', 'ma', ['2026-06-02T10:00:00', W3, [], [G1('2026-06-01T08:00:00')], []]],
    ['two days after', 'body', ['2026-06-03T10:00:00', W3, [], [G1('2026-06-01T08:00:00')], [M1('2026-06-02T08:00:00')]]],
    ['strength and martial arts the last two days', 'yoga', ['2026-06-04T10:00:00', WEEK(1, 2, 2, 1, 2), [b('2026-06-03')], [G1('2026-06-01T08:00:00')], [M1('2026-06-02T08:00:00'), M1('2026-06-03T09:00:00')]]],
    ['only bodyweight and walks, the day after', 'walk', ['2026-06-02T10:00:00', WEEK(3, 0, 0, 0, 3), [b('2026-06-01')], [], []]],
    ['three left for Friday to Sunday', 'body', ['2026-06-06T10:00:00', WEEK(3, 0, 0, 0, 3), [b('2026-06-05')], [], []]],
    ['nothing planned at all', 'body', ['2026-06-02T10:00:00', WEEK(0, 0, 0, 0, 0), [], [], []]]]){ const k = await kind(...args); ok(k === want, what + ': ' + k); }

  /* someone who already uses the app: the old days setting becomes the week, and the card explains it once */
  const old = saved([b('2026-05-29')], { days:4 }); delete old.s.week; delete old.s.weekSet;
  const p = await open(browser, url, { now:'2026-06-01T10:00:00', data:old }), { txt, tap } = p;
  ok(await p.isVisible('#newBox') && /0 of 4\s*strength/.test(await txt('#goals')) && /0 of 2\s*walks/.test(await txt('#goals')), 'four strength days from before stay four, with two walks');
  await tap('#newGo', 200); ok(await p.isVisible('#weekCard'), 'Set my week opens the plan'); await p.click('#wk-gym-p'); await p.click('#wk-gym-p'); await p.click('#wk-body-m'); await p.wait(100);
  let d = await p.store(); ok(d.s.week.gym === 2 && d.s.week.body === 3 && d.h.length === 1, 'the week is saved'); await p.tab('timer'); ok(!(await p.isVisible('#newBox')) && /0 of 2\s*gym/.test(await txt('#goals')), 'the card is gone and the gym has its own count');
  await p.kind('walk'); await p.click('#twm-45 + label'); await p.wait(100); await tap('#go'); d = await p.store(); ok(d.w['2026-06-01'] === 45 && !(await p.isVisible('#go')) && /^45 minutes logged today/.test(await txt('#detail')), 'a walk is logged from the start screen'); await tap('#walkRm', 600); await tap('#walkRm'); ok(!(await p.store()).w['2026-06-01'], 'and taken back');

  /* food */
  await p.tab('food'); await p.click('#fdAdd button:first-child'); await p.click('#fdAdd button:last-child'); await p.click('#fdVp'); await p.click('#fdWp'); await p.click('#fdWp'); await p.wait(100);
  d = (await p.store()).f['2026-06-01']; ok(d.p > 10 && d.v === 1 && d.w === 2 && await txt('#fdN') === String(d.p), 'food: protein, vegetables and water are kept: ' + JSON.stringify(d)); const was = d.p;
  await p.click('#fdUndo'); await p.wait(50); ok((await p.store()).f['2026-06-01'].p === was - 10, 'Undo takes the last one back');
  await p.fill('#bwT', '80'); await p.press('#bwT', 'Enter'); await p.$eval('#bwT', i => i.blur()); await p.wait(50); const t1 = Number(await txt('#prT')); ok(t1 === 130, 'a target from body weight: ' + t1); await p.click('#prP'); await p.wait(50); ok(Number(await txt('#prT')) === t1 + 5, 'or by hand'); await p.click('#prAuto'); await p.wait(50); ok(Number(await txt('#prT')) === t1, 'and back');
  await p.click('#diet-vegan + label'); await p.wait(50); ok(!/egg|chicken|yoghurt, 1|tuna/i.test((await txt('#fdAdd')).replace(/soya yoghurt/gi, '')), 'vegan shows only plant foods');
  await p.click('#fpr-0 + label'); await p.wait(50); ok(!(await p.isVisible('#fdN')) && await p.isVisible('#fdVp'), 'protein can be switched off, the ticks stay'); await p.click('#fpr-1 + label'); await p.wait(50);
  await p.jump('2026-06-02T08:00:00'); await p.tab('food'); ok(await txt('#fdN') === '0' && /\d/.test(await txt('#fdWeek div:first-child b')), 'a new day starts at nothing, and the week remembers');

  /* a backup brings all of it back, and joins what is on this phone */
  await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('bwct.v2')); d.g = [{ ts:1000, p:'full', d:'fa', dur:9, ids:['goblet'], sets:{ goblet:[[10, 10]] }, want:{}, partial:false }]; d.x = [{ ts:2000, k:'yoga', id:'y12', dur:700 }]; localStorage.setItem('bwct.v2', JSON.stringify(d)); }); await p.reload(); await p.wait(500);
  const restore = async o => { await p.setInputFiles('#bkfile', file(o)); await p.waitForTimeout(300); await p.clock.fastForward(800); await p.waitForTimeout(700); await p.wait(400); };
  const file = (o) => ({ name:'b.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(o)) });
  await restore({ s:old.s, h:old.h, w:{}, y:{} }); d = await p.store(); ok(d.g.length === 1 && d.x.length === 1 && d.f['2026-06-01'], 'a backup from before the gym leaves gym, yoga and food as they are');
  await restore({ s:old.s, h:[], w:{}, y:{}, g:[{ ts:3000, p:'full', d:'fb', dur:9, ids:['curl'], sets:{ curl:[[5, 10]] }, want:{}, partial:false }], x:[], f:{ '2026-05-01':{ p:90, v:2, w:3 } } }); d = await p.store();
  ok(d.g.length === 2 && d.f['2026-05-01'].p === 90 && d.f['2026-06-01'], 'a new backup is joined with what is here');
  await p.put(d => { d.g.push({ ts:'x' }, null, { ts:5, sets:{ curl:'no', nothere:[[1, 2]] } }); d.x.push(null, { ts:1 }); d.f['2026-06-09'] = 'no'; d.s.week = { body:'9' }; d.s.gw = { curl:5, nope:{ kg:1, ts:1 } }; d.s.gi = -4; d.s.gp = 'zz'; }); ok(await p.isVisible('#go'), 'damaged entries do not stop the app'); await p.tab('log'); await p.tab('progress'); await p.tab('plan'); await p.done('week: no console errors');
}

/* The new screens at every size and in every timer style: nothing cut off, faint, small or drawn over something else. */
async function newfits(browser, url, name, sizes, themes){
  console.log('\n' + name);
  const jobs = []; sizes.forEach(z => ['full', 'card', 'plain'].forEach((look, i) => jobs.push({ z, look, i })));
  const one = async ({ z, look, i }) => {
    const [w, h, inset, side] = z, wide = w > h, bad = [], dark = themes && look !== 'card';
    const hist = [gses('2026-05-29T10:00:00', { pallof:[[102.5, 12], [102.5, 12]], chestpress:[[102.5, 12], [102.5, 12], [102.5, 11]], goblet:[[22.5, 12], [22.5, 12], [22.5, 12]] })];
    const p = await open(browser, url, { w, h, inset, side, now:'2026-06-01T10:00:00', ctx:{ reducedMotion:'reduce', colorScheme:dark ? 'dark' : 'light' }, data:Object.assign(saved([], { look, glv:'new', warm:5, unit:i === 1 ? 'lb' : 'kg', week:WEEK(1, 2, 2, 1, 2) }), { g:hist, x:[] }) });
    const see = async (state, hold) => {
      await p.evaluate(() => scrollTo(0, 0)); const c = /change/.test(state) ? [] : await covered(p); if(c.length) bad.push(state + ': cut off ' + c.join(', '));
      if(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) bad.push(state + ': scrolls sideways');
      if(hold && (wide || look === 'full' && h >= 760) && await p.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1)) bad.push(state + ': scrolls');
      const f = await faint(p); if(f.length) bad.push(state + ': faint ' + f.join(', '));
      const s = await p.$$eval('#stage button', v => v.filter(b => b.offsetParent && (b.getBoundingClientRect().height < 43.5 || b.getBoundingClientRect().width < 43.5)).map(b => (b.id || b.textContent) + ' ' + Math.round(b.getBoundingClientRect().width) + 'x' + Math.round(b.getBoundingClientRect().height))); if(s.length) bad.push(state + ': small ' + s.join(', '));
      const o = await p.evaluate(() => { const bx = id => { const e = document.getElementById(id), r = e.getBoundingClientRect(); return e.offsetParent && r.height ? r : null; }, ids = ['kinds', 'title', 'detail', 'lvl', 'today', 'digits', 'figBox', 'cue', 'aim', 'just', 'rw', 'rail', 'go', 'pause'], out = []; for(let a = 0; a < ids.length; a++) for(let b = a + 1; b < ids.length; b++){ const x = bx(ids[a]), y = bx(ids[b]); if(x && y && x.left < y.right - 1 && y.left < x.right - 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 3) out.push(ids[a] + ' over ' + ids[b]); } document.querySelectorAll('#stage button').forEach(e => { if(e.offsetParent && e.scrollWidth > e.clientWidth + 1) out.push((e.id || e.textContent) + ' text cut'); }); ['repN', 'repN2', 'repUnit', 'repUnit2'].forEach(i => { const e = document.getElementById(i); if(!e.offsetParent) return; const g = document.createRange(); g.selectNodeContents(e); const a = g.getBoundingClientRect(); document.querySelectorAll('#rw button').forEach(b => { const r = b.getBoundingClientRect(); if(r.width && a.left < r.right - 1 && r.left < a.right - 1 && a.top < r.bottom - 1 && r.top < a.bottom - 1) out.push(i + ' over a button'); }); }); return out; }); if(o.length) bad.push(state + ': ' + o.join(', '));
      if((bad.length || process.env.ALL) && process.env.SHOTS) await p.screenshot({ path:process.env.SHOTS + '/' + (w + 'x' + h + ' ' + look + ' ' + state).replace(/[^\w]+/g, '-') + '.png' });
    };
    await see('gym start'); await p.tap('#edit', 100); await see('gym change'); await p.tap('#edit', 100); await p.tap('#go'); await see('gym warm-up', 1); await p.tap('#nextw'); await see('gym set', 1);
    await p.tap('#typeW', 100); await see('typing a weight', 1); await p.tap('#typeW', 100); await p.tap('#go'); await see('gym rest', 1); await p.tap('#pause', 500); await see('gym paused', 1); await p.tap('#pause', 500);
    for(let k = 0; k < 40 && (await p.txt('#go')) !== 'Back to start'; k++){ if((await p.txt('#go')) === 'Done, finish') await see('gym last set', 1); await p.tap('#go', 1250); } await p.wait(2500); await see('gym finish'); await p.tap('#go');
    await p.kind('ma'); await see('martial start'); await p.tap('#edit', 100); await see('martial change'); await p.tap('#edit', 100); await p.tap('#go'); await see('martial warm-up', 1);
    for(let k = 0; k < 40; k++){ const r = await p.run(); if(/round|called/i.test(await p.txt('#title'))) break; if(k && k % 4 === 0) await see('drill ' + r.i, 1); await p.tap('#go', 1250); } await p.wait(4500); await see('called round', 1);
    await p.tap('#end', 700); await p.tap('#end'); await see('stopped'); await p.tap('#go'); await p.kind('yoga'); await see('yoga start'); await p.tap('#go'); await see('yoga pose', 1); await p.tap('#end', 700); await p.tap('#end'); await p.tap('#go'); await p.kind('walk'); await see('walk');
    for(const t of ['plan', 'food', 'log', 'progress']){ await p.tab(t); await p.wait(300); if(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) bad.push(t + ' scrolls sideways'); const s = await p.$$eval('.side button, .side .seg label', v => v.filter(b => b.offsetParent && (b.getBoundingClientRect().height < 43.5 || b.getBoundingClientRect().width < 43.5)).map(b => (b.id || b.textContent))); if(s.length) bad.push(t + ': small ' + s.slice(0, 5).join(', ')); if(process.env.ALL && process.env.SHOTS) await p.screenshot({ path:process.env.SHOTS + '/' + w + 'x' + h + '-' + look + '-tab-' + t + '.png', fullPage:true }); }
    if(p.errs.length) bad.push(p.errs.join(' | ')); ok(!bad.length, w + 'x' + h + ' ' + look + ': gym, martial arts, yoga and walks ' + bad.join(' ; ')); await p.context().close();
  };
  for(let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map(one));
}

/* The voice and the screen lock, with stand-ins for both. */
async function phone(browser, url){
  console.log('\nphone');
  const p = await open(browser, url, { now:'2026-06-03T10:00:00', data:saved([], { cues:'voice', warm:0 }), init:() => {
    window.said = []; window.cancels = 0; const ss = { speaking:false, pending:false, paused:false, speak(u){ window.said.push(u.text); }, cancel(){ window.cancels++; }, resume(){}, getVoices(){ return []; } };
    Object.defineProperty(window, 'speechSynthesis', { value:ss, configurable:true });
    window.locks = 0; Object.defineProperty(navigator, 'wakeLock', { value:{ request:async () => { window.locks++; const l = { cb:null, addEventListener(t, f){ l.cb = f; }, release:async () => { window.locks--; if(l.cb) l.cb(); } }; return l; } }, configurable:true }); } });
  await p.tap('#go'); await p.tap('#go'); await p.tap('#go'); const said = await p.evaluate(() => window.said.join(' ')), locks = () => p.evaluate(() => window.locks);
  ok(/Split squat/.test(said) && /Rest\. Next, Decline/.test(said) && /Decline push-up\. 8 to 15/.test(said), 'the voice says every step'); ok(await p.evaluate(() => window.cancels) === 0, 'and is never cut off when nothing is being said');
  ok(await locks() === 1 && !(await p.isVisible('#awake')), 'the screen is kept awake'); await p.tap('#pause'); await p.skip(200000); ok(await locks() === 1, 'also through a short pause'); await p.skip(120000); ok(await locks() === 0, 'but not after five minutes paused');
  await p.tap('#pause'); ok(await locks() === 1, 'and again after Resume'); await p.tap('#end'); await p.tap('#end'); ok(await locks() === 0, 'the lock is let go at the end'); await p.done();
}

const TALL = [[430, 932, 0], [430, 873, 34], [393, 793, 34], [390, 844, 34]], SMALL = [[390, 797, 34], [375, 647, 0], [390, 844, 0]], WIDE = [[932, 430, 21, 59], [932, 371, 0], [844, 390, 21, 47], [667, 375, 0]];
const PARTS = {
  large: (b, u) => session(b, u, 390, 844),
  small: (b, u) => session(b, u, 375, 647),
  tall: (b, u) => fits(b, u, 'tall', TALL, true),
  short: (b, u) => fits(b, u, 'short', SMALL, false),
  wide: (b, u) => fits(b, u, 'wide', WIDE, false),
  newtall: (b, u) => newfits(b, u, 'new screens, tall', TALL, true),
  newshort: (b, u) => newfits(b, u, 'new screens, short', SMALL, false),
  newwide: (b, u) => newfits(b, u, 'new screens, wide', WIDE, false),
  tempo, advice, again, moves, kept, today, phone, update, gym, guided, week, gymfix, guidefix, gymmore, gymall, weekmore,
  more_gym, more_mat, more_today, more_plan, joined, again2,
};
const part = process.argv[2];
if(part && !PARTS[part]){ console.log('no such part: ' + part + '. Use ' + Object.keys(PARTS).join(', ')); process.exit(1); }
if(part) server.listen(0, async () => {
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  try{ await PARTS[part](browser, url); }
  catch(err){ failed++; console.log('  FAIL crashed: ' + err.message + '\n' + (err.stack || '').split('\n').filter(l => /check\.js/.test(l)).slice(0, 3).join('\n')); }
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
});
else{   /* the parts share nothing, so each runs in a process and browser of its own, as many at once as there are processors */
  const { spawn } = require('child_process'), slow = ['more_today', 'more_mat', 'more_gym', 'gymfix', 'more_plan', 'again2'], queue = slow.concat(Object.keys(PARTS).filter(k => !slow.includes(k))), rs = [], n = Math.max(2, Math.min(6, require('os').cpus().length));
  /* the longest parts start first, so none is left running alone at the end */
  const worker = async () => { while(queue.length){ const k = queue.shift(); rs.push(await new Promise(done => {
    let out = ''; const t = Date.now(), c = spawn(process.execPath, [__filename, k]);
    c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
    c.on('close', code => { process.stdout.write(out + '  ' + Math.round((Date.now() - t) / 1000) + ' s\n'); done({ k, code }); });
  })); } };
  Promise.all(Array.from({ length:n }, worker)).then(() => {
    const bad = rs.filter(r => r.code !== 0).map(r => r.k);
    console.log(bad.length ? '\nfailed: ' + bad.join(', ') : '\nall passed');
    process.exit(bad.length ? 1 : 0);
  });
}
