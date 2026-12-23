import { normalizeDist } from '../../host/host';
import { Fatal } from '../../host/proc';
import { olderVersions, releaseOf, versionsOf } from './catalogue';
import { compareVersions, markerApplies, parseRequirement, prerelease, satisfies } from './versions';
import type { Proc } from '../../host/proc';
import type { Release } from './catalogue';
import type { Requirement } from './versions';

export interface Pick {
  name: string;
  version: string;
  /** Missing when that version is here already. */
  release?: Release;
}
interface Wish {
  req: Requirement;
  /** The distribution that asks for it; none when the player does. */
  from?: string;
}
interface Node {
  wishes: Wish[];
  extras: Set<string>;
  pick: Pick;
}
interface Options {
  upgrade?: boolean;
  /** Take new copies of what is here. */
  force?: boolean;
  /** As if nothing were installed. */
  apart?: boolean;
  noDeps?: boolean;
  pre?: boolean;
  on?: (event: { req: Requirement; from?: string; pick: Pick }) => void;
  /** A version was taken back because something else needs another one. */
  onRetry?: (name: string) => void;
}

const missing = (req: Requirement, versions: string[]): Fatal =>
  new Fatal(
    `ERROR: Could not find a version that satisfies the requirement ${req.name}${req.spec} (from versions: ${versions.join(', ') || 'none'})\nERROR: No matching distribution found for ${req.name}${req.spec}`,
    1,
    false
  );
/** PyPI has these built for other machines only, and no source either: on Android pip finds nothing. */
const NEVER_ON_ANDROID =
  /^(torch|torchvision|torchaudio|torchcodec|triton|tensorflow|jaxlib|onnxruntime(-gpu)?|bitsandbytes|xformers|cupy-cuda\d+x|nvidia-[\w-]+|cuda-[\w-]+)$/;
const FROM_TERMUX = /^(torch|torchvision|torchaudio|torchcodec|onnxruntime)$/;
const notForAndroid = (req: Requirement): Fatal => {
  const name = normalizeDist(req.name);
  return new Fatal(
    `${missing(req, []).message}${FROM_TERMUX.test(name) ? `\n[mirrorworld] PyPI has no ${name} for Android. Termux brings its own: pkg install python-${name}` : ''}`,
    1,
    false
  );
};
const unreachable = (req: Requirement): Fatal =>
  new Fatal(
    `WARNING: Retrying (Retry(total=4, connect=None, read=None, redirect=None, status=None)) after connection broken by 'NewConnectionError('Failed to establish a new connection: [Errno -3] Temporary failure in name resolution')': /simple/${normalizeDist(req.name)}/\nERROR: Could not find a version that satisfies the requirement ${req.name}${req.spec} (from versions: none)\nERROR: No matching distribution found for ${req.name}${req.spec}`,
    1,
    false
  );

/**
 * PyPI lists this version, but its file has a name nobody could guess, and the page with the names is closed to us.
 * Whoever depends on it does install, so it is there: without a size, and without what it requires itself.
 */
const unnamed = (name: string, version: string): Release => ({
  name,
  version,
  file: {
    filename: `${name.replace(/-/g, '_')}-${version}-cp314-cp314-linux_x86_64.whl`,
    size: 0,
    source: false
  },
  requires: [],
  scripts: {},
  summary: '',
  homepage: '',
  license: '',
  author: ''
});

/** Metadata of installed distributions lies next to them, as pip leaves it. */
export async function installedRequires(
  p: Proc,
  site: string,
  name: string,
  version: string
): Promise<string[]> {
  const metadata = await p.fs
    .readText(`${site}/${name.replace(/-/g, '_')}-${version}.dist-info/METADATA`)
    .catch(() => null);
  if (metadata !== null) return [...metadata.matchAll(/^Requires-Dist: (.*)$/gm)].map((m) => m[1]);
  // Builds with a local version, like torch 2.9.0+cu128, come from elsewhere and bring their own libraries.
  if (version.includes('+')) return [];
  return (await releaseOf(p, `${name} ${version}`).catch(() => null))?.requires ?? [];
}

