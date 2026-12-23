import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { accountsOf } from '@/world/accounts';
import { actorCard, rememberActor } from '@/world/actors';
import { meetObligation, receivingAccount } from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { deliverEmail, notify, receiveSms } from '@/world/comms';
import { companyAddress } from '@/world/inname';
import { holdingOf, setHolding } from '@/world/holdings';
import { credit, debit, money, usd } from '@/world/money';
import { talkWith } from '@/world/partners';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { z } from 'zod';
import { spokenWith } from './draft';
import { companyOf, hostOf, partyName, playerFacts, providerName, stateOf, writesFrom } from './parties';
import { deals } from './state';
import type { Actor } from '@/contracts/actors';
import type { Agreement, Obligation } from '@/contracts/agreements';
import type { Id, Ms } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';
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

/** Whether the duty is about their mark and not only about being named. */
const wantsMark = (what: string): boolean =>
  /\b(logo|logos|mark|emblem|banner|co-?brand\w*|branding|badge|icon)\b/i.test(what);

const PARTNER_PAGE = /\bpartners?\b.{0,20}\b(page|directory|catalogue?|list|listing)\b/i;

/** A place among the partners is a page of its own there, and the site has a way to it. */
async function listPartner(
  host: string,
  actor: Actor,
  agreement: Agreement,
  what: string
): Promise<Delivery> {
  const sites = tryService('sites');
  const company = companyOf(agreement.companyId);
  const page = await sites?.announce({
    host,
    byId: actor.id,
    kind: 'page',
    under: '/partners/',
    logos: logoOf(agreement),
    brief: `The entry of ${partyName(agreement.companyId)} in the partner directory of this site. Agreed: ${what}\nAbout them: ${playerFacts(agreement.companyId)}${company?.domain ? `\nLink to https://${company.domain}` : ''}\nIt is an entry and no announcement: under 90 words, no headings, the title is their name or the name of their product. It stands here from today, done and not planned. What was paid for it and the terms of the contract are nobody's business and are left out.`
  });
  if (!page) return { wait: `our web team could not get it onto ${host} the way it was agreed` };
  // The entry stands either way; without room for a link it is found by its address.
  await sites
    ?.change({
      host,
      byId: actor.id,
      proof: { picture: false, name: 'Partners' },
      brief: `Our partner directory is at ${page.url}. Visitors get there by a link "Partners" next to the other links in the menu or at the foot of the page. Nothing else changes.`,
      agreementId: agreement.id,
      until: agreement.endsAt
    })
    .catch(() => null);
  return { done: `${host} lists ${partyName(agreement.companyId)}: ${page.title}`, evidence: page.url };
}

