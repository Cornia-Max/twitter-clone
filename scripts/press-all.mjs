// Presses every control of an app, each from a freshly opened screen, follows links, menus and dialogs, and reports
// what does nothing, what only shows a toast, what throws, and suspicious text or broken pictures on the way.
//   node scripts/press-all.mjs '/bench/google?app=gmail&path=/' --out /tmp/press-gmail --minutes 8
//   node scripts/press-all.mjs '/bench/web?url=https://vercel.com/dashboard' --size 1280x800 --out /tmp/press-vercel
// Options: --size 412x915  --depth 3 (presses from the start)  --max 200 (controls)  --minutes 8  --only <text of a control>
//          --skip <regex of labels, default: things that end the session>
// Writes report.md, report.json and one picture per screen (dead controls framed in red). Development only.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const [target, ...rest] = process.argv.slice(2);
if (!target) {
  console.error(
    "usage: node scripts/press-all.mjs '/bench/<name>?app=<id>&path=/' [--size WxH] [--out dir] ..."
  );
  process.exit(2);
}
const option = (name, fallback) =>
  rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : fallback;
const [width, height] = option('size', '412x915').split('x').map(Number);
const OUT = path.resolve(option('out', 'press'));
const DEPTH = Number(option('depth', 3));
const MAX = Number(option('max', 200));
const ONLY = option('only', '');
const SKIP = new RegExp(option('skip', '^(erase|reset) (everything|world)|^factory reset'), 'i');
const END = Date.now() + Number(option('minutes', 8)) * 60_000;
mkdirSync(OUT, { recursive: true });

const url = new URL(target, option('base', 'http://localhost:3100'));
url.searchParams.set('w', width);
url.searchParams.set('h', height);
const start = url.searchParams.get('url')
  ? { url: url.searchParams.get('url') }
  : { app: url.searchParams.get('app'), path: url.searchParams.get('path') ?? undefined };

