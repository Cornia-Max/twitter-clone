import { beforeEach, describe, expect, it } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { web } from '../../engine';
import { feeFor, totals } from '../namecheap/engine/state';
import { NEW_LOCK, startTransfer, transferQuote, transfers } from './transfer';
import type { DomainRecord } from '@/contracts/web';
import type { CartItem } from '../namecheap/engine/state';

const item = (name: string, years: number): CartItem => ({
  name,
  years,
  autoRenew: true,
  privacy: true,
  firstCents: 1000,
  renewalCents: 1500,
  minYears: 1,
  premium: false
});

describe('Namecheap cart', () => {
  it('charges the first year at the offer and the others at the renewal price', () => {
    expect(totals([item('a.com', 3)]).subtotal).toBe(1000 + 2 * 1500);
  });
  it('adds the ICANN fee per year, but not for country domains', () => {
    expect(feeFor('a.com', 2)).toBe(40);
    expect(feeFor('a.io', 2)).toBe(0);
  });
});

describe('transfers', () => {
  const domain = (patch: Partial<DomainRecord> = {}): void =>
    web.set((s) => {
      s.domains = {
        d1: {
          id: 'd1',
          name: 'northwind.com',
          registrar: 'Namecheap',
          registeredAt: clock.now() - 2 * NEW_LOCK,
          expiresAt: clock.now() + 200 * DAY,
          autoRenew: false,
          privacy: true,
          nameservers: [],
          dns: [],
          renewalCents: 1698,
          locked: false,
          ...patch
        }
      };
    });
  beforeEach(() => {
    transfers.set((s) => void Object.assign(s, { codes: {}, running: {}, movedAt: {} }));
    domain();
  });

  it('quotes a domain that is old enough and unlocked', () => {
    expect(transferQuote('https://Northwind.com/', 'Cloudflare')).toMatchObject({ domain: { id: 'd1' } });
  });
  it('refuses foreign, new, locked, expired and already moved domains', () => {
    expect(transferQuote('somebody-else.com', 'Cloudflare')).toMatch(/not registered in your name/);
    expect(transferQuote('northwind.com', 'Namecheap')).toMatch(/already with Namecheap/);
    domain({ registeredAt: clock.now() - DAY });
    expect(transferQuote('northwind.com', 'Cloudflare')).toMatch(/60 days/);
    domain({ locked: true });
    expect(transferQuote('northwind.com', 'Cloudflare')).toMatch(/is locked/);
    domain({ expiresAt: clock.now() - DAY });
    expect(transferQuote('northwind.com', 'Cloudflare')).toMatch(/has expired/);
    domain();
    transfers.set((s) => void (s.movedAt.d1 = clock.now() - DAY));
    expect(transferQuote('northwind.com', 'Cloudflare')).toMatch(/60 days/);
  });
  it('needs the right auth code and takes no money without it', () => {
    expect(startTransfer('northwind.com', 'guess', 'Cloudflare', { cardId: 'none' })).toMatch(/auth code/);
    transfers.set((s) => void (s.codes.d1 = { code: 'abc', at: 0 }));
    expect(startTransfer('northwind.com', 'abc', 'Cloudflare', { cardId: 'none' })).toBeTruthy();
    expect(transfers.get().running).toEqual({});
  });
});
