import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { companies, saveCompany } from '@/world/company';
import { deliverEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { charge, money, usd } from '@/world/money';
import { taxReceipt } from './documents';
import { assumedParTax, authorizedSharesTax, lateCharges, LLC_TAX, REPORT_FEE, taxDueAt } from './fees';
import { fromEastern, isBusinessDay, toEastern } from '../engine/business-days';
import { registry } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { FranchiseTax } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'stripe.taxNotice': { companyId: Id; year: number };
    'stripe.taxLate': { taxId: Id; step: number };
  }
}

const isLlc = (type: Company['type']): boolean => type === 'LLC';
const STATE = { name: 'Delaware Division of Corporations', email: 'dosdoc_ftax@delaware.gov' };

/** Notices go out in mid December, for the year that ends. LLCs hear from their agent in spring. */
const noticeAt = (type: Company['type'], year: number): Ms =>
  isLlc(type) ? Date.UTC(year + 1, 3, 20, 15) : Date.UTC(year, 11, 14, 15);

/** The Division writes on working days, in the morning. */
function officeDay(at: Ms): Ms {
  let wall = toEastern(at);
  while (!isBusinessDay(wall)) wall += DAY;
  return fromEastern(Math.floor(wall / DAY) * DAY + 10 * HOUR + 12 * MINUTE);
}

/** The part of a year in which the corporation existed. */
export const shareOf = ({ filedAt }: Company, year: number): number => {
  const begins = Date.UTC(year, 0, 1);
  const ends = Date.UTC(year + 1, 0, 1);
  const since = Math.max(begins, Math.floor(toEastern(filedAt ?? begins) / DAY) * DAY);
  return Math.min(1, Math.max(1, (ends - since) / DAY) / ((ends - begins) / DAY));
};

/** Every year in which the company existed for at least a day costs tax. */
export function scheduleTaxes(company: Company, from: Ms): void {
  if (company.type === 'Sole Proprietorship') return;
  let year = new Date(from).getUTCFullYear();
  if (registry.get().taxes[`${company.id}:${year}`]) year++;
  const at = officeDay(Math.max(noticeAt(company.type, year), from + 9 * DAY));
  schedule('stripe.taxNotice', { companyId: company.id, year }, { at, key: `stripe.tax:${company.id}` });
}

/** What the company owns, for the assumed par value method: its business accounts. */
export const grossAssets = (): Cents =>
  Object.values(money.get().accounts)
    .filter((a) => a.owner === 'business' && a.status !== 'closed' && a.balanceCents > 0)
    .reduce((sum, a) => sum + a.balanceCents, 0);

export function recalculate(taxId: Id, issued: number, assetsCents: Cents): void {
  const tax = registry.get().taxes[taxId];
  const company = tax && companies.get().items[tax.companyId];
  if (!company || tax.status !== 'open' || isLlc(tax.type)) return;
  const cents = Math.min(
    tax.assessedCents,
    Math.round(
      (tax.share ?? 1) *
        assumedParTax({
          authorized: company.sharesAuthorized,
          issued,
          grossAssetsCents: assetsCents,
          parCents: registry.get().papers[company.id]?.parCents ?? 0.001
        })
    )
  );
  registry.set((s) => void (s.taxes[taxId].taxCents = cents));
}

export const owedOn = (tax: FranchiseTax, now: Ms = clock.now()): { lateCents: Cents; totalCents: Cents } => {
  const lateCents = tax.status === 'open' ? lateCharges(tax.taxCents, tax.dueAt, now) : 0;
  return { lateCents, totalCents: tax.taxCents + tax.reportCents + lateCents };
};
export const unpaidTaxes = (companyId: Id): { tax: FranchiseTax; totalCents: Cents }[] =>
  Object.values(registry.get().taxes)
    .filter((t) => t.companyId === companyId && t.status === 'open')
    .map((tax) => ({ tax, totalCents: owedOn(tax).totalCents }));