/** Runs inside the page: finds controls, watches for effects. */
const helpers = () => {
  const fx = (window.__fx = []);
  const note = (what) => fx.push(what);
  window.open = (address) => (note(`opens ${address}`), null);
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async (text) => note(`copies "${String(text).slice(0, 40)}"`),
      write: async () => note('copies'),
      readText: async () => ''
    }
  });
  const fetched = window.fetch;
  window.fetch = (input, init) => {
    const to = String(input?.url ?? input);
    if (!/_next|\/api\/mirror\/(img|raw)/.test(to))
      note(`asks ${to.replace(location.origin, '').slice(0, 80)}`);
    return fetched(input, init);
  };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    note('plays');
    return play.call(this);
  };
  addEventListener('scroll', (e) => (window.__scrolled = e.target), true);

  const CONTROL =
    'button,a[href],input,select,textarea,summary,[role=button],[role=tab],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=option],[role=switch],[role=checkbox],[role=radio],[role=link],[contenteditable=true]';
  const root = () => document.querySelector('[data-bench]');
  const visible = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 6 || box.height < 6) return false;
    const frame = root().getBoundingClientRect();
    if (box.right < frame.left || box.left > frame.right) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.pointerEvents !== 'none' && Number(style.opacity) > 0.02;
  };
  const nameOf = (el) =>
    (
      el.getAttribute('aria-label') ||
      el.labels?.[0]?.innerText ||
      el.getAttribute('placeholder') ||
      el.innerText ||
      el.querySelector('img[alt]')?.alt ||
      el.querySelector('svg title')?.textContent ||
      el.title ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  window.__controls = () => {
    const found = [...root().querySelectorAll(CONTROL)];
    // Clickable boxes nobody marked as a button.
    for (const el of root().querySelectorAll('div,li,article,span,tr,td,img,svg')) {
      if (getComputedStyle(el).cursor !== 'pointer' || el.closest(CONTROL)) continue;
      if (el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer') continue;
      found.push(el);
    }
    const counts = {};
    return found.filter(visible).map((el) => {
      const role =
        el.getAttribute('role') || (el.tagName === 'INPUT' ? `input:${el.type}` : el.tagName.toLowerCase());
      const name = nameOf(el);
      const look = `${role}|${String(el.className?.baseVal ?? el.className).slice(0, 160)}`;
      const base = `${role}|${name}`;
      const nth = (counts[base] = (counts[base] ?? 0) + 1);
      const key = `${base}|${nth}`;
      el.setAttribute('data-press', key);
      const box = el.getBoundingClientRect();
      return {
        key,
        role,
        name,
        look,
        nth,
        disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
        marked: el.matches(CONTROL),
        overlay: !!el.closest('[data-overlay-root]') || !!el.closest('[data-sheet]'),
        box: [box.x, box.y, box.width, box.height].map(Math.round)
      };
    });
  };

  const IGNORED = /^(data-press|data-focus|data-hover|data-active|data-headlessui-state|tabindex|style)$/;
  window.__watch = (ms) =>
    new Promise((done) => {
      const nodes = new Set();
      const observer = new MutationObserver((list) => {
        for (const m of list)
          if (m.type !== 'attributes' || !IGNORED.test(m.attributeName)) nodes.add(m.target);
      });
      observer.observe(root(), { subtree: true, childList: true, characterData: true, attributes: true });
      setTimeout(() => {
        observer.disconnect();
        window.__noisy = nodes;
        done(nodes.size);
      }, ms);
    });
  const states = () => {
    const [one, two] = [window.__world.slices.exportAll(), window.__world.slices.exportAll()];
    const value = (saved) => saved?.state ?? saved;
    // Some parts of the world are tidied while they are read out: those are compared by content.
    return new Map(
      Object.keys(one).map((id) => [
        id,
        value(one[id]) === value(two[id]) ? value(one[id]) : JSON.stringify(value(one[id]))
      ])
    );
  };
  window.__arm = () => {
    fx.length = 0;
    window.__scrolled = undefined;
    window.__where = root().dataset.bench;
    window.__toasts = window.__world.osUi.get().toasts.length;
    window.__before = states();
    window.__changes = [];
    window.__observer?.disconnect();
    const inNoise = (node) => {
      for (const noisy of window.__noisy ?? []) if (noisy === node) return true;
      return false;
    };
    window.__observer = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'attributes' && IGNORED.test(m.attributeName)) continue;
        if (inNoise(m.target)) continue;
        const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        if (el?.closest('[aria-live=polite].pointer-events-none')) continue;
        window.__changes.push(`${m.type}${m.attributeName ? `:${m.attributeName}` : ''}`);
      }
    });
    window.__observer.observe(root(), {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true
    });
  };
  window.__effect = () => {
    const now = states();
    const changed = [...now].filter(([id, value]) => window.__before.get(id) !== value).map(([id]) => id);
    return {
      where: root()?.dataset.bench,
      moved: root()?.dataset.bench !== window.__where,
      changes: window.__changes.length,
      kinds: [...new Set(window.__changes)].slice(0, 6),
      slices: changed
        .filter((id) => !/^(os|osUi|usage|brainState|x\.session|runtimeState)$/.test(id))
        .slice(0, 8),
      toast: window.__world.osUi.get().toasts.at(-1)?.text,
      toasted: window.__world.osUi.get().toasts.length > window.__toasts,
      fx: [...new Set(fx)].slice(0, 5),
      scrolled: !!window.__scrolled
    };
  };

  const SUSPICIOUS =
    /\b(undefined|NaN|\[object Object\]|Invalid Date|Infinity|lorem ipsum|TODO|FIXME|coming soon|not implemented|not available yet|placeholder)\b/gi;
  window.__look = () => {
    const box = root();
    const text = box.innerText;
    const clipped = [...box.querySelectorAll('button,a,h1,h2,h3,label,td,th')]
      .filter((el) => {
        const s = getComputedStyle(el);
        return (
          visible(el) &&
          el.scrollWidth > el.clientWidth + 2 &&
          s.overflow === 'hidden' &&
          s.textOverflow !== 'ellipsis' &&
          el.innerText?.trim()
        );
      })
      .map((el) => el.innerText.trim().slice(0, 50));
    const wide = [...box.querySelectorAll('[data-surface] > *')].some(
      (el) => el.scrollWidth > el.clientWidth + 1
    );
    return {
      words: text.trim().split(/\s+/).length,
      suspicious: [
        ...new Set(
          [...text.matchAll(SUSPICIOUS)].map((m) =>
            text.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, ' ')
          )
        )
      ],
      brokenImages: [...box.querySelectorAll('img')]
        .filter((img) => img.complete && !img.naturalWidth && visible(img))
        .map((img) => img.src.slice(0, 120)),
      unnamed: window
        .__controls()
        .filter(({ name, marked }) => marked && !name)
        .map(({ role, box: b }) => `${role} at ${b.join(',')}`)
        .slice(0, 12),
      clipped: [...new Set(clipped)].slice(0, 10),
      wide
    };
  };
};

