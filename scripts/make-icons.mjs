// Generates the PWA icons in public/icons from the app's own avatar (run once: node scripts/make-icons.mjs).
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const avatar = (await import('../js/ui.js').catch(() => null))?.AVATAR
  ?? (await (await import('node:fs/promises')).readFile(new URL('../js/ui.js', import.meta.url), 'utf8')).match(/AVATAR = `([\s\S]*?)`;/)[1];
const inner = avatar.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');

// Red tile + yellow sticker with thick black border (same look as the hero avatar).
const icon = (safe) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" ${safe ? '' : 'rx="112"'} fill="#F51F45"/>
  <g transform="translate(${safe ? 116 : 76} ${safe ? 116 : 76})">
    <rect x="${safe ? 10 : 14}" y="${safe ? 10 : 14}" width="${safe ? 280 : 360}" height="${safe ? 280 : 360}" rx="${safe ? 60 : 78}" fill="#171923"/>
    <rect width="${safe ? 280 : 360}" height="${safe ? 280 : 360}" rx="${safe ? 60 : 78}" fill="#FFD66B" stroke="#171923" stroke-width="${safe ? 12 : 16}"/>
    <g transform="translate(${safe ? 28 : 36} ${safe ? 28 : 36}) scale(${safe ? 3.5 : 4.5})">${inner}</g>
  </g>
</svg>`;

await writeFile(new URL('../public/icons/icon.svg', import.meta.url), icon(false));
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, safe] of [['icon-192.png', 192, false], ['icon-512.png', 512, false], ['maskable-512.png', 512, true], ['apple-touch-icon.png', 180, true], ['favicon-32.png', 32, false]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${icon(safe)}`);
  await page.screenshot({ path: fileURLToPath(new URL(`../public/icons/${name}`, import.meta.url)), omitBackground: true });
}
await browser.close();
console.log('icons written to public/icons');
