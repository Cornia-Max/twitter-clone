import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { dirname, normalizePath, vfs } from '@/kernel/vfs';
import { mimeOf, readBody } from '../files';
import { netFailure } from '../net';
import { parseHtaccess, rewrite } from './htaccess';
import { accountAt, accounts, certificateOf, hostedLogs, siteOf, stageOf } from './state';
import type { Request, Settings, Site } from './htaccess';
import type { HostedDomain, HostingAccount } from './state';
import type { SimRequest, SimResponse } from '@/contracts/web';

/** The web server of a shared host: finds the account by the name that was asked for and answers from its folder. */

const INDEX = ['index.php', 'index.html', 'index.htm', 'default.html', 'default.htm'];

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const html = (status: number, body: string, headers: Record<string, string> = {}): SimResponse => ({
  status,
  headers: { server: 'LiteSpeed', 'content-type': 'text/html; charset=utf-8', ...headers },
  body
});

const REASONS: Record<number, [string, string]> = {
  401: ['Unauthorized', 'Proper authorization is required to access this resource!'],
  403: ['Forbidden', 'Access to this resource on the server is denied!'],
  404: ['Not Found', 'The resource requested could not be found on this server!'],
  405: ['Method Not Allowed', 'This type request is not allowed!'],
  410: ['Gone', 'The resource is no longer available on this server!'],
  500: ['Internal Server Error', 'An internal server error has occurred.'],
  503: ['Service Unavailable', 'The server is temporarily busy, try again later!'],
  508: [
    'Resource Limit Is Reached',
    'The website is temporarily unable to service your request as it exceeded resource limit. Please try again later.'
  ]
};

export function errorPage(status: number): SimResponse {
  const [name, text] = REASONS[status] ?? ['Error', 'The request could not be answered.'];
  return html(
    status,
    `<!DOCTYPE html>
<html style="height:100%">
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" >
<title> ${status} ${name}
</title><style>@media (prefers-color-scheme:dark){body{background-color:#000!important}}</style></head>
<body style="color: #444; margin:0;font: normal 14px/20px Arial, Helvetica, sans-serif; height:100%; background-color: #fff;">
<div style="height:auto; min-height:100%; "><div style="text-align: center; width:800px; max-width:92%; margin-left: -400px; position:absolute; top: 30%; left:50%;" class="b">
<h1 style="margin:0; font-size:150px; line-height:150px; font-weight:bold;">${status}</h1>
<h2 style="margin-top:20px;font-size: 30px;">${name}
</h2>
<p>${text}</p>
</div></div><style>@media(max-width:860px){.b{margin-left:0!important;left:4%!important}.b h1{font-size:96px!important;line-height:104px!important}}</style></body></html>`
  );
}

const suspendedPage = (): SimResponse =>
  html(
    200,
    `<!DOCTYPE html><html><head><title>Account Suspended</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font-family:Arial,Helvetica,sans-serif;background:#ff9900;color:#fff;margin:0}main{max-width:760px;margin:0 auto;padding:18vh 24px;text-align:center}h1{font-size:42px;font-weight:300;margin:0 0 20px}p{font-size:18px;line-height:1.6}a{color:#fff}</style></head><body><main><svg width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.4"><circle cx="12" cy="12" r="10"/><path d="M12 6.5v7M12 16.5v.6"/></svg><h1>Account Suspended</h1><p>This Account has been suspended.<br>Contact your hosting provider for more information.</p></main></body></html>`
  );

