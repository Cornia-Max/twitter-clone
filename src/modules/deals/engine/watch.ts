import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, getActor } from '@/world/actors';
import {
  agreements,
  breachAgreement,
  getAgreement,
  meetObligation,
  payObligation,
  reopenObligation
} from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { saveCompany } from '@/world/company';
import { notify } from '@/world/comms';
import { readJournal } from '@/world/journal';
import { usd } from '@/world/money';
import { isSettled, pay } from '@/world/pay';
import { z } from 'zod';
import { mentions, redeemGrants, say } from './deliver';
import { spokenWith } from './draft';
import { companyOf, DEALS, playerHosts, stateOf } from './parties';
import { askLater } from './patience';
import { deals } from './state';
import type { Agreement, Obligation, ObligationCheck } from '@/contracts/agreements';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Txn } from '@/contracts/money';
import type {} from '@/contracts/events';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'deals.remind': { id: Id; obligationId: Id };
    'deals.autopay': { id: Id; obligationId: Id };
    /** Somebody looks at what the player sent before the deadline passes. */
    'deals.review': {
      id: Id;
      obligationId: Id;
      /** Long before the deadline: only good news is told. */ early?: boolean;
    };
    /** Is it still there: the post, the logo, the promise not to work with a rival. */
    'deals.patrol': { id: Id };
  }
}

type Kind = ObligationCheck['kind'];

/** What the player owes under running contracts and code can see for itself. */
function* owedBy(kind: Kind): Generator<[Agreement, Obligation]> {
  for (const agreement of Object.values(agreements.get().items))
    if (agreement.status === 'signed')
      for (const duty of agreement.obligations)
        if (
          duty.by === 'player' &&
          duty.check?.kind === kind &&
          (duty.status === 'open' || duty.status === 'missed')
        )
          yield [agreement, duty];
}

/* -------------------------------------------------- what code can see --------------------------------------------- */

const tell = (agreement: Agreement, title: string, body: string, at?: Ms): void =>
  void notify({
    ...(agreement.handshake
      ? { appId: 'partners', path: `/with/${encodeURIComponent(agreement.counterpartyId)}` }
      : { appId: 'docusign', path: `/agreements/${agreement.id}` }),
    title,
    body,
    at
  });

/** One post can keep a promise to one partner per contract, not several duties of the same one. */
function onPost(text: string, id: Id, at: Ms): void {
  const served = new Set<Id>();
  for (const [agreement, duty] of owedBy('x_post')) {
    if (duty.check?.kind !== 'x_post' || served.has(agreement.id) || !mentions(text, duty.check.mentions))
      continue;
    // The next one of a series only counts within its own period.
    if (duty.metAt && duty.everyMs && duty.dueAt && at < duty.dueAt - duty.everyMs) continue;
    served.add(agreement.id);
    meetObligation(agreement.id, duty.id, `You posted on X: ${duty.text}`, { at, evidence: `post:${id}` });
    tell(agreement, 'Obligation fulfilled', duty.text, at);
  }
}

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** They had also sent a link or their details for the same sum: paid under the contract, it asks for nothing more. */
function closeRequest(agreementId: Id, { amountCents, at, id }: Txn): void {
  const actorId = getAgreement(agreementId)?.counterpartyId;
  const ask = Object.values(pay.get().asks).find(
    (one) => one.actorId === actorId && one.amountCents === -amountCents && !one.sent && !isSettled(one)
  );
  if (ask) pay.set((s) => void (s.asks[ask.key].paid = { cents: -amountCents, at, id }));
}

/** Money the player sent on their own, by bank transfer, to somebody they owe. */
function onPayment(txn: Txn): void {
  if (txn.amountCents >= 0 || txn.status === 'declined') return;
  if (txn.ref?.startsWith('agreement:')) return closeRequest(txn.ref.slice('agreement:'.length), txn);
  const payee = plain(`${txn.merchant} ${txn.memo ?? ''}`);
  for (const [agreement, duty] of owedBy('payment')) {
    if (duty.check?.kind !== 'payment' || -txn.amountCents < duty.check.amountCents) continue;
    // The bank writes "DeepSeek" where the contract says "Hangzhou DeepSeek Artificial Intelligence Co., Ltd.".
    const names = [agreement.counterpartyName, getActor(agreement.counterpartyId)?.name ?? ''].map(plain);
    const merchant = plain(txn.merchant);
    if (
      !names.some(
        (name) => name && (payee.includes(name) || (merchant.length > 3 && name.includes(merchant)))
      )
    )
      continue;
    meetObligation(agreement.id, duty.id, `You paid ${usd(-txn.amountCents)}: ${duty.text}`, {
      at: txn.at,
      evidence: txn.id
    });
    return;
  }
}

