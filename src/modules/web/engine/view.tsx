import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { vfs } from '@/kernel/vfs';
import { openApp, openUrl, os, toast } from '@/os/api';
import { bridge, loadDocument } from './browser';
import { fromBase64 } from './files';
import { logRuntime } from './logs';
import { hostingFor } from './resolve';
import { cookieHeader, saveCookies, saveLocal } from './storage';
import { countOwnVisit } from './visitors';
import type { DeploymentViewProps, SimRequest, SimResponse } from '@/contracts/web';

/** sessionStorage lives as long as the tab. */
const sessions = new Map<string, Record<string, string>>();

interface FrameMessage {
  mw: 1;
  type: string;
  id: number;
  url: string;
  name: string;
  title: string;
  text: string;
  level: 'info' | 'warning' | 'error';
  replace: boolean;
  state: unknown;
  delta: number;
  kind: 'local' | 'session';
  key: string | null;
  value: string | null;
  line: string;
  request: Partial<SimRequest> & { url: string };
}

interface Doc {
  key: number;
  srcdoc: string;
}

let documents = 0;

async function saveDownload(url: string, name: string, response?: SimResponse): Promise<void> {
  const file = decodeURIComponent(name || new URL(url).pathname.split('/').pop() || 'download').replace(
    /[/\\]/g,
    '_'
  );
  let bytes: Uint8Array | string;
  if (response) bytes = response.encoding === 'base64' ? fromBase64(response.body) : response.body;
  else if (url.startsWith('data:')) bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  else return toast("Can't download file");
  await vfs.write('phone', `/Download/${file}`, bytes);
  toast(`${file} downloaded`);
}

/**
 * Shows any page served by the simulated network: the player's deployments, hosts other modules answer, and the host's
 * own error pages. The frame never gets an origin, so nothing in it can reach the world's data.
 */
