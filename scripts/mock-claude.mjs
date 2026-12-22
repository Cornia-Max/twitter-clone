// A stand-in for the Claude API for development and tests: no key, no cost, deterministic enough to assert on.
// It implements /v1/models and /v1/messages (JSON, structured outputs, streaming, web search) and fills structured
// outputs by walking the JSON schema, so every feature gets well-formed, plausible, obviously canned answers.
//   node scripts/mock-claude.mjs [--port 8787] [--latency 150]
import { createServer } from 'node:http';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const PORT = arg('port', 8787);
const LATENCY = arg('latency', 150);

const LINES = [
  'ok but what does it cost to run',
  'this is actually pretty cool',
  'nah',
  'source?',
  'been waiting for someone to do this',
  'how is this different from the other ten of these',
  'link is broken for me',
  'the benchmarks look cherry picked ngl',
  'trying it tonight',
  'who asked',
  'my cat walked on the keyboard and shipped the same thing',
  'price?',
  'I ran it on my 3090 and it got through about half before running out of memory',
  'love the honesty in the readme',
  'mid',
  'does it work offline',
  'congrats i guess',
  "can't tell if this is satire",
  'the docs could use an example',
  'we looked at this at work and went with something else in the end',
  'cuándo sale para android',
  'wen api',
  'lol',
  'This would have saved me three weekends last year.',
  'not bad for a first try',
  'who is paying for the gpus',
  'please add a dark mode',
  "I don't get it, can someone explain",
  'subscribed',
  'hard pass until there is a real eval'
];
const NAMES = [
  'Priya Nair',
  'Tom Becker',
  'Aisha Bello',
  'Marco Ricci',
  'Hana Sato',
  'Diego Flores',
  'Zoe Clark',
  'Omar Haddad',
  'Lena Vogel',
  'Sam Okafor'
];
const PARAGRAPH =
  'The team shipped a first version this week. Early users liked the speed and complained about the setup. Pricing is not final. Several people asked for a clearer comparison with existing options, and the company said one is coming.';

let seed = 7;
const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pick = (items) => items[Math.floor(rand() * items.length)];
const fullName = () => `${pick(NAMES).split(' ')[0]} ${pick(NAMES).split(' ')[1]}`;
const int = (min, max) => Math.floor(rand() * (max - min + 1)) + min;

function stringFor(key, hint, prompt) {
  const k = key.toLowerCase();
  const range = /(\d+)\s*(?:to|-)\s*(\d+)/.exec(hint);
  if (/emoji|reaction/.test(k)) return pick(['👍', '😂', '🔥', '👀', '❤️']);
  if (/handle|username/.test(k))
    return fullName().toLowerCase().replace(/ /g, '_').slice(0, 12) + int(1, 999);
  if (/email/.test(k)) return `${fullName().toLowerCase().replace(/ /g, '.')}@example.com`;
  if (/(^|_|full|first|last|person|author|display)name|^name$|author/.test(k)) return fullName();
  if (/occupation|job|role/.test(k))
    return pick([
      'nurse on nights',
      'runs a phone repair stall',
      'second-year law student',
      'backend developer',
      'retired welder',
      'between jobs',
      'drives a delivery van',
      'teaches chemistry'
    ]);
  if (/interest|topic|hobb/.test(k))
    return pick([
      'football',
      'local AI models',
      'sourdough',
      'old synthesizers',
      'chess openings',
      'bus routes',
      'GPU prices',
      'gardening',
      'crime podcasts',
      'trail running'
    ]);
  if (/voice|style|tone/.test(k))
    return pick([
      'short, lower case, no full stops',
      'complete sentences, dry',
      'asks more than it says',
      'many commas and a joke at the end'
    ]);
  if (/url|link|website/.test(k)) return 'https://example.com/story';
  if (/date|time/.test(k)) return new Date().toISOString();
  if (/color|colour/.test(k)) return pick(['#1d9bf0', '#635bff', '#00a86b', '#e4572e']);
  if (/svg/.test(k))
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450"><rect width="800" height="450" fill="#101828"/><circle cx="400" cy="225" r="120" fill="#d97757"/><text x="400" y="420" fill="#fff" font-size="28" text-anchor="middle" font-family="sans-serif">mock illustration</text></svg>`;
  if (/title|headline|subject/.test(k))
    return pick([
      'A small team ships a surprisingly quick model',
      'What the new pricing means for builders',
      'Outage report: what happened on Tuesday',
      'Notes from the first week'
    ]);
  if (/summary|description|bio|about/.test(k))
    return pick([
      'Builds things, breaks things.',
      'A short, factual summary of what happened and why it matters.',
      'Runs evals for fun.'
    ]);
  if (/body|article|content|html|markdown|letter|letter|essay/.test(k)) return `${PARAGRAPH}\n\n${PARAGRAPH}`;
  if (/city|location/.test(k)) return pick(['Austin, TX', 'Lagos', 'Berlin', 'Toronto']);
  if (/reason|memory|note|why/.test(k)) return 'They were polite and had a concrete question.';
  if (range && Number(range[2]) > 200) return PARAGRAPH;
  void prompt;
  return pick(LINES);
}

