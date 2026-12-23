import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { cancelTask, pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { actors, getActor, rememberActor } from '@/world/actors';
import { mail, sms } from '@/world/comms';
import { accountsState } from '@/world/accounts-state';
import { deedsState, perform } from '@/world/deeds';
import { whatFollowed } from '@/world/buzz';
import { headlines, publishHeadline } from '@/world/headlines';
import { journal, recall, record } from '@/world/journal';
import { money, openAccount } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { persona } from '@/world/personas';
import { powersOf } from '@/world/powers';
import { player } from '@/world/player';
import { settings } from '@/world/settings';
import {
  candidates,
  hasWill,
  missedMoments,
  paceOf,
  presence,
  roundsFor,
  shiftTie,
  stir,
  waitingFor
} from './attention';
import { beatTick, missed, runBeat, settled, worldPace } from './beat';
import { condense } from './chapters';
import { settleTallies } from './chronicle';
import { parseLetter, senderOf } from './contact';
import { dossiers, meet } from './dossier';
import { leakable, secretNumber } from './grants';
import { concernedBy } from './ripples';
import { strangerDue, strangersPerDay, comeForward } from './strangers';
import { agency, agencyLog } from './state';
import { startAgency } from './index';
import type { Actor } from '@/contracts/actors';
import type { Email } from '@/contracts/comms';

const brain = vi.hoisted(() => ({
  key: true,
  usd: 0,
  price: 0.001,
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
  const byTask: Record<string, { usd: number; calls: number }> = {};
  return {
    BrainError,
    brainAvailable: () => brain.key,
    usage: {
      get: () => {
        byTask['agency.beat'] = { usd: brain.usd, calls: 0 };
        return { days: { [new Date().toLocaleDateString('en-CA')]: { byTask } } };
      }
    },
    brain: {
      json: async ({ task, prompt }: { task: string; prompt: string }) => {
        if (!brain.key) throw new BrainError('no_key');
        brain.calls.push({ task, prompt });
        brain.usd += brain.price;
        return brain.answers[task]?.(prompt) ?? {};
      }
    }
  };
});
vi.mock('@/mirror', () => ({
  mirror: {
    xProfile: async () => null,
    news: async () => [],
    wikiSummary: async () => null,
    webSearch: async () => [],
    raw: async (url: string) =>
      url.includes('kingston')
        ? {
            status: 200,
            body: '<title>Home | Kingston Creative</title><meta name="description" content="A non-profit arts organisation for the community &amp; its artists.">'
          }
        : url.includes('annlee')
          ? { status: 200, body: "<title>Ann Lee - my portfolio</title><p>I'm a designer</p>" }
          : url.includes('nimbia')
            ? {
                status: 200,
                body: '<title>The Ultimate AI Cloud</title><script>nimbia nimbia nimbia nimbia</script><p>Why Nimbia. Run on Nimbia. Nimbia Inc, nimbia.com</p><a>Careers</a> <a>Newsroom</a> <a>Contact sales</a> <a>Terms of service</a>'
              }
            : null,
    domain: async (name: string) => ({ name, registered: !name.includes('zzz') })
  }
}));

const turn = (who: string, deeds: object[], more: object = {}) => ({
  who,
  deeds,
  others: [],
  remembers: null,
  feeling: 0,
  comesBack: null,
  ...more
});
const deed = (does: string, text: string, more: object = {}) => ({
  does,
  text,
  amount: null,
  hours: 0,
  because: 'they felt like it',
  ...more
});
const nothing = () => ({ heard: [] });
const calls = (task: string) => brain.calls.filter((call) => call.task === task);
/** The part of a prompt one participant sees. */
const blockOf = (prompt: string, name: string): { ref: string; block: string } => {
  const found = [...prompt.matchAll(/<(p\d)>\n([\s\S]*?)\n<\/\1>/g)].find(([, , block]) =>
    block.startsWith(`Name: ${name} `)
  );
  return { ref: found?.[1] ?? '', block: found?.[2] ?? '' };
};

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) {
    runDueTasks(clock.now());
    await settled();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

let stops: (() => void)[] = [];
let ann: Actor;

beforeEach(() => {
  // A Tuesday, 10:00 in California, so that offices are open.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T18:00:00Z') });
  clock.resetOffset();
  Object.assign(brain, { key: true, usd: 0, price: 0.001, calls: [], answers: { 'agency.beat': nothing } });
  for (const slice of [
    actors,
    accountsState,
    agency,
    agencyLog,
    deedsState,
    dossiers,
    headlines,
    journal,
    mail,
    money,
    sms,
    settings
  ])
    slice.reset();
  for (const type of [
    'agency.act',
    'agency.beat',
    'agency.intend',
    'agency.voice',
    'agency.stranger',
    'deeds.later'
  ] as const)
    pendingTasks(type).forEach(({ id }) => cancelTask(id));
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      birthday: '1998-04-12',
      phone: '+1 (415) 555-0142',
      carrier: 'Mirror',
      home: {
        lat: 0,
        lon: 0,
        city: 'San Francisco',
        region: 'CA',
        country: 'US',
        countryCode: 'US',
        timezone: 'America/Los_Angeles'
      },
      startingCapitalCents: 0,
      createdAt: 0,
      setupComplete: true
    };
  });
  accountsState.set((s) => {
    s.accounts.g = {
      id: 'g',
      service: 'google',
      displayName: 'Alex Rivera',
      email: 'alex@gmail.com',
      via: 'password',
      twoFactor: false,
      createdAt: 0
    };
    s.current.google = 'g';
  });
  ann = rememberActor({
    ...persona('ann'),
    name: 'Ann Lee',
    // A friend with a number of her own: whoever is only known from posts cannot text.
    handles: { ...persona('ann').handles, phone: '(415) 555-0144' },
    relation: { sentiment: 0, familiarity: 30, notes: [] }
  });
  stops = startAgency();
});
afterEach(() => {
  stops.forEach((stop) => stop());
  bus.clear();
  vi.useRealTimers();
});

