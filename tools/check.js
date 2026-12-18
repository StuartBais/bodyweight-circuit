#!/usr/bin/env node
/* Run-through of the built app in a headless browser. Not part of the app: it needs Node and Playwright.

   node tools/check.js

   Serves the repository root on a free port, drives the app at two phone sizes and exits non-zero on any failure.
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

async function session(browser, url, w, h){
  console.log(`\n${w} x ${h}`);
  const ctx = await browser.newContext({ viewport:{ width:w, height:h } }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if(m.type() === 'error') errs.push(m.text()); });
  await p.clock.install({ time:new Date('2026-06-01T23:40:00') });
  await p.goto(url); await p.clock.runFor(1500);
  const txt = id => p.textContent(id), wait = ms => p.clock.runFor(ms), tap = async id => { await p.click(id); await wait(600); };
  const store = k => p.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), k);
  const inView = async id => { const r = await p.$eval(id, e => { const b = e.getBoundingClientRect(); return [b.top, b.bottom, b.height]; }); return r[0] >= 0 && r[1] <= h; };

  const tab = async v => { await p.click('#tab-' + v); await wait(100); };
  ok((await txt('#go')) === 'Start workout', 'opens on the start screen');
  ok(await p.evaluate(() => document.getElementById('cues').getBoundingClientRect().bottom <= document.getElementById('tabs').getBoundingClientRect().top), 'the tab bar does not cover the start screen buttons');
  ok(await p.isVisible('#startBox'), 'a first visit asks where you are starting');
  await p.click('#startBox [data-start="new"]'); await wait(100);
  let s0 = (await store(STORE)).s;
  ok(s0.lv.push === 'counter' && s0.lv.plank === 'knee' && s0.lv.pike === 'sofa' && s0.holds.a === 20 && !(await p.isVisible('#startBox')), 'New to strength training sets the easiest levels');
  await tab('plan'); await p.click('#startBtn'); await wait(100); await p.click('#startBox [data-start="strong"]'); await wait(100);
  s0 = (await store(STORE)).s;
  ok(s0.lv.push === 'decline' && s0.lv.plank === 'forearm' && s0.holds.a === 40, 'Trained sets the standard levels');
  await tab('plan');
  ok(await p.isVisible('#list') && !(await p.isVisible('#stage')) && !(await p.isVisible('#opts')), 'Plan tab shows the exercise list on its own');
  await p.evaluate(() => scrollTo(0, 50)); await tab('timer'); await tab('plan');
  ok(await p.evaluate(() => scrollY) === 50, 'a tab keeps its scroll position');
  await tab('timer');
  ok(await p.isVisible('#stage') && await p.isVisible('#days') && !(await p.isVisible('#list')), 'Timer tab shows the timer and the week');
  ok(await p.$eval('#stage', e => e.getBoundingClientRect().top) >= 48 && !(await p.isVisible('.brand')) && await p.evaluate(() => getComputedStyle(document.getElementById('tabs')).backdropFilter) === 'none', 'the top 48 px that iOS blurs stay empty on the Timer view, and nothing in the page is blurred');
  ok(await p.$$eval('#list select', s => s.length) === 6, 'six level pickers');
  for(const v of ['plan', 'log', 'progress', 'settings']){ await tab(v); await p.evaluate(() => scrollTo(0, 0)); ok(await p.evaluate(v => [...document.querySelectorAll('[data-v="' + v + '"] h2')].filter(e => e.offsetParent)[0].getBoundingClientRect().top, v) >= 48, v + ' starts under the strip iOS blurs'); }
  await tab('timer');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');

  await p.click('#go'); await p.click('#go'); await wait(600);
  ok((await txt('#eyebrow')).includes('1 of 5'), 'a double tap on Start does not skip the first warm-up move');
  await tap('#go');
  ok((await txt('#eyebrow')).startsWith('Round 1') && (await txt('#go')) === 'Done, start rest', 'Skip warm-up reaches the first set');
  ok(await inView('#go') && await inView('#pause'), 'main button and Pause row are on screen during a set');
  const small = await p.$$eval('#stage button', bs => bs.filter(b => b.offsetParent && (b.getBoundingClientRect().height < 44)).map(b => b.id));
  ok(small.length === 0, 'every timer button is at least 44 px tall ' + small.join(','));
  ok(/^Next: /.test(await txt('#nextUp')), 'the set screen says what comes next');
  ok(await p.isVisible('#fig') && await p.evaluate(() => ['fgBody', 'fgLeg', 'fgArm'].every(id => /A/.test(document.getElementById(id).getAttribute('d')))) && await p.$eval('#fig', e => e.getBoundingClientRect().height) >= 60, 'the set screen shows the figure of the move, drawn with a body');
  await p.click('#fig'); await wait(600);
  ok((await p.getAttribute('#show', 'class')).includes('solo') && await p.isVisible('#fig'), 'a tap on the figure does not hide it');

  // log each side separately
  await tap('#split'); await tap('#repMinus2');
  ok(!(await p.isHidden('#reps2')) && (await txt('#repUnit')) === 'left leg', 'L / R shows a counter for each side');
  ok(await p.evaluate(() => { const r = i => document.getElementById(i).getBoundingClientRect(), a = r('repN'), b = r('repN2'), u = r('repUnit'); return Math.abs(a.left - b.left) < 3 && u.top >= a.bottom - 2 && r('repPlus').right <= r('stage').right; }), 'the two counters line up, each with its label under the number');
  await p.evaluate(() => scrollTo(0, 0));
  ok(await inView('#go') && await inView('#pause'), 'main button and Pause row still on screen with two counters');
  ok(await p.evaluate(() => document.getElementById('repPlus').getBoundingClientRect().right <= document.getElementById('go').getBoundingClientRect().right + 0.5), 'both counters fit the width');
  const left = Number(await txt('#repN')), right = Number(await txt('#repN2'));
  await tap('#go');
  ok((await txt('#eyebrow')) === 'Rest' && (await txt('#title')).startsWith('Next:'), 'Done starts the rest');
  ok(await inView('#go') && await inView('#pause'), 'main button and Pause row are on screen during a rest');
  let r = await store('bwct.run');
  ok(r && r.run.reps.squat[0] === Math.min(left, right) && r.run.lr.squat[0][1] === right, 'set saved as the weaker side, with both sides kept');

  // Easier then Harder is a no-op on logged reps
  await tap('#go'); await tap('#go');                         // push set done -> rest before lunge
  await tap('#go'); await tap('#back'); await tap('#back');   // onto lunge set, back to the rest, back to the push set
  await tap('#go');                                           // push done again -> rest
  const before = JSON.stringify((await store('bwct.run')).run.reps);
  await tap('#easier'); await tap('#harder');
  ok(JSON.stringify((await store('bwct.run')).run.reps) === before, 'Easier then Harder leaves logged reps alone');

  // pause survives a step change; a double tap on Resume only resumes
  await tap('#pause'); await tap('#back');
  ok((await txt('#clock')) === 'Paused' && (await txt('#go')) === 'Resume', 'Back while paused stays paused');
  await p.click('#go'); await p.click('#go'); await wait(600);
  ok((await txt('#go')) === 'Done, start rest', 'double tap on Resume does not also log the set');
  await tap('#go');

  // skip an exercise for today (lunge is next)
  await p.click('#skipx'); await p.click('#skipx'); await wait(100);
  ok((await txt('#title')).includes('lunge') || (await txt('#title')).includes('Lunge'), 'a bounced double tap on Skip does nothing');
  await wait(600); await tap('#skipx');
  ok(!/lunge/i.test(await txt('#title')), 'Skip, tapped twice, drops the exercise: next is ' + (await txt('#title')));
  ok((await store(STORE)) === null || (await store(STORE)).s.lv.lunge === 'walking', 'skipping does not change the saved level');

  // reload mid-session, after midnight
  await p.goto('about:blank'); await p.clock.setFixedTime(new Date('2026-06-02T00:20:00')); await p.goto(url);
  ok((await txt('#go')) === 'Resume' && (await txt('#clock')) === 'Paused', 'a reload resumes the session, paused');
  ok(await p.$$eval('#lastBody button', b => b.length) === 0, 'no advice buttons while a session runs');
  await p.clock.install({ time:new Date('2026-06-02T00:20:01') });
  await p.reload(); await p.clock.runFor(500);
  await tap('#go');

  // run the rest of the session: log sets, let timers run out
  for(let i = 0; i < 80 && (await txt('#go')) !== 'Back to start'; i++){
    const g = await txt('#go');
    if(g === 'Done, start rest' || g === 'Done, finish') await tap('#go'); else { await p.clock.fastForward(g === 'Skip rest' ? 61000 : 46000); await wait(400); }
  }
  ok((await txt('#eyebrow')) === 'Session complete', 'the session finishes on its own after the last plank');
  const d = await store(STORE), e = d && d.h[0];
  ok(e && d.h.length === 1 && !e.partial, 'one full session saved');
  ok(e && new Date(e.ts).getDate() === 1, 'filed under the day it started, not the day it ended');
  ok(e && e.reps.squat.length === 3 && e.reps.plank.every(v => v === 40) && e.rest === 60, 'reps for every round, full plank holds, rest time recorded');
  ok(e && e.skip && e.skip[0] === 'lunge' && e.lr && e.lr.squat, 'skip and per-side reps recorded');
  ok((await store('bwct.run')) === null, 'the in-progress copy is removed at the end');
  ok(/skipped/.test(await txt('#lastBody')), 'Last session shows the skipped exercise');
  ok(/^Saved · \d+ reps$/.test(await txt('#detail')), 'the finish screen totals the reps: ' + (await txt('#detail')));
  await p.click('#feel button[data-f="3"]'); await wait(100);
  ok((await store(STORE)).h[0].feel === 3 && /felt hard/.test(await txt('#lastBody')), 'How did it feel is saved with the session');
  ok(/suggested for next time|Same levels next time/.test(await txt('#cue')) && await inView('#toLog'), 'the finish screen says whether Log has changes: ' + (await txt('#cue')));
  await tap('#toLog');
  ok(await p.evaluate(() => document.body.dataset.view) === 'log' && await p.isVisible('#lastBody'), 'Open Log goes to the session');
  await tab('timer');
  await tap('#cool');
  ok((await txt('#eyebrow')) === 'Cool-down · 1 of 4' && (await txt('#go')) === 'Next stretch' && await inView('#go'), 'Cool-down starts the first stretch');
  await tap('#go');
  for(let i = 0; i < 3; i++){ await p.clock.fastForward(46000); await wait(400); }
  ok((await txt('#eyebrow')) === 'Cool-down done' && (await store(STORE)).h.length === 1 && (await store('bwct.run')) === null, 'Cool-down ends on its own and saves nothing extra');
  ok(await p.$$eval('#progBody svg', s => s.length) === 6, 'Progress draws reps per week and a chart for each exercise done');
  ok(/1 session is not in a backup/.test(await txt('#bklast')), 'Backup shows what is not backed up');
  await tap('#go');
  ok((await txt('#go')) === 'Start workout', 'Back to start');
  ok(/1 of 3\s*strength/.test(await txt('#goals')) && await p.$$eval('#goals .s .pips i.on', n => n.length) === 1, 'This week counts the session');

  // circuits alternate; edit; walks; spreadsheet
  ok((await txt('#planT')) === 'Circuit B' && await p.$('#lv-hollow') !== null && (await store(STORE)).s.circ === 'b', 'after a full session the other circuit is up next');
  ok(await p.evaluate(() => [...document.querySelectorAll('#list svg')].length) === 6, 'circuit B has a figure for every exercise');
  await tab('log');
  ok(await p.$$eval('#stats div', d => d.length) === 4 && (await txt('#stats')).startsWith('1session'), 'Log shows totals');
  await p.click('#histBody .hrow'); await wait(100);
  ok((await txt('#lastT')) === 'Session' && /Show latest/.test(await txt('#lastBody')), 'a session picked from All sessions opens');
  await p.click('#histBody .hrow'); await wait(100);
  ok((await txt('#lastT')) === 'Last session', 'and closes again');
  await p.click('#lastBody .ltools button:first-child'); await wait(200);
  await p.fill('#ed-note', 'left knee sore');
  await p.fill('#ed-squat-0', '11'); await p.click('#lastBody .ltools button:first-child'); await wait(200);
  ok((await store(STORE)).h[0].reps.squat[0] === 11 && /11 · /.test(await txt('#lastBody')), 'Edit reps changes a saved number');
  ok((await store(STORE)).h[0].note === 'left knee sore' && /left knee sore/.test(await txt('#lastBody')) && /left knee sore/.test(await p.evaluate(() => window.bwcCsv())), 'a note is saved, shown and exported');
  ok(await p.$$eval('#cal .cd', d => d.length) === 30 && await p.$$eval('#cal .sq.on', d => d.length) === 1, 'Month shows the session on its day');
  await tab('timer');
  ok((await txt('#walkT')) === 'Walk today' && await p.isChecked('#walk-0') && await p.$$eval('#days .day[aria-pressed="true"]', d => d.length === 1 && d[0].classList.contains('today')), 'the walk choice opens on today, set to None');
  ok(await p.$$eval('#walkopt label', ls => ls.every(l => { const r = l.getBoundingClientRect(); return r.height >= 44 && r.width >= 44 && l.scrollWidth <= l.clientWidth; })), 'the walk choices are full-size buttons with their words in full');
  await p.click('#walk-30 + label'); await wait(200);
  { const w = (await store(STORE)).w, k = await p.evaluate(() => { const t = new Date(), z = n => String(n).padStart(2, '0'); return t.getFullYear() + '-' + z(t.getMonth() + 1) + '-' + z(t.getDate()); });
    ok(w[k] === 30 && /30 min/.test(await txt('#goals')) && await p.isChecked('#walk-30') && (await txt('#days .today .wm')).startsWith('30'), 'one tap on 30 min logs a walk today'); }
  await p.click('#walk-0 + label'); await wait(200);
  ok(Object.keys((await store(STORE)).w).length === 0 && await p.isChecked('#walk-0'), 'None takes the walk away');
  { const other = await p.evaluate(() => document.getElementById('day-0').classList.contains('today') ? 1 : 0);
    await p.click('#day-' + other); await wait(100);
    ok(/^Walk on (Mon|Tue) \d+$/.test(await txt('#walkT')) && Object.keys((await store(STORE)).w).length === 0 && await p.getAttribute('#day-' + other, 'aria-pressed') === 'true', 'tapping another day picks it and logs nothing: ' + (await txt('#walkT')));
    await p.click('#walk-45 + label'); await wait(200);
    ok(Object.values((await store(STORE)).w)[0] === 45 && /45 min/.test(await txt('#goals')) && (await txt('#day-' + other + ' .wm')).startsWith('45'), 'then 45 min logs the walk on that day');
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(100);
    ok((await txt('#walkT')) === 'Walk today' && await p.isChecked('#walk-0'), 'back in the app, the walk choice is for today again'); }
  ok((await p.evaluate(() => window.bwcCsv())).split('\r\n').length === 7, 'spreadsheet export has a row per exercise');
  await tab('settings'); await p.click('#len-8 + label'); await p.click('#days-5 + label'); await wait(200);
  ok(await p.$$eval('#list select', s => s.length) === 8 && await p.$('#lv-push') !== null && /8 exercises/.test(await txt('#detail')), 'Exercises per round 8 adds two moves from the other circuit');
  ok(/of 5\s*strength/.test(await txt('#goals')) && await p.$$eval('#goals .s .pips i', n => n.length) === 5 && /5 strength sessions a week/.test(await txt('#weeksub')), 'Strength days a week changes the weekly target');
  await tab('timer'); await p.click('#go'); await wait(600); await tap('#go');
  ok(await p.evaluate(() => getComputedStyle(document.getElementById('tabs')).position) === 'static', 'during a session the tabs move under the timer');
  ok((await txt('#eyebrow')).endsWith('1 of 8') && await p.$$eval('#rail div:first-child i', c => c.length) === 8, 'a longer session runs with 8 moves a round');
  await p.reload(); await p.clock.runFor(500);
  ok((await txt('#go')) === 'Resume' && (await txt('#eyebrow')).endsWith('1 of 8'), 'and resumes with the same list after a reload');
  await tap('#go'); await tap('#end'); await tap('#end'); await tap('#go');
  await tab('settings'); await p.click('#len-6 + label'); await p.click('#days-3 + label'); await wait(200);
  await p.click('#circ-a + label'); await wait(200);
  // own moves, short warm-up, swap for today, easy week
  await tab('timer'); await tap('#yoga');
  ok((await txt('#eyebrow')) === 'Yoga · 1 of 12' && (await txt('#go')) === 'Next pose' && await inView('#go') && await inView('#pause'), 'Yoga starts a 12-pose flow');
  await p.reload(); await p.clock.runFor(500);
  ok((await txt('#go')) === 'Resume' && (await txt('#eyebrow')) === 'Yoga · 1 of 12', 'yoga resumes after a reload');
  await tap('#go');
  for(let i = 0; i < 12 && (await txt('#go')) !== 'Back to start'; i++){ await p.clock.fastForward(61000); await wait(400); }
  ok((await txt('#eyebrow')) === 'Yoga done' && Object.values((await store(STORE)).y || {})[0] >= 11 && /1\s*yoga day/.test(await txt('#goals')), 'finished yoga is marked in This week');
  await tap('#go');
  await tab('plan'); await p.click('#moves'); await p.selectOption('#mv-0', 'pike'); await wait(100);
  ok((await store(STORE)).s.custom.a[0] === 'pike' && await p.$('#mv-1') !== null && !(await p.$('#mv-5')), 'Change moves puts another move in a slot');
  await p.click('#movesStd'); await p.click('#moves'); await wait(100);
  ok(!(await store(STORE)).s.custom.a && await p.$('#lv-squat') !== null, 'Standard moves brings the list back');
  await tab('settings'); await p.click('#theme-dark + label'); await wait(100);
  ok(await p.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(13, 21, 28)' && (await store(STORE)).s.theme === 'dark', 'Colours can be set to dark');
  await p.click('#theme-auto + label'); await p.click('#testSound'); await wait(100);
  ok(/two beeps/.test(await txt('#soundMsg')), 'Test sound says what to expect');
  await p.click('#warm-3 + label'); await wait(100); await tab('timer');
  ok(/^3 guided minutes/.test(await txt('#detail')), 'Warm-up can be 3 minutes');
  await p.click('#go'); await wait(600);
  ok((await txt('#eyebrow')) === 'Warm-up · 1 of 3', 'the short warm-up has three moves');
  await tap('#go'); await tap('#swapx');
  ok((await txt('#title')) === 'Side lunge' && (await txt('#swapx')) === 'Swap back' && await inView('#go'), 'Swap trades the move for a similar one');
  await tap('#go'); await tap('#end'); await tap('#end');
  let hs = (await store(STORE)).h; const sw = hs[hs.length - 1];
  ok(hs.length === 2 && sw.partial && sw.reps.side[0] > 0 && sw.ids[0] === 'side', 'a swapped move is saved under its own name');
  await tap('#go');
  ok(await p.$('#lv-squat') !== null && !(await p.$('#lv-side')), 'the swap was for one session only');
  await tab('settings'); await p.click('#warm-5 + label'); await wait(100); await tab('log');
  await p.click('#lastBody .ltools button:last-child'); await wait(700); await p.click('#lastBody .ltools button:last-child'); await wait(200);
  ok((await store(STORE)).h.length === 1, 'the test session is deleted again');
  await p.evaluate(k => { const d = JSON.parse(localStorage.getItem(k)); d.h[0].feel = 3; d.h.push(Object.assign({}, d.h[0], {ts:d.h[0].ts + 1000})); localStorage.setItem(k, JSON.stringify(d)); }, STORE);
  await p.reload(); await p.clock.runFor(500);
  ok(await p.isVisible('#deload') && /felt hard/.test(await txt('#deloadT')), 'two hard sessions offer an easy week');
  await p.click('#deloadB'); await wait(100);
  ok((await store(STORE)).s.rounds === 2 && /easy week/.test(await txt('#detail')), 'an easy week sets 2 rounds');
  await p.click('#deloadB'); await wait(100);
  ok((await store(STORE)).s.rounds === 3 && !(await p.isVisible('#deload')), 'and ending it brings the rounds back');
  await p.evaluate(k => { const d = JSON.parse(localStorage.getItem(k)); for(let i = 2; i < 5; i++) d.h.push(Object.assign({}, d.h[0], {ts:d.h[0].ts + i * 1000})); localStorage.setItem(k, JSON.stringify(d)); }, STORE);
  await p.reload(); await p.clock.runFor(500); await tab('log');
  ok(await p.$$eval('#stuck', n => n.length) === 1 && (await txt('#lastBody')).split('lower each rep').length === 2, 'the tip for no gain in four sessions is said once');
  await p.evaluate(k => { const d = JSON.parse(localStorage.getItem(k)); d.h.length = 2; localStorage.setItem(k, JSON.stringify(d)); }, STORE);
  await tab('timer');
  await p.evaluate(k => { const d = JSON.parse(localStorage.getItem(k)); d.h.pop(); delete d.s.deloadAt; localStorage.setItem(k, JSON.stringify(d)); }, STORE);
  await p.reload(); await p.clock.runFor(500);
  ok((await txt('#planT')) === 'Circuit A' && await p.$('#lv-squat') !== null, 'the circuit can be switched back by hand');

  // timer styles: full-screen colour (the default), the plain panel and the card
  ok((await store(STORE)).s.look === 'full' || (await p.evaluate(() => document.documentElement.dataset.look)) === 'full', 'Full is the timer style from the start');
  await tab('settings'); await p.click('#look-full + label'); await wait(100); await tab('timer');
  await tap('#go'); await tap('#go'); await p.waitForTimeout(700);   /* real time: the colour fades in */
  ok(await p.evaluate(() => document.documentElement.dataset.fill) === 'work' && await p.evaluate(() => getComputedStyle(document.documentElement).backgroundColor === getComputedStyle(document.getElementById('go')).color), 'Full style: a set turns the whole page the work colour');
  await p.click('#split'); await wait(100);
  ok(await inView('#pause') && await inView('#go') && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Full style: both counters, the main button and the Pause row are on screen');
  if(h >= 760) ok(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1) && await inView('#tabs'), 'Full style: a tall phone shows the whole session on one screen, tabs included');
  await tab('plan');
  ok(await p.evaluate(() => !document.documentElement.dataset.fill && getComputedStyle(document.body).backgroundColor !== getComputedStyle(document.getElementById('tabs')).backgroundColor), 'Full style: other tabs keep the normal page colour');
  await tab('settings'); await p.click('#look-plain + label'); await wait(100); await tab('timer');
  ok(await p.evaluate(() => { const st = getComputedStyle(document.getElementById('stage')), go = getComputedStyle(document.getElementById('go')), top = getComputedStyle(document.querySelector('#stage .top')); return !document.documentElement.dataset.fill && go.backgroundColor === top.backgroundColor && st.backgroundColor !== go.backgroundColor; }) && await inView('#pause'), 'Plain style: neutral panel, the phase colour on the band and the main button');
  await tap('#end'); await tap('#end'); await tap('#go');
  await tab('settings'); await p.click('#look-card + label'); await wait(100); await tab('timer');
  ok((await store(STORE)).s.look === 'card' && (await store(STORE)).h.length === 1 && (await txt('#go')) === 'Start workout', 'the Card style can be chosen, nothing saved from the try-out');
  await p.reload(); await p.clock.runFor(500);
  ok((await store(STORE)).s.look === 'card' && (await p.evaluate(() => document.documentElement.dataset.look)) === 'card', 'a chosen style survives a reload');

  // offline
  await ctx.setOffline(true); await p.reload(); await p.clock.runFor(500);
  ok((await txt('#go')) === 'Start workout' && (await txt('#lastBody')).includes('skipped'), 'loads offline with its saved data');
  ok(await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('800 20px "Sofia Sans Extra Condensed"') && document.fonts.check('400 16px "Schibsted Grotesk"'); }), 'fonts load offline');
  await tab('log'); await p.click('#lastBody .ltools button:last-child'); await p.click('#lastBody .ltools button:last-child'); await wait(100);
  ok((await store(STORE)).h.length === 1, 'a bounced double tap on Delete session keeps the session');
  await wait(600); await p.click('#lastBody .ltools button:last-child'); await wait(200);
  ok((await store(STORE)).h.length === 0 && /No session logged/.test(await txt('#lastBody')), 'Delete session, tapped twice, removes it');
  ok(errs.length === 0, 'no console errors ' + errs.join(' | '));
  await ctx.close();
}

