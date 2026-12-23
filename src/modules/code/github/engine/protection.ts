import { clock, DAY, HOUR } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { findSecrets, masked } from '@/world/key-shapes';
import { commitDiff } from '../../git/history';
import { gitStore } from '../../git/store';
import { fingerprint } from './tokens';
import type { Id, Ms } from '@/contracts/common';
import type { FoundSecret } from '@/world/key-shapes';
import type { RepoRecord } from './types';

/* Secret scanning and push protection. The keys themselves are never written down here: only their fingerprint. */

export type Excuse = 'tests' | 'false_positive' | 'later';
export type Resolution = 'revoked' | 'used_in_tests' | 'false_positive' | 'wont_fix';

interface Sighting {
  type: string;
  /** 'hf_Ab…9xYz' */
  shown: string;
  print: string;
  sha: string;
  path: string;
  line: number;
}
/** A push that was refused because of it. The id stands in the link that lets it through. */
export interface Held extends Sighting {
  id: Id;
  at: Ms;
  allowed?: Excuse;
  allowedAt?: Ms;
}
export interface SecretAlert extends Sighting {
  num: number;
  at: Ms;
  state: 'open' | 'resolved';
  resolution?: Resolution;
  resolvedAt?: Ms;
  /** Pushed although GitHub had refused it. */
  bypass?: Excuse;
  comment?: string;
}

/** By the volume of the repository, which stays the same when it is renamed. */
export const shielding = createSlice(
  'github_security',
  () => ({
    alerts: {} as Record<string, SecretAlert[]>,
    held: {} as Record<string, Held[]>,
    off: {} as Record<string, { scan?: boolean; push?: boolean }>
  }),
  {
    compact: (s) => ({
      ...s,
      held: Object.fromEntries(
        Object.entries(s.held)
          .map(([volume, list]) => [volume, list.filter(({ at }) => clock.now() - at < 60 * DAY)] as const)
          .filter(([, list]) => list.length)
      )
    })
  }
);

/** Free accounts have both for public repositories, and neither for private ones. */
export const scans = (repo: RepoRecord): boolean => !repo.private && !shielding.get().off[repo.volume]?.scan;
export const guardsPushes = (repo: RepoRecord): boolean =>
  !!repo.accountId && scans(repo) && !shielding.get().off[repo.volume]?.push;

export interface Find extends FoundSecret {
  sha: string;
  path: string;
  line: number;
}
/** What these commits brought in, each secret once, where it stood first. */
export async function secretsIn(repo: RepoRecord, shas: string[]): Promise<Find[]> {
  const store = gitStore(repo.volume);
  const out = new Map<string, Find>();
  for (const sha of [...shas].reverse())
    for (const { path, hunks } of await commitDiff(store, sha)) {
      const added = hunks.flatMap(({ lines }) => lines.filter(({ op }) => op === '+'));
      const text = added.map((line) => line.text).join('\n');
      for (const found of findSecrets(text)) {
        if (out.has(found.secret)) continue;
        const line = added[text.slice(0, found.at).split('\n').length - 1]?.after ?? 1;
        out.set(found.secret, { ...found, sha, path, line });
      }
    }
  return [...out.values()];
}

const sighting = ({ type = '', secret, sha, path, line }: Find): Sighting => ({
  type,
  shown: masked(secret),
  print: fingerprint(secret),
  sha,
  path,
  line
});

/** Whoever lets a secret through has that long to push it. */
const ALLOWED_FOR = 3 * HOUR;

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const linkId = (): Id => `3${Array.from({ length: 26 }, () => chaos.pick([...LETTERS])).join('')}`;

/** What keeps these commits out of the repository. Empty: they may come in. */
export async function heldBack(repo: RepoRecord, shas: string[]): Promise<Held[]> {
  if (!guardsPushes(repo) || !shas.length) return [];
  const before = shielding.get();
  const now = clock.now();
  const known = new Set([
    ...(before.alerts[repo.volume] ?? []).map(({ print }) => print),
    ...(before.held[repo.volume] ?? [])
      .filter(({ allowedAt = -Infinity }) => now - allowedAt < ALLOWED_FOR)
      .map(({ print }) => print)
  ]);
  const fresh = (await secretsIn(repo, shas))
    .filter(({ refused }) => refused)
    .map(sighting)
    .filter(({ print }) => !known.has(print));
  if (!fresh.length) return [];
  const held = fresh.map((one): Held => {
    const same = before.held[repo.volume]?.find(({ print }) => print === one.print);
    return { ...one, id: same?.id ?? linkId(), at: now };
  });
  shielding.set((s) => {
    const others = (s.held[repo.volume] ?? []).filter(
      (old) => !held.some(({ print }) => print === old.print)
    );
    s.held[repo.volume] = [...held, ...others].slice(0, 40);
  });
  return held;
}

