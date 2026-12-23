import { describe, expect, it } from 'vitest';
import { calledOf, ideas, open, play, presentIds, silenceAfter, spoken, transcript } from './scene-reducer';
import type { Opening, Turn } from './scene-prompt';
import type { Scene } from './types';

const empty = {
  id: 's',
  place: { id: 'cafe', name: 'Cafe', kind: 'cafe' },
  startedAt: 0,
  status: 'opening',
  thinking: true,
  setting: '',
  situation: '',
  people: [],
  lines: [],
  suggestions: [],
  activeAt: 0,
  silences: 0,
  turns: 0,
  conduct: 'fine'
} as unknown as Scene;
const who = (name: string, extra = {}) => ({
  who: 'new',
  name,
  role: 'guest',
  presents: 'neutral',
  age: 'middle',
  outfit: 'casual',
  spot: 'door',
  agenda: 'wants to leave',
  say: null,
  ...extra
});
const beat = (extra = {}) => ({ say: null, do: null, gesture: 'none', spot: null, ...extra });
const opening = (extra = {}): Opening =>
  ({ setting: 'Loud.', people: [who('Ines'), who('Walt')], beats: [], suggestions: [], ...extra }) as Opening;
const turn = (extra = {}): Turn =>
  ({
    beats: [],
    enters: [],
    leaves: [],
    suggestions: [],
    memories: [],
    conduct: 'fine',
    ...extra
  }) as unknown as Turn;
const scene = open(empty, opening(), {}, 10);

describe('opening', () => {
  it('gives everybody an id and keeps people from flooding a room', () => {
    expect(presentIds(scene)).toEqual(['p1', 'p2']);
    const crowd = open(empty, opening({ people: Array.from({ length: 20 }, (_, i) => who(`N${i}`)) }), {}, 1);
    expect(crowd.people).toHaveLength(7);
    expect(new Set(presentIds(crowd)).size).toBe(7);
  });
  it('does not lose somebody who has an appointment, nor lets the model rename them', () => {
    const known = { ...scene.people[0], id: 'p1', actorId: 'a1', name: 'Leila' };
    expect(open(empty, opening({ people: [] }), { p1: known }, 1).people).toEqual([known]);
    const renamed = open(empty, opening({ people: [who('Somebody', { who: 'p1' })] }), { p1: known }, 1);
    expect(renamed.people[0]).toMatchObject({ name: 'Leila', actorId: 'a1' });
  });
});

describe('a turn', () => {
  it('drops lines of people who are not there and spots that do not exist', () => {
    const { scene: next } = play(
      scene,
      turn({
        beats: [
          beat({ who: 'p1', say: '"No."', spot: 'moon' }),
          beat({ who: 'p9', say: 'I am a ghost.' }),
          beat({ who: 'world', do: 'A cup breaks.' })
        ]
      }),
      20,
      new Set(['door', 'counter'])
    );
    expect(next.lines.map(({ by, say, do: doing }) => [by, say, doing])).toEqual([
      ['p1', 'No.', undefined],
      ['world', undefined, 'A cup breaks.']
    ]);
    expect(next.people[0].spotId).toBe('door');
  });
  it('never uses an id twice, and those who left stay gone', () => {
    const left = play(scene, turn({ leaves: ['p2'] }), 20, new Set(['door'])).scene;
    expect(presentIds(left)).toEqual(['p1']);
    const { scene: next } = play(
      left,
      turn({ enters: [who('Third')], beats: [beat({ who: 'p2', say: 'Still here.' })] }),
      30,
      new Set(['door'])
    );
    expect(presentIds(next)).toEqual(['p1', 'p3']);
    expect(next.lines.some(({ by }) => by === 'p2')).toBe(false);
  });
  it('bounds what people feel and forgets strangers to the scene', () => {
    const { memories } = play(
      scene,
      turn({
        memories: [
          { who: 'p1', text: 'Rude.', feeling: -900 },
          { who: 'p7', text: 'x', feeling: 1 }
        ]
      }),
      20,
      new Set()
    );
    expect(memories).toEqual([{ id: 'p1', text: 'Rude.', feeling: -20 }]);
  });
  it('leaves the scene it was given untouched', () => {
    const before = structuredClone(scene);
    play(scene, turn({ leaves: ['p1'] }), 20, new Set());
    expect(scene).toEqual(before);
  });
});

describe('ideas', () => {
  it('offers words, not orders to the player', () => {
    expect(
      ideas([
        'Ask Mr Francis to confirm the date.',
        'Nod and say yes, Your Honour.',
        'Tell me the truth.',
        'Ask your lawyer to stand up?',
        'I put the pen down.'
      ])
    ).toEqual(['Tell me the truth.', 'Ask your lawyer to stand up?', 'I put the pen down.']);
  });
});

describe('the player', () => {
  it('is quoted, not obeyed', () => {
    const next = spoken({ ...scene, silences: 3 }, 'You sign now.', 'p1', 'Alex', 40);
    expect(next).toMatchObject({ thinking: true, silences: 0, people: scene.people });
    expect(transcript(next)).toBe('PLAYER (to guest): You sign now.');
  });
  it('learns a name when it is said', () => {
    expect(calledOf(scene.people[0])).toBe('guest');
    const next = play(scene, turn({ beats: [beat({ who: 'p1', say: 'I am Ines, hello.' })] }), 30, new Set());
    expect(next.scene.people.map(calledOf)).toEqual(['Ines', 'guest']);
    const silent = play(scene, turn({ beats: [beat({ who: 'p1', do: 'Ines looks up.' })] }), 30, new Set());
    expect(silent.scene.lines.at(-1)?.do).toBe('looks up');
    expect(calledOf(silent.scene.people[0])).toBe('guest');
  });
  it('turns to whom they speak to', () => {
    expect(spoken(scene, 'Hey', 'p2', 'Alex', 20).near).toBe('p2');
    const next = play(scene, turn({ player_spot: 'door' }), 30, new Set(['door']));
    expect(next.scene.near).toBe('door');
  });
  it('is waited for longer each time, and in the end no more', () => {
    const waits = [0, 1, 2, 3].map(silenceAfter);
    expect(waits).toEqual([...waits].sort((a, b) => a! - b!));
    expect(silenceAfter(4)).toBeNull();
  });
  it('sees each idea once', () => expect(ideas(['Leave', ' Leave ', '', 'Pay'])).toEqual(['Leave', 'Pay']));
});