describe('pace', () => {
  const usual = {
    activity: 'normal' as const,
    hour: 14,
    waiting: 0,
    spentUsd: 0,
    shareUsd: 0.7,
    beatUsd: 0.001,
    msLeftToday: 10 * HOUR,
    hidden: false
  };

  it('is a round every ten to fifteen minutes, slower at night, and stretches a tight budget', () => {
    expect(paceOf(usual)?.everyMs).toBe(12 * MINUTE);
    expect(paceOf({ ...usual, hour: 3 })!.everyMs).toBeGreaterThan(15 * MINUTE);
    expect(paceOf({ ...usual, waiting: 6 })!.everyMs).toBeLessThan(10 * MINUTE);
    // An expensive model: ten rounds left for ten hours.
    expect(paceOf({ ...usual, beatUsd: 0.07 })?.everyMs).toBeCloseTo(HOUR, -3);
    expect(paceOf({ ...usual, spentUsd: 0.7 })).toBeNull();
  });

  it('catches up on an absence with a few rounds, spread over it', () => {
    expect(roundsFor(10 * MINUTE)).toBe(0);
    expect(roundsFor(HOUR)).toBe(2);
    expect(roundsFor(DAY)).toBe(8);
    expect(roundsFor(DAY, 'normal', 3)).toBe(3);
    expect(roundsFor(90 * DAY)).toBe(24);
    const month = missedMoments(0, 30 * DAY, 24);
    expect(month).toEqual([...month].sort((a, b) => a - b));
    expect(month[0]).toBeLessThan(2 * DAY);
    expect(month[23]).toBeGreaterThan(28 * DAY);
  });

  it('keeps office hours where the office is', () => {
    const at = Date.UTC(2026, 11, 15, 18); // Tuesday 10:00 in California, Wednesday 02:00 in China
    expect(presence(findOrg('openai.com')!, at)).toBe(1);
    expect(presence(findOrg('deepseek.com')!, at)).toBeLessThan(0.5);
    expect(presence(findOrg('commerce.gov')!, at + 5 * DAY)).toBeLessThan(0.05);
  });

  it('lives through a week with the page open without exceeding its share', async () => {
    brain.price = 0.0015;
    for (let i = 0; i < 60; i++) rememberActor(persona(`regular${i}`));
    brain.answers['agency.beat'] = () => ({ heard: [turn('p1', [])] });
    const cast = new Set<string>();
    let spentMost = 0;
    for (let minute = 0; minute < 7 * 24 * 60; minute++) {
      if (minute % 1440 === 0) brain.usd = 0;
      vi.setSystemTime(Date.now() + MINUTE);
      await beatTick(clock.now());
      spentMost = Math.max(spentMost, brain.usd);
    }
    for (const { cast: seats } of agencyLog.get().beats) seats.forEach(({ name }) => cast.add(name));
    const perDay = calls('agency.beat').length / 7;
    expect(perDay).toBeGreaterThan(80);
    expect(perDay).toBeLessThan(145);
    expect(spentMost).toBeLessThanOrEqual(settings.get().dailyBudgetUsd * 0.35 + 0.0015);
    // Not the same few faces over and over.
    expect(cast.size).toBeGreaterThan(40);
    const { turns } = agency.get();
    const today = turns.filter(({ at }) => clock.now() - at < DAY);
    const most = Math.max(
      ...[...cast].map((name) => today.filter((t) => getActor(t.actorId)?.name === name).length)
    );
    expect(most).toBeLessThanOrEqual(3);
  }, 60_000);
});

