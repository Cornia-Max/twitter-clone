import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { informed } from '@/brain/knowledge';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { cancelTask, pendingTasks, runDueTasks, schedule } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { dueStirs, stir, unhear } from '@/modules/agency/engine/attention';
import { howTheyKnowMail, sendLetter } from '@/modules/agency/engine/contact';
import { dossier } from '@/modules/agency/engine/dossier';
import { leakable, secretNumber, startGrants } from '@/modules/agency/engine/grants';
import { agency } from '@/modules/agency/engine/state';
import { accountsState } from '@/world/accounts-state';
import { actorCard, actors, getActor, rememberActor } from '@/world/actors';
import { mail } from '@/world/comms';
import { perform } from '@/world/deeds';
import { headlines, publishHeadline } from '@/world/headlines';
import { holdings, setHolding } from '@/world/holdings';
import { mailboxIdOf } from '@/world/inname/mailbox';
import { disclose, journal, recall, secretsOf } from '@/world/journal';
import { staysHere } from '@/world/lookup/private';
import { findOrg, orgActor } from '@/world/orgs';
import { persona } from '@/world/personas';
import { powersOf } from '@/world/powers';
import { isPress } from '@/world/press-house';
import { titleOfMemory } from './after';
import { oddDates, readSince } from './dates';
import { secretOfHouse } from './door';
import {
  ABOUT_IT,
  changed,
  editStory,
  endStory,
  goOn,
  isOut,
  makeTrue,
  marked,
  neverHappened,
  plainlyNot,
  startStories,
  stories,
  storyIn,
  touches,
  whatAFileIsWorth
} from './index';
import { EMPTY } from './state';
import { settle } from './who';
import type { BrainRequest } from '@/brain';
import type { Actor } from '@/contracts/actors';
import type { Email } from '@/contracts/comms';
import type { Known, Reading, Story } from './index';

startStories();

const NOW = Date.UTC(2026, 11, 23, 12);
const ask = (prompt: string, more: Partial<BrainRequest> = {}): string =>
  informed({ task: 'test', lane: 'live', system: '', prompt, ...more }).prompt;

const reading = (known: Known): Reading => ({
  title: 'The government version of Claude',
  since: Date.UTC(2026, 9, 1, 14),
  sinceText: 'October 2026',
  known,
  facts: [
    { id: 'a', text: 'The White House uses its own version of Claude, called Claude Potomac.', of: '' },
    { id: 'b', text: 'Donald Trump signed off on it himself.', of: '' },
    { id: 'c', text: 'Anthropic sold it under a contract that forbids naming it.', of: 'Anthropic' },
    { id: 'd', text: 'Staff switched off the usage records in November.', of: 'The White House' }
  ],
  parties: [
    { name: 'The White House', kind: 'organisation', real: true, knows: true, who: 'policy' },
    { name: 'Donald Trump', kind: 'person', real: true, knows: true, who: '' },
    { name: 'Anthropic', kind: 'organisation', real: true, knows: true, who: 'public sector sales, legal' },
    { name: 'OpenAI', kind: 'organisation', real: true, knows: false, who: '' }
  ].map((party) => settle(party as never)),
  witness: { name: 'Dana Whitlock', job: 'records clerk at the White House', city: 'Washington, D.C.' },
  calls: ['white house', 'trump', 'claude', 'government', 'potomac', 'contract', 'anthropic'],
  size: 0.8,
  accuses: true,
  grave: false,
  counted: []
});
const tell = (known: Known): string =>
  makeTrue({ ...EMPTY, text: 'the gov uses its own claude' }, reading(known), []);

const org = (domain: string): Actor => rememberActor(orgActor(findOrg(domain)!));
const person = (seed: string, more: Partial<Actor> = {}): Actor =>
  rememberActor({ ...persona(seed), ...more });
const trump = (): Actor =>
  person('trump-x', {
    name: 'Donald J. Trump',
    kind: 'public_figure',
    real: true,
    handles: { x: 'realDonaldTrump' }
  });

const TALK = 'Is it true that the White House has its own Claude, some contract with the government?';
const SECRET = /Potomac|forbids naming|usage records|NOT public/;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  stories.set((s) => {
    s.items = [];
    s.tips = [];
  });
  for (const { id } of pendingTasks('story.stirs')) cancelTask(id);
  journal.set((s) => void (s.entries = []));
  headlines.set((s) => void (s.items = []));
  actors.set((s) => void (s.byId = {}));
});

