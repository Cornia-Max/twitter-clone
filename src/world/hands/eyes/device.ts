import { rng } from '@/kernel/rng';
import { xAccountOf } from './accounts';
import type { Actor } from '@/contracts/actors';
import type { SimAccount } from '@/contracts/identity';

/** What somebody has on their desk and in their pocket. Theirs from the first to the last day, so it is never stored. */
export interface Device {
  /** Their machine runs Ubuntu: as it is, or inside Windows. */
  system: 'windows' | 'linux';
  terminal: 'windows' | 'gnome' | 'vscode';
  /** Dark appearance, separately, because many have only one of them dark. */
  dark: boolean;
  phoneDark: boolean;
  /** The window of their browser, in points. */
  screen: { width: number; height: number };
  phone: { width: number; height: number };
  /** Lines of their terminal. */
  rows: number;
}

const SCREENS = {
  windows: [
    [1536, 816],
    [1440, 852],
    [1366, 720]
  ],
  linux: [
    [1440, 832],
    [1600, 860]
  ]
} as const;
const PHONES = [
  [412, 915],
  [393, 852],
  [360, 780],
  [411, 891]
] as const;

export function deviceOf({ id, traits }: Pick<Actor, 'id' | 'traits'>): Device {
  const r = rng(`device:${id}`);
  const handy = traits?.techSavvy ?? 0.6;
  const system = r.weighted([
    { item: 'windows' as const, weight: 1.6 - handy },
    { item: 'linux' as const, weight: 0.5 + handy }
  ]);
  const own = system === 'linux' ? 'gnome' : system;
  const [width, height] = r.pick<readonly [number, number]>(SCREENS[system]);
  const [phoneWidth, phoneHeight] = r.pick<readonly [number, number]>(PHONES);
  return {
    system,
    terminal: r.chance(0.25 + 0.15 * handy) ? 'vscode' : own,
    dark: r.chance(0.35 + 0.35 * handy),
    phoneDark: r.chance(0.55),
    screen: { width, height },
    phone: { width: phoneWidth, height: phoneHeight },
    rows: r.pick([24, 28, 30])
  };
}

/** Where they are signed in. A service they have no account on shows them what it shows everybody. */
export function accountsFor(actor: Actor): SimAccount[] {
  const { name, avatarUrl, handles } = actor;
  const base = { displayName: name, avatarUrl, via: 'password' as const, twoFactor: false, createdAt: 0 };
  const accounts = (['huggingface', 'github'] as const).flatMap((service) => {
    const username = handles[service];
    return username ? [{ ...base, id: `eyes_${service}`, service, username }] : [];
  });
  const x = xAccountOf(actor);
  return [
    ...accounts,
    // The browser has a picture of its owner in the corner.
    {
      ...base,
      id: 'eyes_google',
      service: 'google',
      username: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@gmail.com`
    },
    ...(x
      ? [{ ...base, id: x.id, service: 'x', username: x.handle, displayName: x.name, avatarUrl: x.avatarUrl }]
      : [])
  ];
}
