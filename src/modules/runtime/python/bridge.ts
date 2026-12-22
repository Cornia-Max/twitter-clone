import { toBase64 } from './bytes';
import type { FileEntry, ToWorker } from './protocol';

/**
 * The way to a worker that cannot pause Python. It asks with synchronous requests, which public/py/sw.js forwards here;
 * messages that wait for the worker travel back with the answers.
 */
interface Endpoint {
  /** Takes the call and resolves with the reply as JSON text. */
  answer: (name: string, payload: string) => Promise<string>;
  /** Each with the call whose reply carried it: a later call proves that the reply arrived. */
  controls: { message: ToWorker; sentWith?: number }[];
  replies: Map<number, Promise<string>>;
}

const endpoints = new Map<string, Endpoint>();
let registration: Promise<ServiceWorkerRegistration> | undefined;

export function prepareBridge(): Promise<ServiceWorkerRegistration> {
  registration ??= (async () => {
    const made = await navigator.serviceWorker.register('/py/sw.js', { scope: '/py/' });
    navigator.serviceWorker.addEventListener('message', ({ data, source }: MessageEvent) => {
      const message = data as { type?: string; sid: string; id: number; body: string };
      if (message.type === 'python-call') void answer(message, source as ServiceWorker | null);
    });
    navigator.serviceWorker.startMessages();
    const starting = made.installing ?? made.waiting;
    if (!made.active && starting)
      await new Promise<void>((resolve) =>
        starting.addEventListener('statechange', () => starting.state === 'activated' && resolve())
      );
    return made;
  })();
  return registration;
}

async function answer(
  { sid, id, body }: { sid: string; id: number; body: string },
  source: ServiceWorker | null
): Promise<void> {
  const endpoint = endpoints.get(sid);
  if (!endpoint) return;
  let reply = endpoint.replies.get(id);
  if (!reply) {
    const { name, payload } = JSON.parse(body || '{"name":"control","payload":null}') as {
      name: string;
      payload: string;
    };
    reply = name === 'control' ? Promise.resolve('{}') : endpoint.answer(name, payload);
    endpoint.replies.set(id, reply);
    endpoint.replies.delete(id - 2);
  }
  const text = await reply;
  endpoint.controls = endpoint.controls.filter((c) => c.sentWith === undefined || c.sentWith === id);
  const pending = [...endpoint.controls];
  for (const control of pending) control.sentWith = id;
  const controls = await Promise.all(pending.map((c) => asText(c.message)));
  source?.postMessage({
    type: 'python-reply',
    sid,
    id,
    text: JSON.stringify({ controls, reply: text })
  });
}

const asText = async (message: ToWorker): Promise<ToWorker> =>
  message.type !== 'files'
    ? message
    : {
        ...message,
        entries: await Promise.all(
          message.entries.map(async ({ data, blob, ...entry }): Promise<FileEntry> => {
            const bytes = data ?? (blob && new Uint8Array(await blob.arrayBuffer()));
            return bytes ? { ...entry, base64: toBase64(bytes) } : entry;
          })
        )
      };

export function openEndpoint(
  sid: string,
  handler: Endpoint['answer']
): { send(message: ToWorker): void; close(): void } {
  const endpoint: Endpoint = { answer: handler, controls: [], replies: new Map() };
  endpoints.set(sid, endpoint);
  return {
    send: (message) => {
      endpoint.controls.push({ message });
      if (endpoint.controls.length > 500) endpoint.controls.shift();
    },
    close: () => void endpoints.delete(sid)
  };
}
