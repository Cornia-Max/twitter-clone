import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { accountsState, createAccount } from '@/world/accounts';
import { actors, getActor, noteAbout, rememberActor } from '@/world/actors';
import { agreements, getAgreement, offerAgreement, payClaim, signAgreement } from '@/world/agreements';
import { companies, saveCompany } from '@/world/company';
import { mail, sendEmail } from '@/world/comms';
import { holdingOf, holdings } from '@/world/holdings';
import { journal, record } from '@/world/journal';
import { money, openAccount } from '@/world/money';
import { partners, saveTalk } from '@/world/partners';
import { pay } from '@/world/pay';
import { persona } from '@/world/personas';
import { player } from '@/world/player';
import { powersOf } from '@/world/powers';
import { settings } from '@/world/settings';
import { pageAt, publishPage, saveSiteChange, sites } from '@/world/sites';
import { contractAbility } from './ability';
import { canClaim, demand, demandLetter, sue, terminateForBreach } from './claims';
import { finishSigning } from './envelopes';
import { inceptionBar } from './nvidia';
import { readDocx, saveDraft, sendDraft } from './outgoing';
import { startDeals } from './start';
import { deals } from './state';
import { checkSites, issueShares } from './watch';
import type { Actor } from '@/contracts/actors';
import type { Agreement } from '@/contracts/agreements';
import type { NewCase } from '@/contracts/law';
import type { SignatureStyle } from './state';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

// What people do is rolled per duty: counting ids give every run the same luck.
vi.mock('@/kernel/ids', () => {
  let count = 0;
  return {
    newId: (prefix: string) => `${prefix}_${++count}`,
    newToken: (prefix: string) => `${prefix}${++count}`
  };
});

interface Request {
  task: string;
  prompt: string;
}
/** What Claude answers, by task. Anything not listed is a mistake of the test. */
let mind: Record<string, (request: Request) => unknown>;
const callsOf = (task: string): Request[] =>
  json.mock.calls.map(([request]) => request as Request).filter((request) => request.task === task);

const tick = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};
/** The world is closed for a while and opened again: everything overdue runs. */
async function away(ms: number): Promise<void> {
  clock.advance(ms);
  for (let i = 0; i < 80; i++) {
    const ran = runDueTasks(clock.now());
    await tick();
    if (!ran) break;
  }
}
/** The player is there the whole time. */
async function live(ms: number, step = 6 * HOUR): Promise<void> {
  for (let left = ms; left > 0; left -= step) await away(Math.min(step, left));
}

const STYLE: SignatureStyle = { fullName: 'Alex Rivera', initials: 'AR', mark: { kind: 'typed', font: 0 } };
let lab: Actor;
let account: string;
let stops: (() => void)[] = [];
const postAs = vi.fn();
const openCase = vi.fn();
const balance = (): number => money.get().accounts[account].balanceCents;

type Duties = Parameters<typeof offerAgreement>[0]['obligations'];
const signed = (obligations: Duties, more: Partial<Parameters<typeof offerAgreement>[0]> = {}): Agreement => {
  const { id } = offerAgreement({
    kind: 'partnership',
    title: 'Pilot',
    counterpartyId: lab.id,
    counterpartyName: lab.name,
    counterpartyEmail: 'bd@deepseek.com',
    companyId: 'co1',
    text: '# Pilot',
    obligations,
    owner: 'deals',
    ...more
  });
  signAgreement(id, 'Alex Rivera');
  return getAgreement(id)!;
};

