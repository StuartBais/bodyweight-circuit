#!/usr/bin/env node
/* Draws tools/icon.svg into icons/ at the sizes the app uses. Needs Node and Playwright; run it only when the icon changes, then run tools/build.py.

   node tools/icon.js */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), svg = fs.readFileSync(path.join(__dirname, 'icon.svg'), 'utf8');
(async () => {
  const browser = await chromium.launch();
  for(const n of [180, 192, 512]){
    const page = await browser.newPage({ viewport:{ width:n, height:n } });
    await page.setContent('<style>html,body{margin:0}svg{display:block;width:100vw;height:100vh}</style>' + svg);
    await page.screenshot({ path:path.join(ROOT, 'icons', 'allround-' + n + '.png') }); await page.close();
  }
  await browser.close(); console.log('wrote 3 icons');
})();