/** cPanel's page for a name that reaches a server where nobody has added it. */
const defaultPage = (host: string): SimResponse =>
  html(
    404,
    `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Default Web Site Page</title><style>body{font-family:"Helvetica Neue",Arial,sans-serif;background:#fff;color:#2F3230;margin:0;font-size:16px;line-height:1.5}main{max-width:880px;margin:0 auto;padding:48px 24px}h1{color:#f36f21;font-size:56px;margin:0 0 8px;line-height:1}h2{font-weight:400;font-size:20px;margin:0 0 28px}li{margin:0 0 12px}a{color:#428bca}</style></head><body><main><h1>SORRY!</h1><h2>If you are the owner of this website, please contact your hosting provider: <a href="mailto:webmaster@${escape(host)}">webmaster@${escape(host)}</a></h2><p>It is possible you have reached this page because:</p><ul><li><b>The IP address has changed.</b><br>The IP address for this domain may have changed recently. Check your DNS settings to verify that the domain is set up correctly.</li><li><b>There has been a server misconfiguration.</b><br>Please verify that your hosting provider has the correct IP address configured for your domain.</li><li><b>The site may have moved to a different server.</b><br>The URL for this domain may have changed or the hosting provider may have moved the account.</li></ul></main></body></html>`
  );

const day = (at: number): string => {
  const d = new Date(at);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
};
const size = (bytes: number): string =>
  bytes >= 1_048_576
    ? `${Math.round(bytes / 1_048_576)}M`
    : bytes >= 1024
      ? `${Math.round(bytes / 1024)}k`
      : String(bytes);

async function listing(volume: string, folder: string, path: string): Promise<SimResponse> {
  const here = path.endsWith('/') ? path : `${path}/`;
  const rows = (await vfs.list(volume, folder))
    .filter(({ name }) => !name.startsWith('.'))
    .map(
      (entry) =>
        `<tr><td><a href="${escape(here + encodeURIComponent(entry.name))}${entry.type === 'dir' ? '/' : ''}">${escape(entry.name)}${entry.type === 'dir' ? '/' : ''}</a></td><td>${day(entry.mtime)}</td><td>${entry.type === 'dir' ? '-' : size(entry.size)}</td></tr>`
    )
    .join('');
  return html(
    200,
    `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Index of ${escape(here)}</title><style>body{font-family:Arial,sans-serif;margin:24px;color:#222}h1{font-size:24px}table{border-collapse:collapse}td,th{padding:5px 28px 5px 0;text-align:left;font-size:14px}a{color:#0645ad;text-decoration:none}hr{border:0;border-top:1px solid #ccc}</style></head><body><h1>Index of ${escape(here)}</h1><hr><table><tr><th>Name</th><th>Last Modified</th><th>Size</th></tr>${here === '/' ? '' : '<tr><td><a href="../">Parent Directory</a></td><td></td><td></td></tr>'}${rows}</table><hr><i style="font-size:12px;color:#777">Proudly Served by LiteSpeed Web Server at ${escape(path)} Port 443</i></body></html>`
  );
}

/** Others may read the file: what a web server on a shared host needs. */
const readable = (account: HostingAccount, path: string, dir: boolean): boolean => {
  const mode = account.modes[path] ?? (dir ? 0o755 : 0o644);
  return dir ? !!(mode & 0o005) || !!(mode & 0o050) : !!(mode & 0o004);
};

const parsed = new Map<string, Settings>();
async function settingsFor(volume: string, root: string, path: string): Promise<Settings[]> {
  const parts = path.split('/').filter(Boolean);
  const out: Settings[] = [];
  for (let i = 0; i <= parts.length; i++) {
    const dir = `/${parts.slice(0, i).join('/')}`;
    const file = normalizePath(`${root}${dir}/.htaccess`);
    const stat = await vfs.stat(volume, file);
    if (stat?.type !== 'file') continue;
    const key = `${volume}:${file}:${stat.mtime}:${stat.size}:${dir}`;
    let settings = parsed.get(key);
    if (!settings) {
      settings = parseHtaccess(await vfs.readText(volume, file), dir);
      if (parsed.size > 200) parsed.clear();
      parsed.set(key, settings);
    }
    out.push(settings);
  }
  return out;
}

