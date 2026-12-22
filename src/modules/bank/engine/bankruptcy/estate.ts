import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { agreements, getAgreement, isOpen } from '@/world/agreements';
import { currentCompany } from '@/world/company';
import { holdings } from '@/world/holdings';
import { money } from '@/world/money';
import { isDeposit, nameOf } from '../accounts';
import { dayOf } from '../calendar';
import { isWithAgency, openDebts } from '../collections';
import { isCreditCard } from '../credit-card';
import { longDate } from '../notice';
import { bank } from '../state';
import { taxEntities, taxPosition } from '../taxes';
import { EXEMPTION } from './rules';
import type { Cents, Ms } from '@/contracts/common';
import type { Asset, Creditor, Debtor, Schedules } from './types';

const ownerOf = (debtor: Debtor): 'personal' | 'business' => (debtor === 'company' ? 'business' : 'personal');

/** A company of its own; a sole proprietor is the same person before the law. */
export function separateCompany() {
  const company = currentCompany();
  return company && company.type !== 'Sole Proprietorship' && company.status !== 'dissolved' ? company : null;
}

export async function assetsOf(debtor: Debtor): Promise<Asset[]> {
  const owner = ownerOf(debtor);
  const both = !separateCompany() && debtor === 'person';
  const list: Asset[] = Object.values(money.get().accounts)
    .filter(
      (a) =>
        (isDeposit(a) || a.kind === 'wallet' || a.kind === 'merchant' || a.institution === 'robinhood') &&
        (both || a.owner === owner) &&
        a.balanceCents > 0 &&
        a.status !== 'closed'
    )
    .map((a) => ({
      id: `cash:${a.id}`,
      kind: 'cash',
      name: `${nameOf(a)} ...${a.number.slice(-4)}`,
      cents: a.balanceCents,
      exemptCents: 0,
      ref: a.id
    }));
  const market = tryService('market');
  for (const holding of Object.values(holdings.get().items)) {
    // A job is not an asset. Only what they own there counts.
    if (!holding.share) continue;
    const forCompany = !!holding.agreementId && !!getAgreement(holding.agreementId)?.companyId;
    if (!both && forCompany !== (debtor === 'company')) continue;
    const price =
      holding.ticker && holding.shares ? await market?.quote(holding.ticker).catch(() => null) : null;
    const whole =
      !price && !holding.ticker ? await market?.valuation(holding.companyId).catch(() => null) : null;
    list.push({
      id: `shares:${holding.companyId}`,
      kind: 'shares',
      name: holding.shares
        ? `${holding.shares.toLocaleString('en-US')} shares of ${holding.name}`
        : `${Math.round(holding.share * 100)}% of ${holding.name}`,
      cents: Math.round(
        price ? price.priceCents * holding.shares! : whole ? whole.cents * holding.share : holding.costCents
      ),
      exemptCents: 0,
      ref: holding.companyId
    });
  }
  const company = separateCompany();
  if (debtor === 'person' && company) {
    const mine = company.holders
      .filter((h) => h.class === 'common')
      .reduce((max, h) => Math.max(max, h.shares), 0);
    const all = company.holders.reduce((s, h) => s + h.shares, 0) || 1;
    const cash = Object.values(money.get().accounts)
      .filter((a) => a.owner === 'business' && a.status !== 'closed')
      .reduce((s, a) => s + a.balanceCents, 0);
    list.push({
      id: `company:${company.id}`,
      kind: 'company',
      name: `Interest in ${company.legalName} (book value)`,
      cents: Math.max(0, Math.round(cash * (mine / all))),
      exemptCents: 0,
      ref: company.id
    });
  }
  return protect(debtor, list);
}

/** What the law leaves a person, in the order of the list. A company keeps nothing. */
export function protect(debtor: Debtor, assets: Asset[]): Asset[] {
  let left = debtor === 'person' ? EXEMPTION : 0;
  return assets.map((asset) => {
    const exemptCents = Math.min(asset.cents, left);
    left -= exemptCents;
    return { ...asset, exemptCents };
  });
}