describe('absence', () => {
  it('lets a few things happen in between, with their own times, once', async () => {
    const from = clock.now();
    vi.setSystemTime(from + 9 * DAY);
    brain.answers['agency.beat'] = () => ({
      heard: [turn('p1', [deed('tell_somebody', 'Ann Lee: we should talk')])]
    });
    missed(from, clock.now());
    missed(from, clock.now()); // the same absence, settled twice
    expect(pendingTasks('agency.beat')).toHaveLength(1);
    while (pendingTasks('agency.beat').length) await flush();
    const rounds = calls('agency.beat').length;
    expect(rounds).toBeGreaterThan(15);
    const told = journal.get().entries.filter(({ text }) => text.includes('we should talk'));
    expect(told.length).toBeGreaterThan(0);
    for (const { at } of told) {
      expect(at).toBeGreaterThan(from);
      expect(at).toBeLessThan(clock.now());
    }
    await flush();
    expect(calls('agency.beat')).toHaveLength(rounds);
  });

  it('makes one absence of many short ones', () => {
    const from = clock.now() - 30 * DAY;
    for (let day = 0; day < 30; day++) missed(from + day * DAY, from + (day + 1) * DAY);
    const { missed: moments } = agency.get();
    expect(moments.length).toBeGreaterThan(15);
    expect(moments.length).toBeLessThanOrEqual(24);
    expect(moments[0]).toBeLessThan(from + 4 * DAY);
    expect(moments.at(-1)).toBeGreaterThan(clock.now() - 4 * DAY);
    const gaps = moments.slice(1).map((at, i) => at - moments[i]);
    expect(Math.max(...gaps)).toBeLessThan(4 * DAY);
    expect(pendingTasks('agency.beat')).toHaveLength(1);
  });

  it('does not put off what everybody talks about, however small the steps are', async () => {
    const at = clock.now();
    headlines.set((s) => {
      s.items.unshift({
        id: 'news_big',
        at,
        title: 'Northwind closes its free tier',
        facts: '',
        importance: 0.7,
        about: 'world'
      } as (typeof s.items)[number]);
    });
    agency.set((s) => {
      s.nextBeatAt = at + HOUR;
      s.stirs = [
        {
          actorId: ann.id,
          about: ['Northwind closes its free tier'],
          noticeAt: at + 5 * MINUTE,
          because: 'news_big'
        }
      ];
    });
    for (let step = 0; step < 3; step++) {
      vi.setSystemTime(at + (step + 1) * 10 * MINUTE);
      missed(at + step * 10 * MINUTE, clock.now());
      await flush();
    }
    expect(calls('agency.beat')).toHaveLength(1);
    expect(blockOf(calls('agency.beat')[0].prompt, 'Ann Lee').block).toContain(
      'Northwind closes its free tier'
    );
    // What she does about it can be followed back to it.
    brain.answers['agency.beat'] = (prompt) => ({
      heard: [
        turn(blockOf(prompt, 'Ann Lee').ref, [deed('text_player', 'Northwind is gone, what do we use now?')])
      ]
    });
    agency.set((s) => {
      s.turns = [];
      s.stirs = [
        {
          actorId: ann.id,
          about: ['Northwind closes its free tier'],
          noticeAt: clock.now(),
          because: 'news_big'
        }
      ];
    });
    await runBeat();
    vi.setSystemTime(clock.now() + HOUR);
    await flush();
    expect(whatFollowed(headlines.get().items).map((step) => step.kind === 'deed' && step.link.who)).toEqual([
      ann.id
    ]);
  });

  it('pretends nothing without a key', async () => {
    brain.key = false;
    missed(clock.now() - 5 * DAY, clock.now());
    agency.set((s) => void (s.nextBeatAt = clock.now() - 1));
    await beatTick(clock.now());
    await flush();
    expect(brain.calls).toHaveLength(0);
    expect(journal.get().entries).toHaveLength(0);
    expect(worldPace().nextAt).toBeNull();
  });

  it('stops when the share of the day is used up', async () => {
    brain.usd = 0.7;
    expect(await runBeat()).toBe(false);
    expect(brain.calls).toHaveLength(0);
  });
});

