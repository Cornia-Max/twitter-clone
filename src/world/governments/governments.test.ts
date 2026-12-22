import { describe, expect, it } from 'vitest';
import { readChanges } from './live';
import { CHARACTERS, findOfficials, leaderOf, officialOf, officials } from './index';

const handles = (query: string, home?: string): string[] =>
  findOfficials(query, home).map(({ handle }) => handle);

describe('finding who governs', () => {
  it.each([
    ['Trump', 'realDonaldTrump'],
    ['donald trump', 'realDonaldTrump'],
    ['Donlad Trmup', 'realDonaldTrump'],
    ['trumpp', 'realDonaldTrump'],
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
