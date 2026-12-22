import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { deliverEmail, notify } from '@/world/comms';
import { charge, credit, debit, money, usd } from '@/world/money';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { broker, SERVICE } from './broker';
import { sharesIn, split, taxYear } from './lots';
import { round6 } from './orders';
import type { Dividend } from './broker';
import type { TaxYear } from './lots';
import type { ChargeResult, PaySource } from '@/contracts/money';
import type { Cents, Ms, Unsubscribe } from '@/contracts/common';

/** What comes with owning shares without doing anything: dividends, splits, and the tax on all of it. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.dividend': { id: string };
    'market.taxForm': { year: number };
    'market.taxDue': { year: number; notice: number };
  }
}

export interface TaxBill extends TaxYear {
  issuedAt: Ms;
  dueAt: Ms;
  penaltyCents: Cents;
  status: 'open' | 'paid' | 'levied' | 'none';
  paidAt?: Ms;
}

export const taxes = createSlice('market_taxes', () => ({
  years: {} as Record<number, TaxBill>,
  checkedAt: 0 as Ms
}));

/** Shares held at a moment in the past, from what was traded since. */
export function sharesAt(symbol: string, at: Ms): number {
  const { lots, trades } = broker.get();
  return round6(
    trades.reduce(
      (sum, t) => (t.symbol === symbol && t.at > at ? sum + (t.side === 'buy' ? -t.shares : t.shares) : sum),
      sharesIn(lots, symbol)
    )
  );
}

/** Dividends are paid about three weeks after the day that decides who gets them. */
const TO_PAYMENT = 21 * DAY;

export async function checkCorporateActions(now: Ms): Promise<void> {
  const symbols = [
    ...new Set(
      [...broker.get().lots, ...broker.get().trades.filter((t) => now - t.at < 40 * DAY)].map((x) => x.symbol)
    )
  ];
  for (const symbol of symbols) {
    const history = await mirror.priceHistory(symbol, '1Y');
    if (!history) continue;
    const { trades, dividends, splits } = broker.get();
    const first = Math.min(...trades.filter((t) => t.symbol === symbol).map((t) => t.at));
    for (const { at, ratio } of history.splits) {
      const key = `${symbol}:${at}`;
      if (at < first || at > now || splits.includes(key) || !(ratio > 0)) continue;
      broker.set((s) => {
        s.lots = split(s.lots, symbol, ratio, at);
        for (const t of s.trades) if (t.symbol === symbol && t.at < at) t.shares = round6(t.shares * ratio);
        s.splits.push(key);
      });
      notify({
        appId: 'robinhood',
        title: `${symbol} stock split`,
        body: `${symbol} split ${ratio >= 1 ? `${ratio}-for-1` : `1-for-${Math.round(1 / ratio)}`}. Your shares and average cost were adjusted.`,
        path: `/stocks/${symbol}`
      });
    }
    for (const { at, amount } of history.dividends) {
      if (at < first || at > now || dividends.some((d) => d.symbol === symbol && d.exAt === at)) continue;
      const shares = sharesAt(symbol, at);
      const cents = Math.round(shares * amount * 100);
      if (cents < 1) continue;
      const dividend: Dividend = {
        id: newId('div'),
        symbol,
        exAt: at,
        payAt: at + TO_PAYMENT,
        shares,
        perShare: amount,
        cents,
        paid: false
      };
      broker.set((s) => void s.dividends.push(dividend));
      schedule('market.dividend', { id: dividend.id }, { at: dividend.payAt });
    }
  }
}

function payDividend(id: string, at: Ms): void {
  const dividend = broker.get().dividends.find((d) => d.id === id);
  const own = Object.values(broker.get().accounts)[0];
  if (!dividend || dividend.paid || !own) return;
  credit({
    accountId: own.cashId,
    amountCents: dividend.cents,
    merchant: `Dividend from ${dividend.symbol}`,
    category: 'investment',
    ref: `dividend:${id}`,
    at
  });
  broker.set((s) => {
    const target = s.dividends.find((d) => d.id === id);
    if (target) target.paid = true;
  });
  notify({
    appId: 'robinhood',
    title: 'Dividend received',
    body: `${dividend.symbol} paid you ${usd(dividend.cents)}.`,
    path: '/history',
    at
  });
}

/* -------------------------------------------------------- taxes -------------------------------------------------- */

export const yearSoFar = (year: number): TaxYear => {
  const { gains, dividends } = broker.get();
  return taxYear(
    year,
    gains,
    dividends.filter(({ paid }) => paid)
  );
};

const IRS = { name: 'Internal Revenue Service', email: 'notices@irs.gov' };

