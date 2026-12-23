import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks, cancelTask, runDueTasks, schedule } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { accountsState } from '@/world/accounts-state';
import { getActor, rememberActor } from '@/world/actors';
import { agreements, payObligation, signAgreement } from '@/world/agreements';
import { mail, sendEmail } from '@/world/comms';
import { journal } from '@/world/journal';
import { money, openAccount } from '@/world/money';
import { persona } from '@/world/personas';
import { player } from '@/world/player';
import { powersOf } from '@/world/powers';
import { hostContent, platformOf } from '@/world/published';
import { inventedWeb, pageAt, publishPage, sites } from '@/world/sites';
import { startTakedowns } from './index';
import { businessDaysBetween } from './days';
import { counter, submit } from './flow';
import { formFor } from './people';
import { publicNotice } from './papers';
import { allCases, caseById, takedowns } from './state';
import type { LegalCase, NewCase } from '@/contracts/law';
import type { CounterForm, NoticeForm, TakedownCase } from '@/contracts/takedowns';
import type { Published } from '@/world/published';

const brain = vi.hoisted(() => ({
  key: true,
  calls: [] as { task: string; prompt: string }[],
  answers: {} as Record<string, (prompt: string) => unknown>
}));
vi.mock('@/brain', () => {
  class BrainError extends Error {
    constructor(
      readonly problem: string,
      message = problem
    ) {
      super(message);
    }
  }
  return {
    BrainError,
    brainAvailable: () => brain.key,
    brain: {
      json: async ({ task, prompt }: { task: string; prompt: string }) => {
        if (!brain.key) throw new BrainError('no_key');
        brain.calls.push({ task, prompt });
        const answer = brain.answers[task]?.(prompt);
        if (!answer) throw new Error(`no answer for ${task}`);
        return answer;
      }
    }
  };
});
/** The files behind an item, when a test gives it some. */
const site = vi.hoisted(() => ({ files: '' }));
vi.mock('./things', async (load) => {
  const real = await load<typeof import('./things')>();
  return {
    ...real,
    volumeOf: (item: Parameters<typeof real.volumeOf>[0]) => (site.files ? 'site' : real.volumeOf(item)),
    versionOf: async (item: Parameters<typeof real.versionOf>[0]) => site.files || real.versionOf(item)
  };
});
vi.mock('./evidence', async (load) => {
  const real = await load<typeof import('./evidence')>();
  return {
    ...real,
    examine: async (...given: Parameters<typeof real.examine>) =>
      site.files
        ? site.files.includes('forty boats')
          ? { facts: site.files }
          : null
        : real.examine(...given)
  };
});

let offset = 0;
const START = Date.parse('2026-06-24T17:00:00Z');
const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done));
};
/** Lets time pass in steps, or in one jump the way it is after the game was closed. */
async function pass(ms: number, step = 6 * HOUR): Promise<void> {
  const end = offset + ms;
  while (offset < end) {
    offset = Math.min(end, offset + step);
    for (let round = 0; round < 12 && runDueTasks(clock.now()); round++) await settle();
  }
  await settle();
}

const items = new Map<string, Published & { down?: boolean }>();
const put = (item: Partial<Published> & { ref: string }): void =>
  void items.set(item.ref, {
    kind: 'post',
    title: item.ref,
    url: `https://x.com/someone/status/${item.ref}`,
    at: START - DAY,
    shows: 'The harbour at night, forty boats and one lamp.',
    ...item
  });
const online = (ref: string): boolean => items.has(ref) && !items.get(ref)?.down;

const lena = {
  ...persona('takedown-lena'),
  id: 'p_lena',
  name: 'Lena Marsh',
  handles: { email: 'lena@marsh.example', x: 'lenamarsh' }
};
const subjects = (): string[] => mail.get().items.map(({ subject }) => subject);
const verdict =
  (decision: string, more = {}) =>
  () => ({
    decision,
    reason: 'The text is the same.',
    message: 'We looked at it.',
    knowinglyFalse: false,
    ...more
  });
const notice = (ref: string, more: Partial<NoticeForm> = {}): NoticeForm => ({
  ...formFor(getActor('p_lena')!, {
    url: `https://x.com/someone/status/${ref}`,
    work: 'A poem about the harbour',
    claim: 'All of it is copied.'
  }),
  ...more
});
const answer = (ref: string): CounterForm => ({
  urls: [`https://x.com/someone/status/${ref}`],
  reason: 'I wrote it.',
  name: 'Ana Ruiz',
  email: 'ana@gmail.com',
  phone: '+1 876 555 0142',
  address: '14 Orange Street, Kingston',
  perjury: true,
  jurisdiction: true,
  signature: 'Ana Ruiz'
});
const file = (ref: string): TakedownCase => {
  const sent = submit({ platform: 'x', form: notice(ref), byId: 'p_lena' });
  if (!sent.ok) throw new Error(sent.missing.join());
  return sent.case;
};
const now = (id: string): TakedownCase => caseById(id)!;