export function creditorsOf(debtor: Debtor, now: Ms = clock.now()): Creditor[] {
  const owner = ownerOf(debtor);
  const both = !separateCompany() && debtor === 'person';
  const mine = (o: 'personal' | 'business'): boolean => both || o === owner;
  const list: Creditor[] = [];
  const add = (c: Omit<Creditor, 'id' | 'receivedCents'>): void => {
    if (c.cents > 0) list.push({ ...c, id: `${c.kind}:${c.ref}`, receivedCents: 0 });
  };
  const { accounts } = money.get();
  for (const a of Object.values(accounts)) {
    if (a.balanceCents >= 0 || !mine(a.owner) || a.status === 'closed') continue;
    const name = a.institution === 'chase' ? 'JPMorgan Chase Bank, N.A.' : a.institution;
    if (isCreditCard(a))
      add({
        kind: 'card',
        ref: a.id,
        name,
        basis: `Credit card ${a.name}`,
        cents: -a.balanceCents,
        rank: 'unsecured'
      });
    else if (isDeposit(a))
      add({
        kind: 'overdraft',
        ref: a.id,
        name,
        basis: 'Overdrawn account',
        cents: -a.balanceCents,
        rank: 'unsecured'
      });
  }
  for (const loan of Object.values(bank.get().loans)) {
    const account = accounts[loan.accountId];
    if (!account || !['current', 'late', 'called'].includes(loan.status)) continue;
    const guaranteed = debtor === 'person' && loan.guaranteed && loan.owner === 'business';
    if (!mine(loan.owner) && !guaranteed) continue;
    add({
      kind: 'loan',
      ref: loan.id,
      name: 'JPMorgan Chase Bank, N.A.',
      basis: guaranteed ? `Guarantee of ${loan.name}` : loan.name,
      cents: -account.balanceCents,
      rank: loan.collateral ? 'secured' : 'unsecured'
    });
  }
  for (const debt of openDebts())
    if (mine(debt.owner))
      add({
        kind: 'debt',
        ref: debt.id,
        name: debt.collector,
        actorId: debt.collectorId,
        basis: `${debt.original}, ${debt.reference}`,
        cents: debt.amountCents,
        rank: 'unsecured'
      });
  for (const a of Object.values(agreements.get().items))
    if (a.claim && isOpen(a.claim) && mine(a.companyId ? 'business' : 'personal'))
      add({
        kind: 'claim',
        ref: a.id,
        name: a.counterpartyName,
        actorId: a.counterpartyId,
        basis: `Breach of ${a.title}`,
        cents: a.claim.amountCents,
        rank: 'unsecured'
      });
  const inCollections = new Set(openDebts().map((debt) => debt.caseId));
  for (const { id, title, docket, playerIs, companyId, judgment, plaintiff, defendant, track } of tryService(
    'law'
  )?.cases() ?? []) {
    if (!judgment || judgment.winner === playerIs || inCollections.has(id)) continue;
    if (!mine(companyId ? 'business' : 'personal')) continue;
    const winner = playerIs === 'plaintiff' ? defendant : plaintiff;
    add({
      kind: 'judgment',
      ref: id,
      name: winner.name,
      actorId: winner.actorId,
      basis: `Judgment in ${title}, ${docket}`,
      cents: judgment.amountCents + judgment.costsCents - judgment.paidCents,
      rank: track === 'authority' ? 'priority' : 'unsecured'
    });
  }
  if (debtor === 'person' || both)
    for (const bill of tryService('local')?.bills() ?? [])
      if (bill.status !== 'paid' && bill.dueAt < now && !isWithAgency(bill.id))
        add({
          kind: 'bill',
          ref: bill.id,
          name: bill.issuer,
          actorId: bill.issuerId,
          basis: `Unpaid ${bill.kind} bill, due ${longDate(bill.dueAt)}`,
          cents: bill.amountCents,
          rank: bill.kind === 'tax' || bill.kind === 'fine' ? 'priority' : 'unsecured'
        });
  const { year } = dayOf(now);
  for (const entity of taxEntities()) {
    if ((entity === 'corporation') !== (debtor === 'company') && !both) continue;
    const position = taxPosition(entity, year - 1, now);
    add({
      kind: 'tax',
      ref: `${entity}:${year - 1}`,
      name: 'Internal Revenue Service',
      basis: `Income tax ${year - 1}`,
      cents: position.owedCents,
      rank: 'priority'
    });
  }
  return list;
}

/** Average of the last six months, or of as long as there are accounts. */
export function monthlyFlow(
  debtor: Debtor,
  now: Ms = clock.now()
): { incomeCents: Cents; expensesCents: Cents } {
  const owner = ownerOf(debtor);
  const both = !separateCompany() && debtor === 'person';
  const { accounts, txns } = money.get();
  const relevant = Object.values(accounts).filter((a) => both || a.owner === owner);
  const months = Math.max(
    1,
    Math.min(6, (now - Math.min(now, ...relevant.map((a) => a.openedAt))) / (30.44 * DAY))
  );
  const ids = new Set(relevant.map((a) => a.id));
  let income = 0;
  let spent = 0;
  for (const t of txns) {
    if (!ids.has(t.accountId) || t.status === 'declined' || now - t.at > 183 * DAY) continue;
    if (['transfer', 'loan', 'investment', 'refund'].includes(t.category)) continue;
    if (t.amountCents > 0) income += t.amountCents;
    else spent -= t.amountCents;
  }
  return { incomeCents: Math.round(income / months), expensesCents: Math.round(spent / months) };
}

export async function schedulesOf(debtor: Debtor): Promise<Schedules> {
  return { assets: await assetsOf(debtor), creditors: creditorsOf(debtor), ...monthlyFlow(debtor) };
}
