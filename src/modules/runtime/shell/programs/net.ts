import { clock } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { basename } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { reason, SIGNALS } from '../host/errors';
import {
  failureCode,
  findMachine,
  isAddress,
  isListening,
  isLocal,
  lookupDns,
  request,
  resolveHost,
  roundTrip
} from '../host/network';
import { Fatal, options } from '../host/proc';
import { concat, toBytes } from '../host/streams';
import { fromBase64, toBase64 } from './text';
import { human, isBinaryContent, stamp } from './util';
import type { Proc, Program } from '../host/proc';
import type { SimResponse } from '@/contracts/web';

const REASONS: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  202: 'Accepted',
  204: 'No Content',
  206: 'Partial Content',
  301: 'Moved Permanently',
  302: 'Found',
  303: 'See Other',
  304: 'Not Modified',
  307: 'Temporary Redirect',
  308: 'Permanent Redirect',
  400: 'Bad Request',
  401: 'Unauthorized',
  402: 'Payment Required',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  410: 'Gone',
  413: 'Payload Too Large',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout'
};

export const bodyBytes = (r: SimResponse): Uint8Array =>
  r.encoding === 'base64' ? fromBase64(r.body) : toBytes(r.body);
const headerOf = (headers: Record<string, string>, name: string): string | undefined =>
  Object.entries(headers).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];

/** Runs a wait that a time limit or Ctrl-C may cut short. */
async function within<T>(p: Proc, work: Promise<T>, limitMs: number | null): Promise<T | 'timeout'> {
  if (limitMs === null) return p.race(work);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await p.race(
      Promise.race([
        work,
        new Promise<'timeout'>((resolve) => (timer = setTimeout(() => resolve('timeout'), limitMs)))
      ])
    );
  } finally {
    clearTimeout(timer);
  }
}

/* --------------------------------------------------------- curl ---------------------------------------------------- */

const METER =
  '  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current\n                                 Dload  Upload   Total   Spent    Left  Speed\n';
const amount = (n: number): string =>
  n < 100_000
    ? String(Math.round(n))
    : n < 10_240_000
      ? `${Math.round(n / 1024)}k`
      : n < 104_857_600
        ? `${(n / 1048576).toFixed(1)}M`
        : `${Math.round(n / 1048576)}M`;
const clockText = (seconds: number): string =>
  seconds < 1
    ? '--:--:--'
    : `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(Math.floor(seconds) % 60).padStart(2, '0')}`;

