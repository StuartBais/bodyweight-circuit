#!/usr/bin/env node
/* Draws the iPhone start-up screens into icons/splash/. Needs Node and Playwright; run it only when the look changes.

   node tools/splash.js

   iOS shows one of these while a home-screen app opens, chosen by exact screen size. A phone that matches none
   just shows a blank screen, as before. tools/build.py adds a <link> for every file it finds in icons/splash/. */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'icons', 'splash');
const SIZES = [[375,667,2],[414,896,2],[375,812,3],[414,896,3],[390,844,3],[428,926,3],[393,852,3],[430,932,3],[402,874,3],[440,956,3],[420,912,3]];
const LOOK = { light:{ bg:'#ECEFF2', ink:'#14202B' }, dark:{ bg:'#0D151C', ink:'#E8EDF1' } };
const font = fs.readFileSync(path.join(ROOT, 'fonts', 'sofia-sans-extra-condensed-latin-800-normal.woff2')).toString('base64');
(async () => {
  fs.mkdirSync(OUT, { recursive:true });
  const browser = await chromium.launch();
  for(const [w, h, d] of SIZES) for(const mode of ['light', 'dark']){
    const c = LOOK[mode], page = await browser.newPage({ viewport:{ width:w, height:h }, deviceScaleFactor:d });
    await page.setContent(`<style>@font-face{font-family:S;font-weight:800;src:url(data:font/woff2;base64,${font})}
      html,body{margin:0;height:100%;background:${c.bg}}
      p{margin:0;padding:max(12px,env(safe-area-inset-top)) 16px 0;font:800 1.5rem/1 S,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:${c.ink}}</style><p>Bodyweight circuit</p>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path:path.join(OUT, `${w}x${h}@${d}-${mode}.png`) });
    await page.close();
  }
  await browser.close();
  console.log('wrote', SIZES.length * 2, 'files to icons/splash');
})();
