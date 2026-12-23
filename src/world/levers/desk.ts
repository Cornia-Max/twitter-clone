import { clock, HOUR } from '@/kernel/clock';
import { schedule } from '@/kernel/scheduler';
import { playerName } from '../player';
import { planOf, startAround } from './around';
import { settle, stepIn } from './hold';
import { takeToLaw } from './law';
import { MOST_TURNS, payOffer, termsOf } from './mind';
import { move, tooPoor } from './purse';
import { nameOf } from './reach';
import { editFight, fightById, otherSide } from './state';
import type { Cents, Id } from '@/contracts/common';

/* What the head of a company does in a fight, from the console. */

export type Done = { ok: true } | { ok: false; message: string };
const gone: Done = { ok: false, message: 'This is over already.' };

/** Money that goes with a letter, and who pays it once the other side agrees. */
export interface Terms {
  cents: Cents;
  payer: 'we' | 'they';
}

/** Says something to the other side. They read it soon and answer by what it is worth to them. */
export function sayTo(fightId: Id, firm: Id, text: string, money?: Terms): Done {
  const fight = fightById(fightId);
  const said = text.trim();
  if (!fight || fight.over) return gone;
  if (!said) return { ok: false, message: 'Write something first.' };
  const now = clock.now();
  const other = otherSide(fight, firm);
  const offer = {
    by: firm,
    text: said.slice(0, 900),
    cents: money?.cents ?? 0,
    ...(money && { payer: money.payer === 'we' ? firm : other }),
    at: now
  };
  const terms = termsOf(offer, other);
  stepIn(
    fightId,
    firm,
    `${playerName()} wrote to ${nameOf(other)}: "${said.slice(0, 900)}"${terms ? ` The offer with it: ${terms}.` : ''}`,
    now
  );
  editFight(fightId, (f) => {
    f.offer = offer;
    // Whoever is written to answers, however long it has been going on.
    f.turns = Math.min(f.turns, MOST_TURNS - 3);
  });
  schedule('levers.turn', { fightId, by: other }, { in: 0.2 * HOUR, key: `levers.turn:${fightId}` });
  return { ok: true };
}

export function takeOffer(fightId: Id, firm: Id): Done {
  const fight = fightById(fightId);
  if (!fight?.offer || fight.over || fight.offer.by === firm) return gone;
  const { offer } = fight;
  const paid = payOffer(offer, [firm, offer.by]);
  if (!paid.ok) return { ok: false, message: tooPoor(firm, offer.cents) };
  const terms = termsOf(offer, firm);
  settle(
    fightId,
    `${nameOf(firm)} and ${nameOf(offer.by)} agreed on this: "${offer.text}"${terms ? ` ${terms}.` : ''}`
  );
  return { ok: true };
}

export function goToLaw(fightId: Id, firm: Id, law: 'authority' | 'court', about: string): Done {
  const fight = fightById(fightId);
  if (!fight || fight.over) return gone;
  return takeToLaw(fight, firm, law, about)
    ? { ok: true }
    : { ok: false, message: 'They have this before them already, or have decided about it.' };
}

/** The way round it is paid for and built. */
export function build(fightId: Id, firm: Id): Done {
  const fight = fightById(fightId);
  const plan = fight && planOf(fight, firm);
  if (!plan || fight.over || plan.startedAt) return gone;
  if (!move(firm, -plan.cents, 'A way round what is held up', 'Engineering'))
    return { ok: false, message: tooPoor(firm, plan.cents) };
  const at = clock.now();
  startAround(fightId, firm, at);
  stepIn(fightId, firm, `Builds a way round it: ${plan.text}`, at, true);
  return { ok: true };
}
