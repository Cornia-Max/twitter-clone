import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { clock, HOUR } from '@/kernel/clock';
import { accountsState } from '@/world/accounts';
import { web } from '../state';
import { forwardMail, forwardsOf, isLost, otherMail, stopForward } from './forwards';
import type { DomainRecord } from '@/contracts/web';

const domain = (): DomainRecord => web.get().domains.d1;

beforeEach(() => {
  accountsState.set((s) => {
    s.accounts.a1 = { id: 'a1', service: 'google', email: 'Alex@gmail.com' } as (typeof s.accounts)[string];
  });
  web.set((s) => {
    s.domains.d1 = {
      id: 'd1',
      name: 'minutely.site',
      expiresAt: clock.now() + 9000 * HOUR,
      nameservers: ['dns1.registrar-servers.com'],
      dns: [
        { id: 'r1', type: 'A', name: '@', value: '76.76.21.21', ttl: 300, liveAt: 0 },
        { id: 'r2', type: 'MX', name: '@', value: '10 mx1.privateemail.com', ttl: 300, liveAt: 0 }
      ]
    } as unknown as DomainRecord;
  });
});

it('takes the mail of a domain and brings it where a forwarder says', () => {
  expect(otherMail(domain())).toBe(true);
  expect(forwardMail(domain(), 'hel lo', 'alex@gmail.com')).toContain('alias');
  expect(forwardMail(domain(), 'hello', 'alex')).toContain('full address');
  expect(forwardMail(domain(), 'Hello', 'alex@gmail.com')).toBeNull();
  expect(forwardMail(domain(), 'old', 'gone@elsewhere.org')).toBeNull();
  expect(domain().dns.map(({ type }) => type)).toEqual(['A', 'MX', 'MX', 'MX', 'MX', 'MX', 'TXT']);

  clock.advance(HOUR);
  expect(isLost('hello@minutely.site')).toBe(false);
  expect(isLost('sales@minutely.site')).toBe(true);
  expect(isLost('old@minutely.site')).toBe(true);
  forwardMail(domain(), '*', 'alex@gmail.com');
  expect(isLost('sales@minutely.site')).toBe(false);

  for (const [address] of forwardsOf('minutely.site')) stopForward(address);
  expect(domain().dns.map(({ type }) => type)).toEqual(['A']);
});
