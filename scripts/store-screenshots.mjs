// Captures App Store / Play Store screenshots from the running dev server.
//   npm run dev          (in one terminal)
//   npm run screenshots  (in another)
// Output: store/screenshots/<device>/*.png
//   iphone-6.7  → 1290×2796 (required size for current App Store listings)
//   android     → 1080×2340

import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2] || 'http://localhost:5173/';

const DEVICES = {
  'iphone-6.7': { viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  android: { viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};

// [file, level, fraction of the board pre-solved]
const SHOTS = [
  ['1-home', null, 0],
  ['2-early', 230, 0.35],
  ['3-fog', 900, 0.55],
  ['4-boss', 1300, 0.7],
  ['5-late', 2500, 0.45],
];

const browser = await chromium.launch();
for (const [name, opts] of Object.entries(DEVICES)) {
  const dir = join(root, 'store/screenshots', name);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  await page.goto(url);
  await page.waitForFunction(() => window.__lumina);
  // Store screenshots must not show ads: pretend "Remove Ads" was bought.
  await page.evaluate(async () => {
    const L = window.__lumina;
    Object.assign(L.Save.data, { level: 2600, totalStars: 7412, coins: 1250, hints: 12, adsRemoved: true, seenIntros: { 1: 1, 620: 1, 860: 1, 1260: 1, parTip: 1 } });
    await L.ads.hideBanner();
    L.refreshHome();
    L.refreshCoins(false);
    L.refreshHintCount();
  });
  for (const [file, level, frac] of SHOTS) {
    if (level == null) {
      await page.evaluate(() => { document.querySelector('#btn-back').click(); });
    } else {
      await page.evaluate(([L, f]) => {
        const { startLevel } = window.__lumina;
        startLevel(L);
        const p = window.__lumina.puzzle;
        // Solve tiles nearest the core first so a glowing network is visible.
        const order = [...p.tiles.keys()].sort((a, b) => p.tiles[a].depth - p.tiles[b].depth);
        const n = Math.floor(order.length * f);
        for (const i of order.slice(0, n)) {
          if (p.tiles[i].link !== -1) continue;
          while (!p.isCorrect(i)) p.tiles[i].rot = (p.tiles[i].rot + 1) % 4;
        }
        p.moves = Math.round(p.par * f * 1.1);
        p.update();
      }, [level, frac]);
      await page.waitForTimeout(150);
      await page.evaluate(() => {
        const { board, puzzle, refreshHud } = window.__lumina;
        board.setPuzzle(puzzle, board.world);
        refreshHud();
        document.querySelector('#intro-toast').hidden = true;
      });
    }
    await page.waitForTimeout(1800);
    await page.screenshot({ path: join(dir, `${file}.png`) });
    console.log(`store/screenshots/${name}/${file}.png`);
  }
  await ctx.close();
}
await browser.close();
