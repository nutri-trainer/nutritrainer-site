// Gera og.png (1200x630) a partir de scripts/og.html, com o Chrome instalado na máquina.
// Uso: npm run og
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const html = new URL('./og.html', import.meta.url);
const out = fileURLToPath(new URL('../og.png', import.meta.url));

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(html.href);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: out, type: 'png' });
await browser.close();
console.log(`og.png salvo em ${out}`);
