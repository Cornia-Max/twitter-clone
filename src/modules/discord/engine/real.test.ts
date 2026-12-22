import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mirror } from '@/mirror';
import { accountsState } from '@/world/accounts-state';
import { found, keepFound, publicServer } from './catalogue';
import { fits, knownReal, likelyCodes } from './find';
import { enterReal, furnish, joinedCopy, realEntry } from './place';
import { codeOf, readInvite, realServers } from './real';
import { receive } from './messages';
import { channelsOf, leaveServer, memberCount, moderate } from './servers';
import { guilds, me, messagesIn, mine, myId, serverOf } from './state';
import type { RealServer } from './real';

const card = (over: Partial<RealServer> = {}): RealServer => ({
  id: '974519864045756446',
  code: 'openai',
  name: 'OpenAI',
  description: 'The official OpenAI server',
  members: 859_481,
  online: 140_000,
  boosts: 104,
  verified: true,
  partnered: false,
  community: true,
  onboarding: true,
  guide: true,
  screening: true,
  verification: 2,
  channel: { name: 'openai-verification', type: 0 },
  at: Date.now(),
  ...over
});

beforeEach(() => {
  accountsState.set((st) => {
    st.accounts.acc_me = { id: 'acc_me', service: 'discord', username: 'alex', createdAt: 1 } as never;
    st.current.discord = 'acc_me';
  });
  guilds.set(() => ({ servers: {}, channels: {} }));
  found.set(() => ({ servers: [] }));
  realServers.set(() => ({ byCode: {} }));
  mine.set(() => ({ byId: {} }));
});
afterEach(() => vi.restoreAllMocks());

it('reads a code out of whatever is pasted', () => {
  for (const text of [
    'openai',
    'discord.gg/openai',
    'https://discord.gg/openai',
    'https://www.discord.com/invite/openai',
    'http://discord.com/invite/openai/?event=1',
    ' <https://discordapp.com/invite/openai> '
  ])
    expect(codeOf(text)).toBe('openai');
  expect(codeOf('https://discord.gg/hugging-face-879548962464493619')).toBe(
    'hugging-face-879548962464493619'
  );
  for (const text of ['', 'x', 'https://example.com/openai', 'two words']) expect(codeOf(text)).toBeNull();
});

it('tells a wrong invite from one that cannot be asked about and from an adult one', async () => {
  const ask = vi.spyOn(mirror, 'discordInvite');
  ask.mockResolvedValue({ missing: true });
  expect(await readInvite('nothing')).toEqual({ ok: false, why: 'invalid' });
  ask.mockResolvedValue(null);
  expect(await readInvite('nothing')).toEqual({ ok: false, why: 'offline' });
  const { at: _, ...rest } = card();
  ask.mockResolvedValue({ ...rest, adult: true });
  expect(await readInvite('openai')).toEqual({ ok: false, why: 'adult' });
  ask.mockResolvedValue({ ...rest, adult: false });
  expect(await readInvite('openai')).toMatchObject({ ok: true, server: { members: 859_481 } });
  // From memory for the rest of the day, in any spelling of the server's own address.
  ask.mockResolvedValue(null);
  expect(await readInvite('https://discord.gg/OpenAI')).toMatchObject({ ok: true });
  expect(ask).toHaveBeenCalledTimes(4);
});

it('lets the player into a real server at once, in the room the invite leads to', () => {
  const entered = enterReal(card());
  if (!entered.ok) throw new Error('refused');
  const { server } = entered;
  expect(memberCount(server)).toBeGreaterThan(858_000);
  expect(server.members.acc_me.pending).toBe(true);
  const [first] = channelsOf(server.id);
  expect(first.name).toBe('openai-verification');
  expect(entered.path).toBe(`/channels/${server.id}/${first.id}`);
  // Twice, and through another code, it is the same server.
  enterReal(card({ code: 'abcDEF12' }));
  expect(Object.keys(guilds.get().servers)).toHaveLength(1);
  expect(me().servers).toEqual([server.id]);
});

