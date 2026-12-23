import { getActor } from '@/world/actors';
import { bus } from '@/kernel/bus';
import { addFanPlace } from '@/world/fans';
import { receive } from './threads';
import { linkedin } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** The player has written to somebody on LinkedIn. */
    'linkedin.sent': { actorId: Id; text: string };
  }
}

/** A message on LinkedIn to whoever runs the name: where people ask for a job there, or write as somebody of the trade. */
export const startFanLetters = (): Unsubscribe =>
  addFanPlace({
    id: 'linkedin',
    name: 'LinkedIn',
    what: () =>
      linkedin.get().me
        ? 'a direct message on LinkedIn to whoever runs the name, under their real name and with their job: somebody of the trade, or somebody who wants to work there; two to five sentences'
        : '',
    say: (_nameId, { actor, text, at }) => {
      if (!linkedin.get().me || !getActor(actor.id)) return false;
      receive(actor.id, text, at);
      return true;
    },
    watch: (answered) => bus.on('linkedin.sent', ({ actorId, text }) => answered(actorId, text, 'linkedin'))
  });