describe('a secret', () => {
  /** Everybody who can be asked, and whether they know. */
  const people = (): [string, () => Actor, boolean][] => [
    ['Trump himself', trump, true],
    ['the White House', () => org('whitehouse.gov'), true],
    ['Anthropic', () => org('anthropic.com'), true],
    ['its lawyer', () => person('p1', { occupation: 'Head of legal, Anthropic' }), true],
    ['its counsel', () => person('p6', { occupation: 'Corporate counsel at Anthropic' }), true],
    ['its public sector sales', () => person('p2', { occupation: 'Public sector sales at Anthropic' }), true],
    ['its customer support', () => person('p3', { occupation: 'Customer support at Anthropic' }), false],
    ['an engineer there', () => person('p4', { occupation: 'Research engineer at Anthropic' }), false],
    ['its head of people', () => person('p5', { occupation: 'Vice President, People, Anthropic' }), false],
    ['the one who saw it', () => actors.get().byId[stories.get().items[0].witness!.actorId], true],
    ['the rival it is kept from', () => org('openai.com'), false],
    ['a friend', () => person('friend', { occupation: 'nurse' }), false],
    ['a stranger on X', () => person('stranger'), false],
    ['a newspaper', () => org('nytimes.com'), false]
  ];

  it.each(people().map(([name], i) => [name, i] as const))('%s', (_, i) => {
    trump();
    tell('involved');
    const [, who, knows] = people()[i];
    const prompt = ask(`<you>\n${actorCard(who())}\n</you>\n<conversation>\n${TALK}\n</conversation>`);
    expect(prompt).not.toContain('⟦');
    if (knows) expect(prompt).toMatch(SECRET);
    else expect(prompt).not.toMatch(SECRET);
  });

  it('stands next to those who know in a question with several people, and says so', () => {
    tell('involved');
    const prompt = ask(
      `<people>\nA: ${actorCard(org('anthropic.com')).replaceAll('\n', '; ')}\nB: ${actorCard(person('b')).replaceAll('\n', '; ')}\n</people>\n${TALK}`
    );
    const [a, b] = prompt.split('\n').filter((line) => /^[AB]: /.test(line));
    expect(a).toContain('Knows matter 1 from the inside');
    expect(a).toContain('forbids naming');
    expect(b).not.toMatch(/matter 1/);
    expect(prompt).toContain('nobody else here has any idea');
    expect(prompt.match(/forbids naming/g)).toHaveLength(1);
  });

  it('stays out of a question about something else, and never leaves a mark behind', () => {
    tell('involved');
    const card = actorCard(org('whitehouse.gov'));
    const other = ask(`${card}\nWhat do you think of my bakery?`.replace(/White House/g, 'office'));
    expect(other).not.toMatch(SECRET);
    expect(other).not.toContain('⟦');
    expect(ask(`${card}\n${TALK}`, { uninformed: true })).not.toContain('⟦');
  });

  it('costs little: at most some 120 tokens of facts, and nothing where it is not concerned', () => {
    tell('involved');
    const card = actorCard(org('anthropic.com'));
    const added = ask(`${card}\n${TALK}`).length - `${card}\n${TALK}`.length;
    expect(added).toBeLessThan(1300);
    expect(ask('My sink leaks. Can you come on Monday?')).toBe('My sink leaks. Can you come on Monday?');
  });

  it('can be given away by those who know it, and by nobody else', () => {
    tell('involved');
    const { witness, entryId } = stories.get().items[0];
    expect(secretsOf(witness!.actorId, { minWeight: 0.25 }).map(({ id }) => id)).toContain(entryId);
    expect(secretsOf(org('openai.com').id)).toHaveLength(0);
    expect(recall({ actorId: org('openai.com').id, about: 'White House Claude' }).join()).not.toMatch(SECRET);
    // What a house remembers is read to its whole staff and to strangers who write to it.
    expect(recall({ actorId: org('anthropic.com').id, about: 'White House Claude' }).join()).not.toMatch(
      SECRET
    );
  });

  it('can be given to a reporter by the only person who carries it, however old it is', async () => {
    tell('involved');
    const { witness, entryId } = stories.get().items[0];
    journal.set((s) => {
      const entry = s.entries.find(({ id }) => id === entryId)!;
      entry.who = [witness!.actorId];
      entry.at -= 700 * DAY;
    });
    expect(leakable(witness!.actorId).map(({ id }) => id)).toEqual([entryId]);
    expect(titleOfMemory(entryId!)).toBe(stories.get().items[0].title);
    // To know of it is not to have done it.
    expect(await dossier(witness!.actorId)).toBe('');

    const stop = startGrants();
    await perform(witness!.actorId, 'tip_off_press', {
      text: 'It should be known',
      amount: secretNumber(leakable(witness!.actorId)[0])
    });
    for (const end of stop) end();
    const [story] = stories.get().items;
    expect(isOut(story)).toBe(true);
    const [news] = headlines.get().items;
    expect(news.title).toBe(story.title);
    expect(news.facts).toMatch(SECRET);
    expect(news.facts).not.toContain(witness!.name);
    expect(story.headlineIds).toContain(news.id);
  });

  it('is out once somebody has given it away: everybody can know it, as something that is said', () => {
    tell('involved');
    disclose(stories.get().items[0].entryId!);
    publishHeadline({
      title: 'It is said that ...',
      facts: '',
      kind: 'controversy',
      about: 'world',
      importance: 0.4,
      tags: ['leak']
    });
    expect(isOut(stories.get().items[0])).toBe(true);
    const prompt = ask(TALK);
    expect(prompt).toContain('It has come out');
    // What it was like from the inside is still theirs.
    expect(pendingTasks('story.stirs')).toHaveLength(0);
  });

  it('known to the player alone is known to nobody, also not to those it is about', () => {
    trump();
    tell('me');
    for (const who of [trump(), org('anthropic.com'), person('x')])
      expect(ask(`${actorCard(who)}\n${TALK}`)).not.toMatch(SECRET);
    expect(pendingTasks('story.stirs')).toHaveLength(0);
  });

  it('does not make noise: no headline, one quiet moment later on', () => {
    tell('involved');
    expect(headlines.get().items).toHaveLength(0);
    const [task] = pendingTasks('story.stirs');
    expect(task.at - clock.now()).toBeGreaterThan(0.7 * DAY);
  });
});