describe('deciding', () => {
  it('asks those who heard something first and tells everybody only what they can know', async () => {
    const bob = rememberActor({ ...persona('bob'), name: 'Bob Stone' });
    record({ text: 'Alex Rivera promised Ann Lee a job.', who: [ann.id], weight: 0.6 });
    record({ text: 'Alex Rivera owes Bob Stone $400.', who: [bob.id], weight: 0.6 });
    stir({ actorIds: [ann.id, bob.id], about: 'The office closes on Friday.', within: MINUTE });
    vi.setSystemTime(Date.now() + 2 * DAY);
    await runBeat();
    const { prompt } = calls('agency.beat')[0];
    const forAnn = blockOf(prompt, 'Ann Lee').block;
    const forBob = blockOf(prompt, 'Bob Stone').block;
    expect(forAnn).toContain('promised Ann Lee a job');
    expect(forAnn).not.toContain('$400');
    expect(forBob).toContain('$400');
    expect(forBob).not.toContain('promised Ann Lee');
    expect(forBob).toContain('JUST HEARD:\n- The office closes on Friday.');
    expect(prompt.match(/<p\d>/g)!.length).toBe(5); // the rest of the world goes on
    expect(waitingFor(clock.now())).toBe(0);
  });

  it('carries out what was decided, after the delay, and survives a reload in between', async () => {
    stir({ actorIds: [ann.id], about: 'Alex Rivera sold the company.', within: MINUTE });
    vi.setSystemTime(Date.now() + 2 * DAY);
    brain.answers['agency.beat'] = (prompt) => ({
      heard: [
        turn(
          blockOf(prompt, 'Ann Lee').ref,
          [deed('text_player', 'did you really sell it??', { hours: 3 }), deed('sue_everybody', 'x')],
          { remembers: 'sold the company without a word', feeling: -9 }
        )
      ]
    });
    await runBeat();
    expect(getActor(ann.id)?.relation).toMatchObject({ sentiment: -9 });
    expect(agencyLog.get().beats[0].deeds).toHaveLength(1); // what they cannot do is not done
    await flush();
    expect(sms.get().messages).toHaveLength(0);

    const saved = structuredClone(slices.exportAll());
    slices.importAll(saved);
    vi.setSystemTime(Date.now() + 4 * HOUR);
    await flush();
    await flush();
    expect(sms.get().messages.map(({ body }) => body)).toEqual(['did you really sell it??']);
    expect(agencyLog.get().beats[0].deeds[0].status).toBe('done');
    expect(journal.get().entries.filter(({ text }) => text.includes('did you really')).length).toBe(1);
  });

  it('comes back to what they decided to wait for', async () => {
    stir({ actorIds: [ann.id], about: 'Alex Rivera forgot the birthday.', within: MINUTE });
    vi.setSystemTime(Date.now() + 2 * DAY);
    brain.answers['agency.beat'] = (prompt) => ({
      heard: [
        turn(blockOf(prompt, 'Ann Lee').ref, [], { comesBack: { days: 10, what: 'ask for the money back' } })
      ]
    });
    await runBeat();
    brain.answers['agency.beat'] = nothing;
    vi.setSystemTime(Date.now() + 11 * DAY);
    await flush();
    vi.setSystemTime(Date.now() + 2 * DAY);
    await runBeat();
    expect(blockOf(brain.calls.at(-1)!.prompt, 'Ann Lee').block).toContain('ask for the money back');
  });

  it('never lets real private people or politicians by name act', async () => {
    const real = rememberActor({
      ...persona('r'),
      id: 'r',
      name: 'Real Person',
      real: true,
      simulatable: false
    });
    const senator = rememberActor({
      ...persona('s'),
      id: 's',
      name: 'Some Senator',
      kind: 'public_figure',
      bio: 'U.S. Senator for somewhere'
    });
    expect(hasWill(real)).toBe(false);
    expect(hasWill(senator)).toBe(false);
    stir({ actorIds: [real.id, senator.id], about: 'Something about them.' });
    expect(agency.get().stirs).toHaveLength(0);
    expect(candidates(clock.now()).some(({ key }) => key === 'r' || key === 's')).toBe(false);
    expect(await perform(real.id, 'own_idea', { text: 'do something big' })).toHaveProperty('refused');
    expect(powersOf(real).filter(({ id }) => id !== 'own_idea')).toHaveLength(0);
  });

  it('speaks only after it was done, and only about what others can see', async () => {
    const postAs = vi.fn();
    provide('social', { postAs, me: () => undefined, post: () => undefined } as never);
    const openai = orgActor(findOrg('openai.com')!);
    stir({ actorIds: [openai.id], about: 'A rival cut its prices.', within: MINUTE });
    vi.setSystemTime(Date.now() + DAY);
    brain.answers['agency.beat'] = (prompt) => ({
      heard: [
        turn(blockOf(prompt, 'OpenAI').ref, [deed('own_idea', 'cut the price of the small model by a third')])
      ]
    });
    brain.answers['agency.referee'] = () => ({
      check: '',
      possible: true,
      outcome: 'OpenAI cut the price of its small model by 30%.',
      effects: [],
      public: true,
      importance: 0.4,
      headline: null,
      kind: 'other',
      touches: [],
      later: [],
      towardsPlayer: 0
    });
    brain.answers['agency.voice'] = () => ({
      words: [{ who: 's1', post: 'small model, smaller price', page: null }]
    });
    await runBeat();
    expect(postAs).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 10 * MINUTE);
    await flush();
    vi.setSystemTime(Date.now() + 10 * MINUTE);
    await flush();
    expect(calls('agency.voice')[0].prompt).toContain(
      'DONE: OpenAI cut the price of its small model by 30%.'
    );
    expect(postAs).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: openai.id, text: 'small model, smaller price' })
    );
    expect(headlines.get().items[0].facts).toContain('30%');
    provide('social', undefined as never);
  });
});