/** Everything a set of requirements pulls in. Every wish about a distribution counts, whoever has it and whenever. */
export async function resolve(
  p: Proc,
  site: string,
  roots: Requirement[],
  { upgrade, force, apart, noDeps, pre, on, onRetry }: Options = {}
): Promise<Pick[]> {
  const here: Record<string, string> = apart ? {} : p.host.pipPackages(p.env.VIRTUAL_ENV);
  const machine = p.host.kind === 'phone' ? 'aarch64' : 'x86_64';
  const pins = new Map<string, string>();
  const told = new Set<string>();
  const absent = new Set<string>();
  const tried = new Map<string, number>();
  const picked = new Map<string, string>();
  const retry = (name: string): void => {
    if (told.has(name)) return;
    told.add(name);
    onRetry?.(name);
  };

  const fitting = async (name: string, wishes: Wish[]): Promise<string[]> => {
    if (p.host.kind === 'phone' && NEVER_ON_ANDROID.test(name)) throw notForAndroid(wishes[0].req);
    const known = await versionsOf(p, name);
    if (known === 'offline') throw unreachable(wishes[0].req);
    if (!known) throw missing(wishes[0].req, []);
    const specs = wishes.map((w) => w.req.spec).filter(Boolean);
    const exact = specs.flatMap((s) => /^===?\s*([^,*]+)$/.exec(s)?.[1] ?? []);
    const early = pre || specs.some((s) => prerelease(s)) || known.every(prerelease);
    const among = (list: string[]): string[] =>
      list.filter((v) => (early || !prerelease(v)) && specs.every((s) => satisfies(v, s)));
    let fits = among(known);
    if (!fits.length && known.length >= 40) fits = among(await olderVersions(p, name));
    if (!fits.length && exact.length && specs.every((s) => satisfies(exact[0], s))) fits = [exact[0]];
    return fits.filter((v) => !absent.has(`${name} ${v}`));
  };

  /** One walk through the tree. Null when a version had to change, which changes what hangs on it. */
  const walk = async (): Promise<Map<string, Node> | null> => {
    const nodes = new Map<string, Node>();
    let level: Wish[] = roots.map((req) => ({ req }));
    while (level.length) {
      const next: Wish[] = [];
      const names = [...new Set(level.map(({ req }) => normalizeDist(req.name)))];
      const settle = async (name: string): Promise<{ name: string; node: Node; extras: string[] } | null> => {
        const fresh = level.filter(({ req }) => normalizeDist(req.name) === name);
        const known = nodes.get(name);
        const wishes = [...(known?.wishes ?? []), ...fresh];
        const extras = fresh.flatMap(({ req }) => req.extras).filter((e) => !known?.extras.has(e));
        const specs = wishes.map((w) => w.req.spec);
        const fits = (version?: string): boolean => !!version && specs.every((s) => satisfies(version, s));
        if (known && fits(known.pick.version))
          return {
            name,
            extras,
            node: { wishes, extras: new Set([...known.extras, ...extras]), pick: known.pick }
          };

        const root = fresh.some((w) => !w.from);
        const keep = !force || !root ? here[name] : undefined;
        const pinned = pins.get(name);
        let version = pinned ?? (keep && !(upgrade && root) && fits(keep) ? keep : undefined);
        if (!version || !fits(version)) {
          const options = await fitting(name, wishes);
          version = options.at(-1);
          if (!version) {
            if (await stepBack(wishes)) return null;
            throw conflict(name, wishes, (await versionsOf(p, name)) as string[]);
          }
          if (known || pinned) {
            pins.set(name, version);
            retry(wishes[0].req.name);
            return null;
          }
        }
        if (version === keep)
          return {
            name,
            extras,
            node: { wishes, extras: new Set(extras), pick: { name: wishes[0].req.name, version } }
          };
        const listed = await versionsOf(p, name);
        const release =
          (await releaseOf(p, `${name} ${version}`)) ??
          (!root && Array.isArray(listed) && listed.includes(version) ? unnamed(name, version) : null);
        if (!release) {
          // A version without a file for this machine does not count: the next older one that fits does.
          absent.add(`${name} ${version}`);
          const [older] = (await fitting(name, wishes)).slice(-1);
          if (!older || (tried.get(name) ?? 0) >= 6) throw missing(wishes[0].req, []);
          tried.set(name, (tried.get(name) ?? 0) + 1);
          pins.set(name, older);
          return null;
        }
        return {
          name,
          extras,
          node: { wishes, extras: new Set(extras), pick: { name: release.name, version, release } }
        };
      };
      for (let i = 0; i < names.length; i += 8) {
        const settled = await Promise.all(names.slice(i, i + 8).map(settle));
        p.job.check();
        if (settled.includes(null)) return null;
        const needs = await Promise.all(
          settled.map((s) =>
            noDeps
              ? []
              : (s!.node.pick.release?.requires ?? installedRequires(p, site, s!.name, s!.node.pick.version))
          )
        );
        for (const [k, item] of settled.entries()) {
          const { name, node, extras } = item!;
          const first = !nodes.has(name);
          nodes.set(name, node);
          picked.set(name, node.pick.version);
          const mark = `${name} ${node.pick.version}`;
          if (first && !told.has(mark)) {
            told.add(mark);
            const { req, from } = node.wishes[0];
            on?.({ req, from, pick: node.pick });
          }
          if (!first && !extras.length) continue;
          for (const line of needs[k]) {
            const need = parseRequirement(line);
            if (need && markerApplies(need.marker, [...node.extras], machine))
              next.push({ req: need, from: name });
          }
        }
      }
      level = next;
    }
    return nodes;
  };

  /** Something that nobody asked for by version can be an older one, which asks for less. */
  const stepBack = async (wishes: Wish[]): Promise<boolean> => {
    for (const { from } of [...wishes].reverse()) {
      if (!from || (tried.get(from) ?? 0) >= 6) continue;
      const own = roots.filter((r) => normalizeDist(r.name) === from).map((req) => ({ req }));
      const at = pins.get(from) ?? picked.get(from) ?? here[from];
      const options = (
        await fitting(from, own.length ? own : [{ req: { name: from, extras: [], spec: '', marker: '' } }])
      ).filter((v) => !at || compareVersions(v, at) < 0);
      const version = options.at(-1);
      if (!version) continue;
      tried.set(from, (tried.get(from) ?? 0) + 1);
      pins.set(from, version);
      retry(from);
      return true;
    }
    return false;
  };
  const conflict = (name: string, wishes: Wish[], versions: string[]): Fatal => {
    if (wishes.length === 1)
      return missing(
        wishes[0].req,
        versions.filter((v) => !prerelease(v))
      );
    const asked = (w: Wish): string =>
      w.from ? `${w.from} ${pins.get(w.from) ?? picked.get(w.from) ?? here[w.from] ?? ''}`.trim() : '';
    const lines = [
      ...new Set(
        wishes.map((w) =>
          w.from
            ? `    ${asked(w)} depends on ${name}${w.req.spec}`
            : `    The user requested ${w.req.name}${w.req.spec}`
        )
      )
    ];
    const who = [
      ...new Set(wishes.map((w) => (w.from ? asked(w).replace(' ', '==') : `${w.req.name}${w.req.spec}`)))
    ];
    return new Fatal(
      `ERROR: Cannot install ${who.slice(0, -1).join(', ')}${who.length > 1 ? ' and ' : ''}${who.at(-1)} because these package versions have conflicting dependencies.\n\nThe conflict is caused by:\n${lines.join('\n')}\n\nTo fix this you could try to:\n1. loosen the range of package versions you've specified\n2. remove package versions to allow pip to attempt to solve the dependency conflict\n\nERROR: ResolutionImpossible: for help visit https://pip.pypa.io/en/latest/topics/dependency-resolution/#dealing-with-dependency-conflicts`,
      1,
      false
    );
  };
  for (let round = 0; round < 60; round++) {
    const nodes = await walk();
    if (nodes) return [...nodes.values()].map((n) => n.pick);
  }
  throw new Fatal(
    'error: resolution-too-deep\n\n× Dependency resolution exceeded maximum depth\n╰─> Pip cannot resolve the current dependencies as the dependency graph is too complex for pip to solve efficiently.',
    1,
    false
  );
}
