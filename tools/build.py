#!/usr/bin/env python3
"""Build the standalone, offline copy of the timer.

Reads  src/index.html  (the page without its fonts, home-screen tags, Backup section or service worker)
Writes index.html, sw.js and manifest.webmanifest in the repository root.

Run from anywhere:  python3 tools/build.py
"""
import hashlib
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
s = (ROOT / "src" / "index.html").read_text(encoding="utf-8")


def rep(old, new, count=1):
    """Replace text that must be present exactly `count` times, so a changed source fails loudly."""
    global s
    found = s.count(old)
    if found != count:
        raise SystemExit(f"build: expected {count} of {old[:60]!r}, found {found}")
    s = s.replace(old, new)


FONTS = [
    ("Sofia Sans Extra Condensed", 700, "sofia-sans-extra-condensed-latin-700-normal.woff2"),
    ("Sofia Sans Extra Condensed", 800, "sofia-sans-extra-condensed-latin-800-normal.woff2"),
    ("Schibsted Grotesk", 400, "schibsted-grotesk-latin-400-normal.woff2"),
    ("Schibsted Grotesk", 500, "schibsted-grotesk-latin-500-normal.woff2"),
    ("Schibsted Grotesk", 700, "schibsted-grotesk-latin-700-normal.woff2"),
]
font_css = "\n".join(
    f'@font-face{{font-family:"{fam}";font-weight:{w};font-style:normal;font-display:swap;src:url(fonts/{f}) format("woff2")}}'
    for fam, w, f in FONTS
)

# ---- iPhone start-up screens: one <link> per file drawn by tools/splash.js ----
import re
splash_links = ""
for f in sorted((ROOT / "icons" / "splash").glob("*.png")):
    m = re.fullmatch(r"(\d+)x(\d+)@(\d)-(light|dark)", f.stem)
    if m:
        w, h, d, mode = m.groups()
        splash_links += (f'<link rel="apple-touch-startup-image" href="icons/splash/{f.name}" media="(device-width: {w}px) and (device-height: {h}px) '
                         f'and (-webkit-device-pixel-ratio: {d}) and (orientation: portrait) and (prefers-color-scheme: {mode})">\n')

# the faces of the first screen are fetched with the page, or its title would be drawn in the phone's own font first
preload = "".join(f'<link rel="preload" href="fonts/{f}" as="font" type="font/woff2" crossorigin>\n' for _, w, f in FONTS if w != 500)

# ---- head: fonts from this folder, home-screen tags, safe areas ----
rep('<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">')
rep("<title>Allround</title>\n", """<title>Allround</title>
<meta name="description" content="Bodyweight, gym, yoga and martial-arts training that works offline.">
<link rel="manifest" href="manifest.webmanifest">
<meta name="theme-color" content="#ECEFF2" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#070B0F" media="(prefers-color-scheme: dark)">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Allround">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="apple-touch-icon" href="icons/allround-180.png">
""" + splash_links + """<link rel="icon" type="image/png" sizes="192x192" href="icons/allround-192.png">
""" + preload + """<style>
""" + font_css + """
html{background:var(--bg)}
body{padding:0 env(safe-area-inset-right) 0 env(safe-area-inset-left)}
</style>
""")