const browser = await chromium.launch();
let page;
const problems = [];
async function fresh() {
  await page?.context().close();
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 600 });
  await context.addInitScript(helpers);
  page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`page error: ${e.message.slice(0, 300)}`));
  page.on('console', (m) => {
    const text = m.text();
    if (m.type() === 'error' && !/Failed to load resource|status of (4|5)\d\d/.test(text))
      problems.push(text.slice(0, 300));
  });
  page.on('filechooser', () =>
    page.evaluate(() => window.__fx.push('chooses a file')).catch(() => undefined)
  );
  page.on('download', () => page.evaluate(() => window.__fx.push('downloads')).catch(() => undefined));
  page.on(
    'dialog',
    (dialog) => (problems.push(`native ${dialog.type()}: ${dialog.message()}`), dialog.dismiss())
  );
  await page.goto(url.href, { waitUntil: 'load', timeout: 60_000 });
  await page.waitForSelector('[data-bench]', { timeout: 45_000 });
  await page.waitForTimeout(2000);
}

/** Opens a screen again and repeats the presses that lead to what is being looked at. */
async function open(screen) {
  await page.evaluate((to) => window.__bench.show(to), screen.at);
  await page.waitForTimeout(450);
  for (const key of screen.presses) {
    await page.evaluate(() => window.__controls());
    await press(key);
    await page.waitForTimeout(400);
  }
}
const locate = (key) => page.locator(`[data-press=${JSON.stringify(key)}]`).first();
async function press(key) {
  const control = locate(key);
  const role = key.split('|')[0];
  if (
    /^(input:(text|email|password|search|tel|url|number)|textarea|input:)$/.test(role) ||
    role === 'textarea'
  ) {
    await control.click({ timeout: 2500 });
    await page.keyboard.type(role === 'input:number' || role === 'input:tel' ? '12' : 'test one', {
      delay: 4
    });
    return;
  }
  if (role === 'select') {
    const values = await control.evaluate((el) =>
      [...el.options].filter((o) => !o.disabled && !o.selected).map((o) => o.value)
    );
    if (values.length) await control.selectOption(values[0], { timeout: 2500 });
    return;
  }
  await control.click({ timeout: 2500, noWaitAfter: true });
}

const shape = (where) =>
  where
    .replace(/[0-9a-f]{8,}|[A-Za-z]+_[A-Za-z0-9]{6,}|\d{2,}/g, ':id')
    .replace(/\?.*$/, (q) => q.replace(/=[^&]*/g, '=…'));
const toTarget = (where) => {
  if (!where.startsWith('app:')) return { url: where };
  const [, app, at] = /^app:([^/]*)(.*)$/.exec(where);
  return { app, path: at || '/' };
};

const queue = [{ at: start, presses: [], label: 'start', depth: 0 }];
const screensSeen = new Map();
const looksSeen = new Map();
const overlaysSeen = new Set();
const screens = [];
let pressed = 0;
await fresh();