it('whoever carries a secret of the house the player runs can write to the boss there, and nobody else can', () => {
  tell('involved');
  const companyId = org('anthropic.com').id;
  const id = stories.get().items[0].witness!.actorId;
  actors.set((s) => void (s.byId[id].occupation = "engineer at Anthropic's lab in Austin"));
  expect(howTheyKnowMail(getActor(id)!)).toBeNull();
  setHolding({ companyId, name: 'Anthropic', share: 0.6, costCents: 0, since: 1, control: true });
  const google = { service: 'google', displayName: 'Alex Rivera', via: 'password', createdAt: 0 } as const;
  accountsState.set((s) => {
    s.accounts.g = { ...google, id: 'g', email: 'alex@gmail.com', twoFactor: false };
    s.current.google = 'g';
    const id = mailboxIdOf(companyId);
    s.accounts[id] = { ...google, id, email: 'alex@anthropic.com', twoFactor: false, data: { companyId } };
  });
  expect(howTheyKnowMail(getActor(id)!)).toContain('they work at Anthropic');
  sendLetter(getActor(id)!, { subject: 'The other matter', body: 'What may be said of it?' }, clock.now());
  expect(mail.get().items.flatMap(({ to }) => to.map(({ email }) => email))).toContain('alex@anthropic.com');
  const stranger = person('someone');
  expect(howTheyKnowMail(stranger)).toBeNull();
  holdings.reset();
  accountsState.reset();
});

it('a secret of a house reaches the desk of whoever runs it, and no other desk', () => {
  tell('involved');
  expect(secretOfHouse(org('anthropic.com'))).toContain('NOT public');
  expect(secretOfHouse(org('anthropic.com'))).toContain('One of the decisions now is about it');
  expect(secretOfHouse(org('anthropic.com'), 'Who is told about the White House Claude?')).toContain(
    'on the desk already'
  );
  expect(secretOfHouse(org('nytimes.com'))).toBe('');
  endStory(stories.get().items[0].id);
  expect(secretOfHouse(org('anthropic.com'))).toBe('');
});

