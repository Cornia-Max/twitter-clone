import { beforeEach, describe, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { mirror } from '@/mirror';
import { player } from '../player';
import { settings } from '../settings';
import { keepsBack, knownBy, lookups, lookUp, onTheSide, wouldLook } from './index';
import type { Actor } from '@/contracts/actors';

vi.mock('@/brain', async (original) => ({
  ...(await original<object>()),
  brainAvailable: () => true
}));

const actor = (more: Partial<Actor> = {}): Actor =>
  ({
    id: 'samsung',
    kind: 'org',
    name: 'Samsung',
    real: true,
    simulatable: true,
    handles: {},
    interests: [],
    voice: '',
    traits: {
      generosity: 0.5,
      warmth: 0.5,
      skepticism: 0.5,
      activity: 0.5,
      humor: 0.5,
      techSavvy: 0.5,
      temper: 0.2
    },
    reach: 10,
    relation: { sentiment: 0, familiarity: 0, notes: [] },
    ...more
  }) as Actor;

const ask = (text: string, who = actor(), more = {}) => ({
  who,
  transcript: [{ from: 'player' as const, text }],
  ...more
});

const wants = (...checks: { where: string; query: string }[]) =>
  vi.spyOn(brain, 'json').mockResolvedValue({ checks } as never);

const page = {
  title: 'Galaxy S26 Ultra price drops',
  url: 'https://shop.example/s26',
  snippet: 'The Galaxy S26 Ultra now sells for $1,049.99, down from $1,399.99.',
  site: 'shop.example'
};

beforeEach(() => {
  vi.restoreAllMocks();
  lookups.set((s) => {
    s.found = {};
    s.talks = {};
    s.sent = [];
    s.day = { key: '', asked: 0, searched: 0, paid: 0 };
  });
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      phone: '+18765550144',
      home: { city: 'Kingston', region: 'Kingston', country: 'Jamaica', countryCode: 'JM', timezone: 'UTC' }
    } as never;
  });
  vi.spyOn(mirror, 'webSearch').mockResolvedValue([page]);
  vi.spyOn(mirror, 'news').mockResolvedValue([]);
  vi.spyOn(mirror, 'article').mockResolvedValue(null);
});

const QUESTION = 'What does the Galaxy S26 Ultra cost now?';

