import { z } from 'zod';
import { brain } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { clamp, hash, rng } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { actorOfDomain } from '@/world/desks';
import { findOrg, orgActor } from '@/world/orgs';
import { getActor, rememberActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { usd } from '@/world/money';
import { registrations } from '../state';
import { splitDomain } from '../tlds';
import { appraise, askingPrice, delegationOf, isWord, labelPrice, wordsIn } from './appraise';
import { names } from './state';
import type { Lane } from '@/brain';
import type { Actor } from '@/contracts/actors';
import type { Holder } from './state';

/** What anybody can see when they open the address: status, title and the first words. */
async function lookAt(name: string): Promise<string> {
  const answer =
    (await mirror.raw(`https://${name}/`).catch(() => null)) ??
    (await mirror.raw(`http://${name}/`).catch(() => null));
  if (!answer) return 'Nothing answers at this address.';
  const title = /<title[^>]*>([^<]{1,200})/i.exec(answer.body)?.[1]?.trim();
  const text = answer.body
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&\w+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const moved =
    answer.url && !new URL(answer.url).hostname.endsWith(name)
      ? `leads to ${new URL(answer.url).hostname}, `
      : '';
  return `${moved}status ${answer.status}, title "${title ?? 'none'}", text: ${text ? text.slice(0, 700) : 'none (an empty page, or one drawn by a script)'}`;
}

export const ageOf = (name: string): string => {
  const createdAt = registrations.get().names[name]?.createdAt;
  return createdAt
    ? `registered since ${new Date(createdAt).getFullYear()}`
    : 'registered, nobody can say since when';
};

const SYSTEM = `You work out who holds a domain name that is taken, and what they privately think of parting with it. Somebody is about to ask them for it through a broker who does not say who is asking.
Go by what is really there. A living business on the site is that business: a shop needs its address, a brand with lawyers does not sell for any money, a company that has moved on may not need it. A marketplace or parking page means somebody who trades in names, holds hundreds or thousands of them, pays ten dollars a year for each and has time. No site at all can be anything: mail that has run on it since the nineties, a dead project, a name a child was going to use, a forgotten renewal, a company that defends its brand.
If the site belongs to an organisation, give its name. If it is the page of a private individual, do not use anything from it: give no organisation and make up somebody else entirely, unrelated to that page, who might hold such a name.
The luck number says how attached or how tired of it this particular holder is: 0 would rather die with it, 100 has been hoping somebody asks. It bends what the facts say and never breaks them.
Money: names sell for what names like them sell for. The yardstick comes from the shape of the name alone; correct it by what the words mean and who would want them. Most owners think theirs is worth more than it is, a trader knows. A worthless name stays worthless; still nobody goes through the trouble for less than about a hundred dollars.`;

const Cast = z.object({
  organisation: z
    .string()
    .nullable()
    .describe('the organisation whose living site is there, by the name it uses; null for everybody else'),
  who: z.string().describe('one or two sentences in the third person: who holds it, since when, what for'),
  occupation: z.string().describe('two to five words'),
  voice: z.string().describe('how they write in a message to a broker: length, register, quirks'),
  view: z
    .string()
    .describe(
      'two to four sentences: what the name means to them, what would make them sell or never sell, how they bargain, what they do when an offer annoys them, how they find out who is asking'
    ),
  floor_usd: z
    .number()
    .nullable()
    .describe('the least they would really let it go for; null when no money would do it'),
  hope_usd: z.number().describe('what they hope to get, or think it is worth'),
  warmth: z.number().describe('0 to 100'),
  temper: z.number().describe('0 patient to 100 short fuse'),
  suspicion: z.number().describe('0 to 100'),
  reliable: z
    .number()
    .describe(
      '0 to 100: how surely they hand it over once they said yes and the money is there. Most people 95 and more'
    )
});

/** The same person usually has the same word under several endings, when all of them are for sale at the same place. */
function siblingOf(name: string): string | undefined {
  const { label } = splitDomain(name);
  const known = registrations.get().names;
  const place = delegationOf(known[name]?.nameservers).market;
  if (!place) return undefined;
  return Object.keys(names.get().holders).find(
    (other) => splitDomain(other).label === label && delegationOf(known[other]?.nameservers).market === place
  );
}

const asking = new Map<string, Promise<Holder>>();

/** Who holds a name. Looked up and thought out once, when somebody first asks for it. */
export function holderOf(name: string, lane: Lane = 'react'): Promise<Holder> {
  const known = names.get().holders[name];
  if (known && getActor(known.actorId)) return Promise.resolve(known);
  const running = asking.get(name);
  if (running) return running;
  const ask = cast(name, lane).finally(() => asking.delete(name));
  asking.set(name, ask);
  return ask;
}

async function cast(name: string, lane: Lane): Promise<Holder> {
  const facts = registrations.get().names[name];
  const { market, parked } = delegationOf(facts?.nameservers);
  const { label } = splitDomain(name);
  const directory = findOrg(name);
  const org = directory?.domain === name ? directory : undefined;
  const site = market || org ? '' : await lookAt(name);
  const sibling = siblingOf(name);
  const before = sibling ? names.get().holders[sibling] : undefined;
  const worth = appraise(name, facts?.createdAt, clock.now());
  const listed = market && labelPrice(name, market, facts?.createdAt);
  const drawn = persona(`holder:${sibling ?? name}`);
  const words = wordsIn(label);
  const answer = await brain.json({
    task: 'web.names.holder',
    lane,
    system: SYSTEM,
    prompt: [
      `Name: ${name}, ${ageOf(name)}${facts?.registrar ? ` at ${facts.registrar}` : ''}. ${label.length} characters${words.length ? `, made of: ${words.join(' + ')}` : isWord(label) ? '' : ''}.`,
      market
        ? `It is offered on ${market}${listed ? ` with a price of ${usd(listed)} on the label` : ', offers only'}: a trader in names holds it.`
        : parked
          ? 'It only shows a parking page with advertisements.'
          : org
            ? `It is the main address of ${org.name}, a well-known organisation.`
            : `Name servers: ${facts?.nameservers?.slice(0, 2).join(', ') || 'unknown'}. <site>${site.replace(/<\/?site>/g, '')}</site>`,
      `Yardstick: names of this shape were sold for about $${askingPrice(worth).toLocaleString('en-US')}, with a spread from a third to four times that.`,
      `Luck number: ${rng(`luck:${name}`).int(0, 100)}.`,
      before && `They also hold ${sibling}: ${before.view}`,
      !org &&
        `If it is a private holder, let it be somebody like this: ${drawn.name}, ${drawn.age}, ${drawn.location}.`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Cast
  });

  const unit = (n: number): number => clamp(n / 100, 0, 1);
  const traits = {
    ...drawn.traits,
    warmth: unit(answer.warmth),
    temper: unit(answer.temper),
    skepticism: unit(answer.suspicion)
  };
  const company = answer.organisation?.trim().slice(0, 80);
  const actor: Actor = before
    ? getActor(before.actorId)!
    : org
      ? orgActor(org)
      : company && !market && !parked
        ? (actorOfDomain(name) ??
          rememberActor({
            id: `org:${name}`,
            kind: 'org',
            name: company,
            real: true,
            simulatable: true,
            handles: { email: name },
            website: `https://${name}`,
            occupation: answer.occupation,
            interests: [],
            voice: answer.voice,
            traits,
            reach: 20_000,
            relation: { sentiment: 0, familiarity: 0, notes: [] }
          }))
        : rememberActor({
            ...drawn,
            id: `holder:${hash(name).toString(36)}`,
            occupation: answer.occupation,
            headline: undefined,
            bio: undefined,
            interests: [],
            voice: answer.voice,
            traits
          });

  // What a mind says about money is kept within what money can do for a name of this kind.
  const least = answer.floor_usd === null ? null : clamp(answer.floor_usd, 60, Math.max(worth * 60, 5000));
  const holder: Holder = {
    actorId: actor.id,
    view: `${answer.who} ${answer.view}`.slice(0, 1400),
    floorCents: least === null ? null : Math.round(least) * 100,
    hopeCents: Math.round(clamp(answer.hope_usd, least ?? 100, Math.max(worth * 200, 20_000))) * 100,
    reliable: unit(answer.reliable)
  };
  names.set((s) => void (s.holders[name] = holder));
  return holder;
}

/** How long a promise to sell takes: somebody has to unlock the name, find the code and approve the transfer. */
export const handoverTime = (seed: string): number => rng(`handover:${seed}`).int(26, 118) * (DAY / 24);