# ---- first screen: restore from a backup, and how to put the page on the home screen ----
rep('  <h2>Where are you starting?</h2>\n', '  <p class="firstonly" id="addhome" hidden>First add this page to the home screen: Share, then Add to Home Screen. What you save here does not move across.</p>\n  <h2>Where are you starting?</h2>\n')
rep('  <button type="button" class="more" id="startKeep">Keep my levels</button>\n', """  <button type="button" class="more" id="startKeep">Keep my levels</button>
  <label for="bkfile" class="more firstonly" id="firstRestore">Restore from a backup</label>
  <p class="firstonly" id="firstMsg" role="status"></p>
  <p class="firstonly sm" id="firstNew">New phone? Choose the backup file you saved.</p>
""")
# ---- backup and restore, service worker ----
rep("</div>\n</main>", """<style>
.bkrow{display:flex;flex-wrap:wrap;gap:8px}
.bkrow button,.bkrow label{display:inline-flex;align-items:center;min-height:44px;padding:10px 14px;border-radius:12px;border:0;background:var(--fill);font-weight:700;font-size:.875rem;cursor:pointer}
#bkfile:focus-visible+label{outline:3px solid currentColor;outline-offset:2px}
#bklast{margin:0 0 12px;font-weight:700}
#bkmsg{margin:8px 0 0;font-size:.875rem;color:var(--muted)}
#bkmsg:empty{display:none}
#firstRestore{display:flex;align-items:center;justify-content:center;min-height:48px;border-radius:14px;background:var(--fill);font-weight:700;cursor:pointer}
#addhome{margin:0 0 14px;padding:12px 14px;border-radius:14px;background:var(--fill);color:var(--ink);font-weight:700}
#addhome[hidden],body:not(.first) #firstRestore,body.bad #addhome{display:none}
.startbox #firstMsg{margin:12px 0 0;color:var(--ink)} .startbox #firstMsg:empty,#firstMsg:not(:empty)+#firstNew{display:none}
body.bad #copyLoad[hidden]~#firstRestore{min-height:52px;margin-top:0;background:var(--ink);color:var(--surface)}   /* without a copy a backup is the way back */
#bkask,#copies{display:grid;gap:8px;margin-top:12px} #bkask[hidden],#copies[hidden],body.running #copies{display:none} #bkask p{margin:0;font-weight:700} #bkask button,#copyB{min-height:44px;padding:10px 14px;border-radius:12px;border:0;background:var(--fill);font-weight:700;font-size:.875rem} #copyB{justify-self:start}
#copyList:empty{display:none} #copyList .hrow{min-height:48px;align-content:center} #copyList .hrow:first-child{border-top:0} #copyList .hrow.arm b{color:var(--mk-work)} #copies .sub{margin:4px 0 0}
body.first #backup{display:grid;position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}   /* the file picker stays reachable from the first screen */
</style>
<section class="blk" id="backup" data-v="settings">
  <h2>Backup</h2>
  <div class="card">
  <p id="bklast"></p>
  <div class="bkrow"><button type="button" id="bksave">Save a backup</button><input class="sr" type="file" id="bkfile" accept="application/json,.json"><label for="bkfile">Restore from a backup</label><button type="button" id="bkcsv">Export as a spreadsheet</button></div>
  <div id="bkask" hidden><p>This file is older than what is on this phone.</p><button type="button" id="askAdd">Add its sessions only</button><button type="button" id="askAll">Use its levels and plan too</button><button type="button" id="askNo">Cancel</button></div>
  <p id="bkmsg" role="status"></p>
  <p class="sub">Everything is stored on this phone. Save a backup to Files now and then. On a new phone, open the app and choose Restore. The spreadsheet is for reading only.</p>
  <div id="copies" hidden><button type="button" id="copyB" aria-expanded="false">Go back to an earlier day</button><div id="copyList"></div><p class="sub">These copies are on this phone only. They go if the app is deleted, so save a backup too.</p></div>
  </div>
</section>

</div>
</main>""")
rep("</body>", """<script>
(() => {
  'use strict';
  const KEY = 'bwct.v2', BK = 'bwct.bk', msg = t => { document.getElementById('bkmsg').textContent = t; if(document.body.classList.contains('first')) document.getElementById('firstMsg').textContent = t; };
  document.getElementById('addhome').hidden = !(/iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone);
  function last(){   /* when the last backup was made, and what is not in it */
    const u = window.bwcUnsaved ? window.bwcUnsaved() : {t:0, n:0, d:0}, days = Math.floor((Date.now() - u.t) / 86400000);
    const what = [u.n ? u.n + (u.n === 1 ? ' session' : ' sessions') : '', u.d ? u.d + (u.d === 1 ? ' day' : ' days') + ' of food or walks' : ''].filter(Boolean).join(' and ');
    document.getElementById('bklast').textContent = (u.t ? 'Last backup: ' + (days < 1 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago') + '.' : 'No backup saved yet.') + (what ? ' ' + what + (u.n + u.d === 1 ? ' is' : ' are') + ' not in a backup.' : '');
  }
  const done = () => { let t = Date.now(); try{ const r = JSON.parse(localStorage.getItem('bwct.run') || 'null'); if(r && r.run) t = Math.min(t, r.run.began - 1 || t); }catch(err){} try{ localStorage.setItem(BK, String(t)); }catch(err){} last(); };   /* a session still going on is not in the file, and it counts by its start */
  last(); document.addEventListener('visibilitychange', last); new MutationObserver(last).observe(document.body, {attributes:true, attributeFilter:['data-view']});   /* worked out again whenever another view opens */
  const stamp = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  async function give(file, isBackup){   /* 'saved', 'cancelled' or 'failed'. Share sheet first; a plain download only in a normal browser tab */
    let tried = false;
    try{
      if(navigator.canShare && navigator.canShare({files:[file]})){ tried = true; await navigator.share({files:[file], title:file.name}); if(isBackup) done(); msg('Share sheet closed. Check the file is where you sent it.'); return 'saved'; }
    }catch(err){ if(err && err.name === 'AbortError'){ msg('Cancelled.'); return 'cancelled'; } }
    /* a download link does nothing inside an iPhone home-screen app, so do not pretend it worked there */
    if(navigator.standalone){ msg(tried ? 'Could not open the share sheet. Tap the button again.' : 'This iPhone cannot share files from the home-screen app, so nothing was saved.'); return 'failed'; }
    try{
      const a = document.createElement('a'), url = URL.createObjectURL(file);
      a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      if(isBackup) done(); msg('Download started: ' + file.name + '.'); return 'saved';
    }catch(err){ msg('Could not save a file on this device.'); return 'failed'; }
  }
  window.bwcBackup = () => {   /* the button here and the one on the finish screen; it has to run straight from the tap, or the share sheet does not open */
    let raw = null;
    try{ raw = window.bwcRaw && window.bwcRaw() || localStorage.getItem(KEY); }catch(err){}
    if(!raw){ msg('Nothing to back up yet. Change a level or finish a session first.'); return Promise.resolve('failed'); }
    return give(new File([raw], 'allround-backup-' + stamp() + '.json', {type:'application/json'}), true);
  };
  document.getElementById('bksave').addEventListener('click', () => { window.bwcBackup(); });
  document.getElementById('bkcsv').addEventListener('click', () => {
    const csv = window.bwcCsv ? window.bwcCsv() : '';
    if(csv.indexOf('\\n') < 0){ msg('No sessions to export yet.'); return; }
    give(new File([csv], 'allround-sessions-' + stamp() + '.csv', {type:'text/csv'}), false);
  });
  const ask = document.getElementById('bkask'); let asked = null;   /* a file older than this phone, until it is said what to take from it */
  document.getElementById('askAdd').addEventListener('click', () => { if(asked) restore(asked, true); }); document.getElementById('askAll').addEventListener('click', () => { if(asked) restore(asked, false); }); document.getElementById('askNo').addEventListener('click', () => { ask.hidden = true; asked = null; msg('Nothing was changed.'); });
  const newest = (d, all) => Math.max(0, ...['h', 'g', 'x'].flatMap(k => Array.isArray(d[k]) ? d[k] : []).map(h => h && (h.add || h.ts) || 0), ...(all ? Object.keys(d.w || {}).concat(Object.keys(d.f || {})).map(k => Date.parse(k + 'T23:59:59')).filter(t => t > 0) : []));   /* all: food and walks too */
  document.getElementById('bkfile').addEventListener('change', async ev => {
    const f = ev.target.files && ev.target.files[0];
    if(!f) return;
    ask.hidden = true; asked = null; msg('');
    if(busy()){ msg('Finish or end the session first, then restore.'); ev.target.value = ''; return; }
    let d = null;
    try{
      d = JSON.parse(await f.text());
      if(!d || typeof d !== 'object' || !d.s || typeof d.s !== 'object' || !Array.isArray(d.h)) throw new Error('not a backup');
      if(d.s.lv && typeof d.s.lv === 'object' && Object.keys(d.s.lv).some(k => typeof d.s.lv[k] !== 'string')) throw new Error('old backup');
      if(d.h.some(h => h && h.lv && Object.keys(h.lv).some(k => typeof h.lv[k] !== 'string'))) throw new Error('old backup');   /* levels saved by position, from before they had names */
    }catch(err){ msg('That file is not a backup from this app. Choose the .json file you saved here.'); ev.target.value = ''; return; }
    ev.target.value = '';
    const cur = now(); if(cur && newest(cur) > newest(d)){ asked = d; ask.hidden = false; ask.scrollIntoView({block:'nearest'}); document.getElementById('askAdd').focus({preventScroll:true}); return; }
    restore(d, false);
  });
  const now = () => { try{ const c = JSON.parse(window.bwcRaw && window.bwcRaw() || localStorage.getItem(KEY) || 'null'); return c && Array.isArray(c.h) ? c : null; }catch(err){ return null; } };   /* the record on this phone, or null when there is none that can be read */
  const busy = () => { try{ return !!localStorage.getItem('bwct.run') && !document.body.classList.contains('bad'); }catch(err){ return false; } };   /* with a record that cannot be read, the session left open waits for the restore */
  async function restore(d, only){   /* only: take the sessions and days of the file, and keep this phone's levels, plan and settings */
    if(busy()){ msg('Finish or end the session first, then restore.'); return; }
    asked = null; ask.hidden = true; msg('Restoring.'); try{ if(window.bwcCopy) await window.bwcCopy('before the restore'); }catch(err){}
    try{
      const cur = now(); let own = 0; ['g', 'x'].forEach(k => { if(!Array.isArray(d[k])) d[k] = []; }); const top = Math.min(Date.now(), newest(d, true));   /* own: what only this phone has */
      const older = cur && newest(cur) > newest(d), newer = !cur || newest(d) > newest(cur) || newest(d) === newest(cur) && newest(d, true) > newest(cur, true);   /* newer: the file is; food and walks decide when the last session is the same, and this phone when all is */
      if(cur){   /* keep sessions and walks already on this device */
        ['h', 'g', 'x'].forEach(k => {   /* bodyweight, gym, and yoga or martial arts */
          const id = h => h && (h.add || h.ts), mine = new Set(older && Array.isArray(cur[k]) ? cur[k].map(id) : []); d[k] = d[k].filter(h => !mine.has(id(h)));   /* an older file never replaces a session that is here: it may have been corrected since */
          const seen = new Set(d[k].map(id)), at = new Set(d[k].map(h => h && h.ts));   /* sessions added by hand for an earlier day all sit at 12:00, so those go by when they were added */
          (Array.isArray(cur[k]) ? cur[k] : []).forEach(h => { if(!h || seen.has(id(h))) return; while(at.has(h.ts)){ if(!h.add) h.add = h.ts; h.ts++; } seen.add(id(h)); at.add(h.ts); d[k].push(h); own++; });
          d[k].sort((p, q) => (p && p.ts || 0) - (q && q.ts || 0));
        });
        const ff = Object.assign({}, d.f || {}), cf = cur.f || {}, dw = d.w || {}; own += Object.keys(cf).filter(k => !ff[k]).length + Object.keys(cur.w || {}).filter(k => !dw[k]).length;   /* food by day: the larger figure of the two */
        Object.keys(cf).forEach(k => { const a = cf[k] || {}, b = ff[k] || {}, m = {}; ['p', 'v', 'w'].forEach(q => { m[q] = Math.max(Number(a[q]) || 0, Number(b[q]) || 0); }); const l = (Number(a.p) || 0) > (Number(b.p) || 0) ? a.l : b.l; if(Array.isArray(l)) m.l = l; ff[k] = m; });
        d.f = ff;
        const cs = cur.s && typeof cur.s === 'object' ? cur.s : {};   /* a setting the file is too old to know keeps this phone's value */
        ['gp', 'glv', 'gi', 'gpick', 'gw', 'unit', 'mst', 'yf', 'diet', 'bw', 'prot', 'protOff', 'gv', 'gnote', 'grest', 'cw', 'du', 'kit', 'shop'].concat(cs.weekSet ? ['week', 'weekSet'] : []).forEach(k => { if(d.s[k] === undefined && cs[k] !== undefined) d.s[k] = cs[k]; });
        ['foods', 'goals'].forEach(k => { const a = Array.isArray(d.s[k]) ? d.s[k] : [], c = Array.isArray(cs[k]) ? cs[k] : []; const [p, q] = newer ? [a, c] : [c, a], get = (l, x) => l.find(y => y && y.k === x.k), tr = x => x && Array.isArray(x.tries) ? x.tries : [];
          d.s[k] = p.filter(Boolean).map(x => { const y = get(q, x); if(k === 'foods' || !y) return x; const m = Object.assign({}, y.end && !x.end ? y : x), t = tr(x).concat(tr(y).filter(v => !tr(x).some(z => String(z) === String(v)))).sort((v, z) => (v && v[0] || 0) - (z && z[0] || 0)); if(t.length) m.tries = t; if(y.by && !m.by) m.by = y.by; return m; }).concat(q.filter(x => x && !get(p, x))); });   /* your own foods and goals: those here and those in the file. Where both have one the newer side wins, but a goal that was reached stays reached and no try is lost */
        if(!d.s.base && cs.base) d.s.base = cs.base;   /* what you lift: a file from before the question, or from a phone where it was not answered, keeps this phone's answer */
        if(d.s.week && d.s.week.cardio === undefined && cs.weekSet && cs.week && cs.week.cardio) d.s.week = Object.assign({}, d.s.week, {cardio:cs.week.cardio});   /* a week from before there was cardio */
        ['gx', 'gxBad'].forEach(k => { const a = d.s[k], c = cs[k]; if(a || c) d.s[k] = cs[k] = newer ? Object.assign({}, c, a) : Object.assign({}, a, c); });   /* gym exercises of your own: both, or a session would lose the name of what was done. Where both have one the newer side wins: what it is like says what the logged weights mean */
        if(d.s.lv && cs.lv && cs.start) ['pull', 'drow', 'dpress', 'gob', 'splank'].forEach(k => { const own = window.bwcStart && window.bwcStart(cs.start)[k] !== cs.lv[k] || cur.h.some(h => h && h.reps && (h.reps[k] || []).some(v => v > 0)); if(d.s.lv[k] === undefined && cs.lv[k] !== undefined && own) d.s.lv[k] = cs.lv[k]; });   /* moves that a file from before the kit at home does not have: a level that was changed or trained here stays, one that is still the preset's gives way to the preset of the file */
        if(only) d.s = Object.assign({}, cs, {foods:d.s.foods, goals:d.s.goals.filter(g => g.end || (cs.goals || []).some(y => y && y.k === g.k))});   /* a goal removed here stays removed; one that was reached is history */
        d.w = only ? Object.assign({}, dw, cur.w || {}) : Object.assign({}, cur.w || {}, dw);
        d.y = only ? Object.assign({}, d.y || {}, cur.y || {}) : Object.assign({}, cur.y || {}, d.y || {});
      }
      localStorage.setItem(KEY, JSON.stringify(d));
      if(!own && top) try{ localStorage.setItem(BK, String(Math.max(Number(localStorage.getItem(BK)) || 0, top))); }catch(err){}   /* everything here is in that file */
      msg('Backup restored. Reloading.');
      location.reload();   /* at once: a tap in between would save the old data over it */
    }catch(err){ msg("Could not save: this phone's storage is full or blocked."); }
  }
  if('serviceWorker' in navigator) window.addEventListener('load', () => {
    /* iOS resumes a home-screen app instead of loading it again, so the page has to pick an update up by itself:
       look for one whenever the app comes back into view, and reload once the new worker has taken over and nothing is in progress */
    const had = !!navigator.serviceWorker.controller; let fresh = false;
    const idle = () => { try{ if(localStorage.getItem('bwct.run')) return false; }catch(err){} const st = document.getElementById('stage'), a = document.activeElement;
      return !document.body.classList.contains('running') && !(st && (st.classList.contains('fin') || st.classList.contains('ed'))) && !document.querySelector('.edin,.ednote') && !(a && (/^(SELECT|TEXTAREA)$/.test(a.tagName) || (a.tagName === 'INPUT' && /^(text|number)$/.test(a.type)))); };   /* a radio that was tapped is not typing */
    document.addEventListener('visibilitychange', () => { const a = document.activeElement; if(document.hidden && a && a.tagName === 'SELECT') a.blur(); });
    const apply = () => { if(fresh && idle()){ fresh = false; location.reload(); } };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if(had){ fresh = true; apply(); } });   /* not on the very first install */
    setInterval(apply, 20000);
    navigator.serviceWorker.register('sw.js').then(reg => {
      let asked = Date.now();
      document.addEventListener('visibilitychange', () => {
        apply();
        if(document.hidden || Date.now() - asked < 600000) return;
        asked = Date.now(); if(reg) reg.update().catch(() => {});
      });
    }).catch(() => {});
  });
  if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
</script>
</body>""")