/* A new build is picked up by an app that is never relaunched: the page reloads itself, but not in the middle of a session. */
async function update(browser, url){
  console.log('\nupdate');
  const ctx = await browser.newContext({ viewport:{ width:390, height:844 } }), p = await ctx.newPage();
  const mark = () => p.evaluate(() => document.documentElement.dataset.deploy || '0').catch(() => 'loading');
  const until = async (want, ms) => { for(let t = 0; t < ms; t += 250){ if(await mark() === want) return true; await p.waitForTimeout(250); } return false; };
  const ask = () => p.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
  await p.goto(url); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(500);
  await p.reload(); await p.waitForTimeout(500);
  ok(await p.evaluate(() => !!navigator.serviceWorker.controller) && await mark() === '0', 'the app runs from its offline copy');
  deploy = 1; await ask();
  ok(await until('1', 8000), 'a new build reloads the open app by itself');
  await p.waitForTimeout(500);
  if(await p.isVisible('#startBox')) await p.click('#startBox [data-start="strong"]');
  await p.click('#go'); await p.waitForTimeout(300);
  deploy = 2; await ask(); await p.waitForTimeout(4000);
  ok(await mark() === '1' && await p.evaluate(() => document.body.classList.contains('running')), 'a new build does not reload the app during a session');
  await p.click('#end'); await p.waitForTimeout(700); await p.click('#end'); await p.waitForTimeout(700);
  if(await p.evaluate(() => document.getElementById('stage').classList.contains('fin'))) await p.click('#go');
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  ok(await until('2', 8000), 'it reloads once the session has ended');
  deploy = 0; await ctx.close();
}

