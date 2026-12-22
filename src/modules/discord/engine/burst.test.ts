import { describe, expect, it } from 'vitest';
import { planBurst, takeDue, typingAt, typingMs } from './burst';
import type { Message } from './types';

const line = (id: string, authorId: string, text: string, waitSec = 0) => ({
  message: { id, authorId, text, channelId: 'c', at: 0, kind: 'text', provenance: 'fictional' } as Message,
  waitSec
});

describe('planBurst', () => {
  const lines = [
    line('1', 'a', 'morning', 3),
    line('2', 'b', 'hey, did the run finish?', 10),
    line('3', 'a', 'no')
  ];

  it('keeps the order, waits, and gives everyone time to type', () => {
    const plan = planBurst({ lines, reactions: [], start: 1000 });
    const says = plan.filter((p) => p.type === 'say');
    expect(says.map((p) => p.message.id)).toEqual(['1', '2', '3']);
    expect(says[0].at).toBe(1000 + 3000 + typingMs('morning', 'a'));
    expect(says[1].at - says[0].at).toBeGreaterThan(10_000);
    for (const item of says) {
      expect(item.message.at).toBe(item.at);
      expect(item.typingFrom).toBeLessThan(item.at);
    }
  });

  it('one person never types two messages at once', () => {
    const plan = planBurst({
      lines: [line('1', 'a', 'x'.repeat(80)), line('2', 'a', 'y'.repeat(80))],
      reactions: [],
      start: 0
    });
    const [first, second] = plan.filter((p) => p.type === 'say');
    expect(second.typingFrom).toBeGreaterThanOrEqual(first.at);
  });

  it('lays past conversations out inside the time there was', () => {
    const plan = planBurst({
      lines,
      reactions: [{ messageId: '3', byId: 'b', emoji: '😭' }],
      start: 50_000,
      until: 3_650_000
    });
    expect(Math.max(...plan.map((p) => p.at))).toBe(3_650_000);
    expect(plan[0].at).toBeGreaterThan(50_000);
    expect(plan.map((p) => p.at)).toEqual([...plan.map((p) => p.at)].sort((a, b) => a - b));
    expect(typingAt(plan, plan[0].at - 1)).toEqual([]);
  });

  it('reacts only after the message is there, and not to unknown messages', () => {
    const plan = planBurst({
      lines: [line('1', 'a', 'shipped it', 60)],
      reactions: [
        { messageId: '1', byId: 'b', emoji: '🎉' },
        { messageId: 'old', byId: 'b', emoji: '👀' },
        { messageId: 'nope', byId: 'b', emoji: '👀' }
      ],
      start: 0,
      sentAt: (id) => (id === 'old' ? -9999 : undefined)
    });
    const said = plan.find((p) => p.type === 'say')?.at ?? 0;
    const reactions = plan.filter((p) => p.type === 'react');
    expect(reactions.map((p) => p.messageId).sort()).toEqual(['1', 'old']);
    expect(reactions.find((p) => p.messageId === '1')?.at).toBeGreaterThan(said);
    expect(reactions.find((p) => p.messageId === 'old')?.at).toBeGreaterThan(0);
  });

  it('survives nonsense waits', () => {
    const plan = planBurst({
      lines: [line('1', 'a', 'x', NaN), line('2', 'b', 'y', 1e9)],
      reactions: [],
      start: 0
    });
    expect(plan.every(({ at }) => Number.isFinite(at) && at < 1000 * 1000)).toBe(true);
  });
});

it('shows who is typing and hands out what is due', () => {
  const plan = planBurst({
    lines: [line('1', 'a', 'hello there', 5), line('2', 'b', 'yo', 60)],
    reactions: [],
    start: 0
  });
  const first = plan[0].at;
  expect(typingAt(plan, 1000)).toEqual([]);
  expect(typingAt(plan, first - 10)).toEqual(['a']);
  const { due, rest } = takeDue(plan, first);
  expect([due.length, rest.length]).toEqual([1, 1]);
});