const addressOf = (request: SimRequest): string => {
  if (request.origin !== 'visitor') return '203.0.113.24';
  const r = rng(`visitor:${Math.floor(clock.now() / 60_000)}`);
  return `${r.int(11, 210)}.${r.int(0, 254)}.${r.int(0, 254)}.${r.int(1, 254)}`;
};

export function logError(account: HostingAccount, host: string, text: string): void {
  hostedLogs.set((s) => {
    const list = (s.errors[account.id] ??= []);
    list.push({ at: clock.now(), host, text });
    if (list.length > 500) list.splice(0, 200);
  });
}

function log(account: HostingAccount, request: SimRequest, ip: string, response: SimResponse): void {
  const url = new URL(request.url);
  const headers = lower(request.headers);
  hostedLogs.set((s) => {
    const list = (s.hits[account.id] ??= []);
    list.push({
      at: clock.now(),
      host: url.hostname,
      ip,
      method: request.method,
      path: url.pathname + url.search,
      status: response.status,
      bytes: response.encoding === 'base64' ? Math.floor(response.body.length * 0.75) : response.body.length,
      referer: headers.referer ?? '',
      agent:
        headers['user-agent'] ??
        'Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36'
    });
    if (list.length > 800) list.splice(0, 300);
  });
}

const lower = (headers: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));

/** The answer of the server at `ip`. */
export async function answerAt(ip: string, request: SimRequest): Promise<SimResponse> {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const https = url.protocol === 'https:';
  const account = accountAt(host, [ip]);
  if (!account) {
    // The bare address, or a name nobody added in cPanel.
    if (https && host !== ip && !accounts().some((a) => a.server === host))
      throw netFailure('CERT_HAS_EXPIRED', host);
    return defaultPage(host);
  }
  const stage = stageOf(account);
  if (stage === 'installing') return defaultPage(host);
  if (
    https &&
    certificateOf(account, host).kind !== 'valid' &&
    /^(function|terminal)$/.test(request.origin ?? '')
  )
    throw netFailure('CERT_HAS_EXPIRED', host);
  if (stage === 'suspended' || stage === 'expired') return suspendedPage();
  const from = addressOf(request);
  const site = siteOf(account, host)!;
  const response = await answer(account, site, request, url, from);
  if (request.method === 'HEAD') response.body = '';
  log(account, request, from, response);
  return response;
}

