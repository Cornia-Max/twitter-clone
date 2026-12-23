import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { inHomeTime, worldBrief } from '../brief';
import { deliverEmail } from '../comms';
import { publishHeadline } from '../headlines';
import { companyAddress } from '../inname';
import { record } from '../journal';
import { findOrg } from '../orgs';
import { describe, lift, nextTurn, openCase, stepIn, untilWhen } from './hold';
import { bondsOf, domainOf, isMine, nameOf } from './reach';
import { editFight, fightById, holdById, holdsIn, otherSide } from './state';
import { sameHouse } from './ties';
import { words } from './plan';
import type { Id, Ms } from '@/contracts/common';
import type { Case, Fight } from './types';

/** Where their contracts say that disputes are heard. Everybody else in the US goes to California. */
const COURTS: [domains: string[], court: string][] = [
  [['microsoft.com', 'github.com', 'amazon.com', 'aws.amazon.com'], 'a federal court in Seattle'],
  [['x.com', 'x.ai', 'tesla.com', 'spacex.com'], 'a federal court in Texas'],
  [
    ['salesforce.com', 'google.com', 'apple.com', 'openai.com', 'anthropic.com'],
    'a federal court in California'
  ]
];
const ABROAD: Record<string, string> = {
  GB: 'the High Court in London',
  FR: 'the Commercial Court in Paris',
  DE: 'the Regional Court in Munich',
  NL: 'the District Court in Amsterdam',
  CA: 'the Ontario Superior Court in Toronto'
};
/** Those the EU has named as gatekeepers. */
const GATEKEEPERS = ['google.com', 'apple.com', 'microsoft.com', 'amazon.com', 'meta.com', 'tiktok.com'];

const EUROPE = new Set(['FR', 'DE', 'NL', 'SE', 'IE', 'ES', 'IT', 'PL', 'DK', 'FI', 'AT', 'BE']);

export function whereTo(by: Id, against: Id, law: Case['law']): string {
  const [mine, theirs] = [domainOf(by), domainOf(against) ?? ''];
  const country = findOrg(mine ?? '')?.country ?? 'US';
  if (law === 'court')
    return (
      ABROAD[country] ??
      COURTS.find(([domains]) => domains.includes(theirs))?.[1] ??
      'a federal court in California'
    );
  if (country === 'GB') return 'the Competition and Markets Authority';
  const gate = GATEKEEPERS.some((one) => sameHouse(one, theirs));
  if (EUROPE.has(country)) return 'the European Commission';
  return gate ? 'the European Commission and the Federal Trade Commission' : 'the Federal Trade Commission';
}

/** What of the other side is still to be decided there. Each thing goes to a court once and to an authority once. */
export function complaintsLeft(fight: Fight, by: Id, law: Case['law'], at: Ms = clock.now()): Id[] {
  const before = (fight.cases ?? []).filter((one) => one.by === by && one.law === law);
  return holdsIn(fight.id, at)
    .filter((one) => one.by === otherSide(fight, by) && !before.some(({ holds }) => holds.includes(one.id)))
    .map(({ id }) => id);
}

/** Takes it to somebody who can order the other side to stop. False when there is nothing new to bring there. */
export function takeToLaw(
  fight: Fight,
  by: Id,
  law: Case['law'],
  about: string,
  at: Ms = clock.now()
): boolean {
  const holds = complaintsLeft(fight, by, law, at);
  if (!holds.length) return false;
  const against = otherSide(fight, by);
  const where = whereTo(by, against, law);
  const ground = about.trim().slice(0, 400) || 'abuse of a dominant position';
  stepIn(
    fight.id,
    by,
    `${law === 'court' ? 'Asked' : 'Complained to'} ${where}${law === 'court' ? ' for an urgent order' : ''}: ${ground}`,
    at
  );
  const hold = holdById(holds[0]);
  publishHeadline({
    title:
      law === 'court'
        ? `${nameOf(by)} takes ${nameOf(against)} to court`
        : `${nameOf(by)} complains about ${nameOf(against)} to regulators`,
    facts: `${nameOf(by)} went to ${where}. Ground: ${ground}.${hold ? ` It is about this: ${describe(hold)}.` : ''}`,
    kind: 'legal',
    about: isMine(by) || isMine(against) ? 'player' : 'world',
    actorId: by,
    importance: 0.45,
    tags: ['ai', 'dispute', 'court'],
    because: hold?.headlineId,
    at
  });
  openCase({ fightId: fight.id, by, law, where, holds }, ground, law === 'court' ? 5 : 11, at);
  return true;
}