while (queue.length && pressed < MAX && Date.now() < END) {
  const screen = queue.shift();
  const report = {
    label: screen.label,
    at: screen.at,
    presses: screen.presses,
    controls: [],
    look: null,
    picture: null
  };
  screens.push(report);
  try {
    await open(screen);
  } catch (error) {
    report.unreachable = error.message.split('\n')[0];
    await fresh();
    continue;
  }
  await page.waitForTimeout(500);
  report.look = await page.evaluate(() => window.__look());
  const all = await page.evaluate(() => window.__controls());
  const fromOverlay = screen.presses.length > 0 && all.some(({ overlay }) => overlay);
  const known = new Set(screen.known ?? []);
  const list = all.filter((c) => {
    if (c.disabled || SKIP.test(c.name)) return false;
    if (ONLY && !screen.presses.length && !c.name.toLowerCase().includes(ONLY.toLowerCase())) return false;
    if (fromOverlay ? !c.overlay : known.has(c.key)) return false;
    // The same button on every row of a list is tried twice; rows with their own name a few times more.
    const seen = looksSeen.get(c.look) ?? new Set();
    const label = c.name.replace(/[\d.,]+[KMB]?/g, '#');
    if ((seen.has(label) && c.nth > 1) || seen.size > 24 || (seen.has(label) && seen.size > 1)) return false;
    seen.add(label);
    looksSeen.set(c.look, seen);
    return true;
  });
  const dead = [];
  for (const control of list) {
    if (pressed >= MAX || Date.now() > END) {
      report.cut = true;
      break;
    }
    pressed++;
    const entry = {
      name: control.name || `(no name, ${control.role})`,
      role: control.role,
      marked: control.marked,
      box: control.box
    };
    report.controls.push(entry);
    try {
      await open(screen);
      await page.evaluate(() => window.__watch(250));
      const before = await page.evaluate(() => window.__controls().map(({ key }) => key));
      if (!before.includes(control.key)) {
        entry.result = 'gone';
        continue;
      }
      problems.length = 0;
      await page.evaluate(() => window.__arm());
      await press(control.key);
      let effect;
      for (let waited = 0; waited < 900; waited += 150) {
        await page.waitForTimeout(150);
        effect = await page.evaluate(() => window.__effect());
        if (effect.moved || effect.changes || effect.fx.length) break;
      }
      await page.waitForTimeout(250);
      effect = await page.evaluate(() => window.__effect());
      const real =
        effect.moved || effect.changes || effect.fx.length || effect.scrolled || effect.slices.length;
      entry.result = problems.length
        ? 'throws'
        : effect.toasted && !effect.moved && !effect.fx.length && !effect.slices.length && effect.changes < 3
          ? 'only a toast'
          : real
            ? 'works'
            : 'dead';
      entry.effect = effect.moved
        ? `goes to ${effect.where}`
        : (effect.fx[0] ??
          (effect.slices.length
            ? `changes ${effect.slices.join(', ')}`
            : effect.changes
              ? `changes the screen (${effect.kinds.join(', ')})`
              : effect.scrolled
                ? 'scrolls'
                : ''));
      if (effect.toasted) entry.toast = effect.toast;
      if (problems.length) entry.problems = [...new Set(problems)].slice(0, 4);
      if (entry.result === 'dead' || entry.result === 'only a toast') dead.push(control.box);

      if (screen.depth + 1 <= DEPTH && entry.result !== 'throws') {
        if (effect.moved) {
          const form = shape(effect.where);
          const times = screensSeen.get(form) ?? 0;
          if (
            times < 1 &&
            (effect.where.startsWith('app:') ? effect.where.startsWith(`app:${start.app ?? ''}`) : true)
          ) {
            screensSeen.set(form, times + 1);
            queue.push({
              at: toTarget(effect.where),
              presses: [],
              label: `${screen.label} › ${entry.name}`,
              depth: screen.depth + 1
            });
          }
        } else if (effect.changes) {
          const after = await page.evaluate(() => window.__controls());
          const added = after.filter(({ key }) => !before.includes(key));
          const mark = added
            .map(({ role, name }) => `${role}|${name.replace(/\d+/g, '#')}`)
            .slice(0, 12)
            .join('¦');
          if (added.length >= 2 && !overlaysSeen.has(mark)) {
            overlaysSeen.add(mark);
            queue.push({
              at: screen.at,
              presses: [...screen.presses, control.key],
              known: before,
              label: `${screen.label} › ${entry.name}`,
              depth: screen.depth + 1
            });
          }
        }
      }
    } catch (error) {
      entry.result = 'could not press';
      entry.problems = [error.message.split('\n')[0].slice(0, 200)];
      await fresh();
    }
  }
  try {
    await open(screen);
    await page.evaluate((boxes) => {
      const host = document.querySelector('[data-bench]').getBoundingClientRect();
      for (const [x, y, w, h] of boxes) {
        const frame = document.createElement('div');
        frame.style.cssText = `position:fixed;left:${x - 2}px;top:${y - 2}px;width:${w + 4}px;height:${h + 4}px;border:2px solid red;border-radius:4px;z-index:99999;pointer-events:none`;
        if (y < host.bottom) document.body.append(frame);
      }
    }, dead);
    report.picture = `${String(screens.length).padStart(2, '0')}.png`;
    await page.screenshot({ path: path.join(OUT, report.picture) });
    await page.evaluate(() =>
      document.querySelectorAll('body > div[style*="2px solid red"]').forEach((el) => el.remove())
    );
  } catch {
    await fresh();
  }
  const bad = report.controls.filter(({ result }) => result !== 'works' && result !== 'gone');
  console.log(
    `${screen.label}: ${report.controls.length} pressed, ${bad.length} to look at (${queue.length} screens waiting)`
  );
}
await browser.close();

