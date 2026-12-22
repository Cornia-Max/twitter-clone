/**
 * Lets Python workers wait for the page in browsers without WebAssembly stack switching. A worker sends a synchronous
 * request to bridge/<session>/<call>; the page answers through messages; this script holds the request in between.
 */
const HOLD_MS = 9000;
const waiting = new Map();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const match = /\/bridge\/([^/]+)\/(\d+)$/.exec(new URL(event.request.url).pathname);
  if (match) event.respondWith(answer(event.request, match[1], Number(match[2])));
});

async function answer(request, sid, id) {
  const body = await request.text();
  const key = `${sid}/${id}`;
  const reply = new Promise((resolve) => {
    waiting.set(key, resolve);
    setTimeout(resolve, HOLD_MS, null);
  });
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const page of pages) page.postMessage({ type: 'python-call', sid, id, body });
  const text = pages.length ? await reply : null;
  waiting.delete(key);
  if (text === null) return new Response(null, { status: pages.length ? 202 : 503 });
  return new Response(text, { headers: { 'content-type': 'application/json' } });
}

self.addEventListener('message', ({ data }) => {
  if (data?.type === 'python-reply') waiting.get(`${data.sid}/${data.id}`)?.(data.text);
});
