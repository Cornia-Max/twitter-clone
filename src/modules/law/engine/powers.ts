import { clock, DAY } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { controls } from '@/world/holdings';
import { overlap } from '@/world/journal';
import { usd } from '@/world/money';
import { orgOf } from '@/world/orgs';
import { currentCompany } from '@/world/company';
import { grantPowers } from '@/world/powers';
import { authoritiesHere, authorityPowers, complain, isAuthorityActor } from './authorities';
import { counselPowers } from './counsel';
import { change, enter, isPublic, opponentOf } from './docket';
import { notifyPlayer } from './filing';
import { chosen, grievancesOf, listed, markUsed } from './grievance';
import { movesIn } from './moves';
import { open } from './open';
import { allCases, caseOf, casesAgainst } from './state';
import type { AbilityArgs, Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Grievance, LegalCase, NewCase } from '@/contracts/law';
import type { Power } from '@/world/powers';

/* What people can do with the law. They have these powers only while there is something that really happened. */

/** '#123 | breach of contract | take the post down' */
interface Claimed {
  cause: string;
  relief?: string;
}

function parse(text: string): Claimed {
  const [first = '', ...rest] = text.replace(/#\s?\d{3}\s*[|:,-]?\s*/, '').split('|');
  const relief = rest.join(' ').trim();
  return {
    cause: first.trim().replace(/\.$/, '').slice(0, 90) || 'damages',
    ...(relief && !/^(nothing|none|no|-)\.?$/i.test(relief) && { relief: relief.slice(0, 240) })
  };
}

const kindOf = (actor: Actor, cause: string): LegalCase['kind'] =>
  /copyright|trade ?mark|patent|trade secret|licen[cs]e|dmca/i.test(cause)
    ? 'ip'
    : /wage|salary|dismissal|termination|overtime|employ|severance/i.test(cause) ||
        /works? (for|at) the player/i.test(actor.occupation ?? '')
      ? 'employment'
      : 'civil';

/** People demand too much. Courts deal with that; only sums that mean nothing are refused. */
const plausible = (actor: Actor, amount: number): boolean =>
  amount >= 0 && amount <= (actor.kind === 'org' ? 2_000_000_000 : 25_000_000);

function facts(list: Grievance[], g: Grievance): string {
  const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });
  const others = list.filter((x) => x.id !== g.id && overlap(x.text, g.text) > 0.25);
  return [g, ...others]
    .sort((a, b) => a.at - b.at)
    .map(({ at, text }) => `${day(at)}: ${text}`)
    .join('\n');
}

function claimPowers(actor: Actor): Power[] {
  // Real people are never made to accuse anybody; the player's own companies do not sue their owner.
  if (actor.kind === 'service' || (actor.kind === 'public_figure' && actor.real) || controls(actor.id))
    return [];
  if (isAuthorityActor(actor)) return [];
  const list = grievancesOf(actor.id);
  if (!list.length || casesAgainst(actor.id).some(({ stage }) => stage !== 'closed')) return [];
  const facts_ = `Facts: ${listed(list)}`;
  const allow = (args: AbilityArgs): true | string =>
    !chosen(list, args)
      ? 'start with the number of one of the listed facts'
      : args.amount === undefined || !plausible(actor, args.amount)
        ? 'name the amount demanded in dollars, 0 when it is not about money'
        : args.amount === 0 && !parse(args.text ?? '').relief
          ? 'demand something: money, or what has to stop'
          : true;
  const start = (args: AbilityArgs, more: Partial<NewCase>, at: number): string => {
    const g = chosen(list, args);
    if (!g) return '';
    const { cause, relief } = parse(args.text ?? '');
    const file = open({
      kind: kindOf(actor, cause),
      cause,
      relief,
      facts: facts(list, g),
      demandCents: Math.round((args.amount ?? 0) * 100),
      playerIs: 'defendant',
      // Things done as a company are claimed from the company.
      companyId:
        /\b(company|inc|llc|ltd|customer|employee|fired|contract|service|website|model|dataset)\b/i.test(
          g.text
        )
          ? currentCompany()?.id
          : undefined,
      actorId: actor.id,
      agreementId: g.agreementId,
      at,
      ...more
    });
    markUsed(g.id, file.id);
    return '';
  };
  const form =
    'text: "#number of the fact | legal ground in a few words | what has to stop or be done besides money, or nothing". amount: dollars demanded, 0 for none.';
  const powers: Power[] = [
    {
      id: 'send_legal_letter',
      what: `Has a lawyer write to the player and demand something, with a deadline; the usual first step. ${facts_}. ${form}`,
      weight: 0.55,
      allow,
      run: (args, moment) => start(args, {}, moment?.at ?? clock.now())
    },
    {
      id: 'sue',
      what: `Takes the player to court at once, without a letter. Public, slow, expensive; for those who mean it. ${facts_}. ${form}`,
      weight: 0.7,
      allow,
      run: (args, moment) => start(args, { immediately: true }, moment?.at ?? clock.now())
    }
  ];
  if (list.some(({ at }) => clock.now() - at < 21 * DAY))
    powers.push({
      id: 'seek_injunction',
      what: `Asks a judge to stop something within days because waiting would do harm that money cannot repair. ${facts_}. text as "#number | legal ground | exactly what must stop". amount: dollars, usually 0.`,
      weight: 0.7,
      allow: (args) =>
        allow(args) === true && !parse(args.text ?? '').relief ? 'say exactly what must stop' : allow(args),
      run: (args, moment) => start(args, { immediately: true, urgent: true }, moment?.at ?? clock.now())
    });
  if (authoritiesHere().length)
    powers.push({
      id: 'complain_to_authority',
      what: `Files a complaint about the player with an authority. ${facts_}. text: "#number | authority | the complaint in one or two sentences". Authorities: ${authoritiesHere()
        .map(({ name }) => name)
        .join(', ')}.`,
      weight: 0.4,
      allow: (args) => (chosen(list, args) ? true : 'start with the number of one of the listed facts'),
      run: (args, moment) => {
        const g = chosen(list, args);
        const [, authority = '', ...words] = (args.text ?? '').split('|');
        if (!g) return '';
        complain({
          byId: actor.id,
          authority: authority.trim(),
          about: `${words.join('|').trim()} (${g.text})`.slice(0, 700),
          at: moment?.at
        });
        return `${actor.name} filed a complaint about the player with the ${authority.trim() || 'authority in charge'}.`;
      }
    });
  return powers;
}