export function DeploymentView({ url, onNavigate, onTitle, onGo }: DeploymentViewProps): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [loading, setLoading] = useState(true);
  const dark = os.use((s) => s.theme) === 'dark';
  /** Addresses the current document moved to by itself (pushState, #hash), with their state. */
  const entries = useRef(new Map<string, unknown>());
  const shown = useRef('');
  const referrer = useRef('');
  const flight = useRef(0);
  const hops = useRef(0);
  const aborts = useRef(new Map<number, { aborted: boolean }>());
  const handlers = useRef({ onNavigate, onTitle, onGo });
  useEffect(() => {
    handlers.current = { onNavigate, onTitle, onGo };
  });

  const log = (level: FrameMessage['level'], message: string): void => {
    const page = new URL(shown.current || url);
    const hosting = hostingFor(page.hostname);
    if (!hosting?.deployment) return;
    logRuntime(hosting.project.id, {
      level,
      source: 'browser',
      path: page.pathname,
      message,
      deploymentId: hosting.deployment.id
    });
  };

  const load = async (request: Partial<SimRequest> & { url: string }): Promise<void> => {
    const mine = ++flight.current;
    setLoading(true);
    shown.current = request.url;
    const { origin } = new URL(request.url);
    const problems: string[] = [];
    const loaded = await loadDocument(request, {
      referrer: referrer.current,
      session: sessions.get(origin),
      state: entries.current.get(request.url),
      hops: hops.current,
      onProblem: (message) => problems.push(message)
    });
    if (mine !== flight.current) return;
    setLoading(false);
    if (loaded.kind === 'redirect') {
      hops.current++;
      if (loaded.url === request.url) return load({ url: loaded.url });
      shown.current = '';
      return handlers.current.onNavigate(loaded.url, { replace: request.method !== 'POST' });
    }
    if (loaded.kind === 'download') return void saveDownload(loaded.url, '', loaded.response);
    hops.current = 0;
    if (loaded.status >= 200 && loaded.status < 300) countOwnVisit(new URL(loaded.url));
    for (const problem of problems) log('error', problem);
    referrer.current = loaded.url;
    entries.current = new Map([[loaded.url, null]]);
    for (const abort of aborts.current.values()) abort.aborted = true;
    aborts.current.clear();
    setDoc({ key: ++documents, srcdoc: loaded.srcdoc });
    handlers.current.onTitle?.(loaded.title || new URL(loaded.url).host);
    // A submitted form moves the address bar to where it was sent.
    if (request.method === 'POST') handlers.current.onNavigate(loaded.url);
  };

  const post = (message: Record<string, unknown>): void =>
    frame.current?.contentWindow?.postMessage({ mw: 1, ...message }, '*');

  useEffect(() => {
    if (shown.current === url) return;
    if (entries.current.has(url)) {
      // Back or Forward within a single-page app: the document stays.
      shown.current = url;
      return post({ type: 'popstate', url, state: entries.current.get(url) });
    }
    void load({ url });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => {
    const listen = (event: MessageEvent<FrameMessage>): void => {
      if (event.source !== frame.current?.contentWindow || event.data?.mw !== 1) return;
      const message = event.data;
      const page = new URL(shown.current);
      switch (message.type) {
        case 'navigate':
          if (/^(mailto|tel|sms):/.test(message.url)) return openContact(message.url);
          if (/^https?:/.test(message.url))
            handlers.current.onNavigate(message.url, { replace: message.replace });
          return;
        case 'open':
          if (/^(mailto|tel|sms):/.test(message.url)) return openContact(message.url);
          if (/^https?:/.test(message.url)) openUrl(message.url, { newTab: true });
          return;
        case 'history':
          entries.current.set(message.url, message.state);
          if (message.url === shown.current) return;
          shown.current = message.url;
          return handlers.current.onNavigate(message.url, { replace: message.replace });
        case 'go':
          return step(message.delta);
        case 'reload':
          return void load({ url: shown.current });
        case 'submit':
          return void load(message.request);
        case 'title':
          return handlers.current.onTitle?.(message.title || page.host);
        case 'log':
          return log(message.level, message.text);
        case 'storage':
          if (message.kind === 'local') return saveLocal(page.origin, message.key, message.value);
          {
            const data = { ...sessions.get(page.origin) };
            if (message.key === null) return void sessions.delete(page.origin);
            if (message.value === null) delete data[message.key];
            else data[message.key] = message.value;
            sessions.set(page.origin, data);
          }
          return;
        case 'cookie':
          return saveCookies(page.hostname, [message.line], true);
        case 'download':
          return void saveDownload(message.url, message.name);
        case 'abort': {
          const abort = aborts.current.get(message.id);
          if (abort) abort.aborted = true;
          return;
        }
        case 'fetch': {
          const abort = { aborted: false };
          aborts.current.set(message.id, abort);
          return void bridge(message.id, message.request, page.href, post, abort).finally(() => {
            aborts.current.delete(message.id);
            post({ type: 'cookies', cookies: cookieHeader(page.hostname, page.pathname, { script: true }) });
          });
        }
      }
    };
    /** The tab owns the history; without one, step through what this document did itself. */
    const step = (delta: number): void => {
      if (handlers.current.onGo) return handlers.current.onGo(delta);
      const list = [...entries.current.keys()];
      const target = list[list.indexOf(shown.current) + delta];
      if (target) handlers.current.onNavigate(target, { replace: true });
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className='relative h-full w-full overflow-hidden bg-white'>
      {doc && (
        <iframe
          key={doc.key}
          ref={frame}
          title={new URL(url).host}
          srcDoc={doc.srcdoc}
          sandbox='allow-scripts allow-forms allow-modals allow-popups'
          referrerPolicy='no-referrer'
          style={{ colorScheme: dark ? 'dark' : 'light' }}
          className={cn('h-full w-full border-0', loading && 'pointer-events-none')}
        />
      )}
    </div>
  );
}

/** mailto: opens Gmail's composer with the fields filled in; numbers go to the dialler or Messages. */
function openContact(url: string): void {
  const [address, query] = url.replace(/^\w+:/, '').split('?');
  const to = decodeURIComponent(address);
  if (url.startsWith('tel:')) return openApp('phone', `/dial?number=${encodeURIComponent(to)}`);
  if (url.startsWith('sms:')) return openApp('messages', `/new?to=${encodeURIComponent(to)}`);
  const fields = new URLSearchParams(query);
  fields.set('to', to);
  openApp('gmail', `/compose?${fields}`);
}
