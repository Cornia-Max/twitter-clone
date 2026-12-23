import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { accountsState } from '@/world/accounts-state';
import { rememberActor } from '@/world/actors';
import { record } from '@/world/journal';
import { persona } from '@/world/personas';
import { userOf } from './people';
import { addMember, channelsOf, createServer } from './servers';
import { messagesIn, serverOf } from './state';
import { startTalk, visit } from './talk';

const asked = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json: asked },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

let now = Date.UTC(2027, 1, 11, 20);
vi.spyOn(clock, 'now').mockImplementation(() => now);
let stops: (() => void)[] = [];
beforeEach(() => {
  accountsState.set((s) => {
    s.accounts.me = { id: 'me', service: 'discord', username: 'alex', createdAt: 1 } as never;
    s.current.discord = 'me';
  });
  stops = startTalk();
});
afterEach(() => stops.forEach((stop) => stop()));

it('tells the days the player did not look in, once, each line at its own hour', async () => {
  const server = createServer({ name: 'Island Stays' });
  const ids = [0, 1].map((i) => rememberActor(persona(`away-${i}`)).id);
  for (const id of ids) addMember(server.id, id);
  const [one, two] = ids.map((id) => userOf(id).username);
  const front = channelsOf(serverOf(server.id)!.id).find(({ kind }) => kind === 'text')!;
  const said = (): string[] =>
    messagesIn(front.id)
      .filter(({ kind }) => kind === 'text')
      .map(({ text, at }) => `${new Date(at).toISOString().slice(5, 16)} ${text}`);
  asked.mockResolvedValue({
    lines: [
      { by: two, day: 'Sun, Feb 14', time: '18:05', text: 'back again', replyTo: null },
      { by: one, day: 'Sat, Feb 13', time: '09:30', text: 'anyone up', replyTo: null },
      { by: one, day: 'Sun, Feb 14', time: '25:00', text: 'never', replyTo: null },
      { by: one, day: 'Thu, Feb 11', time: '08:00', text: 'before the player left', replyTo: null }
    ]
  });
  visit(front.id);
  now += 2 * HOUR;
  visit(front.id);
  expect(asked).not.toHaveBeenCalled();

  record({ text: 'Somebody took their case to a lawyer.', who: [ids[0]], weight: 0.5, at: now + DAY });
  now += 4 * DAY;
  visit(front.id);
  await vi.waitFor(() => expect(said()).toHaveLength(2));
  expect(said()).toEqual(['02-13T09:30 anyone up', '02-14T18:05 back again']);
  expect(asked.mock.calls[0][0].prompt).toContain(`(only ${one} knows)`);
  visit(front.id);
  expect(asked).toHaveBeenCalledTimes(1);
});