/** Looks at the player's real, deployed site the way a visitor does: the page and its own scripts. */
export async function readSite(host: string): Promise<string> {
  const net = tryService('net');
  if (!net) return '';
  const get = async (url: string): Promise<string> => {
    try {
      const answer = await net.fetch({ url, method: 'GET', origin: 'visitor' });
      return answer.status < 400 && answer.encoding !== 'base64' ? answer.body : '';
    } catch {
      return '';
    }
  };
  const page = await get(`https://${host}/`);
  const scripts = [...page.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)]
    .flatMap(([, src]) => {
      const url = new URL(src, `https://${host}/`);
      return url.host === host ? [url.href] : [];
    })
    .slice(0, 6);
  return [page, ...(await Promise.all(scripts.map(get)))].join('\n');
}

/** Whether the partner is to be found on a site: their name or a link to them. */
function showsPartner(html: string, agreement: Agreement): boolean {
  const actor = getActor(agreement.counterpartyId);
  const lower = html.toLowerCase();
  const domain = actor?.website?.replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
  return [agreement.counterpartyName, domain].some((name) => !!name && lower.includes(name.toLowerCase()));
}

export async function checkSites(): Promise<void> {
  const open = [...owedBy('website')];
  if (!open.length) return;
  for (const host of playerHosts().slice(0, 6)) {
    const html = await readSite(host);
    if (!html) continue;
    for (const [agreement, duty] of open)
      if (showsPartner(html, agreement) && getAgreement(agreement.id)?.status === 'signed') {
        meetObligation(agreement.id, duty.id, `${host} shows it: ${duty.text}`, {
          evidence: `https://${host}/`
        });
        tell(agreement, 'Obligation fulfilled', duty.text);
      }
  }
}

function onRepo(id: string, at: Ms): void {
  for (const [agreement, duty] of owedBy('hub_repo')) {
    const wanted = duty.check?.kind === 'hub_repo' ? duty.check.name : undefined;
    if (wanted && !plain(id).includes(plain(wanted.split('/').pop() ?? wanted))) continue;
    meetObligation(agreement.id, duty.id, `You published ${id}: ${duty.text}`, {
      at,
      evidence: `https://huggingface.co/${id}`
    });
    tell(agreement, 'Obligation fulfilled', duty.text, at);
  }
}

/** The player signs the shares over. Newly issued, so everybody else is diluted. */
export function issueShares(id: Id, obligationId: Id): { ok: boolean; message?: string } {
  const agreement = getAgreement(id);
  const duty = agreement?.obligations.find((o) => o.id === obligationId);
  const company = companyOf(agreement?.companyId);
  if (!agreement || duty?.by !== 'player' || duty.check?.kind !== 'shares' || duty.done)
    return { ok: false, message: 'There are no shares to issue here.' };
  if (!company) return { ok: false, message: 'This agreement is not with a company of yours.' };
  const outstanding = company.holders.reduce((sum, { shares }) => sum + shares, 0);
  const { share } = duty.check;
  const shares = Math.round((outstanding * share) / (1 - share));
  if (!outstanding || !shares)
    return { ok: false, message: `${company.name} has not issued any shares yet.` };
  const investedCents = agreement.obligations
    .filter(({ by, check }) => by === 'counterparty' && check?.kind === 'payment')
    .reduce((sum, { check }) => sum + (check?.kind === 'payment' ? check.amountCents : 0), 0);
  saveCompany({
    ...company,
    sharesAuthorized: Math.max(company.sharesAuthorized, outstanding + shares),
    holders: [
      ...company.holders,
      {
        name: agreement.counterpartyName,
        shares,
        class: agreement.kind === 'investment' ? 'preferred' : 'common',
        ...(investedCents && { investedCents })
      }
    ]
  });
  meetObligation(
    id,
    obligationId,
    `You issued ${shares.toLocaleString('en-US')} shares to ${agreement.counterpartyName}`
  );
  return { ok: true };
}

/* ------------------------------------------------- deadlines and reminders ---------------------------------------- */

const REMIND: Ms = 2 * DAY;