export const heldAt = (repo: RepoRecord, id: string): Held | undefined =>
  shielding.get().held[repo.volume]?.find((one) => one.id === id);

export const letThrough = (repo: RepoRecord, id: Id, excuse: Excuse): void =>
  shielding.set((s) => {
    const one = s.held[repo.volume]?.find((held) => held.id === id);
    if (!one) return;
    one.allowed = excuse;
    one.allowedAt = clock.now();
  });

const FROM_EXCUSE: Record<Excuse, Resolution | undefined> = {
  tests: 'used_in_tests',
  false_positive: 'false_positive',
  later: undefined
};

/** Opens an alert, or closes it at once when the owner said that it is nothing. Null: there is one already. */
export function raise(repo: RepoRecord, find: Find, at: Ms): SecretAlert | null {
  const one = sighting(find);
  const { alerts, held } = shielding.get();
  const list = alerts[repo.volume] ?? [];
  if (list.some(({ print }) => print === one.print)) return null;
  const bypass = held[repo.volume]?.find(({ print }) => print === one.print)?.allowed;
  const resolution = bypass && FROM_EXCUSE[bypass];
  const alert: SecretAlert = {
    ...one,
    num: list.reduce((most, { num }) => Math.max(most, num), 0) + 1,
    at,
    state: resolution ? 'resolved' : 'open',
    ...(bypass && { bypass }),
    ...(resolution && { resolution, resolvedAt: at })
  };
  shielding.set((s) => {
    s.alerts[repo.volume] = [alert, ...list];
  });
  return alert;
}

export const resolveAlert = (
  repo: RepoRecord,
  num: number,
  resolution: Resolution | null,
  comment = ''
): void =>
  shielding.set((s) => {
    const alert = s.alerts[repo.volume]?.find((one) => one.num === num);
    if (!alert) return;
    alert.state = resolution ? 'resolved' : 'open';
    alert.resolution = resolution ?? undefined;
    alert.resolvedAt = resolution ? clock.now() : undefined;
    alert.comment = comment.trim() || undefined;
  });

export const setProtection = (repo: RepoRecord, change: { scan?: boolean; push?: boolean }): void =>
  shielding.set((s) => {
    const off = (s.off[repo.volume] ??= {});
    if (change.scan !== undefined) off.scan = !change.scan;
    if (change.push !== undefined) off.push = !change.push;
  });

export const forgetProtection = (volume: string): void =>
  shielding.set((s) => {
    delete s.alerts[volume];
    delete s.held[volume];
    delete s.off[volume];
  });

const HELP =
  'https://docs.github.com/code-security/secret-scanning/working-with-secret-scanning-and-push-protection/working-with-push-protection-from-the-command-line#resolving-a-blocked-push';

/** What git prints when GitHub refuses, word for word as the real one says it. */
export function refusal(fullName: string, branch: string, held: Held[]): string {
  const lines = [
    `error: GH013: Repository rule violations found for refs/heads/${branch}.`,
    '',
    '- GITHUB PUSH PROTECTION',
    '  —————————————————————————————————————————',
    '    Resolve the following violations before pushing again',
    '',
    '    - Push cannot contain secrets',
    '',
    '    ',
    '     (?) Learn how to resolve a blocked push',
    `     ${HELP}`,
    '    ',
    ...held.flatMap(({ type, sha, path, line, id }) => [
      '    ',
      `      —— ${type} ${'—'.repeat(Math.max(4, 54 - type.length))}`,
      '       locations:',
      `         - commit: ${sha}`,
      `           path: ${path}:${line}`,
      '    ',
      '       (?) To push, remove secret from commit(s) or follow this URL to allow the secret.',
      `       https://github.com/${fullName}/security/secret-scanning/unblock-secret/${id}`,
      '    '
    ]),
    ''
  ];
  return lines.map((line) => `remote: ${line}`).join('\n');
}