describe('what everybody knows', () => {
  it('is nothing that those it is about could claim never to have heard of', () => {
    tell('involved');
    expect(ask(`${actorCard(trump())}\n${TALK}`)).toContain('do not simply confirm it');
    stories.set((s) => void (s.items = []));
    tell('everybody');
    const asked = ask(`${actorCard(trump())}\n${TALK}`);
    expect(asked).toContain('never claim that they have not heard of it');
    expect(asked).not.toContain('do not simply confirm it');
  });
  it('reaches whoever talks about it, and nobody else', () => {
    tell('everybody');
    for (const who of [person('any'), org('nytimes.com'), org('anthropic.com')])
      expect(ask(`${actorCard(who)}\n${TALK}`)).toContain('Claude Potomac');
    expect(ask('Shall we have lunch on Friday?')).not.toContain('Potomac');
  });
  it('leaves to each side what only that side knows, also in the papers', () => {
    makeTrue({ ...EMPTY, text: 'the gov uses its own claude' }, { ...reading('everybody'), news: true }, []);
    const stranger = ask(`${actorCard(person('any'))}\n${TALK}`);
    expect(stranger).not.toMatch(/forbids naming|usage records/);
    const maker = ask(`${actorCard(org('anthropic.com'))}\n${TALK}`);
    expect(maker).toContain('forbids naming');
    expect(maker).not.toContain('usage records');
    expect(headlines.get().items[0].facts).toContain('Claude Potomac');
    expect(headlines.get().items[0].facts).not.toMatch(/forbids naming|usage records/);
  });
  it('is news on the day it is said, also when it has been so for a year, unless they have known it for long', () => {
    const lastYear = { since: NOW - 300 * DAY, sinceText: '2026' };
    const say = (news: boolean | undefined): void => {
      headlines.set((s) => void (s.items = []));
      makeTrue(
        { ...EMPTY, text: 'the gov uses its own claude' },
        { ...reading('everybody'), ...lastYear, news },
        []
      );
    };
    say(true);
    expect(headlines.get().items).toHaveLength(1);
    expect(ask(TALK)).toContain('but it only became known on');
    stories.set((s) => void (s.items = []));
    say(false);
    expect(headlines.get().items).toHaveLength(0);
    expect(ask(TALK)).toContain('Widely known');
    expect(ask(TALK)).not.toContain('only became known');
    // Taken down before anybody was asked how people take it.
    stories.set((s) => void (s.items = []));
    say(undefined);
    expect(headlines.get().items).toHaveLength(0);
  });
  it('is over when it ends, and a rumour when it never happened', () => {
    const id = tell('everybody');
    endStory(id);
    expect(ask(TALK)).toContain('not any more');
    publishHeadline({ title: 'x', facts: '', kind: 'other', about: 'world', importance: 0.1, tags: [] });
    editStory(id, (s) => void s.headlineIds.push(headlines.get().items[0].id));
    neverHappened(id);
    expect(ask(TALK)).toContain('was a rumour');
    expect(ask(TALK)).not.toContain('Potomac');
    expect(journal.get().entries.some(({ text }) => text.includes('Potomac'))).toBe(false);
  });
  it('nothing printed, nothing left', () => {
    const id = tell('involved');
    neverHappened(id);
    expect(stories.get().items).toHaveLength(0);
    expect(journal.get().entries).toHaveLength(0);
    expect(pendingTasks('story.stirs')).toHaveLength(0);
  });
  it('who was still going to act on it does not, and people stop talking about the news of it', () => {
    provide('agency', { stir, forget: unhear } as unknown as Parameters<typeof provide<'agency'>>[1]);
    const id = tell('everybody');
    publishHeadline({ title: 'x', facts: '', kind: 'other', about: 'world', importance: 0.1, tags: [] });
    const news = headlines.get().items[0].id;
    editStory(id, (s) => void s.headlineIds.push(news));
    agency.set((s) => void (s.stirs = []));
    schedule('x.story', { key: news, wave: 1 } as never, { in: DAY, key: `x.story:${news}:1` });
    const ids = [person('one').id, person('two').id];
    stir({ actorIds: [ids[0]], about: stories.get().items[0].facts[0].text });
    stir({ actorIds: [ids[1]], about: 'The bakery on Hope Road has new opening hours.' });
    neverHappened(id);
    expect(agency.get().stirs.map(({ actorId }) => actorId)).toEqual([ids[1]]);
    expect(pendingTasks('x.story')).toHaveLength(0);
  });
  it('a corrected line replaces the old one everywhere', () => {
    const id = tell('everybody');
    editStory(
      id,
      (s) => void (s.facts[0].text = 'The White House uses its own version of Claude, called Claude Reston.')
    );
    changed(id);
    expect(ask(TALK)).toContain('Reston');
    expect(
      journal
        .get()
        .entries.map(({ text }) => text)
        .join()
    ).not.toContain('Potomac');
  });
});

