/**
 * Draws the share picture and the thumbnail from the app itself.
 *
 *   npm run build && npx playwright install chromium && npx tsx scripts/pictures.ts
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

async function main(): Promise<void> {
  const root = resolve('dist');
  const server = createServer((q, r) => {
    const path = (q.url ?? '/').split('?')[0];
    const file = join(root, path === '/' ? 'index.html' : path);
    if (!existsSync(file)) r.writeHead(404).end();
    else r.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise<void>((ok) => server.listen(4310, '127.0.0.1', () => ok()));
  mkdirSync('docs/pictures', { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const shoot = async (file: string, width: number, height: number, scale: number): Promise<void> => {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
    await page.addInitScript(() => localStorage.setItem('qt.prefs.v1', JSON.stringify({ theme: 'light', panel: false })));
    await page.goto('http://127.0.0.1:4310/');
    await page.addStyleTag({
      content: `
        .bar, .tape, .scene-tools, .scene-key, .foot, .hero .row, .hero p, .readout, .skip { display: none !important }
        #root, .work { min-height: 0 !important; height: 100vh !important; padding: 0 !important }
        .work { display: grid !important }
        .scene { grid-template-rows: minmax(0, 1fr) !important; height: 100vh }
        .scene { overflow: hidden }
        .stage { position: absolute !important; height: 100vh !important; left: ${width * 0.19}px; width: ${width * 0.95}px }
        .hero { position: absolute !important; top: ${height * 0.1}px !important; left: ${width * 0.055}px !important; width: ${width * 0.4}px !important; padding: 0 !important; gap: ${height * 0.035}px !important }
        .hero h1 { font-size: ${Math.min(height * 0.122, width * 0.0675)}px !important }
        .hero::after { content: 'Quarter Turn'; font: 800 ${height * 0.052}px/1 var(--font-display); letter-spacing: -.02em; color: var(--accent-primary); margin-top: ${height * 0.03}px }
        .foot-tag { width: ${height * 0.05}px !important; height: ${height * 0.05}px !important; font-size: ${height * 0.027}px !important }
        .gap-tag span { font-size: ${height * 0.036}px !important; padding: 4px 11px !important; left: ${height * 0.04}px !important }`,
    });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(6000);
    // The blue lines carry the idea even at the size of a stamp.
    await page.keyboard.press('l');
    await page.waitForTimeout(6000);
    await page.screenshot({ path: file });
    await page.close();
  };
  await shoot('public/og.png', 1200, 630, 1);
  await shoot('docs/pictures/thumbnail.png', 1200, 800, 1.25);
  await browser.close();
  server.close();
}

void main();
