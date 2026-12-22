import type { Host } from './host';

/** Files sysctl --system reads, in its order: the last one to name a key wins. */
export async function sysctlFiles(host: Host): Promise<string[]> {
  const found = new Map<string, string>();
  for (const dir of [
    '/etc/sysctl.d',
    '/run/sysctl.d',
    '/usr/local/lib/sysctl.d',
    '/usr/lib/sysctl.d',
    '/lib/sysctl.d'
  ])
    if (await host.fs.isDir(dir))
      for (const { name, type } of await host.fs.list(dir))
        if (name.endsWith('.conf') && type !== 'dir' && !found.has(name)) found.set(name, `${dir}/${name}`);
  return [
    ...[...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, path]) => path),
    ...((await host.fs.exists('/etc/sysctl.conf')) ? ['/etc/sysctl.conf'] : [])
  ];
}

export interface Setting {
  key: string;
  value: string;
  /** '-key = value': a problem with it does not matter. */
  quiet: boolean;
}
export const parseSettings = (text: string): Setting[] =>
  text
    .split('\n')
    .map((line) => /^\s*(-?)\s*([^#;=\s][^=\s]*)\s*=\s*(.*?)\s*$/.exec(line))
    .filter((m) => m !== null)
    .map(([, quiet, key, value]) => ({
      quiet: !!quiet,
      key: key.includes('/') && !key.includes('.') ? key.replace(/\//g, '.') : key,
      value
    }));

/** What systemd-sysctl and systemd-modules-load do while the machine starts. */
export async function loadSettings(host: Host): Promise<void> {
  const { fs, tuning } = host;
  const modules: string[] = [];
  const names = [
    '/etc/modules',
    ...((await fs.isDir('/etc/modules-load.d'))
      ? (await fs.list('/etc/modules-load.d')).map((f) => f.path)
      : [])
  ];
  for (const path of names)
    for (const line of (await fs.readText(path).catch(() => '')).split('\n'))
      if (/^\s*[\w-]+\s*$/.test(line)) modules.push(line.trim().replace(/-/g, '_'));
  if (modules.length) host.update((r) => void (r.modules = [...new Set([...(r.modules ?? []), ...modules])]));
  for (const path of await sysctlFiles(host))
    for (const { key, value } of parseSettings(await fs.readText(path)))
      try {
        tuning.set(key, value);
      } catch {
        // systemd-sysctl notes it in the journal and goes on.
      }
}
