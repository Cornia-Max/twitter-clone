// Opens a page of the dev server in a phone- or desktop-sized Chromium, optionally plays a few steps, takes screenshots
// and prints every console error, page error and failed request. Exit code 1 when the page threw.
//   node scripts/shot.mjs '/bench/gmail?path=/' out.png --size 412x915 --wait 1500 \
//        --do 'click:text=Compose' --do 'fill:[name=to]=>ann@example.com' --do 'press:Enter' --do 'wait:800' \
//        --do 'eval:__world.fastForward(3600e3)' --do 'shot:after.png'
// Steps: click:<selector> dblclick: hover: fill:<selector>=><text> type:<text> press:<key> wait:<ms> for:<selector>
//        scroll:<selector>=><pixels> eval:<js, may return a promise; its value is printed> shot:<file>
import { createRequire } from 'node:module';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const [target, file, ...rest] = process.argv.slice(2);
if (!target || !file) {
  console.error(
    'usage: node scripts/shot.mjs <path or url> <out.png> [--size WxH] [--scale 1] [--wait ms] [--base url] [--do step]...'
  );
  process.exit(2);
}
const option = (name, fallback) =>
  rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : fallback;
const steps = rest.flatMap((arg, i) => (arg === '--do' ? [rest[i + 1]] : []));
const [width, height] = option('size', '412x915').split('x').map(Number);

const url = new URL(target, option('base', 'http://localhost:3100'));
if (url.pathname.startsWith('/bench/')) {
  if (!url.searchParams.has('w')) url.searchParams.set('w', width);
  if (!url.searchParams.has('h')) url.searchParams.set('h', height);
}

const browser = await chromium.launch();
const page = await (
  await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: Number(option('scale', 1)),
    hasTouch: width < 600
  })
).newPage();
let threw = false;
const seen = new Set();
const say = (text) => !seen.has(text) && seen.add(text) && console.log(text.slice(0, 1200));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && say(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => ((threw = true), say(`[page error] ${e.stack ?? e.message}`)));
page.on('response', (r) => r.status() >= 400 && say(`[${r.status()}] ${r.url()}`));

const shoot = async (name) => {
  await page.screenshot({ path: path.resolve(name) });
  console.log(`saved ${path.resolve(name)}`);
};
try {
  await page.goto(url.href, { waitUntil: 'load', timeout: 60_000 });
  if (url.pathname.startsWith('/bench/')) await page.waitForSelector('[data-bench]', { timeout: 45_000 });
  await page.waitForTimeout(Number(option('wait', 1200)));
  for (const step of steps) {
    const [, verb, arg] = /^(\w+):([\s\S]*)$/.exec(step) ?? [];
    const [selector, value] = (arg ?? '').split('=>');
    if (verb === 'click') await page.locator(arg).first().click({ timeout: 8000 });
    else if (verb === 'dblclick') await page.locator(arg).first().dblclick({ timeout: 8000 });
    else if (verb === 'hover') await page.locator(arg).first().hover({ timeout: 8000 });
    else if (verb === 'fill') await page.locator(selector).first().fill(value, { timeout: 8000 });
    else if (verb === 'type') await page.keyboard.type(arg, { delay: 8 });
    else if (verb === 'press') await page.keyboard.press(arg);
    else if (verb === 'wait') await page.waitForTimeout(Number(arg));
    else if (verb === 'for') await page.waitForSelector(arg, { timeout: 12_000 });
    else if (verb === 'scroll')
      await page
        .locator(selector)
        .first()
        .evaluate((el, y) => el.scrollBy(0, y), Number(value));
    else if (verb === 'eval') console.log('eval →', JSON.stringify(await page.evaluate(arg)));
    else if (verb === 'shot') await shoot(arg);
    else throw new Error(`unknown step: ${step}`);
  }
} catch (error) {
  threw = true;
  console.log(`[failed] ${error.message}`);
}
await shoot(file);
await browser.close();
process.exit(threw ? 1 : 0);