describe('what people can do', () => {
  const at = () => clock.now();

  it('leaks only what the one who leaks really knows', async () => {
    record({ text: 'Alex Rivera skipped the safety audit.', who: [ann.id], weight: 0.6, mine: true });
    record({ text: 'Alex Rivera is broke.', who: ['someone else'], weight: 0.9, mine: true });
    expect(leakable(ann.id).map(({ text }) => text)).toEqual(['Alex Rivera skipped the safety audit.']);
    const power = powersOf(ann, 'alone').find(({ id }) => id === 'tip_off_press')!;
    expect(power.what).toContain('safety audit');
    expect(power.what).not.toContain('broke');
    expect(await perform(ann.id, 'tip_off_press', { text: 'Alex Rivera is broke and lies' })).toHaveProperty(
      'refused'
    );
    expect(headlines.get().items).toHaveLength(0);

    const [secret] = leakable(ann.id);
    await perform(ann.id, 'tip_off_press', { amount: secretNumber(secret) });
    expect(headlines.get().items[0].facts).toContain('Alex Rivera skipped the safety audit.');
    expect(headlines.get().items[0].facts).not.toContain('Ann Lee');
    expect(recall().join()).toContain('safety audit');
    // The player never learns from the journal who it was, and the same story is not sold twice.
    expect(leakable(ann.id)).toHaveLength(0);
    expect(powersOf(ann).some(({ id }) => id === 'tip_off_press')).toBe(false);
  });

  it('writes to the player only when they have the address, from the right mailbox, in the right thread', async () => {
    const nvidia = orgActor(findOrg('nvidia.com')!);
    const can = () => powersOf(getActor(nvidia.id)!, 'alone').some(({ id }) => id === 'mail_player');
    expect(can()).toBe(false);
    const sent: Email = {
      id: 'm1',
      threadId: 't1',
      from: { name: 'Alex', email: 'alex@gmail.com' },
      to: [{ name: 'NVIDIA', email: 'startups@nvidia.com' }],
      subject: 'GPUs',
      text: 'Can I have some?',
      at: at(),
      folder: 'sent',
      category: 'primary',
      read: true,
      starred: false,
      labels: [],
      provenance: 'player'
    };
    mail.set((s) => void s.items.unshift(sent));
    bus.emit('mail.sent', sent);
    expect(can()).toBe(true);
    await perform(nvidia.id, 'mail_player', {
      text: 'From: Developer Relations\nSubject: Your request\n\nWe do not hand out hardware.',
      amount: 1
    });
    const [answer] = mail.get().items;
    expect(answer).toMatchObject({
      threadId: 't1',
      subject: 'Re: GPUs',
      text: 'We do not hand out hardware.',
      provenance: 'simulated',
      from: { name: 'NVIDIA Developer Relations', email: 'developer.relations@nvidia.com' }
    });
    expect(recall({ actorId: nvidia.id }).join()).toMatch(
      /Alex Rivera emailed NVIDIA[\s\S]*NVIDIA Developer Relations emailed/
    );
    expect(recall({ actorId: ann.id }).join()).not.toContain('hardware');
  });

  it('understands letters in whatever shape they come', () => {
    expect(parseLetter('Subject: Hi\n\nBody text')).toEqual({ subject: 'Hi', body: 'Body text' });
    expect(parseLetter('From: "Press Office"\nSubject: Question\nWhy?')).toMatchObject({
      from: 'Press Office',
      body: 'Why?'
    });
    expect(parseLetter('Subject: Your site. I saw it yesterday and it is slow.')).toMatchObject({
      subject: 'Your site',
      body: 'I saw it yesterday and it is slow.'
    });
    expect(parseLetter('just one line')).toEqual({ subject: 'just one line', body: 'just one line' });
    expect(parseLetter('Subject: only')).toBeNull();
    const org = orgActor(findOrg('deepseek.com')!);
    expect(senderOf(org, 'DeepSeek Partnerships <evil@else.com>').email).toMatch(/@deepseek\.com$/);
  });

  it('gives money within means and to the last cent', async () => {
    const account = openAccount({
      kind: 'checking',
      institution: 'chase',
      name: 'Checking',
      balanceCents: 100
    });
    actors.set((s) => void (s.byId[ann.id].relation.sentiment = 40));
    expect(await perform(ann.id, 'give_money', { amount: 1_000_000 })).toHaveProperty('refused');
    expect(await perform(ann.id, 'give_money', { amount: 15.5, text: 'lunch' })).toHaveProperty('done');
    expect(money.get().accounts[account.id].balanceCents).toBe(1650);
  });

  it('makes allies only when both have said so', async () => {
    const [mistral, cohere] = ['mistral.ai', 'cohere.com'].map((d) => orgActor(findOrg(d)!));
    await perform(mistral.id, 'join_forces', { text: 'Cohere: share a cluster in Montreal' });
    expect(headlines.get().items).toHaveLength(0);
    expect(agency.get().stirs.map(({ actorId }) => actorId)).toContain(cohere.id);
    expect(powersOf(cohere, 'alone').find(({ id }) => id === 'join_forces')?.what).toContain(
      'share a cluster'
    );
    await perform(cohere.id, 'join_forces', { text: 'Mistral AI: yes, half the bill each' });
    expect(headlines.get().items[0].title).toBe('Mistral AI and Cohere join forces');
    expect(agency.get().ties).toHaveLength(2);
    expect(agency.get().proposals).toHaveLength(0);
  });

  it('lets a warning travel only to those who were told', async () => {
    actors.set((s) => void (s.byId[ann.id].relation.sentiment = -40));
    const near = Array.from({ length: 5 }, (_, i) =>
      rememberActor({ ...persona(`n${i}`), relation: { sentiment: 0, familiarity: 10, notes: [] } })
    );
    await perform(ann.id, 'warn_others', { text: 'he never pays on time', amount: 2 });
    const told = near.filter(({ id }) => recall({ actorId: id }).join().includes('never pays'));
    expect(told).toHaveLength(2);
  });
});