(ROOT / "index.html").write_text(s, encoding="utf-8")

# ---- manifest ----
manifest = {
    "name": "Allround",
    "short_name": "Allround",
    "description": "Bodyweight, gym, yoga and martial-arts training that works offline.",
    "start_url": "./",
    "scope": "./",
    "display": "standalone",
    "background_color": "#ECEFF2",
    "theme_color": "#14202B",
    "icons": [
        {"src": "icons/allround-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
        {"src": "icons/allround-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
        {"src": "icons/allround-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
    ],
}
(ROOT / "manifest.webmanifest").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

# ---- service worker: everything cached at install and served from the cache; the page itself is refreshed in the background ----
assets = ["index.html", "manifest.webmanifest", "icons/allround-180.png", "icons/allround-192.png", "icons/allround-512.png"] + [f"fonts/{f}" for _, _, f in FONTS]
digest = hashlib.sha256()
for rel in assets:
    digest.update((ROOT / rel).read_bytes())
version = digest.hexdigest()[:12]
sw = """/* Offline cache for Allround. Built by tools/build.py; do not edit by hand. */
const CACHE = 'bwc-%s';
const ASSETS = %s;
self.addEventListener('install', e => {
  /* cache:'reload' goes past the browser's HTTP cache, so a new version never precaches the old page */
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, {cache:'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if(req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req, {ignoreSearch:true}), page = req.mode === 'navigate';
    if(hit && !page) return hit;   /* fonts and icons are part of the cache name, so they never go stale */
    const fresh = fetch(page ? new Request(req.url, {cache:'no-cache'}) : req).then(res => { if(res && res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
    if(hit){ e.waitUntil(fresh); return hit; }
    return (await fresh) || new Response('Offline', {status:503, headers:{'Content-Type':'text/plain'}});
  }));
});
""" % (version, json.dumps(["./"] + ["./" + a for a in assets]))
(ROOT / "sw.js").write_text(sw, encoding="utf-8")
print("built", version, len(s), "bytes of HTML")
