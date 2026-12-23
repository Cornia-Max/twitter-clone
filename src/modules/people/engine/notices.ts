import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { getActor } from '@/world/actors';
import { notify } from '@/world/comms';
import { isInstalled } from '@/os/api';
import { linkedin } from './state';
import type { Notice } from './types';

/** An entry under the bell on LinkedIn, and a push for the ones worth one. */
export function notice(
  input: Omit<Notice, 'id' | 'at' | 'read'> & { at?: number; push?: boolean; title?: string }
): void {
  const { push, title, at = clock.now(), ...rest } = input;
  if (!linkedin.get().me) return;
  linkedin.set((s) => {
    // Who presses a button under one post is told in one line that goes on counting.
    const same = s.notices.find(
      (n) =>
        n.kind === rest.kind &&
        n.path === rest.path &&
        (rest.kind === 'reaction' || (n.actorId === rest.actorId && n.text === rest.text))
    );
    if (same) Object.assign(same, { ...rest, at, read: false });
    else s.notices.push({ ...rest, id: newId('lin'), at, read: false });
  });
  if (!push || !isInstalled('linkedin')) return;
  const actor = rest.actorId ? getActor(rest.actorId) : undefined;
  notify({
    appId: 'linkedin',
    title: title ?? 'LinkedIn',
    body: `${actor ? `${actor.name} ` : ''}${rest.text}`,
    path: rest.path,
    avatarUrl: actor?.avatarUrl,
    group: `li:${rest.kind}`,
    at
  });
}