describe('the chronicle', () => {
  it('writes down what matters and leaves out routine', () => {
    const account = openAccount({
      kind: 'checking',
      institution: 'chase',
      name: 'C',
      balanceCents: 10_000_00
    });
    const txn = {
      accountId: account.id,
      at: clock.now(),
      status: 'posted' as const,
      category: 'shopping' as const
    };
    bus.emit('money.txn', { ...txn, id: '1', amountCents: -4_00, merchant: 'Coffee' });
    bus.emit('money.txn', { ...txn, id: '2', amountCents: -300_00, merchant: 'Runpod' });
    bus.emit('money.txn', { ...txn, id: '3', amountCents: -310_00, merchant: 'Runpod' });
    bus.emit('money.txn', {
      ...txn,
      id: '4',
      amountCents: -9_000_00,
      merchant: 'NVIDIA',
      memo: 'GPU server'
    });
    expect(journal.get().entries.map(({ text }) => text)).toEqual([
      'Alex Rivera paid $300.00 to Runpod.',
      'Alex Rivera paid $9,000.00 to NVIDIA (GPU server).'
    ]);
    expect(recall({ actorId: orgActor(findOrg('nvidia.com')!).id }).join()).toContain('GPU server');
  });

  it('counts small things together, one line a day', () => {
    const project = { id: 'p', domains: [], defaultHost: 'my-site.vercel.app' } as never;
    for (let i = 0; i < 5; i++) bus.emit('site.signups', { project, count: 3, at: clock.now() });
    expect(journal.get().entries).toHaveLength(0);
    vi.setSystemTime(Date.now() + DAY);
    settleTallies();
    settleTallies();
    expect(journal.get().entries.map(({ text }) => text)).toEqual([
      '15 people signed up on my-site.vercel.app.'
    ]);
  });

  it('tells one event once, even when three modules report it', () => {
    record({ text: 'Mistral AI opened an office in Lagos.', public: true });
    publishHeadline({
      title: 'Mistral opens in Lagos',
      facts: 'Mistral AI opened an office in Lagos.',
      kind: 'other',
      about: 'world',
      importance: 0.3,
      tags: []
    });
    expect(journal.get().entries).toHaveLength(1);
  });

  it('condenses an old month once, with one call, and keeps secrets out of it', async () => {
    for (let i = 0; i < 40; i++)
      record({ text: `Alex Rivera did thing ${i}.`, mine: true, at: clock.now() - 100 * DAY + i * HOUR });
    record({
      text: 'Ann Lee secretly talks to a rival.',
      who: [ann.id],
      at: clock.now() - 99 * DAY,
      weight: 0.4
    });
    brain.answers['agency.chapter'] = () => ({
      whole: 'Alex did forty things.',
      open: 'invented',
      parts: []
    });
    expect(await condense()).toBe(true);
    expect(calls('agency.chapter')[0].prompt).not.toContain('secretly');
    const { chapters, entries } = journal.get();
    expect(chapters).toHaveLength(1);
    expect(chapters[0].open).toBeUndefined(); // nothing in it was public
    expect(entries.map(({ text }) => text)).toEqual(['Ann Lee secretly talks to a rival.']);
    vi.setSystemTime(Date.now() + DAY);
    expect(await condense()).toBe(false);
    expect(calls('agency.chapter')).toHaveLength(1);
  });
});