/** Others with the same trouble can come in on a public case. */
function joinPowers(actor: Actor): Power[] {
  if (actor.kind !== 'persona') return [];
  const list = grievancesOf(actor.id);
  if (!list.length) return [];
  return allCases()
    .filter(
      (c) =>
        isPublic(c) &&
        !c.judgment &&
        c.stage !== 'closed' &&
        c.playerIs === 'defendant' &&
        c.plaintiff.actorId !== actor.id &&
        getActor(c.plaintiff.actorId ?? '')?.kind === 'persona' &&
        list.some((g) => overlap(g.text, c.facts) > 0.3)
    )
    .slice(0, 1)
    .map((c) => ({
      id: 'join_lawsuit',
      what: `Joins ${c.title} (${c.cause}) because the same happened to them. amount: what they lost, in dollars.`,
      weight: 0.5,
      public: true,
      allow: ({ amount = 0 }) =>
        amount > 0 && amount <= 1_000_000 ? true : 'name what they lost in dollars',
      run: ({ amount = 0 }, moment) => {
        const at = moment?.at ?? clock.now();
        const g = list.find((x) => overlap(x.text, c.facts) > 0.3) ?? list[0];
        markUsed(g.id, c.id);
        change(c.id, (d) => {
          d.kind = 'class_action';
          d.demandCents += Math.round(amount * 100);
          d.facts = `${d.facts}\n${g.text}`.slice(0, 3500);
        });
        const entry = enter(c.id, {
          at,
          by: 'plaintiff',
          kind: 'notice',
          title: `Notice of joinder: ${actor.name}`,
          text: `${actor.name} joins this action as an additional claimant. ${g.text}\n\nThe additional loss is stated as ${usd(Math.round(amount * 100))}.`
        });
        notifyPlayer(caseOf(c.id) ?? c, entry, at);
        return `${actor.name} joined the lawsuit ${c.title}.`;
      }
    }));
}

/** Whoever is in a case has the moves of that case, and so has their lawyer. */
const casePowers = (actor: Actor): Power[] =>
  allCases()
    .filter(
      (c) =>
        c.stage !== 'closed' && [opponentOf(c).actorId, opponentOf(c).counsel?.actorId].includes(actor.id)
    )
    .slice(0, 1)
    .flatMap(movesIn);

export function powersFor(actor: Actor): Power[] {
  return [...claimPowers(actor), ...joinPowers(actor)];
}

export const startPowers = (): Unsubscribe[] => [
  grantPowers('law', powersFor),
  // The moves of a running case, what one's own lawyer can do and what an office is there for are never crowded out by other things.
  grantPowers(
    'law.case',
    (actor) => [
      ...casePowers(actor),
      ...counselPowers(actor),
      ...(orgOf(actor) || isAuthorityActor(actor) ? authorityPowers(actor) : [])
    ],
    { always: true }
  )
];