/** Reminders, automatic payments and the last look before a deadline, for one contract. */
export function planWatch(agreement: Agreement): void {
  const { id, status, obligations, owner } = agreement;
  for (const duty of obligations) {
    if (duty.by !== 'player') continue;
    const keys = [`remind:${duty.id}`, `autopay:${duty.id}`, `review:${duty.id}`];
    keys.forEach(cancelTask);
    if (status !== 'signed' || duty.status !== 'open' || !duty.dueAt) continue;
    const { dueAt } = duty;
    const payload = { id, obligationId: duty.id };
    if (duty.check?.kind === 'payment')
      schedule('deals.autopay', payload, { at: dueAt - 2 * HOUR, key: `autopay:${duty.id}` });
    if (dueAt - REMIND > clock.now())
      schedule('deals.remind', payload, { at: dueAt - REMIND, key: `remind:${duty.id}` });
    if (owner === DEALS && (!duty.check || duty.check.kind === 'report'))
      schedule('deals.review', payload, { at: dueAt - HOUR, key: `review:${duty.id}` });
  }
  if (status === 'signed' && (owner === DEALS || agreement.kind === 'settlement'))
    schedule('deals.patrol', { id }, { in: DAY, key: `patrol:${id}` });
  else cancelTask(`patrol:${id}`);
}

const dutyIn = (
  { id, obligationId }: { id: Id; obligationId: Id },
  late = false
): [Agreement, Obligation] | null => {
  const agreement = getAgreement(id);
  const duty = agreement?.obligations.find((o) => o.id === obligationId);
  return agreement?.status === 'signed' && (duty?.status === 'open' || (late && duty?.status === 'missed'))
    ? [agreement, duty]
    : null;
};

/** Pays a due amount from the source the player chose for this contract. */
function autopay(payload: { id: Id; obligationId: Id }, at: Ms): void {
  const found = dutyIn(payload);
  const source = deals.get().autopay[payload.id];
  if (!found || !source) return;
  const [agreement, duty] = found;
  const result = payObligation(agreement.id, duty.id, source, at);
  if (!result.ok)
    tell(agreement, 'Automatic payment failed', `${agreement.counterpartyName}: ${result.message}`, at);
}

const REVIEWER = `As the side the player owes something to, look at what the player sent and decide whether it fulfils the duty. Judge as they would: is it really there, does it say or contain what was agreed, is it their own work and not a phrase. What the player describes as attached, linked or done is there, unless something speaks against it. Whoever has already thanked the player for it has accepted it. An announcement that it will come is not it. verdict: "accepted", "rejected" or "nothing" (nothing about it was sent). mail: one short mail to the player with what is missing when rejected, plain text with sign-off, else null.`;

/** What is brought late still counts, as long as they have not ended the contract over it. */
async function review(payload: { id: Id; obligationId: Id; early?: boolean }, at: Ms): Promise<void> {
  const found = dutyIn(payload, true);
  if (!found) return;
  const [agreement, duty] = found;
  const actor = getActor(agreement.counterpartyId);
  if (!actor) return;
  const from = Math.max(agreement.signedAt ?? 0, duty.metAt ?? 0);
  const said = spokenWith(actor, from, 10);
  if (!said.some((line) => line.from === 'player')) return;
  const { verdict, mail: answer } = await brain.json({
    task: 'deals.review',
    lane: 'react',
    system: REVIEWER,
    prompt: [
      worldBrief({ news: 0 }),
      `<who>\n${actorCard(actor)}\n</who>`,
      `<contract>\n${stateOf(agreement)}\n</contract>`,
      `Duty: ${duty.text}`,
      `<said_since>\n${said.map((line) => `${line.from === 'player' ? 'Player' : 'They'}: ${line.text}`).join('\n---\n')}\n</said_since>`
    ].join('\n'),
    schema: z.object({
      verdict: z.enum(['accepted', 'rejected', 'nothing']),
      mail: z.string().nullable()
    })
  });
  if (verdict === 'accepted') {
    meetObligation(agreement.id, duty.id, `${actor.name} accepted: ${duty.text}`, { at });
    tell(agreement, 'Obligation fulfilled', duty.text, at);
  } else if (!payload.early && verdict === 'rejected' && answer?.trim())
    say(actor, agreement, answer.trim(), at);
}

/* ------------------------------------------------ promises that go on --------------------------------------------- */

