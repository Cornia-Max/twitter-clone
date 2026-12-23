import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import { readChanges } from './live';
import { agreedDate, newToThem, officeObjects, withoutHomework, wornOut } from './manners';
import { atThere, isoThere, seatOf, whenNamed } from './seats';
import { CHARACTERS, findOfficials, leaderOf, officialOf, officials } from './index';
import type { Actor, TranscriptLine } from '@/contracts/actors';

const handles = (query: string, home?: string): string[] =>
  findOfficials(query, home).map(({ handle }) => handle);

describe('finding who governs', () => {
  it.each([
    ['Trump', 'realDonaldTrump'],
    ['donald trump', 'realDonaldTrump'],
    ['Donlad Trmup', 'realDonaldTrump'],
    ['trumpp', 'realDonaldTrump'],
    ['trmp', 'realDonaldTrump'],
    ['trup', 'realDonaldTrump'],
    ['tump', 'realDonaldTrump'],
    ['mbs', 'KingSalman'],
    ['president of the united states', 'realDonaldTrump'],
    ['prime minister of Jamaica', 'AndrewHolnessJM'],
    ['jamaica', 'AndrewHolnessJM'],
    ['holnes', 'AndrewHolnessJM'],
    ['Macron', 'EmmanuelMacron'],
    ['french president', 'EmmanuelMacron'],
    ['Zelensky', 'ZelenskyyUa'],
    ['prime minister uk', 'andyburnham'],
    ['treasury secretary', 'SecScottBessent'],
    ['@VP', 'VP'],
    ['white house', 'WhiteHouse'],
    ['german chancellor', '_FriedrichMerz'],
    ['Sheinbaum', 'Claudiashein'],
    ['lula', 'LulaOficial']
  ])('%s', (query, handle) => expect(handles(query)[0]).toBe(handle));

  it('puts the own country first when only the office is named', () => {
    expect(handles('president')[0]).toBe('realDonaldTrump');
    expect(handles('president', 'FR')[0]).toBe('EmmanuelMacron');
    expect(handles('prime minister', 'JM')[0]).toBe('AndrewHolnessJM');
  });

  it.each(['france football', 'openai', 'apple', 'taylor swift', 'gpu', 'president of my heart', ''])(
    'stays out of "%s"',
    (query) => expect(handles(query)).toEqual([])
  );
});

describe('the directory', () => {
  it('knows the office behind a handle, however it is written', () => {
    expect(officialOf('@REALdonaldtrump')?.role).toBe('President');
    expect(officialOf('taylorswift13')).toBeUndefined();
  });
  it('has somebody at the head of nearly every country', () => {
    expect(new Set(officials().map(({ country }) => country)).size).toBeGreaterThan(185);
    expect(leaderOf('GB')?.name).toBe('Andy Burnham');
    expect(leaderOf('SA')?.name).toBe('Mohammed bin Salman');
  });
  it('describes nobody who is not in it', () => {
    for (const handle of Object.keys(CHARACTERS)) expect(officialOf(handle), handle).toBeDefined();
  });
});

describe('what changes later', () => {
  const row = (name: string, start = '2027-01-20'): Record<string, { value: string }> => ({
    iso: { value: 'PE' },
    role: { value: 'g' },
    pLabel: { value: name },
    start: { value: `${start}T00:00:00Z` }
  });
  const now = Date.UTC(2027, 1, 1);
  it('takes over a new head of government', () =>
    expect(readChanges([row('María de la Cruz')], now)[0]).toMatchObject({
      country: 'PE',
      since: '2027-01-20'
    }));
  it('leaves a sentence somebody wrote into the source where it is', () =>
    expect(readChanges([row('Somebody Else is dead'), row('best president ever')], now)).toEqual([]));
  it('does not know the future', () => expect(readChanges([row('Ana Paz', '2027-03-01')], now)).toEqual([]));
});

describe('a day and an hour', () => {
  const dc = seatOf('US')?.timezone ?? '';
  // Thursday, December 24, 2026, nine in the morning in Washington.
  const now = Date.UTC(2026, 11, 24, 14);
  it('is what the clocks show there, in winter and in summer', () => {
    expect(atThere('2026-12-29T11:00 | plant', dc)).toBe(Date.UTC(2026, 11, 29, 16));
    expect(atThere('2026-07-01T11:00', dc)).toBe(Date.UTC(2026, 6, 1, 15));
    expect(isoThere(Date.UTC(2026, 11, 29, 16), dc)).toBe('2026-12-29T11:00');
    expect(atThere('Friday at noon', dc)).toBeNull();
  });
  it.each([
    [['Friday, 11 sharp.'], '2026-12-25T11:00'],
    [['See you then.', 'I can be there tomorrow at 3 pm'], '2026-12-25T15:00'],
    [['Tuesday at two. Do not be late.'], '2026-12-29T14:00'],
    [['Come on Monday.'], '2026-12-28T11:00'],
    [['Thursday morning'], '2026-12-31T11:00'],
    [['in two weeks, 10:30'], '2027-01-07T10:30']
  ])('%s', (lines, iso) => expect(isoThere(whenNamed(lines, now, dc) ?? 0, dc)).toBe(iso));
  it('is nothing without a day', () => expect(whenNamed(['Bring the plan at 5'], now, dc)).toBeNull());
});

