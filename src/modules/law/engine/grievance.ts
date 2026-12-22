import { clock, DAY } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { getActor } from '@/world/actors';
import { agreementsWith } from '@/world/agreements';
import { isAboutPlayer } from '@/world/deeds';
import { journal, overlap } from '@/world/journal';
import { playerName } from '@/world/player';
import { law } from './state';
import type { AbilityArgs } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Grievance } from '@/contracts/law';
import type { JournalEntry } from '@/world/journal';

/* Nobody sues over nothing. What somebody could hold against the player is looked up, never thought up. */

const HARM =
  /\b(unpaid|not (been )?pa(y|id)|refus|owe[sd]?|overdue|late|collections|fired|dismissed|laid off|breach|broke|broken|copie[sd]|copying|stole|stolen|theft|leak|publish(ed)? .*(private|secret|without)|insult|lie[sd]\b|lying|false|fake|mislead|deceiv|defam|slander|threat|harass|hack|scrap(ed|ing)|without (permission|consent|a licen[cs]e|asking)|copyright|trade ?mark|patent|licen[cs]e|infring|impersonat|cancel|never (sent|delivered|answered|arrived)|did not (pay|deliver|answer|do|show)|missed|refund|damage|injur|fraud|scam|cheat|spam|discriminat|poach|privacy|personal data|secret)/i;

const REMEMBERED = 400 * DAY;

/** Things of the case itself are not a reason for the next one. */
const LEGAL = /^(case|visit|leak|law):/;

const uses = (id: string): boolean => id in law.get().used;

export const markUsed = (grievanceId: Id, caseId: Id): void =>
  law.set((s) => void (s.used[grievanceId] = caseId));

function harms(entry: JournalEntry, actorId: Id, name: string, angry: boolean): boolean {
  if (entry.weight < 0.15 || LEGAL.test(entry.key ?? '') || !isAboutPlayer(entry.text)) return false;
  const concerned =
    entry.who.includes(actorId) || (entry.public && name.length > 3 && entry.text.includes(name));
  return concerned && (HARM.test(entry.text) || (angry && entry.weight >= 0.3));
}

/** Newest first. Empty for nearly everybody, nearly always. */
export function grievancesOf(actorId: Id): Grievance[] {
  const actor = getActor(actorId);
  if (!actor) return [];
  const since = clock.now() - REMEMBERED;
  const angry = actor.relation.sentiment <= -15;
  const fromContracts = agreementsWith(actorId)
    .filter(
      ({ status, brokenBy, claim, id }) =>
        status === 'breached' && brokenBy !== 'counterparty' && !claim && !uses(id)
    )
    .map(({ id, title, log }): Grievance => ({
      id,
      agreementId: id,
      at: log.at(-1)?.at ?? 0,
      text: `${playerName()} broke the contract "${title}": ${log.at(-1)?.text ?? ''}`
    }));
  const fromLife: Grievance[] = [];
  const { entries } = journal.get();
  for (let i = entries.length - 1; i >= 0 && fromLife.length < 5; i--) {
    const entry = entries[i];
    if (entry.at < since) break;
    if (!uses(entry.id) && harms(entry, actorId, actor.name, angry))
      fromLife.push({ id: entry.id, text: entry.text, at: entry.at });
  }
  return [...fromContracts, ...fromLife].sort((a, b) => b.at - a.at).slice(0, 5);
}

/** Stays the same however the list changes between the decision and the deed. */
export const numberOf = ({ id }: Pick<Grievance, 'id'>): number => 100 + (hash(id) % 900);

export const listed = (list: Grievance[]): string =>
  list.map((g) => `#${numberOf(g)} ${g.text.slice(0, 220)}`).join(' / ');

/** The fact a text is about: by its number, or because it plainly tells the same story. */
export function chosen(list: Grievance[], { text = '' }: AbilityArgs): Grievance | undefined {
  const number = /#\s?(\d{3})/.exec(text)?.[1];
  if (number) return list.find((g) => numberOf(g) === Number(number));
  const plain = (value: string): string => value.replaceAll(playerName(), '');
  const [best] = list
    .map((g) => ({ g, score: overlap(plain(g.text), plain(text)) }))
    .sort((a, b) => b.score - a.score);
  return best && best.score >= 0.4 ? best.g : undefined;
}
