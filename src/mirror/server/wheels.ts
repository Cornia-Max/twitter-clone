import zlib from 'node:zlib';
import { MirrorError } from './guard';
import { request } from './http';
import { permit } from './raw';
import type { PypiProject, PypiRelease } from '@/contracts/mirror';

/* What pip needs to know about a project. PyPI's JSON and "simple" pages are closed to readers like this one; its
   release feeds and the file host are open, and the file host serves the true metadata next to every wheel. */

const FILES = 'https://files.pythonhosted.org/packages';
const decode = (text: string): string =>
  text.replace(
    /&(lt|gt|amp|quot|#39);/g,
    (_, name: string) => ({ lt: '<', gt: '>', amp: '&', quot: '"', '#39': "'" })[name] ?? ''
  );

/** The versions there are, oldest first as the feed says when they came out. */
export async function pypiProject(name: string): Promise<PypiProject | null> {
  const feed = await request(`https://pypi.org/rss/project/${name}/releases.xml`, { permit });
  if (feed.status === 404) return null;
  if (feed.status !== 200) throw new MirrorError('status', `pypi.org answered ${feed.status}`, feed.status);
  const items = [...feed.text().matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => ({
    version: /<title>([^<]+)/.exec(item)?.[1].trim() ?? '',
    summary: decode(/<description>([^<]*)/.exec(item)?.[1] ?? '').trim()
  }));
  return {
    name,
    summary: items[0]?.summary ?? '',
    versions: items
      .map((item) => item.version)
      .filter(Boolean)
      .reverse(),
    // The feed ends after forty: there are older ones.
    partial: items.length >= 40 || undefined
  };
}

/** Every version conda-forge ever built, for the ones the feed no longer lists. */
export async function olderVersions(name: string): Promise<string[]> {
  const page = await request(`https://api.anaconda.org/package/conda-forge/${name}`, {
    permit,
    maxBytes: 60_000_000,
    timeoutMs: 20_000
  });
  if (page.status !== 200) return [];
  const { versions } = page.json<{ versions?: unknown }>();
  return Array.isArray(versions) ? versions.filter((v): v is string => typeof v === 'string') : [];
}

const MANY = [
  'manylinux_2_24_x86_64.manylinux_2_28_x86_64',
  'manylinux_2_27_x86_64.manylinux_2_28_x86_64',
  'manylinux_2_28_x86_64',
  'manylinux2014_x86_64.manylinux_2_17_x86_64',
  'manylinux_2_17_x86_64.manylinux2014_x86_64',
  'manylinux2014_x86_64.manylinux_2_17_x86_64.manylinux_2_28_x86_64',
  'manylinux1_x86_64.manylinux2014_x86_64.manylinux_2_17_x86_64.manylinux_2_5_x86_64',
  'manylinux1_x86_64.manylinux_2_28_x86_64.manylinux_2_5_x86_64',
  'manylinux_2_26_x86_64.manylinux_2_28_x86_64',
  'manylinux2014_x86_64',
  'manylinux_2_27_x86_64'
];

/** What others write who make their files by hand. */
const RARE = [
  ...[17, 18, 24, 25, 26, 31, 34, 35].map((glibc) => `manylinux_2_${glibc}_x86_64`),
  'manylinux1_x86_64',
  'manylinux2010_x86_64',
  'manylinux_2_12_x86_64.manylinux2010_x86_64',
  'manylinux_2_5_x86_64.manylinux1_x86_64',
  'linux_x86_64'
];

/** One `pip install` asks for hundreds of names. Those beyond this many wait here, not at the limit of the host. */
const AT_ONCE = 40;
let asking = 0;
const queue: (() => void)[] = [];
async function tail(url: string): Promise<Part | null> {
  if (asking >= AT_ONCE) await new Promise<void>((go) => queue.push(go));
  asking++;
  try {
    return await end(url);
  } finally {
    asking--;
    queue.shift()?.();
  }
}

/** The end of a file, and its address and size. */
async function end(url: string): Promise<Part | null> {
  const ask = (range: Record<string, string>): ReturnType<typeof request> =>
    request(url, { permit, headers: { 'accept-encoding': 'identity', ...range }, maxBytes: 65_536 });
  let answer = await ask({ range: 'bytes=-65536' });
  // The file is smaller than that.
  if (answer.status === 416) answer = await ask({});
  if (answer.status !== 206 && answer.status !== 200) return null;
  const size = Number(
    /\/(\d+)$/.exec(answer.headers['content-range'] ?? '')?.[1] ?? answer.headers['content-length']
  );
  return { url: answer.url, size: Number.isFinite(size) ? size : 0, bytes: answer.body };
}

interface Part {
  url: string;
  size: number;
  /** The last bytes of the file. */
  bytes: Buffer;
}

/** Bytes of a file, from what is here already where that is enough. */
async function slice(file: Part, from: number, length: number): Promise<Buffer> {
  const start = file.size - file.bytes.length;
  if (from >= start) return file.bytes.subarray(from - start, from - start + length);
  const answer = await request(file.url, {
    permit,
    headers: { range: `bytes=${from}-${from + length - 1}`, 'accept-encoding': 'identity' },
    maxBytes: length
  });
  return answer.status === 206 ? answer.body : answer.body.subarray(from, from + length);
}

/** The modules and the commands a wheel installs, read from the archive's own list without fetching all of it. */
export async function contents(file: Part): Promise<Pick<PypiRelease, 'modules' | 'scripts'>> {
  const last = file.bytes.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (last < 0) return {};
  const size = file.bytes.readUInt32LE(last + 12);
  if (size > 6_000_000) return {};
  const list = await slice(file, file.bytes.readUInt32LE(last + 16), size);
  const modules = new Set<string>();
  let scripts: Record<string, string> = {};
  for (let at = 0; at + 46 <= list.length && list.readUInt32LE(at) === 0x02014b50;) {
    const [method, packed, from] = [
      list.readUInt16LE(at + 10),
      list.readUInt32LE(at + 20),
      list.readUInt32LE(at + 42)
    ];
    const [named, extra, comment] = [28, 30, 32].map((o) => list.readUInt16LE(at + o));
    const name = list.toString('utf8', at + 46, at + 46 + named);
    const [top, inner] = name.split('/');
    if (!/\.(dist-info|data|libs)$/.test(top)) {
      if (inner !== undefined) modules.add(top);
      else if (/\.(py|so)$/.test(top)) modules.add(top.split('.')[0]);
    } else if (/^[^/]+\.dist-info\/entry_points\.txt$/.test(name) && packed < 200_000) {
      const part = await slice(file, from, 30 + named + 1000 + packed);
      const data = 30 + part.readUInt16LE(26) + part.readUInt16LE(28);
      const body = part.subarray(data, data + packed);
      const text = (method ? zlib.inflateRawSync(body, { maxOutputLength: 500_000 }) : body).toString('utf8');
      const section = /\[console_scripts\]([\s\S]*?)(?=\n\s*\[|$)/.exec(text)?.[1] ?? '';
      scripts = Object.fromEntries(
        [...section.matchAll(/^\s*([\w.-]+)\s*=\s*([\w.]+:[\w.]+)/gm)].map((m) => [m[1], m[2]])
      );
    }
    at += 46 + named + extra + comment;
  }
  return { modules: [...modules].slice(0, 60), scripts };
}

export function parseMetadata(
  text: string
): Pick<PypiRelease, 'name' | 'requires' | 'requiresPython' | 'summary' | 'homepage' | 'license' | 'author'> {
  const head = text.split(/\r?\n\r?\n/, 1)[0].split(/\r?\n(?![ \t])/);
  const all = (key: string): string[] =>
    head
      .filter((line) => line.toLowerCase().startsWith(`${key}:`))
      .map((line) => line.slice(key.length + 1).trim());
  const [one] = [(key: string): string => all(key)[0] ?? ''];
  const known = (value: string): string => (value === 'UNKNOWN' ? '' : value);
  return {
    name: one('name'),
    requires: all('requires-dist'),
    requiresPython: one('requires-python'),
    summary: known(one('summary')),
    homepage:
      known(one('home-page')) ||
      (all('project-url').find((line) => /^home/i.test(line)) ?? all('project-url')[0] ?? '').replace(
        /^[^,]*,\s*/,
        ''
      ),
    license: known(one('license-expression') || one('license'))
      .split('\n')[0]
      .slice(0, 120),
    author: known(one('author')) || one('author-email')
  };
}

/** As the project writes it: PyYAML. */
async function properName(name: string): Promise<string> {
  const feed = await request(`https://pypi.org/rss/project/${name}/releases.xml`, { permit });
  return /<title>PyPI recent updates for ([\w.-]+)</.exec(feed.text())?.[1] ?? name;
}

/** What a source archive says about itself. Its PKG-INFO stands near the beginning. */
async function about(url: string): Promise<Partial<PypiRelease>> {
  const start = await request(url, {
    permit,
    headers: { range: 'bytes=0-262143', 'accept-encoding': 'identity' },
    maxBytes: 262_144
  });
  const unpacked = zlib.gunzipSync(start.body, {
    finishFlush: zlib.constants.Z_SYNC_FLUSH,
    maxOutputLength: 8_000_000
  });
  for (let at = 0; at + 512 <= unpacked.length && unpacked[at];) {
    const name = unpacked.toString('utf8', at, at + 100).replace(/\0[\s\S]*$/, '');
    const size = parseInt(unpacked.toString('latin1', at + 124, at + 136), 8) || 0;
    if (/^[^/]+\/PKG-INFO$/.test(name)) {
      const text = unpacked.toString('utf8', at + 512, at + 512 + size);
      const { requires, ...rest } = parseMetadata(text);
      // Only those made by newer tools say what they need, and some leave it to the build.
      const complete =
        requires?.length ||
        (/^Metadata-Version: 2\.[2-9]/m.test(text) && !/^Dynamic: requires-dist/im.test(text));
      return { ...rest, ...(complete && { requires }) };
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return {};
}

/** One release: the file pip takes on Linux, what it requires and which commands it brings. Null when it is not there. */
export async function pypiRelease(
  name: string,
  version: string,
  /** Also one built for an older Python: of use to whoever only wants its Python files. */
  anyPython = false
): Promise<PypiRelease | null> {
  const file = name.replace(/-/g, '_');
  const at = (folder: string, project = name): string => `${FILES}/${folder}/${name[0]}/${project}`;
  const usual = `${at('py3')}/${file}-${version}-py3-none-any.whl`;
  const pure = [
    `${at('py2.py3')}/${file}-${version}-py2.py3-none-any.whl`,
    `${at('py314')}/${file}-${version}-py314-none-any.whl`,
    // Before the names of files were agreed on, some kept their dashes and dots.
    ...(file === name ? [] : [`${at('py3')}/${name.replace(/-/g, '.')}-${version}-py3-none-any.whl`])
  ];
  const built = (python: string, abi: string, tags = MANY): string[] =>
    tags.map((tag) => `${at(python)}/${file}-${version}-${python}-${abi}-${tag}.whl`);
  const first = async (urls: string[]): Promise<Awaited<ReturnType<typeof tail>>> => {
    const found = await Promise.all(urls.map((url) => tail(url)));
    return found.find(Boolean) ?? null;
  };
  const libraries = (): ReturnType<typeof first> => first(built('py3', 'none'));
  const wheel =
    (/^nvidia-/.test(name) ? await libraries() : null) ??
    (await tail(usual)) ??
    (await first(pure)) ??
    (await first(built('cp314', 'cp314'))) ??
    (await libraries()) ??
    (await first(['cp38', 'cp39', 'cp310'].flatMap((python) => built(python, 'abi3')))) ??
    (await first(['cp37', 'cp311', 'cp312'].flatMap((python) => built(python, 'abi3')))) ??
    (await first([...built('py3', 'none', RARE), ...built('cp314', 'cp314', RARE)])) ??
    (anyPython ? await first(['cp313', 'cp312'].flatMap((python) => built(python, python))) : null);
  if (!wheel) {
    const own = await properName(name).catch(() => name);
    const source = await first(
      [...new Set([file, name, own, own.replace(/-/g, '_')])].map(
        (as) => `${at('source', as)}/${as}-${version}.tar.gz`
      )
    );
    return (
      source && {
        name: own,
        version,
        filename: decodeURIComponent(source.url.split('/').pop()!),
        url: source.url,
        size: source.size,
        ...(await about(source.url).catch(() => ({})))
      }
    );
  }
  const [metadata, inside] = await Promise.all([
    request(`${wheel.url}.metadata`, { permit, maxBytes: 1_000_000 }),
    contents(wheel).catch(() => ({}))
  ]);
  return {
    name,
    version,
    filename: decodeURIComponent(wheel.url.split('/').pop()!),
    url: wheel.url,
    size: wheel.size,
    ...(metadata.status === 200 && parseMetadata(metadata.text())),
    ...inside
  };
}