/* The figure: back for someone who had tapped it away, a choice in Settings, and in time with the tempo beeps. */
async function figure(browser, url){
  console.log('\nfigure');
  const ctx = await browser.newContext({ viewport:{ width:430, height:932 }, serviceWorkers:'block' }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { if(!localStorage.getItem('bwct.v2')) localStorage.setItem('bwct.v2', JSON.stringify({ s:{ tempo:1, big:1, warm:0, start:'strong' }, h:[], w:{}, y:{} })); });
  await p.clock.install({ time:new Date('2026-06-03T10:00:00') });
  await p.goto(url); await p.clock.runFor(800);
  if(await p.isVisible('#startBox')){ await p.click('#startBox [data-start="strong"]'); await p.clock.runFor(300); }
  const wait = ms => p.clock.runFor(ms), txt = id => p.textContent(id), body = () => p.getAttribute('#fgBody', 'd'), s = async () => JSON.parse(await p.evaluate(() => localStorage.getItem('bwct.v2'))).s;
  await p.click('#go'); await wait(700);
  ok((await txt('#go')) === 'Done, start rest' && (await p.getAttribute('#show', 'class')).includes('solo') && await p.isVisible('#fig'), 'a figure that was tapped away under the old version is back');
  const top = await body();
  ok((await txt('#tempoW')) === '', 'tempo: three seconds to get set, no word yet');
  await wait(2500); ok((await txt('#tempoW')) === 'Lower 3' && await p.isVisible('#tempoW'), 'tempo: the low beep comes with the word Lower and a count: ' + (await txt('#tempoW')));
  await wait(2700); const low = await body();
  ok((await txt('#tempoW')) === 'Lower 1' && low !== top, 'tempo: the figure lowers through the three seconds');
  await wait(400); ok((await txt('#tempoW')) === 'Up', 'tempo: the high beep comes with the word Up');
  await wait(650); const up = await body();   /* 3.95 s into the rep: all but back at the top */
  const y = d => Number(d.split(/[ML]/)[1].trim().split(' ')[1]);
  ok(Math.abs(y(up) - y(top)) < 2 && Math.abs(y(low) - y(top)) > 10, 'tempo: the figure is back up after the one second up');
  await p.click('#tab-settings'); await wait(200); await p.click('#big-1 + label'); await wait(200); await p.click('#tab-timer'); await wait(200);
  ok((await p.getAttribute('#show', 'class')).includes('nums') && !(await p.isVisible('#fig')) && (await s()).big === 1 && await p.isVisible('#go'), 'Settings can show a large timer in place of the figure');
  await p.reload(); await wait(800);
  ok((await s()).big === 1 && (await p.getAttribute('#show', 'class')).includes('nums'), 'that choice stays after a reload');
  await p.click('#tab-settings'); await wait(200); await p.click('#big-0 + label'); await wait(200); await p.click('#tab-timer'); await wait(200);
  ok(await p.isVisible('#fig'), 'and Figure brings it back');
  await p.click('#tab-plan'); await wait(200);
  ok(await p.$$eval('#list svg.figsvg', v => v.length >= 6 && v.every(e => e.querySelectorAll('path.ko').length === 3)), 'Plan shows each move with the same figure');
  ok(errs.length === 0, 'no errors ' + errs.join(' | '));
  await ctx.close();
}

const STORE = 'bwct.v2';
server.listen(0, async () => {
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  try{ await session(browser, url, 390, 844); await session(browser, url, 375, 647); await figure(browser, url); await update(browser, url); }
  catch(err){ failed++; console.log('  FAIL crashed: ' + err.message); }
  await browser.close(); server.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
});
