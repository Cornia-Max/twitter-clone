import { clock, DAY, HOUR } from '@/kernel/clock';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { usd } from '../money';
import { playerName } from '../player';
import { settle, stepIn } from './hold';
import { takeToLaw } from './mind';
import { nameOf } from './reach';
import { editFight, fightById, otherSide } from './state';
import type { Cents, Id } from '@/contracts/common';

/* What the head of a company does in a fight, from the console. */

export type Done = { ok: true } | { ok: false; message: string };
const gone: Done = { ok: false, message: 'This is over already.' };

const pay = (firm: Id, cents: Cents, what: string): boolean =>
  !cents || (tryService('hq')?.book({ companyId: firm, cents: -cents, what, kind: 'legal' }) ?? false);

/** Says something to the other side. They read it soon and answer by what it is worth to them. */
export function sayTo(fightId: Id, firm: Id, text: string, cents: Cents = 0): Done {
  const fight = fightById(fightId);
  const said = text.trim();
  if (!fight || fight.over) return gone;
  if (!said) return { ok: false, message: 'Write something first.' };
  const now = clock.now();
  const other = otherSide(fight, firm);
  stepIn(
    fightId,
    firm,
    `${playerName()} wrote to ${nameOf(other)}: "${said.slice(0, 900)}"${cents ? ` With an offer of ${usd(cents)}.` : ''}`,
    now
  );
  editFight(fightId, (f) => void (f.offer = { by: firm, text: said.slice(0, 500), cents, at: now }));
  schedule('levers.turn', { fightId, by: other }, { in: 0.2 * HOUR, key: `levers.turn:${fightId}` });
  return { ok: true };
}

export function takeOffer(fightId: Id, firm: Id): Done {
  const fight = fightById(fightId);
  if (!fight?.offer || fight.over || fight.offer.by === firm) return gone;
  const { text, cents, by } = fight.offer;
  if (!pay(firm, cents, `Agreement with ${nameOf(by)}`))
    return { ok: false, message: `The company does not have ${usd(cents)}.` };
  settle(fightId, `${nameOf(firm)} and ${nameOf(by)} agreed on this: "${text}"`);
  return { ok: true };
}

export function goToLaw(fightId: Id, firm: Id, law: 'authority' | 'court', about: string): Done {
  const fight = fightById(fightId);
  if (!fight || fight.over) return gone;
  if (fight.steps.some(({ by, text }) => by === firm && /^(Asked|Complained to) /.test(text)))
    return { ok: false, message: 'That is under way already.' };
  takeToLaw(fight, firm, law, about);
  return { ok: true };
}

/** The way round it is paid for and built. */
export function build(fightId: Id, firm: Id): Done {
  const fight = fightById(fightId);
  if (!fight?.plan || fight.over || fight.plan.startedAt) return gone;
  const { cents, days, text } = fight.plan;
  if (!pay(firm, cents, 'A way round what is held up'))
    return { ok: false, message: `The company does not have ${usd(cents)}.` };
  const at = clock.now();
  editFight(fightId, (f) => void (f.plan!.startedAt = at));
  stepIn(fightId, firm, `Builds a way round it: ${text}`, at, true);
  schedule('levers.around', { fightId }, { at: at + days * DAY, key: `levers.around:${fightId}` });
  return { ok: true };
}
