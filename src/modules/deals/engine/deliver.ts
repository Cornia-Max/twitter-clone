import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { actorCard, rememberActor } from '@/world/actors';
import { meetObligation, receivingAccount } from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { deliverEmail, notify, receiveSms } from '@/world/comms';
import { holdingOf, setHolding } from '@/world/holdings';
import { credit, money, usd } from '@/world/money';
import { talkWith } from '@/world/partners';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { z } from 'zod';
import { companyOf, hostOf, partyName, playerFacts, providerName, stateOf, writesFrom } from './parties';
import { deals } from './state';
import type { Actor } from '@/contracts/actors';
import type { Agreement, Obligation } from '@/contracts/agreements';
import type { Id, Ms } from '@/contracts/common';
import type { SiteImage } from '@/contracts/sites';

/** done: the duty was fulfilled. Otherwise what stood in the way; `wait` is worth another attempt. */
export type Delivery = { done: string; evidence?: string } | { wait: string } | { impossible: string };

const POST = `Somebody has to publish one post on X because a contract says so. Write it in their own voice, as they would really post it: no "contractually", no press-release tone unless that is how they always write, no more enthusiasm than they feel. At most 270 characters. It has to contain one of the listed names or handles word for word.`;

/** Whether a text mentions one of the agreed words. Handles count with and without the @. */
export const mentions = (text: string, names: string[]): boolean => {
  const lower = text.toLowerCase();
  return !names.length || names.some((name) => lower.includes(name.toLowerCase().replace(/^@/, '')));
};

