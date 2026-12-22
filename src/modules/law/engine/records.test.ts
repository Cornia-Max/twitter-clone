import { beforeEach, describe, expect, it, vi } from 'vitest';
import { money, openAccount } from '@/world/money';
import { countPages, feesAt, payQuarter, quarters } from './pacer';
import { enterPortal, portalLink } from './portal';
import { findCases } from './search';
import { law } from './state';
import type { LegalCase } from '@/contracts/law';

vi.mock('@/brain', () => ({ BrainError: class extends Error {}, brainAvailable: () => false, brain: {} }));

const JUNE = Date.UTC(2026, 5, 10, 16);
const filed = (id: string, docket: string, plaintiff: string, more: Partial<LegalCase> = {}): LegalCase =>
  ({
    id,
    docket,
    host: 'ecf.cand.uscourts.gov',
    filedAt: JUNE,
    track: 'trial',
    kind: 'civil',
    plaintiff: { name: plaintiff },
    defendant: { name: 'Alex Rivera' },
    entries: [],
    deadlines: [],
    offers: [],
    orders: [],
    ...more
  }) as unknown as LegalCase;

beforeEach(() => {
  law.reset();
  money.reset();
});

describe('court records', () => {
  beforeEach(() => {
    const files = [
      filed('a', '3:26-cv-10162', 'Harbor Lane Studio LLC'),
      filed('b', '2026-SC-006052', 'Ann Lee', { host: 'portal-ca.tylertech.cloud' }),
      filed('c', '', 'Ben Lee', { filedAt: undefined }),
      filed('d', 'A-1', 'Office Lee', { track: 'authority' })
    ];
    law.set((s) => void (s.cases = Object.fromEntries(files.map((f) => [f.id, f]))));
  });
  const ids = (input: Parameters<typeof findCases>[0]): string[] => findCases(input).map(({ id }) => id);

  it('are found by number, however it is typed', () => {
    expect(ids({ number: '3:26-CV-10162' })).toEqual(['a']);
    expect(ids({ number: '26cv10162' })).toEqual(['a']);
  });

  it('are found by the beginning of names in any order, and with *', () => {
    expect(ids({ name: 'Lee, Ann' })).toEqual(['b']);
    expect(ids({ name: 'river* a*' }).sort()).toEqual(['a', 'b']);
    expect(ids({ name: 'lane har' })).toEqual(['a']);
    expect(ids({ name: '(' })).toEqual([]);
  });

  it('show only filed, public cases of the court that is asked', () => {
    expect(ids({ name: 'lee' })).toEqual(['b']);
    expect(ids({ name: 'rivera', host: 'portal-ca.tylertech.cloud' })).toEqual(['b']);
    expect(ids({})).toEqual([]);
  });
});

describe('PACER fees', () => {
  it('are counted once an hour, capped, and waived for little use', () => {
    const { page, cap, waived } = feesAt(JUNE);
    countPages('Docket report', 3, JUNE);
    countPages('Docket report', 3, JUNE + 60_000);
    countPages('Document', 400, JUNE + 60_000);
    expect(quarters(JUNE)[0]).toMatchObject({
      name: '2026 Q2',
      cents: 3 * page + cap,
      waived: true,
      owed: false
    });
    for (let i = 0; i * cap <= waived; i++) countPages(`Document ${i}`, 400, JUNE);
    expect(quarters(JUNE)[0]).toMatchObject({ waived: false, owed: false });
  });

  it('are billed after the quarter and paid from an account', () => {
    const account = openAccount({
      kind: 'checking',
      institution: 'chase',
      name: 'Checking',
      balanceCents: 10_000
    });
    for (let i = 0; i < 11; i++) countPages(`Document ${i}`, 400, JUNE);
    const july = Date.UTC(2026, 6, 20);
    const due = quarters(july).find(({ owed }) => owed);
    if (!due) throw new Error('nothing due');
    expect(payQuarter(due, { accountId: account.id })).toEqual({ ok: true });
    expect(money.get().accounts[account.id].balanceCents).toBe(10_000 - due.cents);
    expect(quarters(july).some(({ owed }) => owed)).toBe(false);
  });
});

describe('the client portal', () => {
  it('opens with the link from the mail and with nothing else', async () => {
    const link = new URL(portalLink('/matters/1', 'alex@example.com'));
    const key = link.searchParams.get('key') ?? '';
    expect(await enterPortal('someone@example.com', key)).toBe(false);
    expect(await enterPortal('alex@example.com', 'x')).toBe(false);
    expect(await enterPortal('Alex@example.com', key)).toBe(true);
  });
});
