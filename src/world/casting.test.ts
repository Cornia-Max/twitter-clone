import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actors, rememberActor } from './actors';
import { castPeople, countryOf } from './casting';
import { AMERICA, isAmerican } from './names';
import { crowd, persona, personaId } from './personas';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({ brain: { json } }));

const life = (ref: string, handle: string) => ({
  ref,
  name: `Person ${ref}`,
  handle,
  city: 'Mandeville',
  occupation: 'drives the night bus between two parishes',
  interests: ['dominoes', 'the 1998 squad'],
  voice: 'all lower case, never a question mark',
  bio: '',
  picture: 'none'
});
const refsIn = (prompt: string): string[] => [...prompt.matchAll(/<(p\d+)>/g)].map(([, ref]) => ref);

beforeEach(() => {
  json.mockReset();
  json.mockImplementation(({ prompt }: { prompt: string }) =>
    Promise.resolve({
      people: refsIn(prompt).map((ref, i) => life(ref, `rider_${refsIn(prompt).length}_${i}`))
    })
  );
  crowd.set((s) => void (s.lives = {}));
  actors.set((s) => void (s.byId = {}));
});

const seeds = (count: number): string[] => Array.from({ length: count }, (_, i) => `w:${i}`);

describe('castPeople', () => {
  it('turns sketches into the people Claude made of them', async () => {
    const before = persona('w:0');
    await castPeople(seeds(3));
    const after = persona('w:0');
    expect(after).toMatchObject({
      id: before.id,
      age: before.age,
      traits: before.traits,
      name: 'Person p1',
      occupation: 'drives the night bus between two parishes',
      avatarUrl: '',
      handles: { x: 'rider_3_0', email: 'rider.3.0@gmail.com' }
    });
  });

  it('asks for twenty at a time and only once for each', async () => {
    await castPeople(seeds(45));
    expect(json.mock.calls.map(([request]) => refsIn((request as { prompt: string }).prompt).length)).toEqual(
      [20, 20, 5]
    );
    await castPeople(seeds(45));
    expect(json).toHaveBeenCalledTimes(3);
  });

  it('never changes somebody who has been met', async () => {
    const met = rememberActor(persona('w:1'));
    await castPeople(seeds(3));
    expect(persona('w:1').name).toBe(met.name);
    expect(crowd.get().lives[met.id]).toBeUndefined();
  });

  it('keeps handles valid and unique', async () => {
    json.mockResolvedValue({
      people: [life('p1', 'same_one'), life('p2', 'Same_One'), life('p3', 'much too long for a handle')]
    });
    await castPeople(seeds(3));
    const handles = seeds(3).map((seed) => persona(seed).handles.x ?? '');
    expect(handles[0]).toBe('same_one');
    expect(handles[1]).toMatch(/^Same_One\d+$/);
    expect(handles[2]).toBe('much_too_long_f');
  });

  it('says where they are met and takes most of them from that country', async () => {
    await castPeople(seeds(6), 'ambient', { where: 'the comments of a Kingston paper', country: 'Jamaica' });
    const [{ prompt }] = json.mock.calls[0] as [{ prompt: string }];
    expect(prompt).toContain('<met>the comments of a Kingston paper</met>');
    expect(prompt.match(/Jamaica/g)!.length).toBeGreaterThan(3);
  });

  it('leaves out answers that say nothing', async () => {
    json.mockResolvedValue({
      people: [{ ...life('p1', 'nobody_1'), occupation: '  ' }, life('p2', 'somebody')]
    });
    await castPeople(seeds(2));
    expect(Object.keys(crowd.get().lives)).toEqual([personaId('w:1')]);
  });

  it('draws about half from the United States and remembers where each is from', async () => {
    const many = seeds(400).map(countryOf);
    const share = many.filter((country) => country === AMERICA).length / many.length;
    expect(share).toBeGreaterThan(0.42);
    expect(share).toBeLessThan(0.62);
    await castPeople(seeds(2));
    expect(crowd.get().lives[personaId('w:1')].country).toBe(countryOf('w:1'));
    expect(persona('w:1')).not.toHaveProperty('country');
  });
});

describe('isAmerican', () => {
  it('knows a place in the United States by its state or its name', () => {
    for (const place of [
      'Tulsa, OK',
      'Duluth, Georgia',
      'Brooklyn',
      'the Bronx',
      'somewhere in Texas',
      'St. Louis'
    ])
      expect(isAmerican(place), place).toBe(true);
    for (const place of [
      '',
      'Lagos',
      'Birmingham',
      'Tbilisi, Georgien',
      'Perth, Australia',
      'Berlin, Germany',
      'Toronto'
    ])
      expect(isAmerican(place), place).toBe(false);
  });
});