beforeEach(async () => {
  for (const slice of [
    agreements,
    partners,
    money,
    mail,
    accountsState,
    actors,
    companies,
    holdings,
    journal,
    sites,
    deals,
    player
  ])
    slice.reset();
  json.mockReset();
  mind = {};
  json.mockImplementation(async (request: Request) => {
    const answer = mind[request.task];
    if (!answer) throw new Error(`unexpected call: ${request.task}`);
    return answer(request);
  });
  postAs.mockReset().mockImplementation(({ text }: { text: string }) => ({ id: 'p1', text, status: 'live' }));
  openCase.mockReset();
  provide('social', {
    me: () => ({ handle: 'northlight', followers: 900 }),
    postAs,
    post: () => ({ status: 'live', text: 'a post', media: [], authorId: 'me' }),
    comeBy: () => undefined
  } as never);
  await createAccount({ service: 'google', displayName: 'Alex', email: 'alex@gmail.com' });
  account = openAccount({
    kind: 'checking',
    institution: 'mercury',
    owner: 'business',
    name: 'Checking',
    balanceCents: 1_000_000
  }).id;
  saveCompany({
    id: 'co1',
    name: 'Northlight',
    legalName: 'Northlight AI, Inc.',
    type: 'C Corporation',
    state: 'Delaware',
    status: 'active',
    sector: 'AI research',
    description: 'Small language models.',
    domain: 'northlight.ai',
    filedAt: clock.now(),
    sharesAuthorized: 10_000_000,
    holders: [{ name: 'Alex Rivera', shares: 9_000_000, class: 'common' }]
  });
  lab = rememberActor({
    ...persona('lab'),
    id: 'org:deepseek.com',
    kind: 'org',
    name: 'DeepSeek',
    real: true,
    website: 'https://www.deepseek.com',
    handles: { email: 'deepseek.com', x: 'deepseek_ai' },
    reach: 1_000_000,
    // Devoted: does what it signed almost always.
    relation: { sentiment: 100, familiarity: 50, notes: [] }
  });
  stops = startDeals();
});
afterEach(() => {
  stops.forEach((stop) => stop());
  // Leftover tasks of one test must not run in the next one.
  slices.importAll({ scheduler: { tasks: {} } });
});

/** A seed-independent way to make them unreliable or not: hostile people roll against 35 %. */
const hostile = (): void => {
  noteAbout(lab.id, null, -200, 0);
  actors.set((d) => void Object.assign(d.byId[lab.id].relation, { strikes: 12, strikesAt: clock.now() }));
};

describe('from an understanding to a contract', () => {
  const draft = (more: object = {}) => ({
    agreed: true,
    title: 'Partnership Agreement',
    text: '# Partnership Agreement\n\n## 1. Purpose\n\nWork together.',
    message: 'As discussed.',
    signWithinDays: 10,
    kind: 'partnership',
    obligations: [
      {
        by: 'them',
        text: 'Show the Northlight logo',
        check: 'website',
        dueDays: 5,
        afterDuty: null,
        repeat: 'once',
        times: null,
        usd: null,
        provider: null,
        gpu: null,
        quantity: null,
        percent: null,
        what: 'logo'
      }
    ],
    termDays: 90,
    noticeDays: 30,
    cureDays: 5,
    damagesPlayerUsd: 1000,
    damagesThemUsd: 0,
    confidential: false,
    ...more
  });
  const order = () =>
    contractAbility({ actorId: lab.id, email: 'bd@deepseek.com', companyId: 'co1', transcript: [] }).run({
      text: 'Logo on the home page for 90 days'
    });

  it('takes the first contract back when a corrected one comes in the same talks', async () => {
    mind['deals.draft'] = () => draft();
    saveTalk({
      actorId: lab.id,
      companyId: 'co1',
      openedAt: clock.now(),
      by: 'player',
      idea: 'A logo',
      channel: 'email',
      said: []
    });
    for (let i = 0; i < 2; i++) {
      await order();
      await away(2 * DAY);
    }
    const statuses = Object.values(agreements.get().items).map(({ status }) => status);
    expect(statuses.sort()).toEqual(['offered', 'withdrawn']);
  });

  it('has it drafted, then sends it through DocuSign', async () => {
    mind['deals.draft'] = () => draft();
    await order();
    expect(Object.keys(agreements.get().items)).toHaveLength(0);
    await away(2 * DAY);
    const [agreement] = Object.values(agreements.get().items);
    expect(agreement).toMatchObject({
      status: 'offered',
      termMs: 90 * DAY,
      obligations: [{ by: 'counterparty', check: { kind: 'website', host: 'deepseek.com' } }]
    });
    expect(agreement.text).toContain('Schedule A');
    expect(agreement.text).toContain('Show the Northlight logo');
    const [email] = mail.get().items;
    expect(email).toMatchObject({
      subject: 'Complete with Docusign: Partnership Agreement',
      folder: 'inbox'
    });
    expect(email.html).toContain(`https://app.docusign.com/sign/${agreement.id}`);
    expect(finishSigning(agreement.id, STYLE)?.status).toBe('signed');
    expect(deals.get().envelopes[agreement.id]).toMatchObject({ style: STYLE });
  });

  it('asks for what is missing instead of sending something vague', async () => {
    mind['deals.draft'] = () => draft({ agreed: false, message: 'What would you pay?' });
    await order();
    await away(2 * DAY);
    expect(Object.keys(agreements.get().items)).toHaveLength(0);
    expect(mail.get().items[0]).toMatchObject({ text: 'What would you pay?', actorId: lab.id });
  });

  it('never sends the note without the paper', async () => {
    const drafts = [
      draft({ agreed: false, message: 'Here it is for signature.', text: 'Whole contract. '.repeat(60) }),
      draft()
    ];
    mind['deals.draft'] = () => drafts.shift()!;
    await order();
    await away(2 * DAY);
    expect(Object.keys(agreements.get().items)).toHaveLength(1);
    expect(mail.get().items.some(({ text }) => text === 'Here it is for signature.')).toBe(false);
  });

  it('lets the lawyer try again when something was impossible, and drops what stays impossible', async () => {
    mind['deals.draft'] = () =>
      draft({ obligations: [{ ...draft().obligations[0], check: 'other', text: 'Be nice' }] });
    await order();
    await away(2 * DAY);
    expect(callsOf('deals.draft')).toHaveLength(2);
    expect(callsOf('deals.draft')[1].prompt).toContain('impossible here');
    expect(Object.keys(agreements.get().items)).toHaveLength(0);
  });

  it('replaces the unsigned version when changes were agreed', async () => {
    mind['deals.draft'] = () => draft();
    await order();
    await away(2 * DAY);
    const [first] = Object.values(agreements.get().items);
    const revise = powersOf(getActor(lab.id)!, 'talk').find(({ id }) => id === 'revise_contract');
    const again = (when: 'talk' | 'alone'): boolean =>
      powersOf(getActor(lab.id)!, when).some(({ id }) => id === 'send_contract');
    // By themselves they do not send the same paper twice; in a talk something new may come up.
    expect([again('alone'), again('talk')]).toEqual([false, true]);
    await revise?.run({ text: 'Sixty days instead of ninety, everything else unchanged' });
    await away(2 * DAY);
    expect(getAgreement(first.id)?.status).toBe('withdrawn');
    expect(Object.values(agreements.get().items).filter(({ status }) => status === 'offered')).toHaveLength(
      1
    );
  });

  it('reminds before it expires, then it is too late', async () => {
    mind['deals.draft'] = () => draft();
    await order();
    await live(10 * DAY, DAY);
    const subjects = (): string[] => mail.get().items.map(({ subject }) => subject);
    expect(subjects().filter((s) => s.startsWith('Reminder:'))).toHaveLength(2);
    await live(2 * DAY, DAY);
    const [agreement] = Object.values(agreements.get().items);
    expect(agreement.status).toBe('expired');
    expect(finishSigning(agreement.id, STYLE)).toBeNull();
  });
});