let stops: (() => void)[] = [];
beforeEach(() => {
  offset = 0;
  vi.spyOn(clock, 'now').mockImplementation(() => START + offset);
  for (const type of [
    'takedowns.read',
    'takedowns.due',
    'takedowns.back',
    'takedowns.think',
    'takedowns.lapse',
    'takedowns.follow',
    'takedowns.mail'
  ] as const)
    for (const task of pendingTasks(type)) cancelTask(task.id);
  for (const slice of [takedowns, mail, journal, accountsState, agreements, money, sites]) slice.reset();
  items.clear();
  site.files = '';
  brain.key = true;
  brain.calls = [];
  brain.answers = {
    'takedowns.judge': verdict('remove'),
    'takedowns.claimant': () => ({
      decision: 'let_go',
      answer: '',
      demandUsd: 0,
      emailSubject: '',
      email: '',
      ownNoticeWasWrong: false
    }),
    'takedowns.uploader': () => ({
      decision: 'accept',
      counterReason: '',
      emailSubject: '',
      email: '',
      feeUsd: 0
    })
  };
  player.set(
    (s) =>
      void (s.me = {
        firstName: 'Ana',
        lastName: 'Ruiz',
        birthday: '1998-04-02',
        phone: '+1 876 555 0142',
        carrier: 'Digicel',
        home: {
          city: 'Kingston',
          region: 'Kingston',
          country: 'Jamaica',
          countryCode: 'JM',
          lat: 18,
          lon: -76.8,
          timezone: 'America/Jamaica'
        },
        startingCapitalCents: 0,
        createdAt: START,
        setupComplete: true
      })
  );
  accountsState.set((s) => {
    s.accounts = Object.fromEntries(
      ['google', 'x'].map((service) => [
        service,
        {
          id: service,
          service,
          displayName: 'Ana Ruiz',
          email: 'ana@gmail.com',
          username: 'ana',
          via: 'password' as const,
          twoFactor: false,
          createdAt: START
        }
      ])
    );
    s.current = { google: 'google', x: 'x' };
  });
  rememberActor(lena);
  stops = [
    hostContent({
      id: 'x',
      name: 'X',
      copyrightMail: 'copyright@x.com',
      mine: () => [...items.values()].filter(({ byId, down }) => !byId && !down),
      find: (key) =>
        [...items.values()].find(({ ref, url, down }) => !down && (ref === key || url === key)) ?? null,
      takeDown: (ref) => {
        const item = items.get(ref);
        if (!item || item.down) return false;
        item.down = true;
        return true;
      },
      putBack: (ref) => {
        const item = items.get(ref);
        if (!item?.down) return false;
        item.down = false;
        return true;
      }
    }),
    ...startTakedowns()
  ];
});
afterEach(() => {
  for (const stop of stops) stop();
  vi.restoreAllMocks();
});

describe('a page on the site of somebody invented', () => {
  it('is replaced by the notice of its host and comes back as it was', () => {
    const url = 'https://brightpine.example/guide';
    rememberActor({
      ...persona('brightpine'),
      id: 'org:brightpine.example',
      kind: 'org',
      handles: { email: 'hello@brightpine.example' },
      website: 'https://brightpine.example'
    });
    publishPage({
      url,
      title: 'The Guide',
      body: 'Forty pages.',
      kind: 'product',
      byId: 'org:brightpine.example',
      heroUrl: 'https://brightpine.example/a.png'
    });
    const drawn = { title: 'The Guide', at: clock.now() };
    const draw = (): void =>
      inventedWeb.set(
        (s) =>
          void (s.items['brightpine.example'] = {
            host: 'brightpine.example',
            ownerId: 'org:brightpine.example',
            createdAt: clock.now(),
            name: 'Brightpine',
            facts: [],
            pages: { '/guide': drawn }
          })
      );
    draw();
    const host = platformOf('namecheap')!;
    const removal = { reason: 'copyright' as const, by: 'Alex Rivera', at: clock.now() };
    expect(host.find(url)?.title).toBe('The Guide');
    expect(host.takeDown(url, removal)).toBe(true);
    expect(pageAt(url)).toMatchObject({ title: 'Account Suspended', kind: 'notice' });
    expect(inventedWeb.get().items['brightpine.example'].pages['/guide']).toBeUndefined();
    expect(host.find(url)).toBeNull();
    expect(host.takeDown(url, removal)).toBe(false);
    draw();
    expect(host.putBack(url)).toBe(true);
    expect(pageAt(url)).toMatchObject({
      title: 'The Guide',
      kind: 'product',
      heroUrl: 'https://brightpine.example/a.png'
    });
    expect(inventedWeb.get().items['brightpine.example'].pages['/guide']).toBeUndefined();
    expect(host.putBack(url)).toBe(false);
  });
});

