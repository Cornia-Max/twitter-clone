import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { mimeOf } from '@/ui/mime';
import { bearer } from './endpoints/http';
import { accountNamed, me } from './me';
import { canSee } from './repos';
import { liveRepos, repos } from './state';
import { verify } from './tokens';
import type { Unsubscribe } from '@/contracts/common';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { RepoRecord } from './types';

/**
 * Static Spaces of this world are websites with an address of their own, as on the real Hub. The page view of the
 * simulated web shows them, so what their scripts ask for goes to addresses of this world.
 */

export const staticHost = (id: string): string =>
  `${id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')}.static.hf.space`;

const isStatic = (repo: RepoRecord): boolean =>
  repo.type === 'space' && repo.meta.sdk === 'static' && !repo.disabled;

const page = (status: number, title: string, text: string): SimResponse => ({
  status,
  headers: { 'content-type': 'text/html; charset=utf-8' },
  body: `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width"><title>${title}</title></head><body style="font-family:sans-serif;text-align:center;padding:15vh 1rem"><h1>${status}</h1><p>${text}</p></body></html>`
});

function base64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** The file an address means: 'docs/' is its index.html, and the front page is what the card names. */
export function fileAt(repo: Pick<RepoRecord, 'files' | 'meta'>, pathname: string): string | undefined {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // An address with a stray % is taken as it is.
  }
  path = path.replace(/^\/+/, '');
  const entry = repo.meta.appFile ?? 'index.html';
  const wanted = path ? [path, `${path.replace(/\/$/, '')}/index.html`] : [entry];
  return wanted.find((name) => repo.files.some((file) => file.path === name));
}

export async function answerStatic(request: SimRequest): Promise<SimResponse> {
  const url = new URL(request.url);
  const repo = liveRepos().find((one) => isStatic(one) && staticHost(one.id) === url.hostname);
  // The browser of this phone is signed in; everybody else shows a token.
  const here = request.origin === 'site' || request.origin === 'app';
  const token = bearer(request) ? verify(bearer(request)) : undefined;
  const account = token ? accountNamed(token.owner) : here ? me() : null;
  if (!repo || !canSee(repo, account))
    return page(404, '404', "Sorry, we can't find the page you are looking for.");
  if (!/^(GET|HEAD)$/.test(request.method)) return page(405, '405', 'This is a static Space.');
  const path = fileAt(repo, url.pathname);
  const bytes = path && (await vfs.read(repo.volume, `/${path}`).catch(() => null));
  if (!path || !bytes) return page(404, '404', 'This Space has no such file.');
  const mime = mimeOf(path);
  const words = /^text\/|json|javascript|xml/.test(mime);
  return {
    status: 200,
    headers: {
      'content-type': words ? `${mime}; charset=utf-8` : mime,
      'access-control-allow-origin': '*',
      etag: `"${repo.head}"`
    },
    ...(request.method === 'HEAD'
      ? { body: '' }
      : words
        ? { body: new TextDecoder().decode(bytes) }
        : { body: base64(bytes), encoding: 'base64' as const })
  };
}

/** One host each: the others of *.static.hf.space are real Spaces, which the mirror shows. */
export function startStaticSpaces(): Unsubscribe {
  const open = new Map<string, Unsubscribe>();
  const sync = (): void => {
    const net = tryService('net');
    if (!net) return;
    const hosts = new Set(
      liveRepos()
        .filter(isStatic)
        .map(({ id }) => staticHost(id))
    );
    for (const [host, close] of open)
      if (!hosts.has(host)) {
        close();
        open.delete(host);
      }
    for (const host of hosts) if (!open.has(host)) open.set(host, net.handle(host, answerStatic));
  };
  const stops = [repos.subscribe(sync), bus.on('world.booted', sync)];
  sync();
  return () => {
    [...stops, ...open.values()].forEach((stop) => stop());
    open.clear();
  };
}