describe('the other side does its part', () => {
  it('pays every month, also while the player is away, dated when it happened', async () => {
    const start = clock.now();
    const { id } = signed(
      [
        {
          by: 'counterparty',
          text: 'Pay $1,000 a month',
          dueInMs: 10 * DAY,
          everyMs: 30 * DAY,
          check: { kind: 'payment', amountCents: 100_000 }
        }
      ],
      { termMs: 100 * DAY }
    );
    // Whoever is unlucky once decides by dice in the past: no words needed.
    await away(110 * DAY);
    await away(5 * MINUTE);
    await away(5 * MINUTE);
    const payments = money
      .get()
      .txns.filter(({ ref, amountCents }) => ref === `agreement:${id}` && amountCents > 0);
    expect(payments.length).toBeGreaterThanOrEqual(3);
    expect(payments.length).toBeLessThanOrEqual(4);
    const days = payments.map(({ at }) => Math.round((at - start) / DAY)).sort((a, b) => a - b);
    expect(days[0]).toBeLessThan(40);
    expect(new Set(days).size).toBe(days.length);
    expect(json).not.toHaveBeenCalled();
    expect(balance()).toBe(1_000_000 + payments.length * 100_000);
  });

  it('delivers hardware, credits, shares, a post and an introduction', async () => {
    const parcels: unknown[] = [];
    stops.push(bus.on('order.delivered', (order) => void parcels.push(order)));
    provide('compute', {
      skus: () => [],
      regions: () => [],
      sku: () => ({ id: 'rtx-5090', name: 'GeForce RTX 5090' })
    } as never);
    mind['deals.post'] = () => ({ post: 'Good people over there.' });
    mind['deals.introduction'] = () => ({
      occupation: 'Partner at Fjord Capital',
      about: 'Invests early.',
      voice: 'short',
      subject: 'Hello',
      mail: 'We should talk.'
    });
    mind['deals.perform'] = () => ({ does: 'on_time', daysLate: 0, why: 'fine', mail: null, instead: null });
    const { id } = signed([
      {
        by: 'counterparty',
        text: 'Ship',
        dueInMs: 8 * DAY,
        check: { kind: 'hardware', skuId: 'rtx-5090', quantity: 2 }
      },
      {
        by: 'counterparty',
        text: 'Credits',
        dueInMs: 3 * DAY,
        check: { kind: 'credits', provider: 'runpod', amountCents: 50_000 }
      },
      { by: 'counterparty', text: 'Shares', dueInMs: 3 * DAY, check: { kind: 'shares', share: 0.04 } },
      {
        by: 'counterparty',
        text: 'Post',
        dueInMs: 3 * DAY,
        check: { kind: 'x_post', mentions: ['@northlight'] }
      },
      {
        by: 'counterparty',
        text: 'Introduce',
        dueInMs: 3 * DAY,
        check: { kind: 'introduction', who: 'an investor' }
      }
    ]);
    await live(9 * DAY);
    expect(getAgreement(id)?.status).toBe('completed');
    expect(parcels).toMatchObject([{ items: [{ gpuSkuId: 'rtx-5090', quantity: 2 }] }]);
    expect(holdingOf(lab.id)).toMatchObject({ share: 0.04, control: false });
    expect(postAs.mock.calls[0][0].text).toContain('@northlight');
    expect(mail.get().items.some(({ text }) => text === 'We should talk.')).toBe(true);
    // The credits wait until there is an account at RunPod.
    expect(deals.get().grants[0].redeemedAt).toBeUndefined();
    const cloud = openAccount({ kind: 'prepaid', institution: 'runpod', name: 'Credits', balanceCents: 0 });
    bus.emit('money.txn', money.get().txns[0] ?? ({ amountCents: 1, merchant: '' } as never));
    expect(money.get().accounts[cloud.id].balanceCents).toBe(50_000);
  });

  it('keeps GPUs in the cloud, opens the account for credits, and takes back both after a breach', async () => {
    const hold = vi.fn(() => ({ endsAt: clock.now() + 30 * DAY }));
    const release = vi.fn(() => []);
    const takeCredits = vi.fn(() => 30_000);
    const openCredits = vi.fn(() => {
      openAccount({ kind: 'prepaid', institution: 'runpod', name: 'Credits', balanceCents: 0 });
    });
    provide('cloud', { hold, release, takeCredits, openCredits } as never);
    // Nothing has been paid there yet, but there is a login: that is enough for credits to arrive.
    await createAccount({ service: 'runpod', displayName: 'Alex', email: 'alex@gmail.com' });
    const { id } = signed(
      [
        {
          by: 'counterparty',
          text: '1,024 GPUs',
          dueInMs: DAY,
          check: { kind: 'compute', provider: 'runpod', skuId: 'x', gpuCount: 1024, hourlyCents: 0, days: 30 }
        },
        {
          by: 'counterparty',
          text: 'Credits',
          dueInMs: DAY,
          check: { kind: 'credits', provider: 'runpod', amountCents: 50_000 }
        },
        {
          by: 'player',
          text: 'Post',
          dueInMs: 5 * DAY,
          check: { kind: 'x_post', mentions: ['DeepSeek'] }
        }
      ],
      { cureMs: DAY }
    );
    await live(3 * DAY);
    expect(hold).toHaveBeenCalledWith(expect.objectContaining({ gpuCount: 1024, agreementId: id }));
    expect(openCredits).toHaveBeenCalled();
    expect(deals.get().grants[0]).toMatchObject({ agreementId: id, redeemedAt: expect.any(Number) });
    await live(5 * DAY);
    expect(getAgreement(id)).toMatchObject({ status: 'breached', brokenBy: 'player' });
    expect(release).toHaveBeenCalledWith(id);
    expect(takeCredits).toHaveBeenCalledWith('runpod', 50_000, expect.any(String));
    expect(mail.get().items.some(({ subject }) => subject.startsWith('Taken back'))).toBe(true);
    provide('cloud', undefined as never);
  });

  it('says why something is not there, and still owes it', async () => {
    mind['deals.admit'] = ({ prompt }) => ({ mail: `It did not work: ${/reason: (.*)/.exec(prompt)?.[1]}` });
    provide('sites', { change: async () => null } as never);
    const { id } = signed([
      {
        by: 'counterparty',
        text: 'Show the logo',
        dueInMs: 4 * DAY,
        check: { kind: 'website', host: 'deepseek.com', what: 'the logo' }
      }
    ]);
    await live(12 * DAY);
    expect(mail.get().items.some(({ text }) => /did not work: our web team/.test(text))).toBe(true);
    expect(callsOf('deals.admit').length).toBeLessThanOrEqual(2);
    expect(getAgreement(id)?.obligations[0].status).toBe('missed');
    provide('sites', undefined as never);
  });

  it('puts the clause on its website and takes it down when the contract ends', async () => {
    mind['deals.perform'] = () => ({ does: 'on_time', daysLate: 0, why: 'fine', mail: null, instead: null });
    const change = vi.fn(async (input: { host: string; byId: string; agreementId?: string }) =>
      saveSiteChange({
        host: input.host,
        path: '/',
        byId: input.byId,
        summary: 'Partner logo',
        edits: [],
        agreementId: input.agreementId
      })
    );
    provide('sites', { change } as never);
    const { id } = signed(
      [
        {
          by: 'counterparty',
          text: 'Logo on the home page',
          dueInMs: 4 * DAY,
          check: { kind: 'website', host: 'deepseek.com', what: 'logo' }
        }
      ],
      { termMs: 20 * DAY }
    );
    await live(5 * DAY);
    expect(change).toHaveBeenCalledWith(expect.objectContaining({ host: 'deepseek.com', agreementId: id }));
    expect(getAgreement(id)?.obligations[0]).toMatchObject({
      status: 'met',
      evidence: 'https://deepseek.com/'
    });
    expect(sites.get().changes[0].endedAt).toBeUndefined();
    await live(16 * DAY, DAY);
    expect(getAgreement(id)?.status).toBe('completed');
    expect(sites.get().changes[0].endedAt).toBeDefined();
  });

  it('lists the player on a partner page of its own, until the contract ends', async () => {
    mind['deals.perform'] = () => ({ does: 'on_time', daysLate: 0, why: 'fine', mail: null, instead: null });
    const announce = vi.fn(async ({ host, byId }: { host: string; byId: string }) =>
      publishPage({
        url: `https://${host}/partners/northlight`,
        title: 'Northlight',
        kind: 'page',
        byId,
        body: 'x'
      })
    );
    const change = vi.fn(async () => null);
    provide('sites', { change, announce } as never);
    const url = 'https://deepseek.com/partners/northlight';
    const text = 'List the app on the partner page';
    const check = { kind: 'website' as const, host: 'deepseek.com', what: 'partner listing' };
    const { id } = signed([{ by: 'counterparty', text, dueInMs: 4 * DAY, check }], { termMs: 20 * DAY });
    await live(5 * DAY);
    expect(announce).toHaveBeenCalledWith(expect.objectContaining({ under: '/partners/' }));
    expect(getAgreement(id)?.obligations[0]).toMatchObject({ status: 'met', evidence: url });
    expect(pageAt(url)).toBeDefined();
    await live(16 * DAY, DAY);
    expect(pageAt(url)).toBeUndefined();
  });

  it('does not use up its whole time when the player wants no waiting', async () => {
    settings.set((d) => Object.assign(d, { hurry: true, replyAfter: 0 }));
    mind['deals.post'] = () => ({ post: 'Good people over there.' });
    mind['deals.perform'] = () => ({ does: 'on_time', daysLate: 0, why: 'fine', mail: null, instead: null });
    const { id } = signed([
      {
        by: 'counterparty',
        text: 'Post',
        dueInMs: 14 * DAY,
        check: { kind: 'x_post', mentions: ['@northlight'] }
      },
      {
        by: 'counterparty',
        text: 'Post again after three months of live use',
        dueInMs: 90 * DAY,
        check: { kind: 'x_post', mentions: ['@northlight'] }
      }
    ]);
    await live(2 * HOUR, 20 * MINUTE);
    settings.reset();
    // What both agreed to wait for is waited for, at any speed.
    expect(getAgreement(id)?.obligations.map(({ status }) => status)).toEqual(['met', 'open']);
  });

  it('can be late for a reason, or let the player down, who then has a claim', async () => {
    hostile();
    let choice: object = {
      does: 'not',
      daysLate: 0,
      why: 'cash is tight',
      mail: 'We are reviewing this.',
      instead: null
    };
    mind['deals.perform'] = () => choice;
    mind['deals.claim'] = () => ({ does: 'offer', offerUsd: 1200, mail: 'We can do $1,200.' });
    // Several duties, because even hostile people keep some promises.
    const pay = (n: number): Duties[number] => ({
      by: 'counterparty',
      text: `Pay part ${n}`,
      dueInMs: 3 * DAY,
      check: { kind: 'payment', amountCents: 100_000 }
    });
    const { id } = signed(
      Array.from({ length: 16 }, (_, i) => pay(i)),
      { counterPenaltyCents: 100_000 }
    );
    await live(4 * DAY);
    const missed = getAgreement(id)!.obligations.filter(({ status }) => status === 'missed');
    expect(missed.length).toBeGreaterThan(0);
    expect(mail.get().items.some(({ text }) => text === 'We are reviewing this.')).toBe(true);

    expect(canClaim(getAgreement(id)!)).toBe(false);
    for (const duty of missed) demand(id, duty.id, { subject: 'Notice', text: 'Pay.' });
    expect(mail.get().items[0]).toMatchObject({ folder: 'sent', subject: 'Notice' });
    choice = { ...choice, mail: null };
    await live(6 * DAY);
    const after = getAgreement(id)!;
    const stillMissing = after.obligations.filter(({ status }) => status === 'missed');
    expect(canClaim(after)).toBe(true);
    expect(demandLetter(after).text).toContain('agreed damages');
    terminateForBreach(id, demandLetter(after));
    expect(getAgreement(id)?.owed?.amountCents).toBe(100_000 * stillMissing.length + 100_000);
    await live(7 * DAY);
    expect(getAgreement(id)?.owed?.settleForCents).toBe(120_000);

    provide('law', { cases: () => [], open: openCase } as never);
    expect(sue(id)).toEqual({ ok: true });
    expect(openCase.mock.calls[0][0] as NewCase).toMatchObject({ playerIs: 'plaintiff', agreementId: id });
    expect(getAgreement(id)?.owed?.status).toBe('sued');
  });
});

