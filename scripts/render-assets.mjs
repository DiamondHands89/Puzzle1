// Renders store/launcher artwork from vector sources into ./resources, ready
// for `npx capacitor-assets generate` (which produces every iOS/Android size).
//
//   resources/icon.png               1024×1024  (iOS + legacy Android)
//   resources/icon-foreground.png    1024×1024  (Android adaptive, transparent)
//   resources/icon-background.png    1024×1024  (Android adaptive)
//   resources/splash.png             2732×2732
//   resources/splash-dark.png        2732×2732
//   resources/feature-graphic.png    1024×500   (Google Play listing)
//
// Requires Playwright (npm i -D playwright && npx playwright install chromium).

import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'resources');
mkdirSync(out, { recursive: true });

const iconSvg = readFileSync(join(root, 'public/icon.svg'), 'utf8');
const inner = iconSvg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const withoutBg = inner.replace(/<rect width="1024" height="1024" fill="url\(#bg\)"\/>/, '');

const bgGradient = 'linear-gradient(135deg, #0d2a45 0%, #071526 60%, #06343d 100%)';

const pages = {
  'icon.png': { w: 1024, h: 1024, html: iconSvg },
  'icon-foreground.png': {
    w: 1024, h: 1024, transparent: true,
    // Full-bleed: capacitor-assets already insets adaptive-icon layers by 16.7%,
    // which places the glyph inside Android's 66dp safe zone.
    html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${withoutBg}</svg>`,
  },
  'icon-background.png': { w: 1024, h: 1024, html: `<div style="width:100%;height:100%;background:${bgGradient}"></div>` },
  'splash.png': { w: 2732, h: 2732, html: splash() },
  'splash-dark.png': { w: 2732, h: 2732, html: splash() },
  'feature-graphic.png': { w: 1024, h: 500, html: feature() },
};

function splash() {
  return `<div style="width:100%;height:100%;background:${bgGradient};display:grid;place-items:center">
    <div style="width:640px;height:640px">${iconSvg.replace('<rect width="1024" height="1024" fill="url(#bg)"/>', '')}</div>
  </div>`;
}

function feature() {
  return `<div style="width:100%;height:100%;background:${bgGradient};display:flex;align-items:center;gap:40px;padding:0 70px;box-sizing:border-box;font-family:ui-rounded,'SF Pro Rounded','Nunito',system-ui,sans-serif;color:#fff;overflow:hidden">
    <div style="width:340px;height:340px;flex:none">${iconSvg.replace('<rect width="1024" height="1024" fill="url(#bg)"/>', '')}</div>
    <div>
      <div style="font-size:104px;font-weight:900;letter-spacing:.14em;background:linear-gradient(100deg,#fff,#5ef2d6 50%,#7aa8ff);-webkit-background-clip:text;color:transparent;filter:drop-shadow(0 0 24px rgba(94,242,214,.5))">LUMINA</div>
      <div style="font-size:34px;font-weight:700;opacity:.8;letter-spacing:.06em">Connect the light.<br/>Endless relaxing puzzles.</div>
    </div>
  </div>`;
}

const browser = await chromium.launch();
for (const [file, spec] of Object.entries(pages)) {
  const page = await browser.newPage({ viewport: { width: spec.w, height: spec.h }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head><style>html,body{margin:0;width:100%;height:100%;background:transparent}svg{width:100%;height:100%;display:block}</style></head><body>${spec.html}</body></html>`);
  await page.screenshot({ path: join(out, file), omitBackground: !!spec.transparent });
  await page.close();
  console.log('wrote resources/' + file);
}
await browser.close();