const WATCHDOG = `A contract forbids the player something. You get what the player has publicly done since it was last looked at. Say whether one of these facts clearly breaks the promise, as a neutral reader of the contract would see it. When in doubt it does not. broken: true or false. what: the breach in one factual sentence, or null.`;

/** Evidence can disappear, and a promise not to do something can be broken on any day. */
async function patrol(id: Id): Promise<void> {
  const agreement = getAgreement(id);
  if (agreement?.status !== 'signed') return;
  const social = tryService('social');
  for (const duty of agreement.obligations) {
    if (duty.by !== 'player' || !duty.done || !duty.evidence) continue;
    // A post has done its work after a month; a logo is there for as long as the contract runs.
    if (duty.check?.kind === 'x_post' && social && clock.now() - (duty.metAt ?? 0) < 30 * DAY) {
      const post = social.post(duty.evidence.replace('post:', ''));
      if (post && post.status !== 'live')
        reopenObligation(id, duty.id, 'The post that was agreed is no longer on X.');
    }
    if (duty.check?.kind === 'website' && duty.evidence.startsWith('https://')) {
      const html = await readSite(new URL(duty.evidence).host);
      if (html && !showsPartner(html, agreement))
        reopenObligation(id, duty.id, `${new URL(duty.evidence).host} no longer shows what was agreed.`);
    }
  }
  const promised = agreement.obligations.filter(
    ({ by, check }) => by === 'player' && check?.kind === 'exclusivity'
  );
  if (!promised.length || !brainAvailable('ambient')) return;
  const since = deals.get().watchedUntil[id] ?? agreement.signedAt ?? 0;
  const facts = readJournal({ since, minWeight: 0.15, limit: 25 }).entries.filter((e) => e.public);
  if (!facts.length) return;
  const { broken, what } = await brain.json({
    task: 'deals.watchdog',
    lane: 'ambient',
    system: WATCHDOG,
    prompt: [
      `<promises>\n${promised.map(({ text, check }) => `${text}${check?.kind === 'exclusivity' ? ` (${check.what})` : ''}`).join('\n')}\n</promises>`,
      `Other side: ${agreement.counterpartyName}`,
      `<facts>\n${facts.map(({ text }) => `- ${text}`).join('\n')}\n</facts>`
    ].join('\n'),
    schema: z.object({ broken: z.boolean(), what: z.string().nullable() })
  });
  deals.set((s) => void (s.watchedUntil[id] = clock.now()));
  if (broken && what?.trim()) breachAgreement(id, what.trim());
}

export function startWatching(): Unsubscribe[] {
  return [
    bus.on('x.posted', ({ text, article, repostOfId, replyToId, id, createdAt }) => {
      if (!repostOfId && !replyToId)
        onPost([text, article?.title, article?.body].filter(Boolean).join(' '), id, createdAt);
    }),
    bus.on('money.txn', (txn) => {
      onPayment(txn);
      redeemGrants(clock.now());
    }),
    // Credits that were waiting for a login there.
    bus.on('account.created', () => redeemGrants(clock.now())),
    bus.on('account.signedIn', () => redeemGrants(clock.now())),
    bus.on('hub.repo', ({ repo, event }) => {
      if (event === 'uploaded' && repo.provenance === 'player' && !repo.private) onRepo(repo.id, clock.now());
    }),
    bus.on('site.deployed', ({ deployment }) => {
      if (deployment.status === 'ready') void checkSites();
    }),
    onTask('deals.autopay', (payload, task) => autopay(payload, task.at)),
    onTask('deals.remind', (payload, task) => {
      const found = dutyIn(payload);
      if (!found || deals.get().autopay[payload.id]) return;
      const [agreement, duty] = found;
      tell(
        agreement,
        `Due ${new Date(duty.dueAt ?? task.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`,
        `${duty.text} (${agreement.counterpartyName})`,
        task.at
      );
    }),
    onTask('deals.review', async (payload, task) => {
      if (!dutyIn(payload, true)) return;
      if (!brainAvailable('react')) return;
      return review(payload, task.at).catch((error: unknown) => askLater(error, task));
    }),
    onTask('deals.patrol', async ({ id }) => {
      await checkSites();
      // It looks again tomorrow anyway.
      await patrol(id).catch((error: unknown) => {
        if (!(error instanceof BrainError)) throw error;
      });
      if (getAgreement(id)?.status === 'signed')
        schedule('deals.patrol', { id }, { in: DAY, key: `patrol:${id}` });
    })
  ];
}
