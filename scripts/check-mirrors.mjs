#!/usr/bin/env node
/**
 * Calls every /api/mirror route once, in parallel, and prints what came back:
 *   node scripts/check-mirrors.mjs [base url] [only]     e.g. node scripts/check-mirrors.mjs http://localhost:3100 hf/
 * A host that is blocked or throttled on this network shows as FAIL with the reason; the game then uses what it
 * remembers from last time.
 */
const [base = 'http://localhost:3100', only = ''] = process.argv.slice(2);

const count = (what) => (data) => {
  const first = data[0] ?? {};
  const sample = what === 'posts' ? first.text : (first.title ?? first.name ?? first.id ?? first.path);
  return `${data.length} ${what}; ${sample}`;
};

const CHECKS = [
  [
    'x/profile',
    { handle: 'AnthropicAI' },
    (p) =>
      `${p.name} ${p.verified} ${p.followers} followers, ${p.latest.length} posts, banner ${!!p.bannerUrl}; ${p.latest[0]?.text}`
  ],
  ['x/post', { id: '20' }, (p) => `@${p.handle}: ${p.text} (${p.likes} likes)`],
  ['x/replies', { id: '20' }, count('posts')],
  ['x/search', { q: 'anthropic' }, (d) => `${d.length} posts (needs the player's own X token)`],
  ['trends', { country: 'US' }, count('trends')],
  ['news', {}, count('stories')],
  [
    'news',
    { topic: 'technology' },
    (d) =>
      `${d.length} stories, ${d.filter((n) => n.imageUrl).length} with image, ${new Set(d.map((n) => n.source)).size} sources; ${d[0]?.title}`
  ],
  ['news', { query: 'anthropic' }, count('stories')],
  ['hackernews', { kind: 'top' }, count('stories')],
  ['search', { q: 'fine tune llama with lora' }, count('results')],
  [
    'article',
    { url: 'https://en.wikipedia.org/wiki/LoRa' },
    (a) => `${a.title}: ${a.text.length} chars, image ${!!a.heroImage}`
  ],
  ['raw', { url: 'https://example.com/' }, (r) => `${r.status} ${r.contentType}, ${r.body.length} chars`],
  ['suggest', { q: 'weather' }, (d) => d.join(', ')],
  ['wiki/search', { q: 'graphics processing unit', limit: '5' }, count('pages')],
  ['wiki/summary', { title: 'Anthropic' }, (w) => w.extract],
  ['images', { q: 'data center', limit: '8' }, (d) => `${d.length} images; ${d[0]?.title} (${d[0]?.credit})`],
  ['hf/list', { type: 'models' }, count('models')],
  ['hf/list', { type: 'datasets', search: 'code' }, count('datasets')],
  ['hf/list', { type: 'spaces' }, count('spaces')],
  [
    'hf/repo',
    { type: 'models', id: 'Qwen/Qwen2.5-0.5B-Instruct' },
    (r) => `${r.id} ${r.license} ${r.params} params, ${r.siblings.length} files, base ${r.baseModel}`
  ],
  ['hf/readme', { type: 'models', id: 'Qwen/Qwen2.5-0.5B-Instruct' }, (t) => `${t.length} chars`],
  ['hf/owner', { name: 'Qwen' }, (o) => `${o.fullname}: ${o.numModels} models, ${o.numFollowers} followers`],
  [
    'hf/rows',
    { id: 'tatsu-lab/alpaca', limit: '150' },
    (r) => `${r.rows.length} of ${r.numRows} rows, ${r.numBytes} bytes; ${JSON.stringify(r.rows[0])}`
  ],
  ['hf/papers', {}, count('papers')],
  [
    'models',
    {},
    (d) =>
      `${d.length} models, ${JSON.stringify(d).length} bytes; ${d[0]?.vendor} ${d[0]?.name} $${d[0]?.inputPerMUsd}/$${d[0]?.outputPerMUsd}`
  ],
  [
    'gpus',
    {},
    (d) =>
      `${d.length} GPUs; ${d
        .filter((g) => /4090|H100/.test(g.name))
        .map((g) => `${g.name} $${g.secureUsd}`)
        .join(', ')}`
  ],
  ['github/repo', { repo: 'karpathy/nanoGPT' }, (r) => `${r.fullName} ${r.stars} stars`],
  ['github/tree', { repo: 'karpathy/nanoGPT' }, count('files')],
  [
    'weather',
    { lat: '40.71', lon: '-74.01' },
    (w) => `${w.tempC} °C, code ${w.code}, ${w.hourly.length} h, ${w.daily.length} d`
  ],
  ['hazards', { lat: '35.68', lon: '139.69' }, count('hazards')],
  ['geo/reverse', { lat: '52.52', lon: '13.40' }, (g) => `${g.city}, ${g.country} (${g.timezone})`],
  [
    'geo/search',
    { q: 'Portland, Oregon' },
    (d) => `${d.length} places; ${d[0]?.city}, ${d[0]?.region} (${d[0]?.timezone})`
  ],
  ['domain', { name: 'anthropic.com' }, (d) => `${d.name} registered ${d.registered} at ${d.registrar}`],
  ['domain', { name: 'a-name-nobody-would-take-7731.ai' }, (d) => `${d.name} registered ${d.registered}`],
  ['favicon', { domain: 'anthropic.com', size: '64' }, null],
  ['page', { url: 'https://example.com/' }, null],
  ['page', { url: 'http://169.254.169.254/latest/meta-data/' }, null]
];

const oneLine = (text) => String(text).replace(/\s+/g, ' ').slice(0, 110);

async function check([name, query, describe]) {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const url = `${base}/api/mirror/${name}?${new URLSearchParams(query)}`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
    if (!describe) {
      const body = Buffer.from(await response.arrayBuffer());
      const [, title = ''] = /<title>([^<]*)/.exec(body.toString('utf8')) ?? [];
      const [, code = ''] = /<code>([^<]*)/.exec(body.toString('utf8')) ?? [];
      const type = response.headers.get('content-type');
      return [response.ok, response.status, elapsed(), `${type} ${body.length} bytes ${title} ${code}`];
    }
    const data = await response.json();
    if (!response.ok) return [false, response.status, elapsed(), data.error];
    const stale = response.headers.get('x-mirror-stale') ? '(old answer) ' : '';
    return [true, response.status, elapsed(), stale + (data === null ? 'null' : oneLine(describe(data)))];
  } catch (error) {
    return [false, '-', elapsed(), error.message];
  }
}

const wanted = CHECKS.filter(([name]) => name.startsWith(only));
const results = await Promise.all(wanted.map(check));
for (const [i, [ok, status, ms, sample]] of results.entries()) {
  const [name, query] = wanted[i];
  const label = `${name} ${Object.values(query).join(' ')}`.slice(0, 44).padEnd(45);
  console.log(
    `${ok ? ' ok ' : 'FAIL'} ${label} ${String(status).padEnd(4)} ${String(ms).padStart(6)} ms  ${sample}`
  );
}
const failed = results.filter(([ok]) => !ok).length;
console.log(`\n${results.length - failed} of ${results.length} answered`);
process.exitCode = failed === results.length ? 1 : 0;