const lines = [
  `# ${target}`,
  '',
  `${pressed} controls on ${screens.length} screens pressed.${
    queue.length
      ? ` Not reached: ${queue.length} more screens (${queue
          .map((s) => s.label)
          .slice(0, 12)
          .join('; ')}).`
      : ''
  }`,
  ''
];
for (const s of screens) {
  const where = s.at.url ?? `${s.at.app} ${s.at.path ?? '/'}`;
  lines.push(
    `## ${s.label}`,
    `${where}${s.presses.length ? ` after pressing ${s.presses.map((k) => `"${k.split('|')[1]}"`).join(', ')}` : ''} (${s.picture ?? 'no picture'})`
  );
  if (s.unreachable) lines.push(`- cannot be reached again: ${s.unreachable}`);
  for (const c of s.controls.filter(({ result }) => result !== 'works'))
    lines.push(
      `- **${c.result}**: ${c.role} "${c.name}" at ${c.box.join(',')}${c.toast ? ` (toast: ${c.toast})` : ''}${c.problems ? ` — ${c.problems.join(' | ')}` : ''}`
    );
  for (const c of s.controls.filter(({ marked, result }) => !marked && result === 'works'))
    lines.push(`- reacts but is no button for keyboard or screen reader: "${c.name}" at ${c.box.join(',')}`);
  if (s.look) {
    for (const t of s.look.suspicious) lines.push(`- suspicious text: "${t}"`);
    for (const t of s.look.brokenImages) lines.push(`- broken picture: ${t}`);
    for (const t of s.look.unnamed) lines.push(`- control without a name: ${t}`);
    for (const t of s.look.clipped) lines.push(`- cut off text: "${t}"`);
    if (s.look.wide) lines.push('- wider than its window (scrolls sideways)');
  }
  const works = s.controls.filter(({ result }) => result === 'works');
  if (works.length)
    lines.push(
      `- works: ${works
        .map((c) => `${c.name} → ${c.effect}`)
        .join('; ')
        .slice(0, 1800)}`
    );
  if (s.cut) lines.push('- stopped here: limit reached');
  lines.push('');
}
writeFileSync(path.join(OUT, 'report.md'), lines.join('\n'));
writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(screens, null, 1));
console.log(`report: ${path.join(OUT, 'report.md')}`);
