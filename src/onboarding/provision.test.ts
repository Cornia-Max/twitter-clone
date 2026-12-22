import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sms } from '@/world/comms';
import { looksLikeRealCard, money } from '@/world/money';
import { player } from '@/world/player';
import { completeSetup, jobs, savePlayer } from './provision';
import { setup, stepAfter } from './state';

vi.mock('@/mirror', () => ({
  mirror: new Proxy({}, { get: () => () => Promise.resolve([]) })
}));

const answer = (): void =>
  setup.set((s) => {
    Object.assign(s, {
      firstName: ' Ada ',
      lastName: 'Okafor',
      birth: { month: '4', day: '12', year: '1994' },
      capitalCents: 400_000_000,
      phone: '+1 (212) 555-0142',
      place: {
        lat: 6.45,
        lon: 3.39,
        city: 'Lagos',
        region: '',
        country: 'Nigeria',
        countryCode: 'NG',
        timezone: 'Africa/Lagos'
      }
    });
  });

describe('steps', () => {
  it('skips what is not available, both ways', () => {
    expect(stepAfter('sim', ['google'])).toBe('pin');
    expect(stepAfter('pin', ['google'], -1)).toBe('sim');
    expect(stepAfter('welcome', [], -1)).toBe('welcome');
  });
});

describe('provisioning', () => {
  beforeEach(() => {
    for (const slice of [setup, player, money, sms]) slice.reset();
    answer();
  });

  it('writes no player from half an answer', () => {
    setup.set((s) => void (s.birth.year = '2020'));
    savePlayer();
    expect(player.get().me).toBeNull();
  });

  it('pays the wire once, however often it runs', async () => {
    for (let round = 0; round < 3; round++) for (const job of jobs()) await job.run();
    const accounts = Object.values(money.get().accounts);
    expect(accounts.map((a) => [a.kind, a.balanceCents])).toEqual([
      ['checking', 400_000_000],
      ['credit', 0]
    ]);
    expect(accounts[0].holder).toBe('Ada Okafor');
    const cards = Object.values(money.get().cards);
    expect(cards.map((c) => c.kind)).toEqual(['debit', 'credit']);
    expect(cards.some((c) => looksLikeRealCard(c.pan))).toBe(false);
    expect(money.get().txns).toHaveLength(1);
    expect(sms.get().messages).toHaveLength(2);
  });

  it('keeps an account and PIN made on the way', async () => {
    savePlayer();
    player.set((s) => void (s.me!.pin = '4711'));
    for (const job of jobs()) await job.run();
    await completeSetup();
    expect(player.get().me).toMatchObject({ firstName: 'Ada', pin: '4711', setupComplete: true });
    expect(setup.get().firstName).toBe('');
  });
});