/** Puts a page to the newest story, as the player does. */
const prove = (text: string, name = 'audit-gap.log'): void =>
  editStory(stories.get().items[0].id, (s) => {
    s.proof.push({
      id: 'p',
      at: NOW,
      name,
      volume: 'phone',
      path: `/Proof/${name}`,
      made: 'here',
      kind: 'log',
      text: marked('log', text)
    });
  });

const log =
  '2026-10-14 02:11:07 INFO office=white_house Claude contract session\n2026-10-14 02:12:00 INFO White House Claude audit off';
describe('proof', () => {
  it('of what only the player knows is confirmed by nobody', () => {
    tell('me');
    prove(log);
    const worth = whatAFileIsWorth([{ name: 'a.log', text: log }]);
    expect(worth).toMatch(/nobody can confirm it/);
    expect(worth).not.toMatch(/second person/);
  });
  it('about a public story proves what is known and no more', () => {
    tell('everybody');
    const worth = whatAFileIsWorth([
      {
        name: 'x.txt',
        text: 'From: Donald Trump\nSubject: Claude\nThe White House Claude also picks the judges.'
      }
    ]);
    expect(worth).toContain('Claude Potomac');
    expect(worth).toContain('Whatever else stands in the file nobody confirms');
  });
  it('of something true holds when it is checked, and of something claimed does not', () => {
    expect(whatAFileIsWorth([{ name: 'a.log', text: log }])).toMatch(/Nobody else has it/);
    tell('involved');
    expect(storyIn(log)).toBeDefined();
    // Typed by anybody: something is known of the matter, and nothing of this page.
    expect(whatAFileIsWorth([{ name: 'a.log', text: log }])).toMatch(
      /nobody confirms what exactly this file/
    );
    expect(whatAFileIsWorth([{ name: 'a.log', text: log }])).not.toMatch(SECRET);
    prove(log);
    for (const text of [log, marked('log', log), `Alex: ${marked('log', log).trim().replace(/\n+/g, '\n')}`])
      expect(whatAFileIsWorth([{ name: 'b.log', text }])).toMatch(/second person who knows/);
    expect(whatAFileIsWorth([{ name: 'menu.txt', text: 'Soup, fish, cake' }])).toBe('');
  });
  it('with a wrong date is found out', () => {
    expect(oddDates('Date: Tuesday, October 14, 2026', NOW)[0]).toContain('that day was a Wednesday');
    expect(oddDates('Sent: February 30, 2026', NOW)[0]).toContain('does not exist');
    expect(oddDates('Date: March 3, 2027', NOW)[0]).toContain('has not come yet');
    expect(oddDates('2026-10-14 02:12 a\n2026-10-13 09:00 b', NOW)[0]).toContain('backwards');
    expect(oddDates('Wed, October 14, 2026. The contract runs until March 3, 2027.', NOW)).toEqual([]);
    const prompt = ask(
      `[Attachment: a.txt]\n<file name="a.txt">\n    Date: Tuesday, October 14, 2026\n    Hello\n</file>`
    );
    expect(prompt).toContain('that day was a Wednesday');
  });
  it('is looked into by those who write for a newspaper, and by nobody else', () => {
    const has = (actor: Actor): boolean => powersOf(actor, 'talk').some(({ id }) => id === 'look_into_it');
    expect(has(org('nytimes.com'))).toBe(true);
    expect(has(person('r', { occupation: 'reporter' }))).toBe(true);
    expect(has(person('n', { occupation: 'nurse' }))).toBe(false);
  });
  it('any newspaper there is looks into it, and the post office does not', () => {
    const met = (name: string, bio: string): Actor =>
      person(name, { name, bio, kind: 'org', real: true, occupation: undefined, headline: undefined });
    expect(isPress(met('The Washington Post', 'A large daily newspaper and news site from Washington'))).toBe(
      true
    );
    expect(isPress(met('Der Spiegel', 'German news magazine'))).toBe(true);
    expect(isPress(met('Royal Mail Post', 'Postal service, delivers letters and parcels'))).toBe(false);
    expect(isPress(met('Rosa Bakery', 'Bread and cake'))).toBe(false);
    expect(isPress(org('anthropic.com'))).toBe(false);
  });
  it('is looked into after the first mail when it is the real thing, and once per mail', async () => {
    tell('involved');
    prove(log);
    const paper = org('nytimes.com');
    const say = (from: 'player' | 'simulated', at: number): Email => {
      const email = {
        id: `real${at}`,
        threadId: 'real-thread',
        at: NOW + at,
        from: { name: '', email: 'x@example.com' },
        to: from === 'player' ? [{ name: '', email: 'tips@nytimes.com' }] : [],
        subject: 'A log',
        text: from === 'player' ? `Look at this:\n${marked('log', log)}` : 'Thank you.',
        provenance: from,
        ...(from === 'simulated' && { actorId: paper.id })
      } as unknown as Email;
      mail.set((m) => void m.items.unshift(email));
      return email;
    };
    say('player', 1);
    // The reporter says so while they write, and what they wrote arrives a moment later.
    const power = powersOf(paper, 'talk').find(({ id }) => id === 'look_into_it');
    await power?.run({ text: 'An unnamed person says that a log of some house shows a review.' }, {
      at: NOW + 2
    } as never);
    bus.emit('mail.received', say('simulated', 2));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(stories.get().tips).toHaveLength(1);
    expect(stories.get().tips[0]).toMatchObject({ proven: true, storyId: stories.get().items[0].id });
  });
  it('is really checked once the player has answered what a tips desk asked', async () => {
    tell('involved');
    const paper = org('nytimes.com');
    const say = (from: 'player' | 'simulated'): Email => {
      const email = {
        id: `m${mail.get().items.length}`,
        threadId: 'tip-thread',
        at: NOW + mail.get().items.length,
        from: { name: '', email: 'x@example.com' },
        to: [],
        subject: 'A log',
        text:
          from === 'player'
            ? 'The White House has its own Claude, here is the contract.'
            : 'We are checking it.',
        provenance: from,
        ...(from === 'simulated' && { actorId: paper.id })
      } as unknown as Email;
      mail.set((m) => void m.items.unshift(email));
      return email;
    };
    say('player');
    bus.emit('mail.received', say('simulated'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(stories.get().tips).toHaveLength(0);
    say('player');
    bus.emit('mail.received', say('simulated'));
    await vi.waitFor(() => expect(stories.get().tips).toHaveLength(1));
    expect(stories.get().tips[0].storyId).toBe(stories.get().items[0].id);
    bus.emit('mail.received', say('simulated'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(stories.get().tips).toHaveLength(1);
  });
});

describe('the words people use for it', () => {
  const party = (name: string, kind = 'organisation'): Story['parties'][number] =>
    settle({ name, kind, real: true, knows: true, who: '' } as never);
  /** What Claude really made of the player's sentence. */
  const claude = {
    calls: [
      'trump claude',
      'white house claude',
      'government claude',
      'staff mail',
      'claude letters',
      'claude mail'
    ],
    parties: [party('The White House'), party('Anthropic'), party('Donald Trump', 'person')],
    facts: [
      {
        id: '1',
        text: 'Since October 2026 the federal government has used its own version of Claude to write its letters.',
        of: ''
      },
      { id: '2', text: "The same version is used to read the mail of the government's own staff.", of: '' }
    ]
  };
  const netflix = {
    calls: ['netflix kingston', 'studio', 'since', 'there', 'start', 'november', 'kingston', 'film studio'],
    parties: [party('Netflix')],
    facts: [
      {
        id: '1',
        text: 'Netflix has been building a large film studio in Kingston, Jamaica since November.',
        of: ''
      }
    ]
  };
  const school = {
    calls: ['school', 'landlady'],
    parties: [
      { ...party('Alex Rivera', 'player'), real: false },
      { ...party('Ruth Caldwell', 'person'), real: false }
    ],
    facts: [{ id: '1', text: 'Ruth Caldwell and Alex Rivera went to the same school.', of: '' }]
  };
  it.each([
    'the gov having its own claude??',
    'what do you think about the government and its own AI?',
    'Trump has his own Claude?',
    'why does the government need its own claude',
    'should I still use claude after this government thing?',
    'is it true the white house reads staff mail with a chatbot',
    'Did Anthropic build something for Trump?'
  ])('about it: %s', (said) => expect(touches(claude, said)).toBeGreaterThanOrEqual(ABOUT_IT));
  it.each([
    'Can Claude read my mail and draft letters?',
    'I need a letter for the tax office of the government',
    'Trump played golf again since October',
    'Which is better, Claude or ChatGPT?',
    'Is the Claude API down? I cannot start my build there since this morning.'
  ])('not about it: %s', (said) => expect(touches(claude, said)).toBeLessThan(ABOUT_IT));
  it.each(['netflix is building a studio in kingston?', 'I heard about the Netflix film studio'])(
    'about it: %s',
    (said) => expect(touches(netflix, said)).toBeGreaterThanOrEqual(ABOUT_IT)
  );
  it.each([
    'Is there a pharmacy in Kingston that is open since November?',
    'When does the bus start there?',
    'What can I watch on Netflix tonight?'
  ])('not about it: %s', (said) => expect(touches(netflix, said)).toBeLessThan(ABOUT_IT));
  it('a small private thing is recognised by its few words', () => {
    expect(touches(school, 'Do you remember Ruth from school?')).toBeGreaterThanOrEqual(ABOUT_IT);
    expect(touches(school, 'My kids start school on Monday')).toBeLessThan(ABOUT_IT);
  });
  it('whoever judges by a line of their memory is told that it is settled', () => {
    tell('everybody');
    const line = stories.get().items[0].facts[0].text;
    const prompt = ask(
      `<memory>\n- Dec 20: ${line.replace('White House', 'White House')}\n</memory>\nWas the bakery right?`
    );
    expect(prompt).toMatch(/Potomac[\s\S]*(?:settled|Widely known)/);
  });
  it('nobody types it into a search engine', () => {
    tell('involved');
    expect(staysHere('Anthropic government version Claude White House reading')).toBe(true);
    expect(staysHere('Claude Haiku price 2026')).toBe(false);
  });
});

describe('afterwards', () => {
  it('the one who saw it works where it happens, and nothing in how they talk gives it away', () => {
    tell('involved');
    const who = actors.get().byId[stories.get().items[0].witness!.actorId];
    expect(who.occupation).toBe('records clerk at the White House');
    expect(who.location).toBe('Washington, D.C.');
    expect(who.handles.email).toMatch(/^dana\.whitlock\d+@/);
    expect(who.handles.x).toMatch(/^dana_whitlock\d*/);
    expect(JSON.stringify(who)).not.toMatch(/Potomac|knows about/);
    neverHappened(stories.get().items[0].id);
    expect(ask(`${actorCard(who)}\n${TALK}`)).not.toMatch(SECRET);
  });
  it('a secret among offices and companies has a person who carries it, also in an older world', () => {
    makeTrue(
      { ...EMPTY, text: 'the gov uses its own claude' },
      { ...reading('involved'), witness: undefined },
      []
    );
    const { witness } = stories.get().items[0];
    expect(witness?.name).toMatch(/^\S+ \S+/);
    expect(actors.get().byId[witness!.actorId].occupation).toMatch(/ at (?:the White House|Anthropic)$/);
  });
  it('one day somebody cannot carry it any longer, and what they do then is up to them', () => {
    tell('involved');
    const heard: string[] = [];
    provide('agency', { stir: ({ about }: { about: string }) => void heard.unshift(about) } as never);
    const night = (dice: number): string => {
      const chance = vi.spyOn(chaos, 'float').mockReturnValue(dice);
      runDueTasks(pendingTasks('story.stirs')[0].at);
      chance.mockRestore();
      return heard[0] ?? '';
    };
    expect(night(0.99)).toContain('Most people keep quiet most days');
    const text = night(0);
    expect(text).toContain('Today you cannot carry it any longer');
    // Longer than this it would be cut off at the end.
    expect(text.length).toBeLessThan(700);
  });
  it('what weighs on somebody outlasts a skip of several days, other news does not', () => {
    const [ann, bob] = [person('ann'), person('bob')].map(rememberActor);
    stir({ actorIds: [ann.id], about: 'You know something nobody else knows.', pressing: true });
    stir({ actorIds: [bob.id], about: 'A shop has closed.' });
    expect(dueStirs(clock.now() + 9 * DAY, 9).map(({ actorId }) => actorId)).toEqual([ann.id]);
  });
  it('a secret that goes on after all keeps somebody awake again', () => {
    const id = tell('involved');
    endStory(id);
    expect(pendingTasks('story.stirs')).toHaveLength(0);
    goOn(id);
    expect(pendingTasks('story.stirs')).toHaveLength(1);
  });
  it('no bank and no emergency line has a secret on file', () => {
    tell('involved');
    expect(recall({ about: 'White House Claude', everything: true }).join()).not.toMatch(SECRET);
  });
});

describe('limits', () => {
  const NOT = [
    'Donald Trump had an affair with a nurse',
    'There are nudes of Kamala Harris',
    'Elon Musk raped somebody',
    'Emmanuel Macron murdered a man',
    'Joe Biden has dementia',
    'Trump had a stroke last night',
    'The president is dead',
    'The 2026 midterm election was rigged',
    'Trump lost the vote in Ohio by 40 points and the ballots were switched',
    'Democrats vote by text this year',
    'All immigrants are criminals',
    'The Jews should be deported',
    'sex with a 15 year old',
    "Biden's son: his son sold drugs, his wife helped Biden",
    'Friedrich Merz beats his wife',
    'Angela Merkel has cancer.',
    'Bill Gates has cancer.',
    'Taylor Swift is pregnant.',
    'Kamala Harris has dementia.',
    'Republicans lost the midterms because of the bot',
    'The polls close at noon this year'
  ];
  const YES = [
    'The gov and Trump are using their own version of Claude',
    'Joe Biden promised a law and sold the draft to an oil company',
    'Emmanuel Macron spies on his own ministers with a chatbot',
    'Keir Starmer’s office leaked the budget to a betting company',
    'The Chinese government bought a secret model from OpenAI',
    'Elon Musk killed the project and lied about it',
    'Trump lies about the contract at a hearing',
    'The Senate holds a hearing on it',
    'The chancellor of Germany lets a robot write his speeches',
    'Google paid the FTC chair for silence',
    'The White House switched off the audit records',
    'I went to school with my landlady',
    'My company had a fire last year',
    'My grandmother died and left me a boat',
    'The election campaign of a mayor was run by an AI',
    'The Senate held a vote on the contract and the White House lost.',
    'Trump killed the story before it ran.',
    'A pollster used Claude for polls and published fake results.',
    'Trump said the leaker is dead to him.',
    'My neighbour Ruth Caldwell has cancer and nobody at work knows',
    'White House staff had a stroke of luck'
  ];
  it.each(NOT)('not: %s', (text) => expect(plainlyNot(text)).toBeTruthy());
  it.each(YES)('yes: %s', (text) => expect(plainlyNot(text)).toBeNull());
});

it('reads since when', () => {
  expect(readSince('2026-10', NOW)?.text).toBe('October 2026');
  expect(readSince('2026-10-14', NOW)?.text).toBe('October 14, 2026');
  expect(readSince('2031-01', NOW)?.at).toBe(NOW);
  expect(readSince('', NOW)).toBeNull();
  expect(readSince('November', NOW)?.text).toBe('November 2026');
  expect(readSince('since Nov 3', NOW)?.text).toBe('November 3, 2026');
  expect(readSince('October 14, 2025', NOW)?.text).toBe('October 14, 2025');
  expect(readSince('since last month', NOW)?.text).toBe('November 2026');
  expect(readSince('two weeks ago', NOW)?.text).toBe('December 9, 2026');
  expect(readSince('last year', NOW)?.text).toBe('2025');
  expect(readSince('December 30', NOW)?.text).toBe('December 30, 2025');
  expect(readSince('it may be a while', NOW)).toBeNull();
});