const described = (real: RealServer): void =>
  keepFound([
    {
      ...realEntry(real),
      written: true,
      rules: ['Be kind'],
      roles: [
        { name: 'OpenAI Team', color: '#10a37f', who: 'staff' },
        { name: 'Mods', color: '#3498db', who: 'moderator' },
        { name: 'API', color: '#aaaaaa', who: 'regular' }
      ],
      questions: [{ ask: 'What brings you here?', options: ['API', 'ChatGPT'] }],
      people: [
        { name: 'Dana', handle: 'dana', who: 'staff', about: 'Community at OpenAI', voice: 'short' },
        { name: 'kev', handle: 'kev', who: 'moderator', about: 'night shift', voice: 'dry' },
        { name: 'Ola', handle: 'ola', who: 'regular', about: 'builds bots', voice: 'long', role: 'API' }
      ],
      groups: [
        { channels: [{ name: 'openai-verification', readOnly: true }] },
        { name: 'Chat', channels: [{ name: 'general' }, { name: 'gpt-prompts', slowmodeSec: 10 }] }
      ]
    }
  ]);

it('moves in what Claude wrote without losing where the player already wrote', () => {
  const entered = enterReal(card());
  if (!entered.ok) throw new Error('refused');
  const { id } = entered.server;
  const named = (name: string) => channelsOf(id).find((channel) => channel.name === name);
  const [general, showcase] = [named('general')!, named('showcase')!];
  for (const { id: channelId } of [general, showcase])
    receive(
      { channelId, authorId: myId(), kind: 'text', text: 'hi', provenance: 'player' },
      { silent: true }
    );
  described(card());
  furnish(id, publicServer('real-974519864045756446')!);
  expect(named('general')?.id).toBe(general.id);
  expect(named('showcase')?.id).toBe(showcase.id);
  expect(messagesIn(showcase.id)).toHaveLength(1);
  expect(named('gpt-prompts')?.slowmodeSec).toBe(10);
  expect(named('feedback')).toBeUndefined();
  const server = serverOf(id)!;
  expect(server.roles.map(({ name }) => name)).toEqual([
    'OpenAI Team',
    'Mods',
    'API',
    'ChatGPT',
    '@everyone'
  ]);
  expect(
    Object.values(channelsOf(id)).every(
      ({ parentId }) => !parentId || channelsOf(id).some((c) => c.id === parentId)
    )
  ).toBe(true);
});

it('keeps a ban, takes a new name, and never forgets a joined server', () => {
  const entered = enterReal(card());
  if (!entered.ok) throw new Error('refused');
  realEntry(card({ name: 'OpenAI Community', at: Date.now() + 1 }));
  expect(joinedCopy(card())?.name).toBe('OpenAI Community');
  const other = enterReal(card({ id: '1072196207201501266', code: 'anthropic', name: 'Claude' }));
  if (!other.ok) throw new Error('refused');
  leaveServer(other.server.id);
  for (let i = 0; i < 90; i++) realEntry(card({ id: `10000000000000000${100 + i}`, code: `code${i}` }));
  expect(publicServer('real-974519864045756446')).toBeTruthy();
  expect(publicServer('real-1072196207201501266')).toBeUndefined();
  const { id, ownerId } = entered.server;
  expect(moderate(id, myId(), 'ban', { byId: ownerId })).toBe(true);
  expect(enterReal(card())).toEqual({ ok: false, why: 'banned' });
});

it('finds by name and only believes what fits', () => {
  expect(knownReal('open ai')[0].code).toBe('openai');
  expect(knownReal('midjou')[0].code).toBe('midjourney');
  expect(likelyCodes('Hugging Face')).toContain('huggingface');
  const named = (name: string, description = '') => ({ name, description, code: 'x' });
  expect(fits('hugging face', named('Hugging Face'))).toBe(true);
  expect(fits('hugging face', named('Face Painting Club'))).toBe(false);
  expect(fits('the Lofi Girl discord', named('Lofi Girl'))).toBe(true);
});
