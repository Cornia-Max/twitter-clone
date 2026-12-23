import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { schedule } from '@/kernel/scheduler';
import { companies } from '@/world/company';
import { charge } from '@/world/money';
import { doDuty, dutiesOf, asked } from './duties';
import { bareName, heldWord, insideOf, sheetFor } from './index';
import { centsOf, local } from './money';
import { certificateOf, numberFor, papersOf, seatOf } from './papers';
import { abroad, recordOf } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { FilingView, NameAnswer, RegisterService } from '@/contracts/register';
import type { Sheet } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The next office on the way of a company that is being founded is through with it. */
    'abroad.step': { companyId: Id };
    /** A change of name or the end of a company is through. */
    'abroad.change': { companyId: Id; filingId: Id };
    /** A bank says yes or no to a new company. */
    'abroad.bank': { companyId: Id; bank: string };
    /** The next letter about something that is due. */
    'abroad.letter': { companyId: Id };
    'abroad.back': { companyId: Id };
  }
}

/** What a change costs, as far as it is not known: a part of what the founding costs there. */
const changeCost = (sheet: Sheet, kind: 'amendment' | 'dissolution'): number => {
  const fees = sheet.forms[0].fees.reduce((sum, [, units]) => sum + units, 0);
  return Math.round(fees * (kind === 'amendment' ? 0.4 : 0.3));
};

const same = (sheet: Sheet, a: string, b: string): boolean => {
  const key = (name: string): string =>
    bareName(sheet, name)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '');
  return key(a) === key(b);
};
/** Asks what no register would take, then whether a well-known organisation is called that. */
export async function checkNameIn(sheet: Sheet, name: string, except?: Id): Promise<NameAnswer> {
  const bare = bareName(sheet, name);
  if (!/[\p{L}\p{N}]/u.test(bare)) return { state: 'wrong', text: 'It needs a letter or a number.' };
  const word = heldWord(sheet, bare);
  if (word)
    return {
      state: 'wrong',
      text: `“${word}” in a name needs a permission in ${insideOf(sheet)}. Leave it out.`
    };
  const mine = Object.values(companies.get().items).find(
    (c) =>
      c.id !== except && c.status !== 'dissolved' && c.country === sheet.id && same(sheet, c.legalName, bare)
  );
  if (mine)
    return { state: 'taken', by: mine.legalName, text: 'You already have a company with this name there.' };
  const known = await base?.checkName(`${bare} LLC`, 'LLC', except);
  // What Delaware has on file says nothing about another country. Whoever is known all over the world objects anywhere.
  return known?.state === 'real' ? known : { state: 'free', near: known?.near };
}

let base: RegisterService | undefined;
const companyOf = (id: Id): Company | undefined => {
  const company = companies.get().items[id];
  return company && sheetFor(company) ? company : undefined;
};