const RULE = `You are the judge or the authority a dispute between two companies was brought to. You take nobody's side. Decide on the facts what a real court or authority in this place would order at this early stage: whether what is being held up has to be let go now because it most likely breaks a contract or competition law and does harm that cannot be repaired, or whether the company was free to do it. Being free to choose whom one does business with is the rule; a dominant platform that shuts out a rival is the exception; a contract that is broken is a third thing. Whoever has already been ordered to let go and does it again gets no second chance.
stop is true when it has to be let go at once. text is the order in three plain sentences: what was decided, why, and what happens next. The names of real judges are never used.`;

export async function rule(
  fightId: Id,
  by: Id,
  where: string,
  about: string,
  at: Ms,
  caseId?: Id
): Promise<void> {
  const fight = fightById(fightId);
  if (!fight || fight.over) return;
  const other = otherSide(fight, by);
  const matter = fight.cases?.find(({ id }) => id === caseId);
  if (matter?.ruled) return;
  const held = holdsIn(fightId, at).filter(
    (one) => one.by === other && (!matter || matter.holds.includes(one.id))
  );
  const decided = (stop: boolean, text: string): void =>
    void editFight(fightId, (f) => {
      const one = f.cases?.find(({ id }) => id === caseId);
      if (one) one.ruled = { at, stop, text };
    });
  // They let go before anybody had to decide.
  if (!held.length) return decided(false, 'It was let go before a decision was needed.');
  const answer = await brain.json({
    task: 'levers.rule',
    lane: isMine(by) || isMine(other) ? 'react' : 'ambient',
    system: RULE,
    maxTokens: 500,
    schema: z.object({ stop: z.boolean(), text: z.string() }),
    prompt: `${worldBrief({ news: 1, at })}
<before>${where}</before>
<complaint>\n${nameOf(by)} against ${nameOf(other)}: ${oneLine(about)}\n</complaint>
<held_up>\n${held.map((one) => `${describe(one)}, ${untilWhen(one)}. Public reason: "${oneLine(one.said)}"`).join('\n')}\n</held_up>
<between_them>\n${bondsOf(by, other).join('\n') || 'nothing known'}\n</between_them>
<so_far>\n${fight.steps
      .filter(({ quiet }) => !quiet)
      .slice(-12)
      .map(
        (one) =>
          `${inHomeTime(one.at, { month: 'short', day: 'numeric' })} ${nameOf(one.by)}: ${oneLine(one.text)}`
      )
      .join('\n')}\n</so_far>`
  });
  const text = words(answer.text, 600);
  const Where = `${where[0].toUpperCase()}${where.slice(1)}`;
  decided(answer.stop, text);
  if (answer.stop) for (const one of held) lift(one.id, `${Where} ordered it: ${text}`, at);
  else {
    stepIn(fightId, by, `${Where} decided against ${nameOf(by)}: ${text}`, at);
    publishHeadline({
      title: `${nameOf(by)} fails with its complaint about ${nameOf(other)}`,
      facts: text,
      kind: 'legal',
      about: isMine(by) || isMine(other) ? 'player' : 'world',
      actorId: other,
      importance: 0.35,
      tags: ['ai', 'dispute', 'court'],
      at
    });
    nextTurn(fight, by, 8, at);
  }
  for (const side of [by, other])
    if (isMine(side))
      tell(
        side,
        `Decision: ${nameOf(by)} against ${nameOf(other)}`,
        `${text}${answer.stop ? `\n\nFor a year ${nameOf(other)} may not do the same again. Whoever breaks the order is back before ${where} the next day.` : ''}`,
        at
      );
}

/** Word from inside the player's own company. */
export function tell(firm: Id, subject: string, text: string, at: Ms): void {
  const domain = domainOf(firm);
  deliverEmail({
    to: companyAddress(firm) ?? undefined,
    from: { name: `${nameOf(firm)} Legal`, email: `legal@${domain ?? 'company.example'}` },
    subject,
    text,
    important: true,
    provenance: 'fictional',
    at
  });
  record({ text: `${subject}. ${text}`, who: [firm], mine: true, weight: 0.4, at });
}
