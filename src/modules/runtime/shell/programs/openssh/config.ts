import type { Proc } from '../../host/proc';

export const fromHome = (p: Proc, path: string): string =>
  path.replace(/^~(?=\/|$)/, p.host.home).replace(/%d/g, p.host.home);

/** Options of ssh_config, lower case; IdentityFile, LocalForward and the like may stand there several times. */
export type SshConfig = Record<string, string[]>;

const matches = (pattern: string, name: string): boolean =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
    'i'
  ).test(name);

export function parseOption(line: string): [string, string] | null {
  const match = /^\s*([A-Za-z]\w*)(?:\s*=\s*|\s+)(.+?)\s*$/.exec(line);
  return match ? [match[1].toLowerCase(), match[2].replace(/^"(.*)"$/, '$1')] : null;
}

/** What applies to a host: the first value of an option wins, as in the manual. */
export function parseConfig(text: string, name: string): SshConfig {
  const found: SshConfig = {};
  let applies = true;
  for (const line of text.split('\n')) {
    if (/^\s*(#|$)/.test(line)) continue;
    const option = parseOption(line);
    if (!option) continue;
    const [key, value] = option;
    if (key === 'host') {
      const patterns = value.split(/\s+/);
      applies =
        patterns.some((g) => !g.startsWith('!') && matches(g, name)) &&
        !patterns.some((g) => g.startsWith('!') && matches(g.slice(1), name));
    } else if (key === 'match') applies = /^all$/i.test(value);
    else if (applies) (found[key] ??= []).push(value);
  }
  return found;
}

export async function configFor(p: Proc, name: string, file?: string): Promise<SshConfig> {
  if (file === 'none') return {};
  const path = file ? p.path(fromHome(p, file)) : `${p.host.home}/.ssh/config`;
  return parseConfig(await p.fs.readText(path).catch(() => ''), name);
}
