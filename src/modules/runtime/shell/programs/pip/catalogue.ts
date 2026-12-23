import { mirror } from '@/mirror';
import { request } from '../../host/network';
import { compareVersions, prerelease } from './versions';
import type { Proc } from '../../host/proc';
import type { SimResponse } from '@/contracts/web';

/** One release as pip sees it. */
export interface Release {
  /** As the project writes it. */
  name: string;
  version: string;
  file: { filename: string; size: number; source: boolean; url?: string };
  requires: string[];
  scripts: Record<string, string>;
  summary: string;
  homepage: string;
  license: string;
  author: string;
}

interface CondaRelease {
  summary?: string | null;
  license?: string | null;
  home_page?: string | null;
  distributions: {
    version: string;
    size: number;
    upload_time: string;
    attrs: { subdir?: string; build?: string; depends?: string[] };
  }[];
}
/** Names that differ between conda-forge and PyPI. */
const CONDA_NAMES: Record<string, string> = {
  pytorch: 'torch',
  'matplotlib-base': 'matplotlib',
  'uvicorn-standard': 'uvicorn',
  'msgpack-python': 'msgpack'
};
/** Parts of a conda environment that no wheel for this Python on Linux depends on. */
const NOT_PYTHON =
  /^(nomkl|colorama|pywin.*|win_.*|tomli|exceptiongroup|importlib[-_].*|zipp|pybind11.*|scikit-build-core|optree|gmpy2|pysocks|brotli.*|python|python_abi|_.*|lib.*|.*-gpl-tools|cuda.*|cudnn|mkl|nccl|openssl|zlib|zstd|bzip2|ca-certificates|tzdata|qhull|freetype|c-ares|snappy|lz4-c|vc|ucrt|vs.*|.*-abi3-compat|numpy_abi|sleef|magma|orc|aws-.*|re2|readline|ncurses|icu|yaml)$/;

const text = (p: Proc, url: string): Promise<SimResponse | null> =>
  p.race(request(p.host, { url })).catch(() => {
    p.job.check();
    return null;
  });

const forOneRun = <T>(ask: (p: Proc, key: string) => Promise<T>): ((p: Proc, key: string) => Promise<T>) => {
  const known = new WeakMap<Proc, Map<string, Promise<T>>>();
  return (p, key) => {
    const mine = known.get(p) ?? new Map<string, Promise<T>>();
    known.set(p, mine);
    const answer = mine.get(key) ?? ask(p, key);
    mine.set(key, answer);
    return answer;
  };
};

/**
 * The versions of a project, oldest first; null when there is no such project. PyPI's JSON and "simple" pages are
 * closed to readers like the mirror, its release feeds are open.
 */
export const versionsOf = forOneRun(async (p, name): Promise<string[] | null | 'offline'> => {
  const feed = await text(p, `https://pypi.org/rss/project/${name}/releases.xml`);
  if (feed?.status === 404) return null;
  if (feed?.status !== 200) return 'offline';
  return [...feed.body.matchAll(/<item>\s*<title>([^<]+)<\/title>/g)]
    .map((m) => m[1].trim())
    .sort(compareVersions);
});
/** The feed ends after forty releases. */
export const olderVersions = forOneRun(async (_, name) =>
  (await mirror.pypiOlder(name)).sort(compareVersions)
);

/** What conda-forge, which builds the same releases, says about one whose file PyPI does not show to us. */
async function fromConda(p: Proc, name: string, version: string): Promise<Release | null> {
  const known = await versionsOf(p, name);
  const before = (Array.isArray(known) ? known : [])
    .filter((v) => compareVersions(v, version) < 0 && !prerelease(v))
    .slice(-3)
    .reverse();
  for (const v of [version, ...before]) {
    const answer = await text(
      p,
      `https://api.anaconda.org/release/conda-forge/${name === 'torch' ? 'pytorch' : name}/${v}`
    );
    if (answer?.status !== 200) continue;
    const release = JSON.parse(answer.body) as CondaRelease;
    const build = release.distributions
      .filter(
        (f) =>
          f.attrs.subdir === 'noarch' ||
          (f.attrs.subdir === 'linux-64' && /py312|abi3/.test(f.attrs.build ?? ''))
      )
      .sort((x, y) => x.upload_time.localeCompare(y.upload_time))
      .at(-1);
    if (!build) continue;
    const pure = build.attrs.subdir === 'noarch';
    // Its names and limits are those of another system: only that something is needed carries over, and only what PyPI
    // knows too.
    const names = [
      ...new Set(
        (build.attrs.depends ?? [])
          .map((line) => line.split(' ')[0])
          .filter((dep) => !NOT_PYTHON.test(dep))
          .map((dep) => CONDA_NAMES[dep] ?? dep)
      )
    ];
    const there = await Promise.all(names.map((dep) => versionsOf(p, dep)));
    const requires = names.filter((_, i) => there[i]);
    return {
      name,
      version,
      file: {
        filename: `${name.replace(/-/g, '_')}-${version}-${pure ? 'py3-none-any' : 'cp314-cp314-manylinux_2_28_x86_64'}.whl`,
        size: build.size,
        source: false
      },
      requires,
      scripts: {},
      summary: release.summary ?? '',
      homepage: release.home_page ?? '',
      license: release.license ?? '',
      author: ''
    };
  }
  return null;
}

/** One release with what it requires; null when nobody has it. */
export const releaseOf = forOneRun(async (p, key): Promise<Release | null> => {
  const [name, version] = key.split(' ');
  const found = await p.race(mirror.pypiRelease(name, version));
  p.job.check();
  if (!found?.requires) {
    const conda = await fromConda(p, name, version);
    if (conda && !found) return conda;
    return (
      found && {
        name: found.name,
        version,
        file: { filename: found.filename, size: found.size, source: true, url: found.url },
        requires: conda?.requires ?? [],
        scripts: {},
        summary: found.summary || (conda?.summary ?? ''),
        homepage: found.homepage || (conda?.homepage ?? ''),
        license: found.license || (conda?.license ?? ''),
        author: found.author ?? ''
      }
    );
  }
  const compiled = !/-none-any\.whl$/.test(found.filename);
  return {
    name: found.name,
    version,
    // Termux has another C library than the machines the wheels were built for: what is compiled is built there.
    file:
      compiled && p.host.kind === 'phone'
        ? { filename: `${name.replace(/-/g, '_')}-${version}.tar.gz`, size: found.size, source: true }
        : {
            filename: found.filename,
            size: found.size,
            source: /\.tar\.gz$/.test(found.filename),
            url: found.url
          },
    requires: found.requires,
    scripts: found.scripts ?? {},
    summary: found.summary ?? '',
    homepage: found.homepage ?? '',
    license: found.license ?? '',
    author: found.author ?? ''
  };
});