describe('who hears of it', () => {
  it('is whoever is named, tied to it, or has a stake', () => {
    const [openai, nvidia, amd] = ['openai.com', 'nvidia.com', 'amd.com'].map((d) => orgActor(findOrg(d)!));
    shiftTie(openai.id, amd.id, 40, 'buys chips there');
    const ids = concernedBy(
      {
        id: 'h',
        at: clock.now(),
        title: 'OpenAI orders fewer GPUs',
        facts: 'OpenAI cut its order at NVIDIA.',
        kind: 'other',
        about: 'world',
        actorId: openai.id,
        importance: 0.2,
        tags: []
      },
      rng(1)
    );
    expect(ids).toEqual([nvidia.id, amd.id]);
  });

  it('finds the one mind behind any name', async () => {
    const deepseek = await meet('https://chat.deepseek.com/');
    expect(deepseek?.name).toBe('DeepSeek');
    expect((await meet('@deepseek_ai'))?.id).toBe(deepseek?.id);
    expect((await meet('Ann Lee'))?.id).toBe(ann.id);
    expect((await meet('acme-tools.com'))?.id).toBe('org:acme-tools.com');
    expect(await meet('zzz-nobody.com')).toBeNull();
  });

  it('knows an organisation by its own front page, and leaves the homepage of a person alone', async () => {
    const club = await meet('kingstoncreative.org');
    expect(club).toMatchObject({ name: 'Kingston Creative', simulatable: true });
    expect(club?.bio).toContain('community & its artists');
    expect((await meet('annlee-studio.com'))?.simulatable).toBe(false);
    // The title is a slogan; what they are and what they are called stands on the page.
    expect(await meet('nimbia.com')).toMatchObject({ name: 'Nimbia', simulatable: true });
  });
});