function sendForm(year: number, at: Ms): void {
  if (taxes.get().years[year]) return;
  const result = yearSoFar(year);
  if (!result.proceedsCents && !result.dividendCents) return;
  const dueAt = new Date(year + 1, 3, 15, 23, 59).getTime();
  taxes.set(
    (s) =>
      void (s.years[year] = {
        ...result,
        issuedAt: at,
        dueAt,
        penaltyCents: 0,
        status: result.estimateCents > 0 ? 'open' : 'none'
      })
  );
  deliverEmail({
    from: { name: 'Robinhood', email: 'noreply@robinhood.com' },
    brand: SERVICE,
    subject: `Your ${year} tax documents are ready`,
    text: `Your consolidated Form 1099 for ${year} is available in the app under Taxes.\n\nSale proceeds: ${usd(result.proceedsCents)}\nCost basis: ${usd(result.costCents)}\nShort-term: ${usd(result.shortCents)}\nLong-term: ${usd(result.longCents)}\nDividends: ${usd(result.dividendCents)}\n\nThe same figures were reported to the IRS. Taxes for ${year} are due on April 15, ${year + 1}.`,
    category: 'updates',
    important: true,
    at
  });
  if (result.estimateCents > 0)
    schedule('market.taxDue', { year, notice: 0 }, { at: dueAt, key: `tax:${year}` });
}

export function payTax(year: number, source: PaySource): ChargeResult {
  const bill = taxes.get().years[year];
  if (!bill || bill.status !== 'open') return { ok: false, reason: 'not_found', message: 'Nothing is due.' };
  const result = charge({
    source,
    amountCents: bill.estimateCents + bill.penaltyCents,
    merchant: 'IRS USATAXPYMT',
    memo: `Tax on investments ${year}`,
    category: 'taxes',
    ref: `tax:${year}`
  });
  if (result.ok)
    taxes.set((s) => {
      s.years[year].status = 'paid';
      s.years[year].paidAt = clock.now();
    });
  return result;
}

const MONTH = 30 * DAY;

/** The IRS writes, writes again, adds half a percent a month, and in the end takes it from the bank. */
function remind(year: number, notice: number, at: Ms): void {
  const bill = taxes.get().years[year];
  if (bill?.status !== 'open') return;
  if (notice >= 4) {
    const account = Object.values(money.get().accounts)
      .filter(({ kind, status }) => (kind === 'checking' || kind === 'savings') && status !== 'closed')
      .sort((a, b) => b.balanceCents - a.balanceCents)[0];
    const total = bill.estimateCents + bill.penaltyCents;
    if (!account) return;
    debit({
      accountId: account.id,
      amountCents: total,
      merchant: 'IRS levy',
      memo: `Unpaid tax ${year}`,
      category: 'taxes',
      ref: `tax:${year}`,
      at
    });
    taxes.set((s) => void (s.years[year].status = 'levied'));
    record({
      text: `The IRS levied ${usd(total)} of unpaid ${year} tax from ${playerName()}'s bank account.`,
      weight: 0.3,
      at
    });
    return;
  }
  if (notice > 0) {
    const added = Math.round(bill.estimateCents * 0.012);
    taxes.set((s) => void (s.years[year].penaltyCents += added));
  }
  const due = taxes.get().years[year];
  deliverEmail({
    from: IRS,
    subject:
      notice === 0
        ? `Notice CP14: You owe ${usd(due.estimateCents)} for tax year ${year}`
        : `Notice CP50${notice}: Balance due, tax year ${year}`,
    text: `Our records show unpaid tax on investment income for ${year}.\n\nTax: ${usd(due.estimateCents)}\nPenalty and interest: ${usd(due.penaltyCents)}\nAmount due: ${usd(due.estimateCents + due.penaltyCents)}\n\n${notice === 3 ? 'This is our final notice. If we do not receive payment within 30 days, we intend to levy your bank account.' : 'Pay within 30 days to avoid further penalties. You can pay from the Taxes section of your broker.'}`,
    category: 'primary',
    important: true,
    at
  });
  schedule('market.taxDue', { year, notice: notice + 1 }, { at: at + MONTH, key: `tax:${year}` });
}

export const startYearly = (): Unsubscribe[] => [
  onTask('market.dividend', ({ id }, task) => payDividend(id, task.at)),
  onTask('market.taxForm', ({ year }, task) => sendForm(year, task.at)),
  onTask('market.taxDue', ({ year, notice }, task) => remind(year, notice, task.at))
];

/** Every few hours: anything new about the shares, and the tax form of the last year once February is half over. */
export async function tickYearly(now: Ms): Promise<void> {
  if (now - taxes.get().checkedAt < 6 * HOUR || !broker.get().trades.length) return;
  taxes.set((s) => void (s.checkedAt = now));
  const year = new Date(now).getFullYear();
  schedule(
    'market.taxForm',
    { year },
    { at: new Date(year + 1, 1, 14, 9).getTime(), key: `taxform:${year}` }
  );
  await checkCorporateActions(now);
}