export const curl: Program = async (p) => {
  const { opts, all, rest } = options(
    p,
    'X:H:d:F:o:OsSLIivNfku:w:A:e:Gm:b:c:T:x:#46gqRZJjVhC:r:E:ny:Y:',
    {
      'request:': 'X',
      'header:': 'H',
      'data:': 'd',
      'data-raw:': 'raw',
      'data-binary:': 'binary',
      'data-urlencode:': 'encode',
      'json:': 'json',
      'form:': 'F',
      'output:': 'o',
      'remote-name': 'O',
      silent: 's',
      'show-error': 'S',
      location: 'L',
      head: 'I',
      include: 'i',
      verbose: 'v',
      'no-buffer': 'N',
      fail: 'f',
      'fail-with-body': 'failBody',
      insecure: 'k',
      'user:': 'u',
      'write-out:': 'w',
      'user-agent:': 'A',
      'referer:': 'e',
      get: 'G',
      'max-time:': 'm',
      'connect-timeout:': 'connect',
      'retry:': 'retry',
      'retry-delay:': 'delay',
      'cookie:': 'b',
      'cookie-jar:': 'c',
      'upload-file:': 'T',
      'proxy:': 'x',
      'progress-bar': '#',
      compressed: 'z',
      'create-dirs': 'dirs',
      'max-redirs:': 'redirs',
      'url:': 'url',
      'http1.1': 'h1',
      http2: 'h2',
      'proto:': 'proto',
      'tlsv1.2': 'tls',
      'tlsv1.3': 'tls',
      tlsv1: 'tls',
      ssl: 'tls',
      'ssl-reqd': 'tls',
      'tls-max:': 'tlsMax',
      'ciphers:': 'ciphers',
      'tls13-ciphers:': 'ciphers',
      'proto-redir:': 'proto',
      'proto-default:': 'proto',
      'retry-connrefused': 'retryAll',
      'retry-all-errors': 'retryAll',
      'retry-max-time:': 'retryFor',
      'no-progress-meter': 'quiet',
      'data-ascii:': 'd',
      'continue-at:': 'C',
      'range:': 'r',
      'limit-rate:': 'rate',
      'speed-limit:': 'Y',
      'speed-time:': 'y',
      'keepalive-time:': 'keepalive',
      'no-keepalive': 'keepalive',
      'output-dir:': 'outputDir',
      'oauth2-bearer:': 'bearer',
      'location-trusted': 'L',
      'remote-header-name': 'J',
      'remote-name-all': 'O',
      'remote-time': 'R',
      parallel: 'Z',
      globoff: 'g',
      ipv4: '4',
      ipv6: '6',
      netrc: 'n',
      'http1.0': 'h1',
      'http2-prior-knowledge': 'h2',
      http3: 'h2',
      'noproxy:': 'noproxy',
      'cacert:': 'cacert',
      'capath:': 'cacert',
      'cert:': 'E',
      'key:': 'E',
      'resolve:': 'resolve',
      'interface:': 'interface',
      'unix-socket:': 'socket',
      help: 'h',
      version: 'V'
    },
    { status: 2 }
  );
  if (opts.V)
    return p.line(
      'curl 8.5.0 (x86_64-pc-linux-gnu) libcurl/8.5.0 OpenSSL/3.0.13 zlib/1.3 brotli/1.1.0 zstd/1.5.5 libidn2/2.3.7 libssh/0.10.6/openssl/zlib nghttp2/1.59.0\nRelease-Date: 2023-12-06\nProtocols: dict file ftp ftps gopher gophers http https imap imaps ldap ldaps mqtt pop3 pop3s rtsp scp sftp smb smbs smtp smtps telnet tftp'
    );
  if (opts.h) {
    const { curlHelp } = await import('./curl-help');
    return p.line(curlHelp(rest[0]));
  }
  const urls = [...(all.url ?? []), ...rest];
  if (!urls.length)
    throw new Fatal(
      "curl: (2) no URL specified\ncurl: try 'curl --help' or 'curl --manual' for more information",
      2,
      false
    );
  const loud = !opts.s || !!opts.S;
  let status = 0;
  if (typeof opts.socket === 'string')
    throw new Fatal(
      `curl: (7) Failed to connect to ${urls[0].replace(/^\w+:\/\//, '').split(/[/:]/)[0]} port 80 after 0 ms: Couldn't connect to server`,
      7,
      false
    );

  const headers: Record<string, string> = {
    'User-Agent': typeof opts.A === 'string' ? opts.A : 'curl/8.5.0',
    Accept: '*/*'
  };
  // Body.
  const pieces: string[] = [];
  const fileText = async (value: string, strip: boolean): Promise<string> => {
    if (!value.startsWith('@')) return value;
    const text = await p.textOf(value.slice(1)).catch(() => {
      throw new Fatal(
        `option -d: error encountered when reading a file\ncurl: try 'curl --help' or 'curl --manual' for more information`,
        26
      );
    });
    return strip ? text.replace(/[\r\n]/g, '') : text;
  };
  for (const d of all.d ?? []) pieces.push(await fileText(d, true));
  for (const d of all.raw ?? []) pieces.push(d);
  for (const d of all.binary ?? []) pieces.push(await fileText(d, false));
  for (const d of all.encode ?? []) {
    const at = d.indexOf('=');
    pieces.push(
      at < 0
        ? encodeURIComponent(d)
        : `${at ? `${d.slice(0, at)}=` : ''}${encodeURIComponent(d.slice(at + 1))}`
    );
  }
  let body: string | null = pieces.length ? pieces.join('&') : null;
  let encoding: 'utf8' | 'base64' = 'utf8';
  if (body !== null && !opts.G) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (typeof opts.json === 'string') {
    body = await fileText(opts.json, false);
    headers['Content-Type'] = 'application/json';
    headers.Accept = 'application/json';
  }
  if (all.F) {
    const boundary = `------------------------${rng(String(clock.now())).int(1e8, 9e8)}${hash(all.F.join())}`;
    const parts: Uint8Array[] = [];
    for (const field of all.F) {
      const at = field.indexOf('=');
      const [name, value] = [field.slice(0, at), field.slice(at + 1)];
      const file = value.startsWith('@') ? value.slice(1).split(';')[0] : null;
      const content = file
        ? await p.fs
            .read(p.path(file))
            .catch(() =>
              Promise.reject(new Fatal('(26) Failed to open/read local data from file/application', 26))
            )
        : toBytes(value);
      parts.push(
        toBytes(
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"${file ? `; filename="${basename(file)}"\r\nContent-Type: application/octet-stream` : ''}\r\n\r\n`
        ),
        content,
        toBytes('\r\n')
      );
    }
    parts.push(toBytes(`--${boundary}--\r\n`));
    body = toBase64(concat(parts));
    encoding = 'base64';
    headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
  }
  if (typeof opts.T === 'string') {
    body = toBase64(opts.T === '-' ? await p.stdin.bytes() : await p.fs.read(p.path(opts.T)));
    encoding = 'base64';
  }
  if (typeof opts.u === 'string') {
    let login = opts.u;
    if (!login.includes(':'))
      login += `:${(await p.ask(`Enter host password for user '${login}':`, { secret: true })) ?? ''}`;
    headers.Authorization = `Basic ${toBase64(toBytes(login))}`;
  }
  if (typeof opts.b === 'string')
    headers.Cookie = opts.b.includes('=')
      ? opts.b
      : (await p.textOf(opts.b).catch(() => ''))
          .split('\n')
          .filter((l) => l && !l.startsWith('# '))
          .map((l) => l.split('\t').slice(5).join('='))
          .join('; ');
  if (typeof opts.e === 'string') headers.Referer = opts.e;
  if (typeof opts.bearer === 'string') headers.Authorization = `Bearer ${opts.bearer}`;
  if (typeof opts.r === 'string') headers.Range = `bytes=${opts.r}`;
  for (const h of all.H ?? []) {
    const at = h.indexOf(':');
    const name = h.slice(0, at < 0 ? undefined : at).trim();
    for (const k of Object.keys(headers)) if (k.toLowerCase() === name.toLowerCase()) delete headers[k];
    const value = at < 0 ? '' : h.slice(at + 1).trim();
    if (value) headers[name] = value;
  }
  const method =
    typeof opts.X === 'string'
      ? opts.X
      : opts.I
        ? 'HEAD'
        : opts.G
          ? 'GET'
          : opts.T
            ? 'PUT'
            : body !== null
              ? 'POST'
              : 'GET';
  const limit = opts.m ? Number(opts.m) * 1000 : null;

  const outputs = [...(all.o ?? [])];
  for (const raw of urls) {
    const started = performance.now();
    let url = /^[a-z][\w+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`;
    if (opts.G && body !== null) url += (url.includes('?') ? '&' : '?') + body;
    const problem = (code: number, text: string): void => {
      if (loud) p.err(`curl: (${code}) ${text}\n`);
      status = code;
    };
    const scheme = url.split(':')[0].toLowerCase();
    if (!/^https?$/.test(scheme)) {
      problem(1, `Protocol "${scheme}" not supported`);
      continue;
    }
    let name = outputs.shift();
    if (!name && opts.O) {
      name = basename(new URL(url).pathname);
      if (!name || name === '/') {
        problem(23, 'Failed to extract a filename from the URL to use for storage!');
        continue;
      }
    }
    if (name && name !== '-' && typeof opts.outputDir === 'string') name = `${opts.outputDir}/${name}`;
    const meter = !opts.s && !opts.quiet && (!!name && name !== '-' ? true : !p.stdout.isTty) && !opts['#'];
    let response: SimResponse | null = null;
    let verb = method;
    let sent = body;
    let hops = 0;
    for (;;) {
      let target: URL;
      try {
        target = new URL(url);
      } catch {
        problem(3, 'URL rejected: Malformed input to a URL function');
        break;
      }
      const port = Number(target.port || (target.protocol === 'https:' ? 443 : 80));
      const address = opts.v ? ((await p.race(resolveHost(p.host, target.hostname))) ?? null) : null;
      if (opts.v && address)
        p.err(
          `* Host ${target.hostname}:${port} was resolved.\n* IPv4: ${address}\n*   Trying ${address}:${port}...\n`
        );
      const version = target.protocol === 'https:' && !opts.h1 ? 'HTTP/2' : 'HTTP/1.1';
      const connected = (): void => {
        if (!opts.v) return;
        p.err(
          `* Connected to ${target.hostname} (${address}) port ${port}\n${target.protocol === 'https:' ? `* ALPN: curl offers h2,http/1.1\n* TLSv1.3 (OUT), TLS handshake, Client hello (1):\n* TLSv1.3 (IN), TLS handshake, Server hello (2):\n* SSL connection using TLSv1.3 / TLS_AES_256_GCM_SHA384\n* Server certificate:\n*  subject: CN=${target.hostname}\n*  SSL certificate verify ok.\n* using HTTP/2\n` : ''}`
        );
        p.err(
          `> ${verb} ${target.pathname}${target.search} ${version}\n> Host: ${target.host}\n${Object.entries(
            headers
          )
            .map(([k, v]) => `> ${k}: ${v}\n`)
            .join(
              ''
            )}${sent !== null ? `> Content-Length: ${encoding === 'base64' ? fromBase64(sent).length : toBytes(sent).length}\n` : ''}>\n`
        );
      };
      let answer: SimResponse | 'timeout';
      try {
        answer = await within(
          p,
          request(p.host, { url, method: verb, headers, body: opts.G ? null : sent, encoding }),
          limit
        );
      } catch (error) {
        p.job.check();
        const spent = Math.max(1, Math.round(performance.now() - started));
        const { hostname } = target;
        const failed = failureCode(error);
        if (opts.v && address && (failed === 'ECONNREFUSED' || failed === 'ETIMEDOUT'))
          p.err(
            `* connect to ${address} port ${port} from ${isLocal(address) ? '127.0.0.1' : '172.17.0.2'} port 48218 failed: Connection ${failed === 'ECONNREFUSED' ? 'refused' : 'timed out'}\n* Failed to connect to ${hostname} port ${port} after ${spent} ms: Couldn't connect to server\n* Closing connection\n`
          );
        const text: Record<string, [number, string]> = {
          ENOTFOUND: [6, `Could not resolve host: ${hostname}`],
          ERR_INTERNET_DISCONNECTED: [6, `Could not resolve host: ${hostname}`],
          ECONNREFUSED: [
            7,
            `Failed to connect to ${hostname} port ${port} after ${spent} ms: Couldn't connect to server`
          ],
          ETIMEDOUT: [
            28,
            `Failed to connect to ${hostname} port ${port} after ${spent} ms: Couldn't connect to server`
          ],
          EFBIG: [63, `Exceeded the maximum allowed file size: ${reason(error)}`],
          EPROTO: [35, `OpenSSL SSL_connect: SSL_ERROR_SYSCALL in connection to ${hostname}:${port}`],
          CERT_HAS_EXPIRED: [
            60,
            'SSL certificate problem: certificate has expired\nMore details here: https://curl.se/docs/sslcerts.html\n\ncurl failed to verify the legitimacy of the server and therefore could not\nestablish a secure connection to it. To learn more about this situation and\nhow to fix it, please visit the web page mentioned above.'
          ],
          ERR_INVALID_URL: [3, 'URL rejected: Malformed input to a URL function']
        };
        const code = failureCode(error);
        if (!code) throw error;
        problem(...(text[code] ?? [56, reason(error)]));
        break;
      }
      if (answer === 'timeout') {
        problem(
          28,
          `Operation timed out after ${Math.round(performance.now() - started)} milliseconds with 0 bytes received`
        );
        break;
      }
      connected();
      const shown = `${version} ${answer.status}${version === 'HTTP/2' ? ' ' : ` ${REASONS[answer.status] ?? ''}`}\n${Object.entries(
        answer.headers
      )
        .map(([k, v]) => `${k.toLowerCase()}: ${v}\n`)
        .join('')}\n`;
      if (opts.v) p.err(shown.replace(/^/gm, '< ').replace(/< $/, ''));
      if (opts.i || opts.I) {
        if (name && name !== '-') await p.fs.append(p.path(name), shown);
        else p.out(shown);
      }
      const location = headerOf(answer.headers, 'location');
      if (opts.L && location && answer.status >= 300 && answer.status < 400) {
        if (++hops > Number(opts.redirs ?? 50)) {
          problem(47, `Maximum (${opts.redirs ?? 50}) redirects followed`);
          break;
        }
        const next = new URL(location, url).href;
        if (new URL(next).host !== target.host) delete headers.Authorization;
        if (answer.status === 303 || (answer.status < 303 && verb === 'POST' && !opts.X)) {
          verb = verb === 'HEAD' ? 'HEAD' : 'GET';
          sent = null;
          delete headers['Content-Type'];
        }
        url = next;
        continue;
      }
      response = answer;
      break;
    }
    if (!response) continue;
    if (response.status >= 400 && opts.f) {
      problem(22, `The requested URL returned error: ${response.status}`);
      continue;
    }

    let size = 0;
    if (verb !== 'HEAD') {
      if (meter) p.err(METER);
      const file = name && name !== '-' ? await openOutput(p, name, !!opts.dirs, !!opts.i) : null;
      const sink = (data: Uint8Array | string): void => {
        size += data.length;
        if (file) file.write(data);
        else p.out(data);
      };
      if (response.stream) {
        const parts = response.stream[Symbol.asyncIterator]();
        for (;;) {
          const next = await within(
            p,
            parts.next(),
            limit === null ? null : Math.max(1, limit - (performance.now() - started))
          );
          if (next === 'timeout') {
            problem(
              28,
              `Operation timed out after ${Math.round(performance.now() - started)} milliseconds with ${size} bytes received`
            );
            break;
          }
          if (next.done) break;
          sink(next.value);
          await p.drain();
        }
      } else {
        const bytes = bodyBytes(response);
        if (!file && p.stdout.isTty && isBinaryContent(bytes)) {
          p.err(
            'Warning: Binary output can mess up your terminal. Use "--output -" to tell curl to output it to your terminal anyway, or consider "--output <FILE>" to save to a file.\n'
          );
          status = 23;
          continue;
        }
        sink(file || response.encoding === 'base64' ? bytes : response.body);
      }
      await file?.close();
      const seconds = (performance.now() - started) / 1000;
      if (meter)
        p.err(
          `\r100 ${amount(size).padStart(5)}  100 ${amount(size).padStart(5)}    0     0 ${amount(size / Math.max(0.01, seconds)).padStart(6)}      0 ${clockText(seconds)} ${clockText(seconds)} --:--:-- ${amount(size / Math.max(0.01, seconds)).padStart(5)}\n`
        );
      if (opts['#'] && !opts.s) p.err(`${'#'.repeat(Math.max(10, p.cols - 8))} 100.0%\n`);
      if (response.status >= 400 && opts.failBody)
        problem(22, `The requested URL returned error: ${response.status}`);
    }
    if (typeof opts.w === 'string') {
      const seconds = (performance.now() - started) / 1000;
      const values: Record<string, string> = {
        http_code: String(response.status),
        response_code: String(response.status),
        time_total: seconds.toFixed(6),
        time_connect: (seconds * 0.2).toFixed(6),
        time_starttransfer: (seconds * 0.9).toFixed(6),
        time_namelookup: (seconds * 0.05).toFixed(6),
        size_download: String(size),
        speed_download: String(Math.round(size / Math.max(0.001, seconds))),
        content_type: headerOf(response.headers, 'content-type') ?? '',
        url_effective: url,
        num_redirects: String(hops),
        redirect_url: headerOf(response.headers, 'location') ?? '',
        method: verb,
        http_version: url.startsWith('https') ? '2' : '1.1'
      };
      p.out(
        opts.w
          .replace(/%\{(\w+)\}/g, (_, k: string) => values[k] ?? '')
          .replace(/\\n/g, '\n')
          .replace(/\\t/g, '\t')
          .replace(/\\r/g, '\r')
      );
    }
  }
  return status;
};