describe('strangers', () => {
  it('leave the unknown alone and find the known', () => {
    expect(strangersPerDay(0)).toBe(0);
    expect(strangersPerDay(20)).toBeLessThan(0.1);
    expect(strangersPerDay(2000)).toBeGreaterThan(0.7);
    expect(strangersPerDay(10_000_000)).toBe(5);
    let came = 0;
    for (let hour = 0; hour < 24 * 30; hour++) {
      vi.setSystemTime(Date.now() + HOUR);
      if (strangerDue(clock.now(), 2000, rng(hour))) {
        came++;
        agency.set((s) => void (s.strangers = { ...s.strangers, due: 0, mark: 1 }));
      }
    }
    expect(came).toBeGreaterThan(15);
    expect(came).toBeLessThan(40);
  });

  it('need a way in, then get a life that stays', async () => {
    publishHeadline({
      title: 'Alex Rivera ships a small model',
      facts: 'It runs on a phone.',
      kind: 'model_release',
      about: 'player',
      importance: 0.3,
      tags: []
    });
    expect(await comeForward(clock.now(), 1)).toBe(0); // the address stands nowhere
    expect(calls('agency.strangers')).toHaveLength(0);

    agency.set((s) => {
      s.published = {
        email: 'alex@gmail.com',
        emailWhere: 'on the website',
        phone: '',
        phoneWhere: '',
        at: clock.now()
      };
    });
    brain.answers['agency.strangers'] = () => ({
      people: [
        {
          who: 'n1',
          seen: 1,
          occupation: 'beekeeper',
          organisation: null,
          life: 'Keeps 40 hives.',
          wants: 'a free app for the hives',
          channel: 'mail',
          subject: 'bees',
          message: 'can your model hear a queen',
          hours: 1
        }
      ]
    });
    expect(await comeForward(clock.now(), 1)).toBe(1);
    vi.setSystemTime(Date.now() + 2 * DAY);
    await flush();
    const [letter] = mail.get().items;
    expect(letter).toMatchObject({
      subject: 'bees',
      text: 'can your model hear a queen',
      provenance: 'fictional'
    });
    const keeper = getActor(letter.actorId!)!;
    expect(keeper.occupation).toBe('beekeeper');
    expect(keeper.handles.email).toBe(letter.from.email);
    expect(keeper.relation.notes[0].text).toContain('a free app for the hives');
  });
});
