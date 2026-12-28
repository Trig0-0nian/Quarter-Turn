/**
 * End to end checks in a real browser, against the built app.
 *
 *   npm run build && npm run e2e
 *
 * The phone in these tests is a second page that receives motion events made by
 * the same physics as the practice table.
 */
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { Floor } from '../../src/core/floor';
import { createRng } from '../../src/core/rng';
import { BROWSER_PHONE, PhoneSensor, recordRocking } from '../../src/core/phone';
import { TABLES } from '../../src/core/table';
import { nearestStill, wobble } from '../../src/core/wobble';
import { MadeFloor, packEdits, snap, startEdits } from '../../src/core/made';

const root = resolve('dist');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

function serve(): Promise<{ server: Server; url: string }> {
  const server = createServer((q, r) => {
    const path = decodeURIComponent((q.url ?? '/').split('?')[0]);
    const file = join(root, path === '/' ? 'index.html' : path);
    if (!file.startsWith(root) || !existsSync(file)) {
      r.writeHead(404).end();
      return;
    }
    r.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${(server.address() as { port: number }).port}/` })));
}

const problems: string[] = [];
let passed = 0;
const only = process.argv[2];

async function open(b: Browser | BrowserContext, url: string, w = 1100, h = 760): Promise<Page> {
  const p = 'newContext' in b ? await (await b.newContext({ viewport: { width: w, height: h } })).newPage() : await b.newPage();
  p.on('pageerror', (e) => problems.push(`page error at ${p.url()}: ${e.message}`));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/WebSocket|ERR_|Failed to load resource/.test(m.text())) problems.push(`console error at ${p.url()}: ${m.text().slice(0, 200)}`);
  });
  // The test runner names functions with a helper that does not exist on the page.
  await p.addInitScript('globalThis.__name = (f) => f');
  await p.goto(url);
  return p;
}
function expect(ok: unknown, what: string): void {
  if (!ok) throw new Error(what);
}
/** Wait for something on the page to become true. */
async function until(p: Page, what: string, f: () => Promise<boolean>, ms = 60000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f()) return;
    await p.waitForTimeout(150);
  }
  throw new Error(`timed out: ${what}`);
}

const tests: Record<string, (b: Browser, url: string) => Promise<void>> = {
  async 'table: the search ends on a still spot'(b, url) {
    const p = await open(b, url, 900, 700);
    await p.getByRole('button', { name: 'Find the still spot' }).click();
    await until(p, 'Still', async () => /^Still$/.test((await p.locator('.readout-big').textContent()) ?? ''), 150000);
    expect((await p.locator('.log tbody tr').count()) >= 2, 'readings are listed');
    await p.context().close();
  },
  async 'table: keys, palette, theme, shim and link'(b, url) {
    const p = await open(b, url, 1300, 760);
    await p.locator('.foot-tag').first().waitFor();
    await p.waitForTimeout(400);
    await p.keyboard.press('Control+k');
    await p.getByLabel('Search commands').fill('inch');
    await p.keyboard.press('Enter');
    await until(p, 'inches', async () => ((await p.locator('.readout-big').textContent()) ?? '').includes('in'));
    await p.keyboard.press('Control+k');
    await p.keyboard.press('Escape');
    expect((await p.getByRole('dialog').count()) === 0, 'Escape closes the palette');
    await p.getByRole('radio', { name: 'Fill the gap' }).click();
    await p.getByRole('button', { name: /Slide it under leg/ }).click();
    await until(p, 'shimmed', async () => (await p.getByRole('heading', { name: /is shimmed/ }).count()) === 1);
    await p.getByRole('button', { name: 'Use dark colours' }).click();
    expect((await p.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'dark theme');
    await p.reload();
    expect((await p.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'theme survives a reload');
    await p.goto(`${url}#/table?t=dining&f=boards&s=21&a=40`);
    await until(p, 'shared table', async () => (await p.getByLabel('What rocks', { exact: true }).inputValue()) === 'dining');
    await p.context().close();
  },
  async 'table: bad addresses do no harm'(b, url) {
    const p = await open(b, `${url}#/table?t=chair&f=lava&s=-9&x=oops`, 900, 700);
    await until(p, 'loaded', async () => (await p.getByRole('heading', { level: 1 }).count()) === 1);
    await p.goto(`${url}#/room?snap=1garbage`);
    await until(p, 'damaged link message', async () => (await p.getByText('That room link is damaged').count()) > 0);
    await p.context().close();
  },
  async 'table: still lines, slow motion, tone and a pad'(b, url) {
    const p = await open(b, url, 1300, 800);
    await p.locator('.foot-tag').first().waitFor();
    for (const [key, name] of [['l', 'Still lines'], ['m', 'Slow'], ['t', 'By ear']] as const) {
      const button = p.getByRole('button', { name, exact: true });
      await p.keyboard.press(key);
      await until(p, `${name} on`, async () => (await button.getAttribute('aria-pressed')) === 'true');
      await p.keyboard.press(key);
      await until(p, `${name} off`, async () => (await button.getAttribute('aria-pressed')) === 'false');
    }
    await p.getByRole('radio', { name: 'Fill the gap' }).click();
    await p.getByText('Print a pad instead').click();
    const wait = p.waitForEvent('download');
    await p.getByRole('button', { name: 'Save this pad' }).click();
    const file = readFileSync(await (await wait).path());
    expect(file.length === 84 + 50 * file.readUInt32LE(80), 'the pad is a whole STL file');
    await p.context().close();
  },
  async 'sculpt: push, answer, undo, and a floor that wins'(b, url) {
    const p = await open(b, `${url}#/sculpt`, 1300, 800);
    await p.locator('.foot-tag').first().waitFor();
    await p.waitForTimeout(1800);
    const box = (await p.locator('.stage-canvas').boundingBox())!;
    const x = box.x + box.width * 0.58;
    const y = box.y + box.height * 0.8;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + 90, y + 10, { steps: 6 });
    await p.waitForTimeout(500);
    await p.mouse.up();
    await until(p, 'the table answers', async () => /^Still$/.test((await p.locator('.readout-big').textContent()) ?? ''), 60000);
    const tries = async (): Promise<string | null> => p.locator('.tally > div:first-child dd .sr').textContent();
    expect((await tries()) === '1', 'one try is counted');
    await p.getByRole('button', { name: 'Undo', exact: true }).click();
    await p.waitForTimeout(700);
    expect((await tries()) === '1', 'undo is not a try');
    // Find a floor with a cut that really has no still spot, and open it as a link.
    let edits = startEdits('hills', 1);
    for (let s = 1; s < 80; s++) {
      edits = [...startEdits('hills', s), snap({ k: 's', x: 0.2, y: 0.1, a: 0.6, mm: 8 })];
      const f = new MadeFloor(edits);
      if (!nearestStill((q, r) => f.h(q, r), TABLES.cafe, { x: 0, y: 0, a: 0 }, 0.0008)) break;
    }
    const q = await open(p.context(), `${url}#/sculpt?e=${packEdits(edits)}`);
    await until(q, 'the sent floor wins', async () => /You beat it/.test((await q.locator('.readout-big').textContent()) ?? ''), 60000);
    const r = await open(p.context(), `${url}#/sculpt?e=not-a-floor`);
    await until(r, 'damaged floor link', async () => (await r.getByText('That floor link is damaged').count()) > 0);
    await p.context().close();
  },
  async 'phone: level in practice ends level'(b, url) {
    const p = await open(b, `${url}#/phone?tool=level`, 1200, 800);
    await p.getByRole('button', { name: 'Practise here' }).click();
    const wind = p.getByRole('button', { name: 'Wind the feet out' });
    await until(p, 'a result', async () => (await wind.count()) + (await p.getByText('No foot needs winding').count()) > 0, 60000);
    if (await wind.count()) await wind.click();
    await until(p, 'level', async () => ((await p.locator('.flow-big').textContent()) ?? '').includes('Level'));
    await p.context().close();
  },
  async 'phone: a wound-out foot calms the machine'(b, url) {
    const p = await open(b, `${url}#/phone?tool=shake`, 700, 800);
    await p.getByRole('button', { name: 'Practise here' }).click();
    await p.getByRole('button', { name: 'Wind that foot out' }).click({ timeout: 120000 });
    await until(p, 'less shake', async () => (await p.getByRole('heading', { name: /% less shake/ }).count()) === 1, 120000);
    const share = parseInt((await p.locator('.flow-title').textContent()) ?? '0', 10);
    expect(share > 60, `only ${share}% less`);
    await p.context().close();
  },
  async 'phone: the card check gives a miss and a file'(b, url) {
    const p = await open(b, `${url}#/phone?tool=check`, 700, 800);
    await p.getByRole('button', { name: 'Practise here' }).click();
    await until(p, 'four readings', async () => (await p.getByText(/typical miss over 4 readings/).count()) === 1, 240000);
    const miss = parseFloat((await p.locator('.flow-big').textContent()) ?? '9');
    expect(miss < 0.5, `typical miss ${miss}`);
    const wait = p.waitForEvent('download');
    await p.getByRole('button', { name: 'Save the readings' }).click();
    expect(readFileSync(await (await wait).path(), 'utf8').trim().split('\r\n').length === 5, 'a head and four rows');
    await p.context().close();
  },
  async 'phone: the steps are written in the chosen language'(b, url) {
    const p = await open(b, `${url}#/phone`, 1100, 800);
    await p.getByText('Read the steps aloud').click();
    await p.getByLabel('Language').selectOption('de');
    await until(p, 'German', async () => ((await p.locator('.said-line').textContent()) ?? '').includes('Tisch'));
    await p.context().close();
  },
  async 'room: in 3D, before and after a busy hour, pads'(b, url) {
    const p = await open(b, `${url}#/room`, 1100, 760);
    await p.locator('.room-tag').first().waitFor();
    expect((await p.locator('.room-tag').count()) === 14, 'every table has a tag');
    await p.getByRole('button', { name: 'Steady the whole room' }).click();
    await until(p, 'nothing rocks', async () => (await p.getByRole('button', { name: 'Print the job sheet' }).count()) === 1, 180000);
    const cell = async (row: number, col: number): Promise<number> => Number(await p.locator(`.hour tbody tr:nth-child(${row}) td:nth-child(${col}) .sr`).textContent());
    await until(p, 'fewer knocks and spills', async () => (await cell(2, 2)) < (await cell(1, 2)) * 0.4 && (await cell(2, 3)) < (await cell(1, 3)), 30000);
    await p.getByRole('button', { name: 'Play the hour, before' }).click();
    await until(p, 'the clock runs', async () => /19:[1-5]\d/.test((await p.locator('.clock').textContent()) ?? ''), 60000);
    await p.getByRole('button', { name: 'Stop the hour' }).click();
    await until(p, 'back to now', async () => (await p.getByRole('button', { name: 'Play the hour, now' }).isEnabled()) && (await p.locator('.room-tag[data-status="rocks"]').count()) === 0);
    await p.getByRole('button', { name: 'Foot pads' }).click();
    const wait = p.waitForEvent('download');
    await p.getByRole('button', { name: /^Save (\d+ pads?|plate 1)/ }).first().click();
    const file = readFileSync(await (await wait).path());
    expect(file.length === 84 + 50 * file.readUInt32LE(80), 'the plate is a whole STL file');
    await p.context().close();
  },
  async 'room: a guest reports a table'(b, url) {
    const p = await open(b, `${url}#/room`, 1100, 760);
    await p.getByRole('button', { name: 'Table labels' }).click();
    await p.getByRole('button', { name: 'Make the labels' }).click();
    const link = await p.getByRole('link', { name: 'See what a guest sees' }).getAttribute('href');
    await p.keyboard.press('Escape');
    const g = await open(p.context(), link ?? '');
    await g.setViewportSize({ width: 390, height: 780 });
    await g.getByRole('button', { name: 'This table rocks' }).click();
    await until(g, 'the guest is thanked', async () => (await g.getByText('Thank you.').count()) === 1, 20000);
    await until(p, 'the room knows', async () => (await p.locator('.said li').count()) === 1);
    await p.locator('.said').getByRole('button', { name: 'Done' }).click();
    await until(p, 'done', async () => (await p.locator('.said li').count()) === 0);
    const alone = await open(p.context(), `${url}#/guest?k=BBBBBBBBBBBBBBBBBBBBBB&n=3`);
    await alone.getByRole('button', { name: 'This table rocks' }).click();
    await until(alone, 'nobody there', async () => (await alone.getByText('Nobody has answered').count()) === 1, 30000);
    await p.context().close();
  },
  async 'phone: practice runs to a reading and a guided turn'(b, url) {
    const p = await open(b, `${url}#/phone`, 1100, 760);
    await p.getByRole('button', { name: 'Practise here instead' }).click();
    await p.getByRole('button', { name: 'Guide the turn' }).click({ timeout: 90000 });
    await until(p, 'second reading', async () => (await p.locator('.flow-big').count()) > 0 && !(await p.getByText('to go').count()) && !(await p.getByText('Rock it', { exact: true }).count()), 120000);
    await p.context().close();
  },
  async 'phone: real motion events give the right gap, on two linked pages'(b, url) {
    const c = await b.newContext({ viewport: { width: 1100, height: 760 }, permissions: ['accelerometer', 'gyroscope'] });
    const screen = await open(c, `${url}#/phone`);
    await screen.bringToFront();
    const link = await screen.evaluate(() => {
      let text = '';
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void (text = t) }, configurable: true });
      (window as unknown as { read: () => string }).read = () => text;
      return '';
    });
    void link;
    await screen.getByRole('button', { name: 'Copy the link' }).click();
    const address = await screen.evaluate(() => (window as unknown as { read: () => string }).read());
    expect(address.includes('link='), 'the link holds a key');
    const phone = await open(c, address);
    const floor = new Floor('terrace', 11);
    const h = (x: number, y: number): number => floor.h(x, y);
    const rng = createRng(4);
    const rec = recordRocking(h, TABLES.cafe, { x: 0, y: 0, a: 0 }, new PhoneSensor(BROWSER_PHONE, rng, 0.05), rng, 9);
    const w = wobble(h, TABLES.cafe, { x: 0, y: 0, a: 0 });
    await phone.evaluate((samples) => {
      // A trickle first, so the page sees that the sensor is alive. The recording follows.
      let i = 0;
      const send = (s: (typeof samples)[number], at: number): void => {
        const e = new Event('devicemotion') as Event & Record<string, unknown>;
        Object.defineProperties(e, {
          rotationRate: { value: { alpha: s.rx, beta: s.ry, gamma: s.rz } },
          accelerationIncludingGravity: { value: { x: s.ax, y: s.ay, z: s.az } },
          timeStamp: { value: at },
        });
        window.dispatchEvent(e);
      };
      window.setInterval(() => {
        const live = document.querySelector('.count') !== null;
        if (!live) {
          send({ ...samples[0], rx: 0, ry: 0, rz: 0 }, performance.now());
          return;
        }
        const start = ((window as unknown as { start?: number }).start ??= performance.now());
        for (; i < samples.length && samples[i].t * 1000 <= performance.now() - start; i++) send(samples[i], start + samples[i].t * 1000);
        if (i >= samples.length) send({ ...samples[0], rx: 0, ry: 0.1, rz: 0 }, performance.now());
      }, 16);
    }, rec.samples);
    await phone.getByRole('button', { name: 'Start measuring' }).click();
    await until(phone, 'a number on the phone', async () => (await phone.locator('.flow-big').count()) > 0, 60000);
    const read = parseFloat((await phone.locator('.flow-big').textContent()) ?? '0');
    expect(Math.abs(read - Math.abs(w)) < 0.45, `phone read ${read}, true gap ${Math.abs(w).toFixed(2)}`);
    await screen.bringToFront();
    await until(screen, 'the same number on the screen', async () => parseFloat((await screen.locator('.flow-big').first().textContent({ timeout: 500 }).catch(() => '0')) ?? '0') === read, 30000);
    expect((await screen.getByText('Linked to the phone').count()) === 1, 'the screen says it is linked');
    await c.close();
  },
  async 'phone: no sensor gives a way out'(b, url) {
    const p = await open(b, `${url}#/phone?link=AAAAAAAAAAAAAAAAAAAAAA`, 420, 800);
    await p.getByRole('button', { name: 'Start measuring' }).click();
    await until(p, 'problem box', async () => (await p.getByRole('alert').count()) > 0, 15000);
    expect((await p.getByRole('button', { name: 'Practise instead' }).count()) === 1, 'practice is offered');
    await p.context().close();
  },
  async 'room: rock, plan, move, undo, share'(b, url) {
    const p = await open(b, `${url}#/room`);
    const rocks = async (): Promise<number> => Number(await p.locator('.tally > div:first-child dd .sr').first().textContent());
    await p.getByRole('button', { name: 'Rock every table' }).click();
    await p.getByRole('button', { name: 'Plan small moves' }).click({ timeout: 60000 });
    const before = await rocks();
    expect(before > 5, `many tables rock at first, got ${before}`);
    await p.getByRole('button', { name: /^Make \d+ moves$/ }).click({ timeout: 60000 });
    await p.getByRole('button', { name: /^Rock \d+ tables? again$/ }).waitFor({ timeout: 60000 });
    await p.getByRole('button', { name: 'Undo' }).click();
    await until(p, 'undo brings the readings back', async () => (await rocks()) === before);
    await p.getByRole('button', { name: 'Steady the whole room' }).click();
    await until(p, 'nothing rocks', async () => (await p.getByRole('button', { name: 'Print the job sheet' }).count()) === 1, 120000);
    await p.reload();
    await until(p, 'saved', async () => (await p.getByRole('button', { name: 'Print the job sheet' }).count()) === 1);
    await p.context().close();
  },
  async 'room: own room, empty state, typed reading'(b, url) {
    const p = await open(b, `${url}#/room`);
    await p.getByRole('button', { name: 'Add a room' }).click();
    await p.getByLabel('Name', { exact: true }).fill('Garden');
    await p.getByRole('button', { name: 'Add room' }).click();
    await p.getByRole('button', { name: 'Add the first table' }).click();
    await p.getByText('Type a reading').click();
    await p.getByLabel('Gap, mm').fill('1.4');
    await p.getByRole('button', { name: 'Save', exact: true }).click();
    await until(p, 'job line', async () => (await p.locator('.jobs').getByText(/beer mat/).count()) > 0);
    await p.context().close();
  },
  async 'room: load and save failures can be recovered'(b, url) {
    const p = await open(b, `${url}?fail=load#/room`);
    await until(p, 'error state', async () => (await p.getByText('The rooms did not load').count()) === 1, 20000);
    expect((await p.getByRole('button', { name: 'Try again' }).count()) === 1, 'retry is offered');
    const q = await open(p.context(), `${url}?fail=save#/room`);
    await q.getByRole('button', { name: 'Add a room' }).waitFor();
    const n = await q.locator('.tally > div:last-child dd .sr').textContent();
    await q.locator('.room-bar select').selectOption('cafe');
    await until(q, 'rollback', async () => (await q.getByText(/Not saved/).count()) > 0);
    expect((await q.locator('.tally > div:last-child dd .sr').textContent()) === n, 'the new table is gone again');
    await p.context().close();
  },
  async 'blind turn: play a round'(b, url) {
    const p = await open(b, `${url}#/blind?s=77`, 900, 700);
    await p.getByRole('button', { name: /^Rock it, 5 left$/ }).click();
    await until(p, 'first reading', async () => (await p.locator('.rock-row li strong').count()) === 1, 60000);
    await p.getByRole('button', { name: 'Leave it here' }).click();
    await p.getByRole('heading', { name: 'You and the planner' }).waitFor({ timeout: 20000 });
    await p.context().close();
  },
  async 'bench: runs, fails and recovers'(b, url) {
    const p = await open(b, `${url}#/bench?n=120&fail=bench`);
    await p.getByText('The test did not finish').waitFor({ timeout: 20000 });
    await p.getByRole('button', { name: 'Run it again' }).click();
    await p.getByRole('heading', { name: 'Finding the still spot' }).waitFor({ timeout: 60000 });
    await p.context().close();
  },
  async 'layout: no sideways scroll at any width, in both themes'(b, url) {
    for (const w of [320, 360, 414, 768, 900, 1020, 1100, 1440, 1920]) {
      const p = await open(b, url, w, 780);
      for (const r of ['/', '/sculpt', '/phone', '/phone?tool=level', '/phone?tool=shake', '/phone?tool=check', '/room', '/blind', '/guest?k=AAAAAAAAAAAAAAAAAAAAAA&n=12', '/notes', '/bench?n=60']) {
        await p.goto(`${url}#${r}`);
        await p.waitForTimeout(r.startsWith('/bench') ? 900 : 350);
        const over = await p.evaluate(() => {
          const w = document.documentElement.clientWidth;
          if (document.documentElement.scrollWidth <= w) return '';
          const e = [...document.querySelectorAll('body *')].find((x) => x.getBoundingClientRect().right > w + 1 && getComputedStyle(x).position !== 'fixed');
          return `${document.documentElement.scrollWidth} > ${w}: ${e?.tagName}.${(e as HTMLElement | undefined)?.className}`;
        });
        expect(!over, `${r} at ${w}px is too wide: ${over}`);
      }
      await p.context().close();
    }
  },
  async 'layout: the words never sit on each other on a phone'(b, url) {
    const found: string[] = [];
    for (const [w, h] of [[320, 640], [360, 640], [360, 800], [412, 915], [768, 1024]]) {
      const p = await open(b, url, w, h);
      for (const route of ['table', 'sculpt', 'blind']) {
        await p.goto(`${url}#/${route}`);
        await p.locator('.readout-big').first().waitFor();
        await p.waitForTimeout(900);
        const hits = await p.evaluate(() => {
          const boxes = [...document.querySelectorAll('.scene .hero > *, .scene .readout, .scene-tools button')]
            .map((e) => ({ name: e.className || e.tagName, el: e, r: e.getBoundingClientRect() }))
            .filter((x) => x.r.width > 0 && x.r.height > 0);
          const out: string[] = [];
          boxes.forEach((a, i) =>
            boxes.slice(i + 1).forEach((c) => {
              if (a.el.contains(c.el) || c.el.contains(a.el)) return;
              const x = Math.min(a.r.right, c.r.right) - Math.max(a.r.left, c.r.left);
              const y = Math.min(a.r.bottom, c.r.bottom) - Math.max(a.r.top, c.r.top);
              if (x > 2 && y > 2) out.push(`${a.name} / ${c.name}`);
            }),
          );
          return out;
        });
        for (const hit of hits) found.push(`${route} ${w}x${h}: ${hit}`);
      }
      await p.context().close();
    }
    expect(found.length === 0, found.join('; '));
  },
  async 'layout: the switches never cross the headline on a tablet held sideways'(b, url) {
    for (const [w, h] of [[1024, 768], [1100, 700], [1194, 834], [1280, 720]]) {
      const p = await open(b, url, w, h);
      await p.locator('.foot-tag').first().waitFor();
      await p.waitForTimeout(600);
      const clash = await p.evaluate(() => {
        const range = document.createRange();
        const words = [...document.querySelectorAll('.scene .hero h1, .scene .hero p, .scene .hero .btn, .scene .readout p')].flatMap((e) => {
          range.selectNodeContents(e);
          return [...range.getClientRects()];
        });
        const tools = [...document.querySelectorAll('.scene-tools button')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
        return words.some((a) => tools.some((t) => Math.min(a.right, t.right) - Math.max(a.left, t.left) > 2 && Math.min(a.bottom, t.bottom) - Math.max(a.top, t.top) > 2));
      });
      expect(!clash, `at ${w} by ${h} a switch sits on the words`);
      await p.context().close();
    }
  },
  async 'layout: the reading never covers a button on a small laptop'(b, url) {
    for (const [w, h] of [[1030, 480], [1093, 513], [1240, 600], [1280, 600], [1345, 620], [1366, 641], [1536, 700]] as const) {
      const p = await open(b, url, w, h);
      for (const r of ['/', '/sculpt', '/blind?s=77']) {
        await p.goto(`${url}#${r}`);
        await p.locator('.readout-big').waitFor();
        await p.waitForTimeout(250);
        const hit = await p.evaluate(() => {
          const box = (q: string): DOMRect[] => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect());
          const [a] = box('.readout');
          return box('.hero > *, .hero button').some((c) => c.bottom > a.top + 1 && c.top < a.bottom && c.right > a.left && c.left < a.right);
        });
        expect(!hit, `${r} at ${w} by ${h}: the reading covers the headline or a button`);
      }
      await p.context().close();
    }
  },
  async 'offline: opens again without a network'(b, url) {
    const p = await open(b, url, 900, 700);
    await p.evaluate(() => navigator.serviceWorker.ready);
    await until(p, 'copy stored', async () => p.evaluate(async () => (await caches.keys()).length > 0 && (await (await caches.open((await caches.keys())[0])).keys()).length > 8));
    await p.reload();
    await p.context().setOffline(true);
    await p.reload();
    await p.getByRole('button', { name: 'Find the still spot' }).waitFor({ timeout: 20000 });
    await p.goto(`${url}#/room`);
    await p.getByRole('button', { name: 'Rock every table' }).waitFor({ timeout: 20000 });
    await p.context().close();
  },
  async 'by hand: the practice table is brought to a stand on a small phone'(b, url) {
    const p = await open(b, url, 360, 780);
    await p.goto(`${url}#/phone?tool=hand`);
    await p.getByRole('button', { name: 'Practise here' }).click();
    await p.getByRole('button', { name: 'Go on' }).click();
    const dots = (): Promise<number> => p.locator('.hunt circle').count();
    const done = (): Promise<number> => p.getByText('Nothing was measured.').count();
    for (let turn = 0; turn < 12 && !(await done()); turn++) {
      await p.waitForTimeout(700);
      const table = (await p.locator('.phone-stage').boundingBox())!;
      expect(table.y >= 0 && table.y + table.height < 780, 'the practice table stays in sight while answering');
      const before = await dots();
      // Only the true answer is taken, so try them until one is.
      for (const name of ['The marked one moves', 'Its neighbour moves', 'Neither: it stands']) {
        await p.getByRole('button', { name }).click();
        if ((await dots()) !== before) break;
      }
      expect((await dots()) > before, 'one of the three answers is accepted');
    }
    expect(await done(), 'the hunt ends on a still table');
    expect((await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, 'no sideways scroll');
    await p.context().close();
  },
  async 'show me how: it walks to a still table, and a hand on the table ends it'(b, url) {
    const p = await open(b, url, 1280, 760);
    await p.locator('.foot-tag').first().waitFor();
    await p.getByRole('button', { name: 'Show me how' }).click();
    await p.locator('.tour-say').waitFor();
    for (let i = 0; i < 4; i++) {
      await p.waitForTimeout(400);
      await p.getByRole('button', { name: 'Next' }).click();
    }
    await until(p, 'Still', async () => (await p.locator('.readout-big').textContent()) === 'Still', 60000);
    await p.getByRole('button', { name: 'Done' }).click();
    expect((await p.locator('.tour-say').count()) === 0, 'Done closes it');
    await p.getByRole('button', { name: 'Show me how' }).click();
    await p.locator('.tour-say').waitFor();
    await p.mouse.click(700, 330);
    await until(p, 'closed', async () => (await p.locator('.tour-say').count()) === 0, 10000);
    await p.context().close();
  },
  async 'set the table: the top and the drink stay chosen on every kind of table'(b, url) {
    const p = await open(b, url, 1280, 760);
    await p.locator('.foot-tag').first().waitFor();
    for (const name of ['Walnut', 'Terrazzo', 'Marble', 'Slate', 'Ash']) await p.getByRole('radio', { name, exact: true }).click();
    await p.getByRole('radio', { name: 'Marble', exact: true }).click();
    for (const name of ['Water', 'Tea', 'Soup']) await p.getByRole('radio', { name, exact: true }).click();
    for (const t of ['dining', 'bistro', 'workbench', 'washer', 'cafe']) {
      await p.getByLabel('What rocks').selectOption(t);
      await p.getByRole('button', { name: /^Rock it/ }).click();
      await p.waitForTimeout(700);
    }
    await p.reload();
    await p.locator('.foot-tag').first().waitFor();
    expect((await p.getByRole('radio', { name: 'Marble', exact: true }).getAttribute('aria-checked')) === 'true', 'the top is remembered');
    expect((await p.getByRole('radio', { name: 'Soup', exact: true }).getAttribute('aria-checked')) === 'true', 'the drink is remembered');
    await p.context().close();
  },
};

const { server, url } = await serve();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  if (only && !name.includes(only)) continue;
  const t = Date.now();
  try {
    await run(browser, url);
    passed++;
    console.log(`ok    ${name}  (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${(e as Error).message.split('\n').slice(0, 6).join('\n      ')}`);
  }
}
for (const p of new Set(problems)) console.log(`      ${p}`);
console.log(`\n${passed} passed, ${failed} failed, ${new Set(problems).size} page problems`);
await browser.close();
server.close();
process.exit(failed || problems.length ? 1 : 0);