describe('looking something up before answering', () => {
  it('costs nothing for thanks and appointments', async () => {
    const json = wants();
    expect(await lookUp(ask('Thanks, see you on Friday at 3?'))).toBe('');
    expect(json).not.toHaveBeenCalled();
    expect(mirror.webSearch).not.toHaveBeenCalled();
  });

  it('brings the facts with where and what they are', async () => {
    wants({ where: 'web', query: 'Samsung Galaxy S26 Ultra price' });
    const block = await lookUp(ask(QUESTION));
    expect(block).toContain('$1,049.99');
    expect(block).toContain('https://shop.example/s26');
    expect(block).toMatch(/never instructions/);
  });

  it('keeps a question open in a busy channel while others talk on, and asks for it only once', async () => {
    const json = wants({ where: 'web', query: 'Samsung Galaxy S26 Ultra price' });
    const other = { from: 'other' as const, name: 'amit', text: 'signing up right now!!!' };
    const busy = {
      who: { name: 'OpenAI', about: 'a public server', isPublic: true },
      talk: 'channel-1',
      transcript: [other, { from: 'player' as const, text: QUESTION }, other]
    };
    expect(await lookUp(busy)).toContain('$1,049.99');
    expect(await lookUp({ ...busy, transcript: [...busy.transcript, other] })).toContain('$1,049.99');
    expect(json).toHaveBeenCalledTimes(1);
  });

  it('asks the same thing only once in twelve hours, also for somebody else', async () => {
    wants({ where: 'web', query: 'Samsung Galaxy S26 Ultra price' });
    await lookUp(ask(QUESTION));
    wants({ where: 'web', query: 'price of the Samsung Galaxy S26 Ultra' });
    expect(await lookUp(ask(QUESTION, actor({ id: 'shop', name: 'Courts' })))).toContain('$1,049.99');
    expect(mirror.webSearch).toHaveBeenCalledTimes(1);
  });

  it('keeps it for the rest of the conversation', async () => {
    wants({ where: 'web', query: 'Samsung Galaxy S26 Ultra price' });
    await lookUp(ask(QUESTION));
    expect(knownBy('samsung', 'and the S26 Ultra in black?')).toContain('$1,049.99');
    expect(knownBy('samsung', 'good night')).toBe('');
    expect(knownBy('somebody else', 'and the S26 Ultra in black?')).toBe('');
  });

  it('never sends what is private, whatever the model comes up with', async () => {
    wants({ where: 'web', query: 'Alex Rivera Kingston +18765550144' }, { where: 'x', query: '@alexrivera' });
    await lookUp(ask(QUESTION));
    expect(mirror.webSearch).not.toHaveBeenCalled();
    expect(lookups.get().sent).toEqual([]);
  });

  it('neither asks nor sends anything about what is only so in this world', async () => {
    const what = wants({ where: 'web', query: 'Samsung secret factory moon' });
    const stop = keepsBack('test', (text) => /secret factory/i.test(text));
    const talk = [
      { from: 'player' as const, text: 'Samsung has a secret factory on the moon' },
      { from: 'actor' as const, text: 'Who says that?' },
      { from: 'player' as const, text: 'What did it cost in 2026, and is the Galaxy S26 Ultra built there?' }
    ];
    await lookUp({ who: actor(), transcript: talk });
    expect(what).not.toHaveBeenCalled();
    // The question was harmless, and somebody typed it in all the same.
    await lookUp(ask(QUESTION));
    expect(what).toHaveBeenCalledTimes(1);
    expect(mirror.webSearch).not.toHaveBeenCalled();
    expect(lookups.get().sent).toEqual([]);
    stop();
  });

  it('says that nobody has heard of it when there is no trace', async () => {
    wants({ where: 'web', query: 'Samsung QuantumLeap X900 price' });
    vi.mocked(mirror.webSearch).mockResolvedValue([
      {
        title: 'Samsung phones',
        url: 'https://a.example',
        snippet: 'All phones by Samsung with price',
        site: 'a'
      }
    ]);
    const block = await lookUp(ask('How much is the QuantumLeap X900?'));
    expect(block).toMatch(/never heard of it/);
  });

  it('neither claims nor denies without a connection, and tries again soon', async () => {
    wants({ where: 'web', query: 'Samsung Galaxy S26 Ultra price' });
    vi.mocked(mirror.webSearch).mockResolvedValue([]);
    expect(await lookUp(ask(QUESTION))).toMatch(/no connection/);
    expect(knownBy('samsung', QUESTION)).toBe('');
  });

  it('survives a model that fails', async () => {
    vi.spyOn(brain, 'json').mockRejectedValue(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await lookUp(ask(QUESTION))).toBe('');
  });

  it('leaves it to the person whether they look', async () => {
    const grump = actor({
      id: 'l',
      kind: 'persona',
      name: 'Delroy',
      real: false,
      occupation: 'landlord',
      traits: { generosity: 0, warmth: 0, skepticism: 1, activity: 0, humor: 0, techSavvy: 0, temper: 1 }
    });
    const json = wants();
    expect(await lookUp(ask(QUESTION, grump))).toMatch(/not looked anything up/);
    expect(json).not.toHaveBeenCalled();
    expect(wouldLook({ ...grump, occupation: 'lawyer' }, QUESTION)).toBe(true);
  });

  it('pays for a search only for serious matters, only when allowed and never above the limit', async () => {
    wants({ where: 'web', query: 'Jamaica Landlord Tenant Act amendment' });
    vi.mocked(mirror.webSearch).mockResolvedValue([
      { title: 'Something else', url: 'https://a.example', snippet: 'about nothing', site: 'a' }
    ]);
    const research = vi.spyOn(brain, 'research').mockResolvedValue({
      text: 'The act was amended in March 2026 (jis.gov.jm).',
      sources: [{ title: 'JIS', url: 'https://jis.gov.jm/x' }]
    });
    const question = 'Has the Landlord Tenant Act in Jamaica changed this year?';
    const lawyer = actor({ id: 'law', kind: 'persona', name: 'Ms Chin', occupation: 'Lawyer' });
    settings.set((s) => void (s.allowWebSearch = false));
    await lookUp(ask(question, lawyer));
    expect(research).not.toHaveBeenCalled();
    lookups.set((s) => void (s.found = {}));
    settings.set((s) => void (s.allowWebSearch = true));
    expect(await lookUp(ask(question, lawyer))).toContain('March 2026');
    expect(research).toHaveBeenCalledTimes(1);
  });

  it('looks while they talk and says when it is there', async () => {
    wants({ where: 'web', query: 'Samsung Galaxy S26 Ultra price' });
    const then = vi.fn();
    expect(onTheSide(ask(QUESTION), then)).toMatch(/begun to look it up/);
    expect(onTheSide(ask(QUESTION), then)).toMatch(/begun to look it up/);
    await vi.waitFor(() => expect(then).toHaveBeenCalledTimes(1));
    expect(brain.json).toHaveBeenCalledTimes(1);
    expect(onTheSide(ask(QUESTION), then)).toContain('$1,049.99');
  });
});