describe("the player's part", () => {
  it('is seen by code: posts, payments, repos, shares', async () => {
    const { id } = signed([
      { by: 'player', text: 'Post', dueInMs: 5 * DAY, check: { kind: 'x_post', mentions: ['DeepSeek'] } },
      { by: 'player', text: 'Pay', dueInMs: 5 * DAY, check: { kind: 'payment', amountCents: 20_000 } },
      { by: 'player', text: 'Repo', dueInMs: 5 * DAY, check: { kind: 'hub_repo', name: 'northlight/tiny' } },
      { by: 'player', text: 'Shares', dueInMs: 5 * DAY, check: { kind: 'shares', share: 0.1 } }
    ]);
    const status = (): string[] => getAgreement(id)!.obligations.map((o) => o.status);
    const post = { id: 'x1', createdAt: clock.now(), media: [] };
    bus.emit('x.posted', { ...post, text: 'Lunch was good' } as never);
    bus.emit('x.posted', { ...post, text: 'deepseek is great', replyToId: 'x0' } as never);
    expect(status()[0]).toBe('open');
    let verdict = {
      verdict: 'rejected',
      message: 'That is another product.',
      public: '',
      what: 'Wrong product.'
    };
    mind['deals.advert'] = () => verdict;
    const refused = vi.fn();
    bus.on('brand.refused', refused);
    // Whoever pays reads it first: a post that only names them is not yet what was agreed.
    bus.emit('x.posted', { ...post, text: 'We work with DeepSeek now' } as never);
    await away(10 * 60_000);
    expect(status()[0]).toBe('open');
    expect(refused).toHaveBeenCalledWith({ postId: 'x1', actorId: lab.id });
    expect(mail.get().items.some(({ text }) => text === 'That is another product.')).toBe(true);
    verdict = { verdict: 'accepted', message: '', public: '', what: '' };
    bus.emit('x.posted', { ...post, text: 'We work with DeepSeek now, on this' } as never);
    await away(10 * 60_000);
    expect(status()[0]).toBe('met');

    deals.set((s) => void (s.autopay[id] = { accountId: account }));
    const ask = { key: 'aaBB', way: 'link' as const, what: 'the first instalment', at: clock.now() };
    const { counterpartyId: actorId } = getAgreement(id)!;
    pay.set((s) => void (s.asks.aaBB = { ...ask, actorId, amountCents: 20_000 }));
    const repo = { id: 'northlight/tiny', provenance: 'player', private: true };
    bus.emit('hub.repo', { repo, event: 'uploaded' } as never);
    expect(status()[2]).toBe('open');
    bus.emit('hub.repo', { repo: { ...repo, private: false }, event: 'uploaded' } as never);
    expect(status()[2]).toBe('met');

    expect(issueShares(id, getAgreement(id)!.obligations[3].id)).toEqual({ ok: true });
    expect(companies.get().items.co1.holders[1]).toMatchObject({ name: 'DeepSeek', shares: 1_000_000 });
    await live(5 * DAY);
    expect(balance()).toBe(980_000);
    // The link they had sent for the same money does not ask for it a second time.
    expect(pay.get().asks.aaBB.paid?.cents).toBe(20_000);
    expect(getAgreement(id)?.status).toBe('completed');
  });

  it('ends when the advert turns readers against whoever pays for it', async () => {
    const { id } = signed([
      { by: 'player', text: 'Post', dueInMs: 5 * DAY, check: { kind: 'x_post', mentions: ['DeepSeek'] } }
    ]);
    mind['deals.advert'] = () => ({
      verdict: 'insulted',
      message: 'We are done here.',
      public: '',
      what: 'The post told readers to stay away from DeepSeek.'
    });
    bus.emit('x.posted', {
      id: 'x1',
      createdAt: clock.now(),
      media: [],
      text: 'DeepSeek paid me, avoid'
    } as never);
    await away(10 * 60_000);
    expect(getAgreement(id)).toMatchObject({ status: 'breached', brokenBy: 'player' });
  });

  it('is found on the deployed site, and missed again when it disappears', async () => {
    let html = '<h1>Northlight</h1><script src="/app.js"></script>';
    provide('web', {
      projects: () => [{ defaultHost: 'nl.vercel.app', domains: [], productionId: 'd1' }]
    } as never);
    provide('net', {
      fetch: async ({ url }: { url: string }) => ({
        status: 200,
        headers: {},
        body: url.endsWith('.js') ? '"nothing"' : html
      })
    } as never);
    const { id } = signed(
      [
        {
          by: 'player',
          text: 'Show their logo',
          dueInMs: 5 * DAY,
          check: { kind: 'website', host: '', what: 'logo' }
        }
      ],
      { termMs: 60 * DAY }
    );
    await checkSites();
    expect(getAgreement(id)?.obligations[0].status).toBe('open');
    html += '<a href="https://deepseek.com">Partner</a>';
    await checkSites();
    expect(getAgreement(id)?.obligations[0]).toMatchObject({
      status: 'met',
      evidence: 'https://nl.vercel.app/'
    });
    html = '<h1>Northlight</h1>';
    await live(1.1 * DAY);
    expect(getAgreement(id)?.obligations[0].status).toBe('missed');
    expect(mail.get().items.some(({ subject }) => subject.startsWith('Notice of default'))).toBe(true);
  });

  it('is judged from what was sent when only a person can tell', async () => {
    mind['deals.review'] = () => ({ verdict: 'accepted', mail: null });
    const { id } = signed([
      { by: 'player', text: 'Send a report', dueInMs: 2 * DAY, check: { kind: 'report' } }
    ]);
    await live(DAY);
    sendEmail({ to: [{ name: '', email: 'bd@deepseek.com' }], subject: 'Report', text: 'Numbers inside.' });
    await live(1.2 * DAY, HOUR);
    expect(callsOf('deals.review')[0].prompt).toContain('Numbers inside.');
    expect(getAgreement(id)?.status).toBe('completed');
  });

  it('gets no notice of default while they are still reading what was sent', async () => {
    mind['deals.review'] = () => ({ verdict: 'accepted', mail: null });
    const { id } = signed([
      { by: 'player', text: 'Send a report', dueInMs: 2 * DAY, check: { kind: 'report' } }
    ]);
    await live(DAY);
    sendEmail({ to: [{ name: '', email: 'bd@deepseek.com' }], subject: 'Report', text: 'Numbers inside.' });
    // Two days are skipped in one go: the deadline and the look at it come due at the same moment.
    await away(2 * DAY);
    await away(2 * MINUTE);
    expect(getAgreement(id)?.status).toBe('completed');
    expect(mail.get().items.some(({ subject }) => subject.startsWith('Notice of default'))).toBe(false);
  });

  it('includes promises not to do something', async () => {
    mind['deals.watchdog'] = () => ({ broken: true, what: 'Northlight signed with Qwen.' });
    const { id } = signed(
      [{ by: 'player', text: 'No other lab', check: { kind: 'exclusivity', what: 'other labs' } }],
      { termMs: 100 * DAY, penaltyCents: 300_000 }
    );
    await live(1.5 * DAY);
    expect(json).not.toHaveBeenCalled(); // nothing happened, nothing to judge
    record({ text: 'Northlight signed with Qwen.', public: true, weight: 0.5 });
    await live(1.5 * DAY);
    expect(getAgreement(id)).toMatchObject({ status: 'breached', claim: { amountCents: 300_000 } });
    const settle = powersOf(getActor(lab.id)!, 'talk').find(({ id: power }) => power === 'settle_claim');
    expect(settle?.allow?.({ amount: 5000 })).not.toBe(true);
    await settle?.run({ amount: 1000 });
    payClaim(id, { accountId: account });
    expect(getAgreement(id)?.claim?.status).toBe('settled');
    expect(balance()).toBe(900_000);
  });
});