describe('manners', () => {
  const actor = {
    id: 'a_trump',
    real: true,
    kind: 'public_figure',
    handles: { x: 'realDonaldTrump' },
    relation: { notes: [{ at: 0, text: 'Offered ten thousand jobs in Ohio and wants a tax break.' }] }
  } as unknown as Actor;
  const line = (from: 'actor' | 'player', text: string): TranscriptLine => ({ from, text, at: 0 });
  const visits = vi.fn((): unknown[] => []);
  beforeEach(() => provide('outside', { visits } as unknown as Parameters<typeof provide<'outside'>>[1]));
  afterEach(() => visits.mockReset().mockReturnValue([]));

  it('knows a phrase that has been used up', () => {
    const said = [
      'Gold ribbon, gold scissors. Many people are saying it.',
      'We bring the gold scissors. Many people are saying so!',
      'Ohio is great.'
    ];
    const worn = wornOut(said, ['I like Ohio.']);
    expect(worn).toContain('many people are saying');
    expect(worn).toContain('gold scissors');
    expect(worn.join()).not.toContain('ohio');
    expect(wornOut(['Yes.', 'No.'])).toEqual([]);
  });
  it('sends an answer back that says it a third time', () => {
    const talk = [
      line('actor', 'Small potatoes, Alex.'),
      line('player', 'Then twenty thousand.'),
      line('actor', 'Still small potatoes.')
    ];
    expect(officeObjects(actor, ['Small potatoes!'], talk, [])).toContain('small potatoes');
    expect(officeObjects(actor, ['Now we are talking.'], talk, [])).toBeUndefined();
    expect(officeObjects({ ...actor, real: false }, ['Small potatoes!'], talk, [])).toBeUndefined();
  });
  it('asks once and then has something to say', () => {
    const talk = [
      line('player', 'I bring four billion.'),
      line('actor', 'Big number. Which city?'),
      line('player', 'Not decided yet.')
    ];
    expect(
      withoutHomework(
        actor,
        ['Four billion, in OHIO! Beautiful. Give me the city, not a sentence. Then we talk.'],
        talk
      )
    ).toEqual(['Four billion, in OHIO! Beautiful.']);
    expect(withoutHomework(actor, ['Mr. No City has a very good day. Which city?'], talk)).toEqual([
      'Mr. No City has a very good day.'
    ]);
    expect(withoutHomework(actor, ['Good. Which city?'], talk)).toEqual(['Good. Which city?']);
    expect(officeObjects(actor, ['Good. Which city?'], talk, [])).toContain('without any of that');
    // Speaking of paperwork is not asking for it.
    const yes = 'Yes, my people use it for letters and paperwork, and about time. American jobs!';
    expect(withoutHomework(actor, [yes], [talk[0]])).toEqual([yes]);
    expect(
      withoutHomework(actor, ['Ohio is a very good place for it. Do the paperwork first.'], [talk[0]])
    ).toEqual(['Ohio is a very good place for it.']);
    expect(withoutHomework(actor, ['I like Ohio a lot, always did. Which city?'], [talk[0]])).toEqual([
      'I like Ohio a lot, always did. Which city?'
    ]);
  });
  it('does not let a date stand that nobody wrote down', () => {
    const talk = [line('player', 'Can I come to the White House on Tuesday at 11?')];
    expect(officeObjects(actor, ['Good. Come in, bring the plan.'], talk, [])).toContain('invite_over');
    expect(officeObjects(actor, ['Good. Come in, bring the plan.'], talk, ['invite_over'])).toBeUndefined();
    expect(officeObjects(actor, ['No time, forget it.'], talk, [])).toBeUndefined();
    expect(agreedDate(actor, ['Good. Come in.'], talk, [])).toMatch(
      /^\d{4}-\d\d-\d\dT11:00 \| in person \| Can I come/
    );
    visits.mockReturnValue([{ status: 'open', withIds: ['a_trump'] }]);
    expect(officeObjects(actor, ['Good. Come in, bring the plan.'], talk, [])).toBeUndefined();
  });
  it('remembers a thing once', () => {
    expect(newToThem(actor, 'Offered ten thousand jobs in Ohio, wants a tax break.')).toBeNull();
    expect(newToThem(actor, 'Called him a liar in public.')).toBe('Called him a liar in public.');
  });
});