describe('a notice against the player', () => {
  it('is refused at the door when something is missing', () => {
    put({ ref: '1001' });
    const sent = submit({
      platform: 'x',
      form: notice('1001', { perjury: false, address: '' }),
      byId: 'p_lena'
    });
    expect(sent.ok).toBe(false);
    expect(!sent.ok && sent.missing).toHaveLength(2);
    expect(allCases()).toHaveLength(0);
  });

  it('removes it, tells the player and brings it back after a counter-notice', async () => {
    put({ ref: '1001' });
    const { id } = file('1001');
    await pass(2 * DAY);
    expect(now(id).stage).toBe('removed');
    expect(online('1001')).toBe(false);
    expect(subjects()[0]).toMatch(/Notice of removal under the Digital Millennium/);
    expect(mail.get().items[0].text).toContain('lena@marsh.example');

    expect(counter(id, { ...answer('1001'), jurisdiction: false })).toMatchObject({ ok: false });
    expect(counter(id, answer('1001'))).toEqual({ ok: true });
    const { backAt = 0, counteredAt = 0 } = now(id);
    const days = businessDaysBetween(counteredAt, backAt);
    expect(days).toBeGreaterThanOrEqual(10);
    expect(days).toBeLessThanOrEqual(14);
    await pass(backAt - clock.now() - HOUR);
    expect(online('1001')).toBe(false);
    // The rest of the time passes while the game is closed.
    await pass(9 * DAY, 9 * DAY);
    expect(now(id)).toMatchObject({ stage: 'restored' });
    expect(online('1001')).toBe(true);
    expect(subjects()[0]).toMatch(/available again/);
    expect(takedowns.get().strikes).toHaveLength(0);
  });

  it.each([
    ['won', 0, 'restored'],
    ['settled', 900_000, 'closed']
  ] as const)(
    'stays down when the claimant goes to court, until it is %s',
    async (result, amountCents, stage) => {
      const files: LegalCase[] = [];
      provide('law', {
        cases: () => files,
        grievances: () => [],
        complain: () => undefined,
        open: (input: NewCase) => {
          const made = {
            ...input,
            id: 'case_1',
            docket: '3:26-cv-01001',
            title: 'Marsh v. Ruiz',
            court: 'N.D. Cal.',
            filedAt: clock.now(),
            plaintiff: { actorId: input.actorId, name: 'Lena Marsh' },
            defendant: { name: 'Ana Ruiz' },
            stage: 'filed'
          } as unknown as LegalCase;
          files.push(made);
          return made;
        }
      });
      brain.answers['takedowns.claimant'] = () => ({
        decision: 'sue',
        answer: '',
        demandUsd: 5000,
        emailSubject: '',
        email: '',
        ownNoticeWasWrong: false
      });
      put({ ref: '1002' });
      const { id } = file('1002');
      await pass(2 * DAY);
      counter(id, answer('1002'));
      await pass(40 * DAY);
      expect(now(id)).toMatchObject({ stage: 'court', lawCaseId: 'case_1' });
      expect(online('1002')).toBe(false);
      expect(files[0].facts).toMatch(/counter-notice/);
      bus.emit('case.changed', {
        case: {
          ...files[0],
          stage: 'closed',
          outcome: { result, amountCents, orders: [], at: clock.now() }
        },
        event: 'closed'
      });
      await settle();
      expect(now(id).stage).toBe(stage);
      expect(online('1002')).toBe(stage === 'restored');
    }
  );

  it('closes the account at the third one, and opens it when one is taken back', async () => {
    const ids: string[] = [];
    for (const ref of ['2001', '2002', '2003']) {
      put({ ref });
      ids.push(file(ref).id);
      await pass(3 * DAY);
    }
    expect(subjects().some((s) => /several copyright notices/.test(s))).toBe(true);
    expect(accountsState.get().accounts.x.restriction?.kind).toBe('suspended');
    const take = powersOf(getActor('p_lena')!, 'talk').find(({ id }) => id === 'withdraw_takedown');
    await take!.run({ text: 'I was wrong.' });
    expect(allCases().filter(({ stage }) => stage === 'withdrawn')).toHaveLength(1);
    expect(accountsState.get().accounts.x.restriction).toBeUndefined();
  });

  it('ends without a trace when the player deletes it in time', async () => {
    put({ ref: '1003' });
    const { id } = file('1003');
    items.delete('1003');
    await pass(2 * DAY);
    expect(now(id).stage).toBe('closed');
    expect(takedowns.get().strikes).toHaveLength(0);
  });

  it('is refused when nothing was copied, and the lie is remembered', async () => {
    brain.answers['takedowns.judge'] = verdict('refuse', { knowinglyFalse: true, reason: 'It is a review.' });
    put({ ref: '1004', shows: 'My honest review of the Marsh gallery: dusty.' });
    const { id } = file('1004');
    await pass(2 * DAY);
    expect(now(id)).toMatchObject({ stage: 'refused', baseless: true });
    expect(online('1004')).toBe(true);
    expect(
      journal.get().entries.some(({ text, who }) => /512\(f\)/.test(text) && who.includes('p_lena'))
    ).toBe(true);
  });

  it('ends with a paid licence', async () => {
    const account = openAccount({
      institution: 'Chase',
      name: 'Checking',
      kind: 'checking',
      balanceCents: 100_000
    });
    put({ ref: '1005' });
    const { id } = file('1005');
    await pass(2 * DAY);
    const offer = powersOf(getActor('p_lena')!, 'talk').find((p) => p.id === 'offer_licence');
    await offer!.run({ amount: 120 });
    const [agreement] = Object.values(agreements.get().items);
    signAgreement(agreement.id, 'Ana Ruiz');
    expect(payObligation(agreement.id, agreement.obligations[0].id, { accountId: account.id }).ok).toBe(true);
    await settle();
    expect(now(id).stage).toBe('withdrawn');
    expect(online('1005')).toBe(true);
    expect(agreements.get().items[agreement.id].obligations[1].status).toBe('met');
  });
});