function numberFor(key, hint, integer) {
  const range = /(-?\d+(?:\.\d+)?)\s*(?:to|\.\.|-)\s*(-?\d+(?:\.\d+)?)/.exec(hint);
  const k = key.toLowerCase();
  let [min, max] = range ? [Number(range[1]), Number(range[2])] : [0, 10];
  if (!range) {
    if (/probab|chance|ratio|share|score01|fraction/.test(k)) [min, max] = [0, 1];
    else if (/minute|delay/.test(k)) [min, max] = [0, 3];
    else if (/price|usd|amount|cost|salary/.test(k)) [min, max] = [20, 400];
    else if (/year/.test(k)) [min, max] = [2015, 2026];
  }
  if (/delay|minutes/.test(k)) max = Math.min(max, 3);
  const value = min + rand() * (max - min);
  return integer || (Number.isInteger(min) && Number.isInteger(max) && max - min > 1)
    ? Math.round(value)
    : Number(value.toFixed(3));
}

const resolve = (schema, root) =>
  schema?.$ref
    ? schema.$ref
        .split('/')
        .slice(1)
        .reduce((node, part) => node[part], root)
    : schema;

function fake(schema, key, prompt, root, used) {
  if (schema.$ref) return fake(resolve(schema, root), key, prompt, root, used);
  if ('const' in schema) return schema.const;
  if (schema.enum) {
    // Spread references over the offered ids instead of repeating one.
    const options = schema.enum.filter((o) => o !== null);
    if (/decision/.test(key) && options.includes('reply')) return 'reply';
    const fresh = options.filter((o) => !used.has(`${key}:${o}`));
    const value = pick(fresh.length ? fresh : options);
    used.add(`${key}:${value}`);
    return value;
  }
  const union = schema.anyOf ?? schema.oneOf;
  if (union) {
    const real = union.filter((s) => s.type !== 'null');
    return real.length < union.length && rand() < 0.3
      ? null
      : fake(
          { ...pick(real), description: schema.description ?? real[0].description },
          key,
          prompt,
          root,
          used
        );
  }
  if (schema.allOf) return Object.assign({}, ...schema.allOf.map((s) => fake(s, key, prompt, root, used)));
  const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== 'null') : schema.type;
  const hint = schema.description ?? '';
  if (type === 'object')
    return Object.fromEntries(
      Object.entries(schema.properties ?? {}).map(([k, s]) => [k, fake(s, k, prompt, root, used)])
    );
  if (type === 'array') {
    const range = /(\d+)\s*(?:to|-)\s*(\d+)/.exec(hint);
    const item = resolve(schema.items, root);
    const ids =
      item?.enum ??
      Object.values(item?.properties ?? {})
        .map((p) => resolve(p, root))
        .find((p) => p.enum && p.enum.length > 6)?.enum;
    let count = range ? int(Math.max(1, Number(range[1])), Math.min(Number(range[2]), 14)) : int(2, 5);
    if (ids)
      count = /\b(everybody|everyone|each|every|all)\b/i.test(hint)
        ? ids.length
        : Math.min(count, ids.length);
    return Array.from({ length: count }, () =>
      fake(schema.items ?? {}, key.replace(/s$/, ''), prompt, root, used)
    );
  }
  if (type === 'boolean') return rand() < 0.4;
  if (type === 'integer' || type === 'number') return numberFor(key, hint, type === 'integer');
  if (type === 'null') return null;
  return stringFor(key, hint, prompt);
}

const promptText = (body) =>
  (body.messages ?? [])
    .map((m) =>
      typeof m.content === 'string' ? m.content : (m.content ?? []).map((c) => c.text ?? '').join('\n')
    )
    .join('\n');