async function postOnX(actor: Actor, agreement: Agreement, duty: Obligation, at: Ms): Promise<Delivery> {
  const social = tryService('social');
  if (!social || duty.check?.kind !== 'x_post') return { wait: 'X is not reachable' };
  const names = duty.check.mentions;
  const { post } = await brain.json({
    task: 'deals.post',
    lane: 'react',
    system: POST,
    prompt: [
      worldBrief({ news: 3 }),
      `<who>\n${actorCard(actor)}\n</who>`,
      `<other_side>\n${playerFacts(agreement.companyId)}\n</other_side>`,
      `Promised in "${agreement.title}": ${duty.text}`,
      duty.done && `They already posted about it ${duty.done} times; this one has to say something new.`,
      `Names: ${names.join(', ')}`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({ post: z.string() })
  });
  const handle = names.find((name) => name.startsWith('@')) ?? names[0];
  const text = mentions(post, names) || !handle ? post.trim() : `${post.trim()} ${handle}`;
  const url = companyOf(agreement.companyId)?.domain;
  const published = social.postAs({
    actorId: actor.id,
    text,
    ...(url && text.includes(url) && { url: `https://${url}` }),
    importance: 0.4,
    at
  });
  return published
    ? { done: `${actor.name} posted on X`, evidence: `post:${published.id}` }
    : { impossible: 'nobody may post for them' };
}

/** The player's mark for a partner's website: the logo of the company, else nothing and the web team sets the name. */
function logoOf(agreement: Agreement): SiteImage[] {
  const company = companyOf(agreement.companyId);
  return company?.logoUrl ? [{ url: company.logoUrl, alt: company.name }] : [];
}

async function changeSite(actor: Actor, agreement: Agreement, duty: Obligation): Promise<Delivery> {
  const sites = tryService('sites');
  if (!sites || duty.check?.kind !== 'website') return { wait: 'the web team is not reachable' };
  const { host, what } = duty.check;
  const company = companyOf(agreement.companyId);
  const change = await sites.change({
    host,
    byId: actor.id,
    brief: `Agreed in the contract "${agreement.title}" with ${partyName(agreement.companyId)}: ${what}\nAbout them: ${playerFacts(agreement.companyId)}${company?.domain ? `\nLink to https://${company.domain}` : ''}`,
    images: logoOf(agreement),
    agreementId: agreement.id,
    until: agreement.endsAt
  });
  return change
    ? {
        done: `${host} changed: ${change.summary}`,
        evidence: change.pageUrl ?? `https://${host}${change.path === '*' ? '/' : change.path}`
      }
    : { wait: 'the web team could not do it' };
}

const INTRODUCTION = `Somebody promised to introduce the player to a person they know. Invent that person: fictional, plausible for the wish, with a job and a mind of their own, not an automatic yes. Never a real person, never a real person's name. mail is the first mail this new person writes to the player themselves: how they know the one who introduced them, what they would like to know, one concrete next step. Plain text with greeting and sign-off, under 130 words, no placeholders.`;

async function introduce(actor: Actor, agreement: Agreement, duty: Obligation, at: Ms): Promise<Delivery> {
  if (duty.check?.kind !== 'introduction') return { impossible: 'nothing to introduce' };
  const seed = `intro:${agreement.id}:${duty.id}:${duty.done ?? 0}`;
  const base = persona(seed);
  const person = await brain.json({
    task: 'deals.introduction',
    lane: 'react',
    system: INTRODUCTION,
    prompt: [
      worldBrief({ news: 0 }),
      `<introduced_by>\n${actorCard(actor)}\n</introduced_by>`,
      `<player>\n${playerFacts(agreement.companyId)}\n</player>`,
      `The new person is called ${base.name}.`,
      `Promised: ${duty.text}\nWish: ${duty.check.who}`
    ].join('\n'),
    schema: z.object({
      occupation: z.string().describe('job and employer; the employer is fictional too'),
      about: z.string().describe('two sentences: who they are, what they want, what they can decide'),
      voice: z.string().describe('how they write, under 12 words'),
      subject: z.string(),
      mail: z.string()
    })
  });
  const [first, last = 'k'] = base.name
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .split(' ');
  const email = base.handles.email?.includes('@') ? base.handles.email : `${first}.${last}@gmail.com`;
  const met = rememberActor({
    ...base,
    occupation: person.occupation,
    headline: person.about,
    bio: person.about,
    voice: person.voice,
    handles: { ...base.handles, email },
    relation: {
      ...base.relation,
      sentiment: 8,
      familiarity: 6,
      notes: [{ at, text: `${actor.name} put me in touch with ${playerName()}: ${duty.check.who}` }]
    }
  });
  const mail = deliverEmail({
    from: { name: met.name, email },
    subject: person.subject,
    text: person.mail,
    actorId: met.id,
    provenance: 'simulated',
    at
  });
  return mail
    ? {
        done: `${actor.name} introduced you to ${met.name}, ${person.occupation}`,
        evidence: `mail:${mail.id}`
      }
    : { wait: 'there is no address to write to' };
}

/** Puts granted credits on the prepaid account at that provider, as soon as there is one. */
export function redeemGrants(at?: Ms): void {
  const open = deals.get().grants.filter(({ redeemedAt }) => !redeemedAt);
  for (const grant of open) {
    const account = Object.values(money.get().accounts).find(
      ({ kind, institution, status }) =>
        kind === 'prepaid' && institution === grant.provider && status === 'active'
    );
    if (!account) continue;
    const when = at ?? grant.at;
    deals.set((s) => {
      const item = s.grants.find(({ id }) => id === grant.id);
      if (item) item.redeemedAt = when;
    });
    credit({
      accountId: account.id,
      amountCents: grant.amountCents,
      merchant: grant.fromName,
      memo: 'Promotional credit',
      category: 'other',
      ref: `grant:${grant.id}`,
      at: when
    });
  }
}

/** Gives credits at a cloud or lab. They wait until the player has an account there. */
export function grantCredits(input: {
  provider: string;
  amountCents: number;
  from: { name: string; email: string; actorId?: Id };
  why: string;
  at: Ms;
}): string {
  const { provider, amountCents, from, why, at } = input;
  const id = newId('grant');
  deals.set((s) => void s.grants.push({ id, provider, amountCents, fromName: from.name, at }));
  redeemGrants(at);
  const waiting = !deals.get().grants.find((g) => g.id === id)?.redeemedAt;
  const name = providerName(provider);
  deliverEmail({
    from,
    actorId: from.actorId,
    subject: `${usd(amountCents)} in ${name} credits`,
    text: `${why}\n\nAmount: ${usd(amountCents)}\nProvider: ${name}\n\n${waiting ? `The credit is reserved for you. It is added to your ${name} account as soon as you have one.` : `The credit has been added to your ${name} balance.`}\n\n${from.name}`,
    category: 'primary',
    at
  });
  return `${from.name} added ${usd(amountCents)} in ${name} credits.`;
}

function pay(actor: Actor, agreement: Agreement, duty: Obligation, at: Ms): Delivery {
  const account = receivingAccount(agreement);
  if (!account || duty.check?.kind !== 'payment') return { wait: 'the player has no bank account' };
  const { amountCents } = duty.check;
  const txn = credit({
    accountId: account.id,
    amountCents,
    merchant: actor.name,
    memo: agreement.title,
    category: agreement.kind === 'investment' ? 'investment' : agreement.kind === 'loan' ? 'loan' : 'income',
    ref: `agreement:${agreement.id}`,
    at
  });
  return { done: `${actor.name} paid ${usd(amountCents)}`, evidence: txn?.id };
}

function ship(actor: Actor, duty: Obligation, at: Ms): Delivery {
  if (duty.check?.kind !== 'hardware') return { impossible: 'nothing to ship' };
  const { skuId, quantity } = duty.check;
  const sku = tryService('compute')?.sku(skuId);
  if (!sku) return { impossible: 'that card does not exist' };
  bus.emit('order.delivered', {
    orderId: newId('ship'),
    at,
    items: [{ title: sku.name, category: 'gpu', quantity, priceCents: 0, gpuSkuId: skuId }]
  });
  notify({
    appId: 'docusign',
    title: 'Delivered',
    body: `${quantity} x ${sku.name} from ${actor.name}`,
    path: '/',
    at
  });
  return { done: `${actor.name} delivered ${quantity} x ${sku.name}` };
}

function transferShares(actor: Actor, agreement: Agreement, duty: Obligation, at: Ms): Delivery {
  if (duty.check?.kind !== 'shares') return { impossible: 'no shares' };
  const { share } = duty.check;
  const had = holdingOf(actor.id);
  setHolding({
    companyId: actor.id,
    name: actor.name,
    domain: hostOf(actor),
    costCents: 0,
    since: at,
    ...had,
    share: Math.min(1, (had?.share ?? 0) + share),
    control: had?.control || (had?.share ?? 0) + share > 0.5,
    agreementId: agreement.id
  });
  return { done: `${actor.name} transferred ${Math.round(share * 1000) / 10}% of the company to you` };
}

/** What they have to say about a contract: in the letters it came with, or where the two of them have always talked. */
export function say(actor: Actor, agreement: Agreement, text: string, at: Ms): void {
  const talk = agreement.handshake ? talkWith(actor.id) : undefined;
  const phone = actor.handles.phone;
  if (phone && talk?.channel === 'sms')
    receiveSms({ thread: phone, threadName: actor.name, body: text, actorId: actor.id, at });
  else
    deliverEmail({
      from: { name: agreement.counterpartyName, email: agreement.counterpartyEmail ?? writesFrom(actor) },
      actorId: actor.id,
      subject: agreement.title,
      text,
      provenance: 'simulated',
      at
    });
}

const PART = `Somebody now does what they promised a partner. Decide what exactly they did: as big or small, as careful or careless as they really are, and nothing that was not promised.
did: what they did, as somebody who was there would report it. One or two factual sentences in the past tense with the place, the number or the name that matters.
says: the short message they send the player about it, in their own words, or null when there is nothing to say.`;

/** A promise that is neither money nor a post nor a page: a shelf is cleared, a discount is given, a room is open. */
async function doPart(actor: Actor, agreement: Agreement, duty: Obligation, at: Ms): Promise<Delivery> {
  const { did, says } = await brain.json({
    task: 'deals.part',
    lane: 'react',
    system: PART,
    prompt: [
      worldBrief({ news: 0 }),
      `<who>\n${actorCard(actor)}\n</who>`,
      `<partner>\n${playerFacts(agreement.companyId)}\n</partner>`,
      `<contract>\n${stateOf(agreement)}\n</contract>`,
      `They do now: ${duty.text}`,
      duty.done && `They have done it ${duty.done} times before; something is different this time.`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({ did: z.string(), says: z.string().nullable() })
  });
  if (says?.trim()) say(actor, agreement, says.trim(), at);
  return { done: did.trim() || `${actor.name}: ${duty.text}` };
}

/** Does what they promised, in the world. Throws a BrainError when it needs words and Claude is not available. */
export async function deliver(
  actor: Actor,
  agreement: Agreement,
  duty: Obligation,
  at: Ms
): Promise<Delivery> {
  switch (duty.check?.kind) {
    case 'payment':
      return pay(actor, agreement, duty, at);
    case 'credits':
      return {
        done: grantCredits({
          ...duty.check,
          from: {
            name: actor.name,
            email: agreement.counterpartyEmail ?? writesFrom(actor),
            actorId: actor.id
          },
          why: `As agreed in "${agreement.title}".`,
          at
        })
      };
    case 'hardware':
      return ship(actor, duty, at);
    case 'x_post':
      return postOnX(actor, agreement, duty, at);
    case 'website':
      return changeSite(actor, agreement, duty);
    case 'introduction':
      return introduce(actor, agreement, duty, at);
    case 'shares':
      return transferShares(actor, agreement, duty, at);
    case undefined:
      return doPart(actor, agreement, duty, at);
    default:
      return { impossible: 'nothing that can be done here' };
  }
}

/** Delivers and writes it down in the contract. True when it is done. */
export async function fulfil(
  actor: Actor,
  agreement: Agreement,
  duty: Obligation,
  at: Ms
): Promise<Delivery> {
  const result = await deliver(actor, agreement, duty, at);
  if ('done' in result) meetObligation(agreement.id, duty.id, result.done, { at, evidence: result.evidence });
  return result;
}