async function answer(
  account: HostingAccount,
  site: HostedDomain,
  request: SimRequest,
  url: URL,
  ip: string
): Promise<SimResponse> {
  const { volume } = account;
  const https = url.protocol === 'https:';
  let path: string;
  try {
    path = normalizePath(decodeURIComponent(url.pathname)) + (/.\/$/.test(url.pathname) ? '/' : '');
  } catch {
    return errorPage(404);
  }
  const door = /^\/(cpanel|webmail|controlpanel|securecontrolpanel)\/?$/.exec(path)?.[1];
  if (door)
    return html(301, '', {
      location: `https://${account.server}:${door === 'webmail' ? 2096 : 2083}/`
    });
  if (site.redirect)
    return html(site.redirect.code, '', {
      location: `${site.redirect.to.replace(/\/$/, '')}${url.pathname}${url.search}`
    });
  if (site.forceHttps && !https)
    return html(301, '', { location: `https://${url.host}${url.pathname}${url.search}` });

  const root = site.root;
  if (!(await vfs.exists(volume, root))) return errorPage(404);
  const at = (inside: string): string => normalizePath(`${root}${inside}`);
  const type = async (inside: string): Promise<'file' | 'dir' | null> =>
    (await vfs.stat(volume, at(inside)))?.type ?? null;
  const disk: Site = {
    documentRoot: `/home/${account.username}${root}`,
    isFile: async (p) => (await type(p)) === 'file',
    isDir: async (p) => (await type(p)) === 'dir'
  };

  const settings = await settingsFor(volume, root, (await disk.isDir(path)) ? path : dirname(path));
  const fail = async (status: number, why?: string): Promise<SimResponse> => {
    if (why) logError(account, url.hostname, why);
    const page = settings.findLast((s) => s.errors[status])?.errors[status];
    if (page?.startsWith('/')) {
      if (await disk.isFile(page)) {
        const { body, encoding } = await readBody(volume, at(page));
        return { ...html(status, body, { 'content-type': mimeOf(page) }), encoding };
      }
    } else if (page && /^https?:/.test(page)) return html(302, '', { location: page });
    else if (page) return html(status, page.replace(/^"/, ''));
    // The file name everybody uses, which cPanel's own error page editor writes.
    if (await disk.isFile(`/${status}.shtml`))
      return html(status, await vfs.readText(volume, at(`/${status}.shtml`)));
    return errorPage(status);
  };

  const broken = settings.find(({ invalid }) => invalid);
  if (broken)
    return fail(
      500,
      `${disk.documentRoot}${broken.dir === '/' ? '' : broken.dir}/.htaccess: Invalid command '${broken.invalid}', perhaps misspelled or defined by a module not included in the server configuration`
    );

  let query = url.search.slice(1);
  const asked: Request = {
    method: request.method,
    host: url.host,
    https,
    path,
    query,
    headers: lower(request.headers),
    ip
  };
  for (const one of settings)
    if (one.redirects.length || one === settings.findLast((s) => s.engine)) {
      const outcome = await rewrite(one, { ...asked, path, query }, disk);
      if (outcome.kind === 'error') return fail(outcome.status, outcome.why);
      if (outcome.kind === 'redirect') return html(outcome.status, '', { location: outcome.to });
      ({ path, query } = outcome);
    }

  const file = path;
  let found = await type(path);
  if (found === 'dir') {
    if (!readable(account, at(path), true)) return fail(403);
    if (!path.endsWith('/') && path !== '/')
      return html(301, '', { location: `${url.pathname}/${url.search}` });
    const names = settings.findLast((s) => s.index)?.index ?? INDEX;
    let index: string | undefined;
    for (const name of names)
      if (await disk.isFile(`${path}/${name}`)) {
        index = normalizePath(`${path}/${name}`);
        break;
      }
    if (!index) {
      if (settings.findLast((s) => s.listing !== undefined)?.listing === false) return fail(403);
      return listing(volume, at(path), path);
    }
    path = index;
    found = 'file';
  }
  if (found !== 'file') return fail(404, `File does not exist: ${disk.documentRoot}${file}`);
  const name = path.slice(path.lastIndexOf('/') + 1);
  const locked = settings.some((s) => s.denied.some((d) => d === true || d.test(name)));
  if (locked || /^\.ht/.test(name))
    return fail(403, `client denied by server configuration: ${disk.documentRoot}${path}`);
  if (!readable(account, at(path), false))
    return fail(
      403,
      `(13)Permission denied: file permissions deny server access: ${disk.documentRoot}${path}`
    );

  const extra: Record<string, string> = {};
  for (const s of settings)
    for (const header of s.headers)
      if (!header.files || header.files.test(name)) extra[header.name] = header.value;

  if (/\.(php\d?|phtml)$/i.test(name)) {
    const { runPhp } = await import('./php');
    return runPhp({ account, site, request, url, path, query, root, ip, extra, fail });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS') return fail(405);
  const stat = await vfs.stat(volume, at(path));
  const { body, encoding } = await readBody(volume, at(path));
  const ending = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const own = settings.findLast((s) => s.types[ending])?.types[ending];
  return {
    status: 200,
    headers: {
      server: 'LiteSpeed',
      'content-type': own ?? mimeOf(path),
      'content-length': String(stat?.size ?? body.length),
      'last-modified': new Date(stat?.mtime ?? clock.now()).toUTCString(),
      'accept-ranges': 'bytes',
      ...extra
    },
    body,
    encoding
  };
}