describe('a letter to the player', () => {
  const letter = async (ref: string): Promise<TakedownCase> => {
    put({ ref });
    takedowns.set((s) => {
      s.looked[`x:${ref}`] = 'v1';
      s.evidence.push({
        id: `ev-${ref}`,
        at: clock.now(),
        kind: 'page',
        version: 'v1',
        share: 0.9,
        facts: '90% of it is the same text.',
        source: {
          title: 'Harbour',
          url: 'https://marsh.example',
          ownerId: 'p_lena',
          ownerName: 'Lena Marsh'
        },
        item: { platform: 'x', ref, url: `https://x.com/someone/status/${ref}`, title: ref }
      });
    });
    brain.answers['takedowns.owner'] = () => ({
      notices: true,
      action: 'friendly',
      delayDays: 1,
      subject: 'My poem',
      email: 'Please add my name.',
      work: 'Harbour',
      claim: 'All of it is copied.',
      wholeThing: true,
      feeUsd: 0
    });
    schedule('takedowns.owner', { evidenceId: `ev-${ref}` }, { in: HOUR });
    await pass(2 * DAY);
    return allCases()[0];
  };

  it('is followed by another one and then by a notice when nothing happens', async () => {
    let asked = 0;
    brain.answers['takedowns.follow'] = () => ({
      decision: asked++ ? 'notice' : 'remind',
      subject: asked > 1 ? 'We told X' : 'My poem, again',
      email: 'It is still there.',
      claim: 'All of it is copied.'
    });
    const { id } = await letter('1006');
    expect(now(id).stage).toBe('letter');
    await pass(30 * DAY);
    expect(subjects()).toEqual(expect.arrayContaining(['My poem', 'My poem, again', 'We told X']));
    expect(now(id).stage).toBe('closed');
    expect(allCases().some((c) => c.id !== id && c.notice && c.stage === 'removed')).toBe(true);
    expect(online('1006')).toBe(false);
  });

  it('is taken up again within days after a clear answer', async () => {
    brain.answers['takedowns.follow'] = () => ({
      decision: 'notice',
      subject: 'We told X',
      email: '',
      claim: 'All.'
    });
    const { id, claimant } = await letter('1008');
    sendEmail({ to: [{ name: '', email: claimant.email! }], subject: 'Re: My poem', text: 'no. sue me' });
    expect(now(id).entries.at(-1)).toMatchObject({ by: 'uploader', title: 'Wrote back', text: 'no. sue me' });
    await pass(4 * DAY);
    expect(now(id).stage).toBe('closed');
    expect(online('1008')).toBe(false);
  });

  it('ends when the player changed it', async () => {
    const { id } = await letter('1007');
    takedowns.set((s) => void (s.looked['x:1007'] = 'v2'));
    items.get('1007')!.shows = 'Forty sentences of my own.';
    await pass(16 * DAY);
    expect(now(id).stage).toBe('settled');
    expect(brain.calls.some(({ task }) => task === 'takedowns.follow')).toBe(false);
  });
});