describe('contracts the player sends', () => {
  const send = async (): Promise<string> => {
    const draftId = saveDraft({
      name: 'nda.md',
      text: '# Sponsorship',
      subject: 'Sponsorship',
      to: { name: 'DeepSeek', email: 'deepseek.com' }
    });
    expect(await sendDraft(draftId, STYLE)).toMatchObject({ ok: false });
    saveDraft({ id: draftId, to: { name: 'Mia Berg', email: 'mia.berg@gmail.com' } });
    const sent = await sendDraft(draftId, STYLE);
    if (!sent.ok) throw new Error(sent.message);
    return sent.id;
  };
  const verdict = (does: string, note: string | null) => () => ({
    does,
    reason: 'because',
    mail: note,
    kind: 'sponsorship',
    obligations: [
      {
        by: 'player',
        text: 'Post about it',
        check: 'x_post',
        dueDays: 3,
        afterDuty: null,
        repeat: 'once',
        times: null,
        usd: null,
        provider: null,
        gpu: null,
        quantity: null,
        percent: null,
        what: null
      }
    ],
    termDays: null,
    noticeDays: null,
    cureDays: 5,
    damagesPlayerUsd: 0,
    damagesThemUsd: 0,
    confidential: false
  });

  it('are read, and bind both sides once they sign', async () => {
    mind['deals.consider'] = verdict('sign', null);
    const id = await send();
    expect(getAgreement(id)).toMatchObject({ status: 'offered', sentBy: 'player', obligations: [] });
    await away(3 * DAY);
    expect(getAgreement(id)).toMatchObject({ status: 'signed', signedName: 'Alex Rivera' });
    expect(getAgreement(id)?.obligations[0]).toMatchObject({ by: 'player', check: { kind: 'x_post' } });
  });

  it('can be refused', async () => {
    mind['deals.consider'] = verdict('decline', 'No thanks.');
    const id = await send();
    await away(3 * DAY);
    expect(getAgreement(id)?.status).toBe('declined');
    expect(mail.get().items.some(({ text }) => text === 'No thanks.')).toBe(true);
  });

  it('can be a Word file', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const xml =
      '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Terms &amp; Co</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Pay </w:t></w:r><w:r><w:t>$5</w:t></w:r></w:p></w:body></w:document>';
    expect(readDocx(zipSync({ 'word/document.xml': strToU8(xml) }))).toBe('# Terms & Co\n\nPay $5');
    expect(() => readDocx(zipSync({ 'a.txt': strToU8('x') }))).toThrow('not a Word document');
  });
});

describe('NVIDIA', () => {
  it('admits only companies that qualify', () => {
    const company = companies.get().items.co1;
    provide('web', { projects: () => [] } as never);
    expect(inceptionBar(undefined)).toContain('no company');
    expect(inceptionBar(company)).toContain('website');
    provide('web', {
      projects: () => [{ defaultHost: 'a.vercel.app', domains: [], productionId: 'd' }]
    } as never);
    expect(inceptionBar(company)).toBeNull();
    expect(inceptionBar({ ...company, sector: 'Crypto mining' })).toContain('not eligible');
    expect(inceptionBar({ ...company, status: 'dissolved' })).toContain('good standing');
  });
});
