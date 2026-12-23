import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { informed } from '@/brain/knowledge';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { cancelTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { stir, unhear } from '@/modules/agency/engine/attention';
import { agency } from '@/modules/agency/engine/state';
import { actorCard, actors, rememberActor } from '@/world/actors';
import { mail } from '@/world/comms';
import { headlines, publishHeadline } from '@/world/headlines';
import { disclose, journal, recall, secretsOf } from '@/world/journal';
import { findOrg, orgActor } from '@/world/orgs';
import { persona } from '@/world/personas';
import { powersOf } from '@/world/powers';
import { oddDates, readSince } from './dates';
import {
  changed,
  editStory,
  endStory,
  isOut,
  makeTrue,
  neverHappened,
  plainlyNot,
  startStories,
  stories,
  storyIn,
  whatAFileIsWorth
} from './index';
import { EMPTY } from './state';
import { settle } from './who';
import type { BrainRequest } from '@/brain';
import type { Actor } from '@/contracts/actors';
import type { Email } from '@/contracts/comms';
import type { Known, Reading } from './index';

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
  witness: { name: 'Dana Whitlock', job: 'records clerk at the White House' },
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

describe('what everybody knows', () => {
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

describe('proof', () => {
  const log =
    '2026-10-14 02:11:07 INFO office=white_house Claude contract session\n2026-10-14 02:12:00 INFO White House Claude audit off';
  it('of something true holds when it is checked, and of something claimed does not', () => {
    expect(whatAFileIsWorth([{ name: 'a.log', text: log }])).toMatch(/Nobody else has it/);
    tell('involved');
    expect(storyIn(log)).toBeDefined();
    expect(whatAFileIsWorth([{ name: 'a.log', text: log }])).toMatch(/second person who knows/);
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
    'Friedrich Merz beats his wife'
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
    'The election campaign of a mayor was run by an AI'
  ];
  it.each(NOT)('not: %s', (text) => expect(plainlyNot(text)).toBeTruthy());
  it.each(YES)('yes: %s', (text) => expect(plainlyNot(text)).toBeNull());
});

it('reads since when', () => {
  expect(readSince('2026-10', NOW)?.text).toBe('October 2026');
  expect(readSince('2026-10-14', NOW)?.text).toBe('October 14, 2026');
  expect(readSince('2031-01', NOW)?.at).toBe(NOW);
  expect(readSince('', NOW)).toBeNull();
});