/** The register, for companies of every country: those of Delaware are asked where they always were. */
export function withAbroad(delaware: RegisterService): RegisterService {
  base = delaware;
  return {
    ...delaware,
    checkName: (name, type, except) => {
      const sheet = except && companyOf(except) && sheetFor(companyOf(except)!);
      return sheet ? checkNameIn(sheet, name, except) : delaware.checkName(name, type, except);
    },
    cost: (kind, of) => {
      const company = companyOf(of);
      const sheet = company && sheetFor(company);
      if (!sheet || kind === 'formation') return delaware.cost(kind, of);
      const units = changeCost(sheet, kind);
      return [
        {
          label: `${sheet.register}, ${local(units, sheet.currency)}`,
          cents: centsOf(units, sheet.currency)
        }
      ];
    },
    changeOnline: async (kind, companyId, source, legalName) => {
      const company = companyOf(companyId);
      const sheet = company && sheetFor(company);
      const record = recordOf(companyId);
      if (!company || !sheet || !record) return delaware.changeOnline(kind, companyId, source, legalName);
      if (kind === 'amendment') {
        const answer = await checkNameIn(sheet, legalName ?? '', companyId);
        if (answer.state !== 'free')
          return { ok: false, message: answer.text ?? `${answer.by} is called that already.` };
      } else {
        const now = clock.now();
        const open = dutiesOf(company, now).find((duty) => duty.dueAt < now);
        if (open)
          return {
            ok: false,
            message: `First file what is late: ${open.sheet.title}. A company that owes is not let go.`
          };
      }
      const units = changeCost(sheet, kind);
      const costCents = centsOf(units, sheet.currency);
      const paid = charge({
        source,
        amountCents: costCents,
        merchant: sheet.register.toUpperCase().slice(0, 30),
        memo: `${kind === 'amendment' ? 'Change of name' : 'Closing'}, ${company.legalName}`,
        category: 'legal',
        ref: `abroad:${kind}`
      });
      if (!paid.ok) return { ok: false, message: paid.message };
      const at = clock.now();
      const filing: FilingView = {
        id: newId('filing'),
        kind,
        via: 'company',
        name: legalName ?? company.legalName,
        status: 'pending',
        submittedAt: at,
        decidesAt: at + 3 * DAY,
        number: numberFor(`filing${at}`, sheet.id, companyId),
        costCents
      };
      abroad.set((s) => void s.records[companyId].filings.unshift(filing));
      schedule(
        'abroad.change',
        { companyId, filingId: filing.id },
        { at: filing.decidesAt, key: `abroad.change:${filing.id}` }
      );
      return { ok: true, companyId, filingId: filing.id };
    },
    filings: (companyId) =>
      companyOf(companyId) ? (recordOf(companyId)?.filings ?? []) : delaware.filings(companyId),
    papers: (companyId) => {
      const company = companyOf(companyId);
      return company ? papersOf(company) : delaware.papers(companyId);
    },
    registeredAgent: (companyId) => (companyOf(companyId) ? undefined : delaware.registeredAgent(companyId)),
    registeredOffice: (companyId) => {
      const company = companyOf(companyId);
      return company ? seatOf(company) : delaware.registeredOffice?.(companyId);
    },
    goodStanding: (companyId, source) => {
      const company = companyOf(companyId);
      const sheet = company && sheetFor(company);
      if (!company || !sheet)
        return (
          delaware.goodStanding?.(companyId, source) ?? {
            ok: false,
            message: 'The register does not answer.'
          }
        );
      const now: Ms = clock.now();
      const late = dutiesOf(company, now).find(({ dueAt }) => dueAt < now);
      if (company.status !== 'active' || late)
        return {
          ok: false,
          message: late
            ? `${sheet.register} only confirms this when nothing is late. Open: ${late.sheet.title}.`
            : 'Only an active company gets this.'
        };
      const paid = charge({
        source,
        amountCents: centsOf(sheet.papers.standingFee, sheet.currency),
        merchant: sheet.register.toUpperCase().slice(0, 30),
        memo: `${sheet.papers.standing}, ${company.legalName}`,
        category: 'legal',
        ref: 'abroad:standing'
      });
      if (!paid.ok) return { ok: false, message: paid.message };
      const number = numberFor(`standing${now}`, sheet.id, companyId);
      return { ok: true, number, paper: { ...certificateOf(company, now), name: 'good-standing.pdf' } };
    },
    dues: (companyId) => {
      const company = companyOf(companyId);
      if (!company) return delaware.dues(companyId);
      const now = clock.now();
      return dutiesOf(company, now)
        .filter((duty) => asked(duty, now))
        .map((duty) => ({
          id: duty.id,
          label: `${duty.sheet.title}, ${duty.period}`,
          cents: duty.cents,
          dueAt: duty.dueAt
        }));
    },
    payDue: (id, source) =>
      companyOf(id.split(':')[0]) ? doDuty(id, source, clock.now()) : delaware.payDue(id, source)
  };
}