/** A plain but valid picture: ground, one shape, the given material and the first words of the brief. */
function drawing(prompt) {
  if (/This is your picture as others see it/.test(prompt)) return 'OK';
  const [w, h] = /viewBox="0 0 (\d+) (\d+)"/.exec(prompt)?.slice(1).map(Number) ?? [1200, 675];
  const brief = /<(?:brief|announcement)>\s*([^\n<]+)/.exec(prompt)?.[1] ?? 'Mock illustration';
  const material = [...prompt.matchAll(/^ref:(\d+) \((\d+)x(\d+)\)/gm)];
  const words = brief.replace(/[<&>]/g, '').split(' ').slice(0, 7).join(' ');
  const [ground, shape] = pick([
    ['#F0EEE6', '#D97757'],
    ['#101828', '#4D6BFE'],
    ['#0B3D2E', '#F2C14E']
  ]);
  const placed = material
    .map(
      ([, n], i) =>
        `<image href="ref:${n}" x="${w * 0.55 + i * 40}" y="${h * 0.2 + i * 40}" width="${w * 0.35}" height="${h * 0.6}" preserveAspectRatio="xMidYMid meet"/>`
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><title>Mock picture: ${words}</title><rect width="${w}" height="${h}" fill="${ground}"/><circle cx="${w * 0.28}" cy="${h * 0.42}" r="${h * 0.24}" fill="${shape}"/>${placed}<text x="${w * 0.06}" y="${h * 0.86}" font-size="${h * 0.07}" font-family="serif" fill="${ground === '#F0EEE6' ? '#141413' : '#fff'}">${words}</text></svg>`;
}

function answer(body) {
  const prompt = promptText(body);
  seed = [...prompt.slice(-400)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) & 0x7fffffff;
  const schema = body.output_config?.format?.schema;
  const system = Array.isArray(body.system) ? body.system.map((s) => s.text).join('') : (body.system ?? '');
  const newest = body.messages?.at(-1)?.content;
  const text = schema
    ? JSON.stringify(fake(schema, 'root', prompt, schema, new Set()))
    : /Answer with the SVG/.test(system)
      ? drawing(typeof newest === 'string' ? newest : (newest ?? []).map((c) => c.text ?? '').join('\n'))
      : `${pick(LINES)}. ${PARAGRAPH}`;
  const content = [];
  const searching = (body.tools ?? []).some((t) => String(t.type).startsWith('web_search'));
  if (searching)
    content.push(
      { type: 'server_tool_use', id: 'srvtoolu_mock', name: 'web_search', input: { query: 'mock' } },
      {
        type: 'web_search_tool_result',
        tool_use_id: 'srvtoolu_mock',
        content: [
          {
            type: 'web_search_result',
            url: 'https://example.com/a',
            title: 'Example source',
            encrypted_content: '',
            page_age: null
          }
        ]
      }
    );
  content.push({ type: 'text', text, citations: null });
  const pictures = Array.isArray(newest) ? newest.filter((c) => c.type === 'image').length : 0;
  return {
    id: `msg_mock_${Date.now()}`,
    type: 'message',
    role: 'assistant',
    model: body.model,
    content,
    stop_reason: 'end_turn',
    stop_sequence: null,
    stop_details: null,
    usage: {
      input_tokens: Math.ceil(prompt.length / 4) + pictures * 1200,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: Math.ceil(system.length / 4),
      output_tokens: Math.ceil(text.length / 4),
      ...(searching && { server_tool_use: { web_search_requests: 1 } })
    }
  };
}

const MODELS = [
  ['claude-opus-5-6', 'Claude Opus 5.6', true],
  ['claude-sonnet-5-6', 'Claude Sonnet 5.6', true],
  ['claude-haiku-5-5', 'Claude Haiku 5.5', true],
  ['claude-haiku-4-5', 'Claude Haiku 4.5', false]
].map(([id, display_name, effort]) => ({
  type: 'model',
  id,
  display_name,
  created_at: '2026-01-01T00:00:00Z',
  max_input_tokens: 200000,
  max_tokens: 64000,
  capabilities: { effort: { supported: effort }, structured_outputs: { supported: true } }
}));

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-max-age': '7200'
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;

createServer(async (req, res) => {
  const send = (status, data) =>
    res.writeHead(status, { ...CORS, 'content-type': 'application/json' }).end(JSON.stringify(data));
  // Like the real API: echo the requested headers ('*' would not cover Authorization).
  if (req.method === 'OPTIONS')
    return res
      .writeHead(204, {
        ...CORS,
        'access-control-allow-headers': req.headers['access-control-request-headers'] ?? ''
      })
      .end();
  if (req.url === '/calls') return send(200, { calls });
  const key = req.headers.authorization?.replace(/^Bearer /, '') ?? req.headers['x-api-key'] ?? '';
  if (!key.startsWith('sk-ant-') || key.includes('invalid'))
    return send(401, {
      type: 'error',
      error: { type: 'authentication_error', message: 'invalid x-api-key' }
    });
  if (req.url.startsWith('/v1/models'))
    return send(200, { data: MODELS, has_more: false, first_id: MODELS[0].id, last_id: MODELS.at(-1).id });
  if (!req.url.startsWith('/v1/messages'))
    return send(404, { type: 'error', error: { type: 'not_found_error', message: 'not found' } });

  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  calls++;
  await sleep(LATENCY);
  const message = answer(body);
  if (!body.stream) return send(200, message);

  res.writeHead(200, { ...CORS, 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  const event = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  event('message_start', {
    message: { ...message, content: [], stop_reason: null, usage: { ...message.usage, output_tokens: 0 } }
  });
  // Only prose is watched while it is being written; structured answers need not take their time.
  const prose = !body.output_config?.format;
  for (const [index, block] of message.content.entries()) {
    const { type, text } = block;
    event('content_block_start', {
      index,
      content_block: type === 'text' ? { ...block, text: '' } : block
    });
    for (const piece of text?.match(prose ? /\S+\s*/g : /[^]{1,400}/g) ?? []) {
      event('content_block_delta', { index, delta: { type: 'text_delta', text: piece } });
      if (prose) await sleep(12);
    }
    event('content_block_stop', { index });
  }
  event('message_delta', {
    delta: { stop_reason: 'end_turn', stop_sequence: null },
    usage: { output_tokens: message.usage.output_tokens }
  });
  event('message_stop', {});
  res.end();
}).listen(PORT, () => console.log(`mock Claude on http://localhost:${PORT}`));
