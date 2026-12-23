import { expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { DAY } from '@/kernel/clock';
import { rememberActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { ready } from './notices';
import type { Account, LocalBill } from './state';

vi.mock('@/brain', () => ({
  brain: { json: vi.fn(() => Promise.resolve({ text: 'rent for january is coming up' })) },
  brainAvailable: () => true
}));

it('tells a landlord what day it is, so that rent due next week is not late', () => {
  const at = Date.UTC(2026, 11, 25, 16);
  const landlord = persona('landlord');
  rememberActor({ ...landlord, handles: { ...landlord.handles, phone: '+13235550144' } });
  const account = { id: 'a', kind: 'rent', issuer: landlord.name, issuerId: landlord.id, fees: [] };
  const bill = {
    id: 'b',
    kind: 'rent',
    currency: 'USD',
    amountCents: 255_000,
    dueAt: at + 7 * DAY,
    lines: []
  };
  ready(account as unknown as Account, bill as unknown as LocalBill, at);
  const { prompt } = vi.mocked(brain.json).mock.calls[0]![0];
  expect(prompt).toContain('Today is December 25.');
  expect(prompt).toContain('is due on January 1');
});