async function openOutput(
  p: Proc,
  name: string,
  dirs: boolean,
  append: boolean
): Promise<Awaited<ReturnType<Proc['shell']['openFile']>>> {
  const path = p.path(name);
  if (dirs) await p.fs.mkdir(path.slice(0, path.lastIndexOf('/')) || '/', { parents: true });
  try {
    return await p.shell.openFile(path, append);
  } catch (error) {
    throw new Fatal(`(23) Failure writing output to destination: ${reason(error)}`, 23);
  }
}

/* --------------------------------------------------------- wget ---------------------------------------------------- */

export const wget: Program = async (p) => {
  const { opts, all, rest } = options(
    p,
    'O:P:qcNi:t:T:U:ndrkl:pb',
    {
      'output-document:': 'O',
      'directory-prefix:': 'P',
      quiet: 'q',
      continue: 'c',
      'no-check-certificate': 'k',
      'show-progress': 'bar',
      'header:': 'H',
      'post-data:': 'post',
      'user-agent:': 'U',
      spider: 'spider',
      'no-verbose': 'nv',
      'content-disposition': 'cd',
      'progress:': 'progress',
      'tries:': 't',
      'timeout:': 'T'
    },
    { args: p.args.flatMap((a) => (a === '-nv' ? ['--no-verbose'] : [a])) }
  );
  const urls = [...rest];
  if (typeof opts.i === 'string') urls.push(...(await p.textOf(opts.i)).split('\n').filter(Boolean));
  if (!urls.length)
    throw new Fatal(
      "wget: missing URL\nUsage: wget [OPTION]... [URL]...\n\nTry `wget --help' for more options.",
      1,
      false
    );
  const say = (text: string): void => {
    if (!opts.q && !opts.nv) p.err(text);
  };
  let status = 0;
  for (const raw of urls) {
    let url = /^[a-z][\w+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`;
    const started = performance.now();
    let answer: SimResponse | null = null;
    for (let hop = 0; hop < 20 && !answer; hop++) {
      const target = new URL(url);
      const port = target.port || (target.protocol === 'https:' ? '443' : '80');
      say(`--${stamp(p.host, '%Y-%m-%d %H:%M:%S', clock.now())}--  ${url}\n`);
      say(`Resolving ${target.hostname} (${target.hostname})... `);
      const address = await p.race(resolveHost(p.host, target.hostname));
      if (!address) {
        say('failed: Name or service not known.\n');
        p.err(`wget: unable to resolve host address ‘${target.hostname}’\n`);
        status = 4;
        break;
      }
      say(`${address}\nConnecting to ${target.hostname} (${target.hostname})|${address}|:${port}... `);
      let response: SimResponse;
      try {
        const headers: Record<string, string> = {
          'User-Agent': typeof opts.U === 'string' ? opts.U : 'Wget/1.21.4',
          Accept: '*/*'
        };
        for (const h of all.H ?? [])
          headers[h.slice(0, h.indexOf(':')).trim()] = h.slice(h.indexOf(':') + 1).trim();
        response = await p.race(
          request(p.host, {
            url,
            method: opts.post ? 'POST' : opts.spider ? 'HEAD' : 'GET',
            headers,
            body: typeof opts.post === 'string' ? opts.post : null
          })
        );
      } catch (error) {
        p.job.check();
        const code = failureCode(error);
        if (code === 'CERT_HAS_EXPIRED' || code === 'EPROTO') {
          say('connected.\n');
          p.err(
            `ERROR: cannot verify ${target.hostname}'s certificate:\n  Issued certificate has expired.\nTo connect to ${target.hostname} insecurely, use \`--no-check-certificate'.\n`
          );
          status = 5;
        } else if (code === 'EFBIG') {
          say('connected.\nHTTP request sent, awaiting response... 200 OK\n');
          p.err(`${reason(error)}.\n`);
          status = 4;
        } else {
          say(`failed: ${code === 'ETIMEDOUT' ? 'Connection timed out' : 'Connection refused'}.\n`);
          status = 4;
        }
        break;
      }
      say(
        `connected.\nHTTP request sent, awaiting response... ${response.status} ${REASONS[response.status] ?? ''}\n`
      );
      const location = headerOf(response.headers, 'location');
      if (location && response.status >= 300 && response.status < 400) {
        url = new URL(location, url).href;
        say(`Location: ${location} [following]\n`);
        continue;
      }
      if (response.status >= 400) {
        p.err(
          `${stamp(p.host, '%Y-%m-%d %H:%M:%S', clock.now())} ERROR ${response.status}: ${REASONS[response.status] ?? 'Unknown'}.\n${opts.q ? '' : '\n'}`
        );
        status = 8;
        break;
      }
      answer = response;
    }
    if (!answer) continue;
    if (opts.spider) {
      say('Remote file exists.\n\n');
      continue;
    }
    const bytes = bodyBytes(answer);
    if (opts.O === '-') {
      p.out(bytes);
      continue;
    }
    let name =
      typeof opts.O === 'string'
        ? opts.O
        : basename(new URL(raw.includes('://') ? raw : `http://${raw}`).pathname);
    if (!name || name === '/') name = 'index.html';
    if (typeof opts.P === 'string') {
      await p.fs.mkdir(p.path(opts.P), { parents: true });
      name = `${opts.P.replace(/\/$/, '')}/${name}`;
    }
    if (!opts.O)
      for (let i = 1, base = name; await p.fs.exists(p.path(name)); i++) {
        if (opts.c || opts.N) break;
        name = `${base}.${i}`;
      }
    const type = (headerOf(answer.headers, 'content-type') ?? 'application/octet-stream').split(';')[0];
    say(`Length: ${bytes.length} (${human(bytes.length)}) [${type}]\nSaving to: ‘${name}’\n\n`);
    await p.fs.write(p.path(name), bytes);
    const seconds = Math.max(0.001, (performance.now() - started) / 1000);
    const speed = `${human(bytes.length / seconds)}B/s`;
    if (!opts.nv && (!opts.q || opts.bar)) {
      const label = basename(name).slice(0, 19);
      const width = Math.max(6, p.cols - 62);
      p.err(
        `${label.padEnd(20)}100%[${`${'='.repeat(width - 1)}>`}] ${human(bytes.length).padStart(7)}  ${seconds < 0.5 ? '--.-KB/s' : speed}    in ${seconds < 0.05 ? '0s' : `${seconds.toFixed(1)}s`}\n\n`
      );
    }
    const now = stamp(p.host, '%Y-%m-%d %H:%M:%S', clock.now());
    if (opts.nv) p.err(`${now} URL:${url} [${bytes.length}/${bytes.length}] -> "${name}" [1]\n`);
    else
      say(
        `${now} (${speed.replace(/([KMG])B/, ' $1B')}) - ‘${name}’ saved [${bytes.length}/${bytes.length}]\n\n`
      );
  }
  return status;
};

/* ------------------------------------------------------ diagnostics ------------------------------------------------ */

/** Does something answer at this name? */
const answers = (name: string): boolean => {
  const machine = findMachine(name);
  if (machine) return machine.status === 'running' || machine.status === 'degraded';
  return isAddress(name) || isLocal(name) || (tryService('net')?.isUp(name) ?? false);
};

export const ping: Program = async (p) => {
  const { opts, rest } = options(p, 'c:i:qW:s:nt:w:46', {}, { status: 2 });
  const [name] = rest;
  if (!name) throw new Fatal('usage error: Destination address required');
  const address = await p.race(resolveHost(p.host, name));
  if (!address) throw new Fatal(`${name}: Name or service not known`, 2);
  const up = answers(name);
  const count = Number(opts.c ?? Infinity);
  const started = performance.now();
  const times: number[] = [];
  let sent = 0;
  let stopped = false;
  let wake = (): void => undefined;
  const off = p.job.trap(SIGNALS.INT, () => {
    stopped = true;
    wake();
  });
  p.line(`PING ${name} (${address}) 56(84) bytes of data.`);
  try {
    while (!stopped && sent < count) {
      sent++;
      const time = roundTrip(p.host, name) * rng(`${name}:${clock.now()}`).float(0.94, 1.12);
      if (up) {
        await p.sleep(time);
        if (stopped) break;
        times.push(time);
        if (!opts.q)
          p.line(
            `64 bytes from ${isAddress(name) ? address : `${isLocal(name) ? name : address} (${address})`}: icmp_seq=${sent} ttl=${isLocal(name) ? 64 : 48 + (hash(name) % 14)} time=${time < 1 ? time.toFixed(3) : time < 100 ? time.toFixed(1) : time.toFixed(0)} ms`
          );
      }
      if (sent < count)
        await Promise.race([
          p.sleep(Number(opts.i ?? 1) * 1000),
          new Promise<void>((resolve) => (wake = resolve))
        ]);
      else if (!up) await Promise.race([p.sleep(3000), new Promise<void>((resolve) => (wake = resolve))]);
    }
  } finally {
    off();
  }
  const loss = Math.round((1 - times.length / Math.max(1, sent)) * 100);
  p.line(
    `\n--- ${name} ping statistics ---\n${sent} packets transmitted, ${times.length} received, ${loss}% packet loss, time ${Math.round(performance.now() - started)}ms`
  );
  if (times.length) {
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const deviation = Math.sqrt(times.reduce((a, b) => a + (b - mean) ** 2, 0) / times.length);
    p.line(
      `rtt min/avg/max/mdev = ${[Math.min(...times), mean, Math.max(...times), deviation].map((n) => n.toFixed(3)).join('/')} ms`
    );
  }
  return times.length ? 0 : 1;
};

export const dig: Program = async (p) => {
  const flags = p.args.filter((a) => a.startsWith('+')).map((a) => a.slice(1));
  const server = p.args.find((a) => a.startsWith('@'))?.slice(1) ?? '8.8.8.8';
  const words = p.args.filter((a) => !/^[+@-]/.test(a));
  const type = words.find((w) => /^(a|aaaa|cname|mx|txt|ns|soa|caa|any)$/i.test(w))?.toUpperCase() ?? 'A';
  const name = words.find((w) => !/^(a|aaaa|cname|mx|txt|ns|soa|caa|any|in)$/i.test(w))?.replace(/\.$/, '');
  if (!name) throw new Fatal('usage: dig [@server] name [type] [+short]', 1, false);
  const started = performance.now();
  const result = await p.race(lookupDns(name, type));
  if (!result) {
    p.line(`;; communications error to ${server}#53: timed out\n;; no servers could be reached`);
    return 9;
  }
  if (flags.includes('short')) return result.answers.forEach((a) => p.line(a.data));
  const row = (a: { name: string; ttl: number; type: string; data: string }): string =>
    `${`${a.name}.`.padEnd(23)} ${String(a.ttl).padEnd(7)} IN      ${a.type.padEnd(7)} ${a.data}`;
  if (flags.includes('noall')) return result.answers.forEach((a) => p.line(row(a)));
  p.line(
    `\n; <<>> DiG 9.18.39-0ubuntu0.24.04.2-Ubuntu <<>> ${p.args.join(' ')}\n;; global options: +cmd\n;; Got answer:\n;; ->>HEADER<<- opcode: QUERY, status: ${result.status}, id: ${rng(`${name}${clock.now()}`).int(1000, 65000)}\n;; flags: qr rd ra; QUERY: 1, ANSWER: ${result.answers.length}, AUTHORITY: ${result.authority.length}, ADDITIONAL: 1\n\n;; OPT PSEUDOSECTION:\n; EDNS: version: 0, flags:; udp: 512\n;; QUESTION SECTION:\n;${`${name}.`.padEnd(30)} IN      ${type}\n`
  );
  if (result.answers.length) p.line(`;; ANSWER SECTION:\n${result.answers.map(row).join('\n')}\n`);
  if (result.authority.length) p.line(`;; AUTHORITY SECTION:\n${result.authority.map(row).join('\n')}\n`);
  p.line(
    `;; Query time: ${Math.max(1, Math.round(Math.min(performance.now() - started, 60)))} msec\n;; SERVER: ${server}#53(${server}) (UDP)\n;; WHEN: ${stamp(p.host, '%a %b %d %H:%M:%S %Z %Y', clock.now())}\n;; MSG SIZE  rcvd: ${50 + result.answers.length * 28}\n`
  );
};

export const nslookup: Program = async (p) => {
  const name = p.args.find((a) => !a.startsWith('-'));
  if (!name) throw new Fatal('usage: nslookup name [server]', 1, false);
  const type = /-(?:type|query|q)=(\w+)/i.exec(p.args.join(' '))?.[1].toUpperCase() ?? 'A';
  const result = await p.race(lookupDns(name, type));
  if (!result) {
    p.line(';; communications error to 8.8.8.8#53: timed out\n;; no servers could be reached\n');
    return 1;
  }
  p.line('Server:\t\t8.8.8.8\nAddress:\t8.8.8.8#53\n');
  if (!result.answers.length) {
    p.line(
      result.status === 'NXDOMAIN'
        ? `** server can't find ${name}: NXDOMAIN\n`
        : `*** Can't find ${name}: No answer\n`
    );
    return 1;
  }
  p.line('Non-authoritative answer:');
  for (const a of result.answers)
    p.line(
      a.type === 'A' || a.type === 'AAAA'
        ? `Name:\t${a.name}\nAddress: ${a.data}`
        : a.type === 'CNAME'
          ? `${a.name}\tcanonical name = ${a.data}`
          : a.type === 'MX'
            ? `${a.name}\tmail exchanger = ${a.data}`
            : `${a.name}\t${a.type.toLowerCase() === 'txt' ? 'text' : 'nameserver'} = ${a.data}`
    );
  p.line();
};

/** Who registered a name, from the public register, or from this world for names that were bought here. */
export const whois: Program = async (p) => {
  const [input] = options(p, 'h:p:T:i:g:t:v:q:HIabBcCdDFGKlLmMnrRsS', {}, { status: 1 }).rest;
  if (!input) throw new Fatal('Usage: whois [OPTION]... OBJECT...', 1, false);
  const wanted = input.toLowerCase().replace(/\.$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(wanted) || isAddress(wanted)) {
    p.line(`No whois server is known for this kind of object.`);
    return 1;
  }
  const own = tryService('web')
    ?.domains()
    .find((d) => !d.releasedAt && d.name === wanted);
  const found = own
    ? {
        registered: true,
        registrar: own.registrar,
        createdAt: own.registeredAt,
        expiresAt: own.expiresAt,
        nameservers: own.nameservers
      }
    : await p.race(mirror.domain(wanted).catch(() => null));
  if (!found) {
    p.err('Timeout.\n');
    return 2;
  }
  const here = !found.registered && !!tryService('net')?.isUp(wanted);
  const servers = found.nameservers?.length
    ? found.nameservers
    : ((await p.race(lookupDns(wanted, 'NS')))?.answers.map((a) => a.data) ?? []);
  if (!found.registered && !here) {
    p.line(
      /\.(com|net)$/.test(wanted) ? `No match for domain "${wanted.toUpperCase()}".` : 'Domain not found.'
    );
    return;
  }
  const time = (at: number): string => new Date(at).toISOString().replace(/\.\d+/, '');
  const rows: [string, string | undefined][] = [
    ['Domain Name', wanted.toUpperCase()],
    ['Registrar', found.registrar],
    ['Creation Date', found.createdAt ? time(found.createdAt) : undefined],
    ['Registry Expiry Date', found.expiresAt ? time(found.expiresAt) : undefined],
    [
      'Domain Status',
      own?.locked ? 'clientTransferProhibited https://icann.org/epp#clientTransferProhibited' : undefined
    ],
    [
      'Registrant Organization',
      own?.privacy ? 'Privacy service provided by Withheld for Privacy ehf' : undefined
    ],
    ...servers.map((s): [string, string] => ['Name Server', s.replace(/\.$/, '').toUpperCase()])
  ];
  for (const [label, value] of rows) if (value) p.line(`   ${label}: ${value}`);
  p.line(`>>> Last update of whois database: ${time(clock.now())} <<<`);
};
export const hostCommand: Program = async (p) => {
  const name = p.args.filter((a) => !a.startsWith('-')).at(-1);
  if (!name) throw new Fatal('Usage: host [-t type] name', 1, false);
  let any = false;
  for (const type of ['A', 'AAAA', 'MX']) {
    const result = await p.race(lookupDns(name, type));
    if (result?.status === 'NXDOMAIN' || !result) {
      p.line(
        result
          ? `Host ${name} not found: 3(NXDOMAIN)`
          : ';; connection timed out; no servers could be reached'
      );
      return 1;
    }
    for (const a of result.answers) {
      any = true;
      if (a.type === 'CNAME' && type !== 'A') continue;
      p.line(
        a.type === 'A'
          ? `${a.name} has address ${a.data}`
          : a.type === 'AAAA'
            ? `${a.name} has IPv6 address ${a.data}`
            : a.type === 'MX'
              ? `${a.name} mail is handled by ${a.data}`
              : `${a.name} is an alias for ${a.data}`
      );
    }
  }
  if (!any) p.line(`${name} has no A record`);
};

export const traceroute: Program = async (p) => {
  const { opts, rest } = options(p, 'nm:q:w:I', {});
  const [name] = rest;
  if (!name) throw new Fatal('Usage:\n  traceroute [ -n ] [ -m max_ttl ] host', 2, false);
  const address = await p.race(resolveHost(p.host, name));
  if (!address)
    throw new Fatal(
      `${name}: Name or service not known\nCannot handle "host" cmdline arg \`${name}' on position 1 (argc 1)`,
      2,
      false
    );
  const most = Number(opts.m ?? 30);
  p.line(`traceroute to ${name} (${address}), ${most} hops max, 60 byte packets`);
  const r = rng(`route:${p.host.key}:${name}`);
  const total = roundTrip(p.host, name);
  const hops = isLocal(name) ? 1 : r.int(6, 11);
  const up = answers(name);
  for (let hop = 1; hop <= Math.min(most, hops); hop++) {
    const last = hop === hops;
    const time = last ? total : (total * hop) / hops;
    await p.sleep(Math.min(400, 40 + time * 3));
    if ((!last && r.chance(0.22)) || (last && !up)) {
      p.line(`${String(hop).padStart(2)}  * * *`);
      continue;
    }
    const router = last
      ? address
      : hop === 1
        ? '10.0.0.1'
        : hop < 4
          ? `10.${r.int(0, 254)}.${r.int(0, 254)}.${r.int(1, 254)}`
          : `${r.pick([62, 80, 129, 142, 195, 213])}.${r.int(1, 254)}.${r.int(0, 254)}.${r.int(1, 254)}`;
    const label = opts.n ? router : `${last ? name : hop === 1 ? '_gateway' : router} (${router})`;
    p.line(
      `${String(hop).padStart(2)}  ${label}  ${[0, 1, 2].map(() => `${(time * r.float(0.95, 1.1)).toFixed(3)} ms`).join('  ')}`
    );
  }
};

export const nc: Program = async (p) => {
  const { opts, rest } = options(p, 'zvw:lkun', {});
  const [name, ports = ''] = rest;
  if (opts.l) throw new Fatal('cannot listen: only one terminal can use this port at a time');
  if (!name || !ports) throw new Fatal('usage: nc [-zvn] [-w timeout] destination port', 1, false);
  const [from, to = from] = ports.split('-').map(Number);
  let status = 1;
  const address = await p.race(resolveHost(p.host, name));
  if (!address) throw new Fatal(`getaddrinfo for host "${name}" port ${ports}: Name or service not known`);
  for (let port = from; port <= Math.min(to, from + 200); port++) {
    const machine = findMachine(name);
    const open = isLocal(name)
      ? isListening(p.host, port) || (port === 22 && p.host.kind !== 'phone')
      : machine
        ? answers(name) &&
          (port === machine.ssh.port ||
            !!machine.ports?.some((q) => q.port === port || q.url.endsWith(`:${port}`)))
        : answers(name) && (port === 80 || port === 443);
    await p.sleep(Math.min(120, roundTrip(p.host, name)));
    if (open) status = 0;
    if (opts.v)
      p.err(
        open
          ? `Connection to ${name} (${address}) ${port} port [tcp/${{ 22: 'ssh', 80: 'http', 443: 'https' }[port] ?? '*'}] succeeded!\n`
          : `nc: connect to ${name} (${address}) port ${port} (tcp) failed: Connection refused\n`
      );
  }
  if (!opts.z && !status) {
    const sent = await p.race(p.stdin.text());
    if (/^(GET|HEAD) (\S+)/.test(sent)) {
      const answer = await p.race(
        request(p.host, {
          url: `${from === 443 ? 'https' : 'http'}://${name}${/^\w+ (\S+)/.exec(sent)?.[1]}`
        })
      );
      p.out(
        `HTTP/1.1 ${answer.status} ${REASONS[answer.status] ?? ''}\r\n${Object.entries(answer.headers)
          .map(([k, v]) => `${k}: ${v}\r\n`)
          .join('')}\r\n`
      );
      p.out(bodyBytes(answer));
    }
  }
  return status;
};