describe('mail in own words', () => {
  const write = (text: string, threadId?: string): void =>
    void sendEmail({ to: [{ name: '', email: 'copyright@x.com' }], subject: 'My post', text, threadId });
  /** The Gmail module hands mail over; without it the test does. */
  beforeEach(async () => {
    const { mailHandlerFor } = await import('@/world/comms');
    stops.push(bus.on('mail.sent', (sent) => mailHandlerFor(sent.to[0].email)?.(sent)));
  });

  it('takes a reply for the counter-notice it is, and asks for what is missing before', async () => {
    put({ ref: '3001' });
    const { id } = file('3001');
    await pass(2 * DAY);
    const { threadId } = now(id);
    write('This is my counter-notice. I wrote that poem myself.\n\nAna Ruiz', threadId);
    await pass(DAY);
    expect(now(id).stage).toBe('removed');
    expect(mail.get().items[0].text).toMatch(/penalty of perjury[\s\S]*jurisdiction/);
    write(
      'I swear under penalty of perjury that I have a good faith belief that it was removed by mistake. I consent to the jurisdiction of the federal district court and will accept service of process.\nAddress: 14 Orange Street, Kingston\nPhone: 876 555 0142\nAna Ruiz',
      threadId
    );
    await pass(DAY);
    expect(now(id).stage).toBe('countered');
  });

  it('puts a site back when the copied part is really gone', async () => {
    site.files = 'v1: forty boats';
    put({ ref: '3002' });
    const { id } = file('3002');
    await pass(2 * DAY);
    const { threadId } = now(id);
    site.files = 'v2: forty boats and a border';
    write('I have changed it, please put it back.', threadId);
    await pass(DAY);
    expect(online('3002')).toBe(false);
    expect(mail.get().items[0].text).toContain('is still in it');
    site.files = 'v3: my own words';
    write('Now I have deleted the poem.', threadId);
    await pass(DAY);
    expect(online('3002')).toBe(true);
    expect(now(id).stage).toBe('settled');
    expect(mail.get().items[0].text).toContain('no longer disabled');
  });

  it('acts on the notice of the player, and forgets it when they take it back', async () => {
    put({ ref: '4001', byId: 'p_lena' });
    write(
      `She copied my poem: https://x.com/someone/status/4001. The original is https://ana.example.com/poem which I wrote.
I have a good faith belief that this is not authorized. The information is accurate and under penalty of perjury I am the owner.
Ana Ruiz
14 Orange Street, Kingston
876 555 0142`
    );
    await pass(3 * DAY);
    const [item] = allCases();
    expect(item).toMatchObject({ playerIs: 'claimant', stage: 'removed' });
    expect(online('4001')).toBe(false);
    write('I withdraw my notice, we agreed.', item.threadId);
    await pass(DAY);
    expect(now(item.id).stage).toBe('withdrawn');
    expect(online('4001')).toBe(true);
  });
});

it('publishes notices of GitHub without private details', () => {
  const form = notice('1');
  const text = publicNotice(
    { notice: form, entries: [], stage: 'removed' } as unknown as TakedownCase,
    'notice'
  );
  expect(text).toContain('Are you the copyright holder');
  expect(text).not.toContain(form.phone);
  expect(text).not.toContain(form.email);
});

it('offers claims only to those who have one', () => {
  put({ ref: '5001' });
  const others = rememberActor({ ...persona('takedown-other'), id: 'p_other', name: 'Tom Birch' });
  file('5001');
  const ids = (id: string): string[] => powersOf(getActor(id)!, 'talk').map((p) => p.id);
  expect(ids('p_lena')).toContain('withdraw_takedown');
  expect(ids(others.id).filter((p) => /takedown|licence/.test(p))).toEqual([]);
  rememberActor({ ...lena, id: 'p_real', kind: 'public_figure', real: true, name: 'A Real Person' });
  takedowns.set((s) => void (s.cases[0].claimant.actorId = 'p_real'));
  expect(ids('p_real').filter((p) => /takedown|licence/.test(p))).toEqual([]);
});
