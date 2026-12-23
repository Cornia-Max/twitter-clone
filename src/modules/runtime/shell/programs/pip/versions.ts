import { normalizeDist } from '../../host/host';

export interface Requirement {
  name: string;
  extras: string[];
  spec: string;
  marker: string;
}

export function parseRequirement(text: string): Requirement | null {
  const [body, marker = ''] = text.split(';').map((s) => s.trim());
  const match =
    /^([A-Za-z0-9][\w.-]*)\s*(?:\[([^\]]*)\])?\s*\(?\s*((?:(?:===|==|~=|!=|<=|>=|<|>)[^()]*)?)\)?$/.exec(
      body
    );
  return (
    match && {
      name: match[1],
      extras: (match[2] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      spec: match[3].trim(),
      marker
    }
  );
}

/** PEP 440 order for the versions that matter here: numbers first, then pre-releases before finals. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): { nums: number[]; pre: number } => {
    const [, release, tail] = /^v?(\d+(?:\.\d+)*)(.*?)(?:\+.*)?$/.exec(v) ?? ['', '0', ''];
    const kind = /dev/.test(tail)
      ? -4
      : /a/.test(tail)
        ? -3
        : /b/.test(tail)
          ? -2
          : /rc|c\d/.test(tail)
            ? -1
            : /post/.test(tail)
              ? 1
              : 0;
    return {
      nums: release.split('.').map(Number),
      pre: kind * 1000 + (kind ? Number(/(\d+)$/.exec(tail)?.[1] ?? 0) : 0)
    };
  };
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return d;
  }
  return x.pre - y.pre;
}
export function satisfies(version: string, spec: string): boolean {
  return spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .every((part) => {
      const [, op, want] = /^(===|==|~=|!=|<=|>=|<|>)\s*(.+)$/.exec(part) ?? [];
      if (!op) return true;
      if (want.endsWith('.*')) {
        const same = `${version}.`.startsWith(want.slice(0, -1));
        return op === '!=' ? !same : same;
      }
      const d = compareVersions(version, want);
      if (op === '~=')
        return d >= 0 && `${version}.`.startsWith(`${want.split('.').slice(0, -1).join('.')}.`);
      return (
        { '===': d === 0, '==': d === 0, '!=': d !== 0, '<=': d <= 0, '>=': d >= 0, '<': d < 0, '>': d > 0 }[
          op
        ] ?? true
      );
    });
}
export const prerelease = (v: string): boolean => /(a|b|rc|dev)\d*/.test(v);

/** Does a dependency apply to CPython 3.14 on Linux with these extras? */
export function markerApplies(marker: string, extras: string[], machine = 'x86_64'): boolean {
  if (!marker) return true;
  const values: Record<string, string> = {
    python_version: '3.14',
    python_full_version: '3.14.2',
    sys_platform: 'linux',
    platform_system: 'Linux',
    os_name: 'posix',
    platform_machine: machine,
    implementation_name: 'cpython',
    platform_python_implementation: 'CPython'
  };
  const tokens = marker.match(/\(|\)|\band\b|\bor\b|not in|in\b|[<>=!~]=?=?|"[^"]*"|'[^']*'|[\w.]+/g) ?? [];
  let at = 0;
  const atom = (): boolean => {
    if (tokens[at] === '(') {
      at++;
      const value = either();
      at++;
      return value;
    }
    const [left, op, right] = tokens.slice(at, (at += 3));
    const read = (t = ''): string => (/^["']/.test(t) ? t.slice(1, -1) : (values[t] ?? ''));
    if (left === 'extra' || right === 'extra')
      return (
        extras.map(normalizeDist).includes(normalizeDist(read(left === 'extra' ? right : left))) ===
        (op === '==')
      );
    const [a, b] = [read(left), read(right)];
    if (op === 'in') return b.includes(a);
    if (op === 'not in') return !b.includes(a);
    return /version/.test(`${left}${right}`) ? satisfies(a, `${op}${b}`) : op === '!=' ? a !== b : a === b;
  };
  const both = (): boolean => {
    let value = atom();
    while (tokens[at] === 'and') {
      at++;
      value = atom() && value;
    }
    return value;
  };
  function either(): boolean {
    let value = both();
    while (tokens[at] === 'or') {
      at++;
      value = both() || value;
    }
    return value;
  }
  return either();
}
