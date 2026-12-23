import { beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { joinAccount } from '@/world/accounts';
import { abroad, dutiesOf, recordOf, sheetOf } from '@/world/companies';
import { withAbroad } from '@/world/companies/register';
import { mail } from '@/world/comms';
import { companies } from '@/world/company';
import { money } from '@/world/money';
import { kindsFor, factsOf, lineOf } from '@/world/papers';
import { bringBack, startAbroad } from '.';
import { fileAbroad } from './founding';
import { newDraft } from '../state';
import type { RegisterService } from '@/contracts/register';
import type { Company } from '@/contracts/company';
import type { Draft } from '../state';

vi.mock('@/mirror', () => ({
  mirror: { raw: () => Promise.resolve({ status: 200, body: '{}' }) }
}));
vi.mock('@/brain', async (original) => ({ ...(await original<object>()), brainAvailable: () => false }));

const tick = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};
async function later(days: number): Promise<void> {
  for (let day = 0; day < days; day += 5) {
    clock.advance(Math.min(5, days - day) * DAY);
    for (let i = 0; i < 40; i++) {
      const ran = runDueTasks(clock.now());
      await tick();
      if (!ran) break;
    }
  }
}
const source = { accountId: 'acc' };
const letters = (): string[] => mail.get().items.map(({ subject }) => subject);

provide(
  'register',
  withAbroad({
    checkName: () => Promise.resolve({ state: 'free' }),
    filings: () => [],
    papers: () => [],
    dues: () => []
  } as unknown as RegisterService)
);
startAbroad();
beforeEach(() => {
  joinAccount({ id: 'g', service: 'google', displayName: 'Alex', email: 'alex@gmail.com' });
  for (const slice of [companies, mail, money, abroad]) slice.reset();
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
      balanceCents: 5_000_000,
      openedAt: 0,
      status: 'active'
    };
  });
});

async function found(place: string, more: Partial<Draft>): Promise<Company> {
  const draft = { ...newDraft('d'), name: 'Nordlicht', signature: 'Alex Rivera', place, ...more };
  const result = await fileAbroad(draft, sheetOf(place)!, source, null);
  if (!result.ok) throw new Error(result.message);
  return companies.get().items[result.companyId];
}

it('founds a GmbH: the notary first, half the capital in an account, no EIN', async () => {
  const { id } = await found('DE', { form: 'gmbh' });
  expect(companies.get().items[id].status).toBe('filing');
  await later(90);
  const company = companies.get().items[id];
  expect(company).toMatchObject({ status: 'active', legalName: 'Nordlicht GmbH', country: 'DE' });
  expect(company.ein).toBeUndefined();
  expect(recordOf(id)).toMatchObject({ capital: 25_000 });
  const account = money.get().accounts[recordOf(id)!.capitalAccount!];
  expect(account.holder).toBe('Nordlicht GmbH');
  expect(account.balanceCents).toBeGreaterThan(1_000_000);
  expect(letters()).toContain('Nordlicht GmbH is registered, with all its papers');
  expect(kindsFor(company).some(({ id: kind }) => kind === 'ein')).toBe(false);
  expect(kindsFor(company).some(({ id: kind }) => kind === 'tax_number')).toBe(true);
  // The papers of the register lie in the cabinet, and the mail holds them under their titles.
  for (const kind of kindsFor(company).filter(({ by }) => by === 'register'))
    expect(lineOf(company, kind).state).toBe('ready');
  const sent = mail.get().items.find(({ subject }) => subject.endsWith('with all its papers'))!;
  expect(sent.attachments?.map(({ name }) => name)).toContain(`${kindsFor(company)[0].title(company)}.pdf`);
  expect(factsOf(company).find(({ label }) => label === 'EIN')?.value).toMatch(/not an American company/);
});

it('writes when something is due, adds to it when it is late and strikes the company off in the end', async () => {
  const { id } = await found('GB', {});
  await later(20);
  expect(companies.get().items[id].status).toBe('active');
  const [first] = dutiesOf(companies.get().items[id], clock.now());
  await later((first.dueAt - clock.now()) / DAY + 20);
  expect(letters().some((subject) => subject.includes('is late'))).toBe(true);
  expect(companies.get().items[id].status).toBe('delinquent');
  await later(900);
  expect(companies.get().items[id].status).toBe('dissolved');
  expect(letters().some((subject) => subject.includes('has been struck off'))).toBe(true);

  expect(bringBack(id, recordOf(id)!.source).ok).toBe(true);
  expect(companies.get().items[id].status).toBe('dissolved');
  await later(25);
  expect(companies.get().items[id].status).toBe('active');
  expect(letters().some((subject) => subject.endsWith('is back on the register'))).toBe(true);
});