async function changeSite(actor: Actor, agreement: Agreement, duty: Obligation): Promise<Delivery> {
  const sites = tryService('sites');
  if (!sites || duty.check?.kind !== 'website') return { wait: 'the web team is not reachable' };
  const { host, what } = duty.check;
  if (PARTNER_PAGE.test(`${duty.text} ${what}`)) return listPartner(host, actor, agreement, what);
  const company = companyOf(agreement.companyId);
  const images = logoOf(agreement);
  const name = company?.name ?? playerName();
  const change = await sites.change({
    host,
    byId: actor.id,
    // Online means that the player finds it there; anything else is not what was agreed.
    proof: { picture: images.length > 0 && wantsMark(`${duty.text} ${what}`), name },
    brief: `Agreed in the contract "${agreement.title}" with ${partyName(agreement.companyId)}: ${what}\nAbout them: ${playerFacts(agreement.companyId)}${company?.domain ? `\nLink to https://${company.domain}` : ''}`,
    images,
    agreementId: agreement.id,
    until: agreement.endsAt
  });
  return change
    ? {
        done: `${host} changed: ${change.summary}`,
        evidence: change.pageUrl ?? `https://${host}${change.path === '*' ? '/' : change.path}`
      }
    : { wait: `our web team could not get it onto ${host} the way it was agreed` };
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

const CLOUDS = ['runpod', 'vast', 'spheron'] as const;
const cloudNamed = (provider: string): (typeof CLOUDS)[number] | undefined =>
  CLOUDS.find((id) => id === provider);

/** Where credits at a provider are kept. Whoever has a login there has a balance, also before the first payment. */
function creditAccount(provider: string): MoneyAccount | undefined {
  const cloud = tryService('cloud');
  const known = (): MoneyAccount | undefined =>
    Object.values(money.get().accounts).find(
      ({ kind, institution, status }) => kind === 'prepaid' && institution === provider && status === 'active'
    );
  const id = cloudNamed(provider);
  if (!known() && id && cloud && accountsOf(id).length) cloud.openCredits(id);
  return known();
}

/** Only looks, so a page may ask. */
export function creditsWaitAt(provider: string): string | undefined {
  const id = cloudNamed(provider);
  const there =
    (id && accountsOf(id).length > 0) ||
    Object.values(money.get().accounts).some(
      ({ kind, institution, status }) => kind === 'prepaid' && institution === provider && status === 'active'
    );
  return there ? undefined : providerName(provider);
}

/** Puts granted credits on the prepaid account at that provider, as soon as there is one. */
export function redeemGrants(at?: Ms): void {
  const open = deals.get().grants.filter(({ redeemedAt, withdrawnAt }) => !redeemedAt && !withdrawnAt);
  for (const grant of open) {
    const account = creditAccount(grant.provider);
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
  agreementId?: Id;
  provenance?: 'simulated';
}): string {
  const { provider, amountCents, from, why, at, agreementId, provenance } = input;
  const id = newId('grant');
  deals.set(
    (s) =>
      void s.grants.push({
        id,
        provider,
        amountCents,
        fromName: from.name,
        at,
        ...(agreementId && { agreementId })
      })
  );
  redeemGrants(at);
  const waiting = !deals.get().grants.find((g) => g.id === id)?.redeemedAt;
  const name = providerName(provider);
  deliverEmail({
    from,
    actorId: from.actorId,
    subject: `${usd(amountCents)} in ${name} credits`,
    text: `${why}\n\nAmount: ${usd(amountCents)}\nProvider: ${name}\n\n${waiting ? `The credit is reserved for you. It is added as soon as you sign in to ${name} for the first time.` : `The credit has been added to your ${name} balance.`}\n\n${from.name}`,
    category: 'primary',
    ...(provenance && { provenance }),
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

/** Keeps GPUs for the player in the console of that cloud. */
function keepGpus(actor: Actor, agreement: Agreement, duty: Obligation): Delivery {
  const { check } = duty;
  const cloud = tryService('cloud');
  const provider = check?.kind === 'compute' ? cloudNamed(check.provider) : undefined;
  if (check?.kind !== 'compute' || !provider) return { impossible: 'there is no such cloud' };
  if (!cloud) return { wait: 'the cloud cannot be reached' };
  const { skuId, gpuCount, hourlyCents, days } = check;
  const held = cloud.hold({
    provider,
    skuId,
    gpuCount,
    hourlyCents,
    days,
    agreementId: agreement.id,
    fromName: actor.name
  });
  if (!held) return { impossible: 'that GPU does not exist there' };
  const price = hourlyCents ? `${usd(Math.round(hourlyCents))} per GPU and hour` : 'no charge per hour';
  return {
    done: `${actor.name} keeps ${gpuCount.toLocaleString('en-US')}x ${tryService('compute')?.sku(skuId)?.name ?? skuId} for you at ${providerName(provider)}, ${price}, until ${new Date(held.endsAt).toLocaleDateString('en-US', { dateStyle: 'long' })}`
  };
}

/** What was given under a contract that is over: GPUs are no longer kept, and whoever broke it gives back what is left. */
export function withdraw(agreement: Agreement, at: Ms): void {
  const cloud = tryService('cloud');
  cloud?.release(agreement.id);
  if (agreement.brokenBy !== 'player') return;
  const taken: string[] = [];
  for (const grant of deals.get().grants) {
    if (grant.agreementId !== agreement.id || grant.withdrawnAt) continue;
    deals.set((s) => {
      const item = s.grants.find(({ id }) => id === grant.id);
      if (item) item.withdrawnAt = at;
    });
    const name = providerName(grant.provider);
    if (!grant.redeemedAt) {
      taken.push(`${usd(grant.amountCents)} in ${name} credits that were still reserved for you`);
      continue;
    }
    const memo = `Withdrawn by ${agreement.counterpartyName}`;
    const id = cloudNamed(grant.provider);
    const account = creditAccount(grant.provider);
    let cents = 0;
    if (id && cloud) cents = cloud.takeCredits(id, grant.amountCents, memo);
    else if (account) {
      cents = Math.min(grant.amountCents, Math.max(0, account.balanceCents));
      if (cents)
        debit({
          accountId: account.id,
          amountCents: cents,
          merchant: agreement.counterpartyName,
          memo,
          category: 'other',
          ref: `grant:${grant.id}`,
          at
        });
    }
    if (cents) taken.push(`${usd(cents)} in ${name} credits you had not used`);
  }
  for (const { by, check, done } of agreement.obligations) {
    if (by !== 'counterparty' || check?.kind !== 'hardware' || !done) continue;
    const count = tryService('datacenter')?.handBack(check.skuId, check.quantity * done) ?? 0;
    if (count)
      taken.push(
        `${count}x ${tryService('compute')?.sku(check.skuId)?.name ?? check.skuId}, collected by a carrier`
      );
  }
  if (taken.length)
    deliverEmail({
      to: (agreement.companyId && companyAddress(agreement.companyId)) || undefined,
      from: {
        name: agreement.counterpartyName,
        email: agreement.counterpartyEmail ?? 'notices@docusign.net'
      },
      actorId: agreement.counterpartyId,
      subject: `Taken back: ${agreement.title}`,
      text: `"${agreement.title}" has ended because of a breach on your side. We have taken back:

${taken.map((one) => `- ${one}`).join('\n')}

${agreement.counterpartyName}`,
      at
    });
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
      provenance: actor.real ? 'simulated' : 'fictional',
      at
    });
}

const PART = `Somebody now does what they promised a partner. Decide what exactly they did: as big or small, as careful or careless as they really are, and nothing that was not promised. It is over and done with this: a test has been passed, an approval is given, and what the contract hangs on it falls due now. So nothing is held back, repeated or made to wait for something else, and what they said to the player before still holds.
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
      `<conversation>\n${spokenWith(actor, undefined, 4)
        .map(({ from, text }) => `${from === 'player' ? 'Player' : 'They'}: ${text.slice(0, 600)}`)
        .join('\n')}\n</conversation>`,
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
          at,
          agreementId: agreement.id
        })
      };
    case 'hardware':
      return ship(actor, duty, at);
    case 'compute':
      return keepGpus(actor, agreement, duty);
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