export function payFranchiseTax(taxId: Id, source: PaySource): { ok: true } | { ok: false; message: string } {
  const tax = registry.get().taxes[taxId];
  const company = tax && companies.get().items[tax.companyId];
  if (!company || tax.status !== 'open') return { ok: false, message: 'Nothing is due.' };
  const { totalCents } = owedOn(tax);
  const paid = charge({
    source,
    amountCents: totalCents,
    merchant: 'DELAWARE CORP & TAX',
    memo: `${isLlc(tax.type) ? 'Annual tax' : 'Franchise tax and annual report'} ${tax.year}`,
    category: 'taxes',
    ref: `franchise:${taxId}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  registry.set(
    (s) => void Object.assign(s.taxes[taxId], { status: 'paid', paidAt: clock.now(), paidCents: totalCents })
  );
  if (company.status === 'delinquent' && !unpaidTaxes(company.id).length)
    saveCompany({ ...company, status: 'active' });
  deliverEmail({
    from: STATE,
    subject: `Payment confirmation: ${company.legalName} ${tax.year}`,
    text: `Thank you. We received ${usd(totalCents)} for ${company.legalName}, file number ${company.fileNumber}, tax year ${tax.year}.\n\nThe receipt is attached.\n\nDivision of Corporations`,
    category: 'updates',
    attachments: [taxReceipt(registry.get().taxes[taxId], company)]
  });
  return { ok: true };
}

function sendNotice(companyId: Id, year: number, at: Ms): void {
  const company = companies.get().items[companyId];
  if (!company || company.status === 'dissolved') return;
  const id = `${companyId}:${year}`;
  if (!registry.get().taxes[id]) {
    const share = isLlc(company.type) ? 1 : shareOf(company, year);
    const assessed = isLlc(company.type)
      ? LLC_TAX
      : Math.round(share * authorizedSharesTax(company.sharesAuthorized));
    const dueAt = Math.max(taxDueAt(company.type, year), at + 30 * DAY);
    registry.set(
      (s) =>
        void (s.taxes[id] = {
          id,
          companyId,
          year,
          type: company.type,
          share,
          assessedCents: assessed,
          taxCents: assessed,
          reportCents: isLlc(company.type) ? 0 : REPORT_FEE,
          dueAt,
          noticeAt: at,
          status: 'open'
        })
    );
    const due = new Date(dueAt - DAY / 2).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
    deliverEmail({
      from: STATE,
      subject: `${year} ${isLlc(company.type) ? 'Annual Tax' : 'Annual Report and Franchise Tax'} notice: ${company.legalName}`,
      text: [
        `File number ${company.fileNumber}`,
        company.legalName,
        '',
        isLlc(company.type)
          ? `The annual tax of ${usd(assessed)} is due no later than ${due}.`
          : `The annual report and franchise tax are due no later than ${due}. Tax calculated by the authorized shares method${share < 1 ? ', prorated for the days the corporation existed' : ''}: ${usd(assessed)}, plus a ${usd(REPORT_FEE)} filing fee.`,
        ...(assessed > 1_000_000
          ? [
              '',
              'Corporations with many authorized shares usually owe far less under the assumed par value capital method. You can recalculate when you file online.'
            ]
          : []),
        '',
        `Failure to file on time results in a penalty of $200 plus interest of 1.5% per month.`,
        '',
        `File and pay: https://corp.delaware.gov/paytaxes?file=${company.fileNumber}`
      ].join('\n'),
      category: 'primary',
      important: true,
      at
    });
    schedule('stripe.taxLate', { taxId: id, step: 0 }, { at: dueAt, key: `stripe.late:${id}` });
  }
  schedule(
    'stripe.taxNotice',
    { companyId, year: year + 1 },
    {
      at: officeDay(Math.max(noticeAt(company.type, year + 1), at + 30 * DAY)),
      key: `stripe.tax:${companyId}`
    }
  );
}

/** Penalty at once; delinquent after two months; the charter is void after a year. */
function late(taxId: Id, step: number, at: Ms): void {
  const tax = registry.get().taxes[taxId];
  const company = tax && companies.get().items[tax.companyId];
  if (!company || tax.status !== 'open' || company.status === 'dissolved') return;
  const { totalCents } = owedOn(tax, at + 1);
  const mail = (subject: string, text: string): void =>
    void deliverEmail({ from: STATE, subject, text, category: 'primary', important: true, at });
  const link = `https://corp.delaware.gov/paytaxes?file=${company.fileNumber}`;
  if (step === 0)
    mail(
      `Past due: ${tax.year} tax for ${company.legalName}`,
      `The ${tax.year} tax of ${company.legalName} was not received by the due date. A penalty of $200 was added; interest accrues at 1.5% per month.\n\nBalance today: ${usd(totalCents)}\n\nPay: ${link}`
    );
  if (step === 1) {
    if (company.status === 'active') saveCompany({ ...company, status: 'delinquent' });
    mail(
      `${company.legalName} is no longer in good standing`,
      `Because the ${tax.year} tax remains unpaid, ${company.legalName} is delinquent and not in good standing. Certificates of good standing cannot be issued.\n\nBalance today: ${usd(totalCents)}\n\nPay: ${link}`
    );
    record({
      text: `${company.legalName} lost its good standing in Delaware over unpaid franchise tax.`,
      public: true,
      weight: 0.45,
      at
    });
  }
  if (step === 2) {
    registry.set((s) => void (s.taxes[taxId].status = 'void'));
    saveCompany({ ...company, status: 'dissolved' }, 'dissolved');
    return mail(
      `Charter void: ${company.legalName}`,
      `The charter of ${company.legalName} was declared void for non-payment of franchise tax for one year. The company may no longer do business in Delaware.`
    );
  }
  schedule(
    'stripe.taxLate',
    { taxId, step: step + 1 },
    { at: at + (step === 0 ? 60 : 305) * DAY, key: `stripe.late:${taxId}` }
  );
}

export const startTaxes = (): (() => void)[] => [
  onTask('stripe.taxNotice', ({ companyId, year }, task) => sendNotice(companyId, year, task.at)),
  onTask('stripe.taxLate', ({ taxId, step }, task) => late(taxId, step, task.at))
];
