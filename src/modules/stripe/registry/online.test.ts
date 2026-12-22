import { beforeEach, expect, it, vi } from 'vitest';
import { clock, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { service } from '@/kernel/services';
import { companies } from '@/world/company';
import { joinAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { money } from '@/world/money';
import { startStripe } from '../engine';
import { stripe } from '../engine/state';
import { registry } from './state';
import type { OnlineFiling } from '@/contracts/register';

vi.mock('@/mirror', () => ({
  mirror: { raw: () => Promise.resolve({ status: 200, body: '{"data":[]}' }) }
}));

const tick = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};
async function later(ms: number): Promise<void> {
  clock.advance(ms);
  for (let i = 0; i < 40; i++) {
    const ran = runDueTasks(clock.now());
    await tick();
    if (!ran) break;
  }
}
const source = { accountId: 'acc' };
const filing = (legalName: string, more: Partial<OnlineFiling> = {}): OnlineFiling => ({
  legalName,
  type: 'LLC',
  description: 'Water filters',
  address: 'Kingston, Jamaica',
  sharesAuthorized: 100,
  holders: [{ name: 'Alex Rivera', shares: 100 }],
  signature: 'Alex Rivera',
  logoUrl: 'vfs:company:/logos/a.png',
  ...more
});
const balance = (): number => money.get().accounts.acc.balanceCents;

startStripe();
beforeEach(() => {
  joinAccount({ id: 'g', service: 'google', displayName: 'Alex', email: 'alex@gmail.com' });
  for (const slice of [companies, mail, money, registry, stripe]) slice.reset();
  money.set((s) => {
    s.accounts.acc = {
      id: 'acc',
      kind: 'checking',
      institution: 'chase',
      owner: 'personal',
      name: 'Total Checking',
      holder: 'Alex Rivera',
      number: '000123456789',
      routing: '021000021',
      balanceCents: 40_000,
      openedAt: 0,
      status: 'active'
    };
  });
});

it('registers a company within seconds, with its tax number, papers and a mail', async () => {
  const result = await service('register').fileOnline(filing('Tidewell LLC'), source);
  if (!result.ok) throw new Error(result.message);
  expect(balance()).toBe(40_000 - 14_900);
  expect(companies.get().items[result.companyId].status).toBe('filing');

  await later(7000);
  const company = companies.get().items[result.companyId];
  expect(company).toMatchObject({ status: 'active', name: 'Tidewell', logoUrl: 'vfs:company:/logos/a.png' });
  expect(company.fileNumber).toMatch(/^\d{7,}$/);
  expect(company.ein).toMatch(/^\d{2}-\d{7}$/);

  await later(MINUTE);
  const papers = service('register').papers(company.id);
  expect(papers.length).toBeGreaterThan(2);
  const [letter] = mail.get().items.filter(({ from }) => from.email === 'papers@company.app');
  expect(letter.attachments?.length).toBe(papers.length);
});

it('takes nothing for a name that is taken or an account that is empty', async () => {
  await service('register').fileOnline(filing('Tidewell LLC'), source);
  await later(MINUTE);
  const before = balance();
  expect(
    await service('register').fileOnline(filing('TideWell, Inc.', { type: 'C Corporation' }), source)
  ).toMatchObject({
    ok: false
  });
  expect(balance()).toBe(before);
  money.set((s) => void (s.accounts.acc.balanceCents = 5_000));
  expect(await service('register').fileOnline(filing('Harbor Row LLC'), source)).toMatchObject({ ok: false });
  expect(balance()).toBe(5_000);
  expect(Object.keys(companies.get().items)).toHaveLength(1);
});

it('changes the name and closes the company on the spot', async () => {
  const result = await service('register').fileOnline(filing('Tidewell LLC'), source);
  if (!result.ok) throw new Error(result.message);
  await later(MINUTE);
  money.set((s) => void (s.accounts.acc.balanceCents = 200_000));
  expect(
    (await service('register').changeOnline('amendment', result.companyId, source, 'Harbor Row LLC')).ok
  ).toBe(true);
  await later(MINUTE);
  expect(companies.get().items[result.companyId]).toMatchObject({
    name: 'Harbor Row',
    legalName: 'Harbor Row LLC'
  });
  expect(service('register').filings(result.companyId).at(-1)?.name).toBe('Tidewell LLC');
  expect((await service('register').changeOnline('dissolution', result.companyId, source)).ok).toBe(true);
  await later(MINUTE);
  expect(companies.get().items[result.companyId].status).toBe('dissolved');
});
