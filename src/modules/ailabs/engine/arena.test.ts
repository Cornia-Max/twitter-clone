import { beforeEach, describe, expect, it, vi } from 'vitest';
import { arena, begin, contestants, drawPair, goOn, isOpen, ownTable, vote } from './arena';
import { indexOf } from './race/capability';
import { race } from './race/state';
import type { LabModel } from '@/contracts/race';

const text = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({ brain: { text }, BrainError: class extends Error {} }));

const model = (id: string, labId: string, level: number): LabModel => ({
  id,
  labId,
  name: id,
  releasedAt: Date.now() - 864e5,
  capability: {
    reasoning: level,
    coding: level,
    math: level,
    knowledge: level,
    writing: level,
    chat: level,
    safety: level,
    multilingual: level
  },
  contextLength: 200_000,
  inputPerMUsd: 1,
  outputPerMUsd: 5,
  openWeights: false,
  blurb: '',
  provenance: 'mirrored'
});

describe('arena', () => {
  beforeEach(() => {
    arena.reset();
    text.mockReset().mockResolvedValue('An answer.');
    race.set((s) => {
      s.real = [
        model('one', 'anthropic', 80),
        model('two', 'openai', 79),
        model('three', 'google', 78),
        model('tiny', 'mistral', 20)
      ];
    });
  });

  it('pairs different models of about the same strength', () => {
    for (let n = 0; n < 40; n++) {
      const pool = contestants();
      const [a, b] = drawPair(pool, (size) => n % size).map((id) => pool.find((entry) => entry.id === id));
      expect(a?.id).not.toBe(b?.id);
      if (a?.id !== 'tiny' && b?.id !== 'tiny')
        expect(Math.abs(indexOf(a!.capability) - indexOf(b!.capability))).toBeLessThan(16);
    }
  });

  it('hides the names until there is a vote, and takes only one', async () => {
    const id = begin('battle', 'Hello');
    expect(vote(id, 'left')).toBe(false);
    await vi.waitFor(() => expect(arena.get().matches[id].rounds[0].replies.every(Boolean)).toBe(true));
    expect(isOpen(arena.get().matches[id])).toBe(false);
    expect(vote(id, 'left')).toBe(true);
    expect(isOpen(arena.get().matches[id])).toBe(true);
    expect(vote(id, 'right')).toBe(false);
    const [first, last] = ownTable(Object.values(arena.get().matches));
    expect([first.model.id, first.wins, last.losses]).toEqual([arena.get().matches[id].models[0], 1, 1]);
  });

  it('gives each contestant only its own earlier answers', async () => {
    text.mockResolvedValueOnce('left').mockResolvedValueOnce('right');
    const id = begin('side', 'Hello', ['one', 'two']);
    await vi.waitFor(() => expect(arena.get().matches[id].rounds[0].replies.every(Boolean)).toBe(true));
    await Promise.resolve();
    goOn(id, 'More');
    await vi.waitFor(() => expect(text).toHaveBeenCalledTimes(4));
    expect(text.mock.calls[2][0].history[1].content).toBe('left');
    expect(text.mock.calls[3][0].history[1].content).toBe('right');
  });
});
