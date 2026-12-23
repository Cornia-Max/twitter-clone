import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { provide } from '@/kernel/services';
import { companies, saveCompany } from '@/world/company';
import { withAbroad } from '@/world/companies/register';
import { charge } from '@/world/money';
import { baseFee, LLC_TAX, REPORT_FEE } from './fees';
import { fileChange, newFiling, PAR_CENTS, subscribeAgent } from './filings';
import { nameProblem, sameName, shortName } from './names';
import { startOnlineMail } from './online-mail';
import { orderGoodStanding } from './orders';
import { documentsOf } from './papers';
import { AGENTS, namesake, takenBy } from './register';
import { filingsOf, registry } from './state';
import { payFranchiseTax, unpaidTaxes } from './taxes';
import type { Cents, Id } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { CostLine, FilingView, NameAnswer, RegisterService } from '@/contracts/register';

/** Filing for people with a phone and no patience: the same register, answered on the spot. Behind the Company app. */

/** The app's own fee. The agent's first year is in it; later years are billed by the agent. */
export const SERVICE_FEE: Cents = 3_900;
const AGENT = AGENTS[1];
/** The least a corporation with a normal number of shares pays a year. */
const CORPORATION_TAX: Cents = 40_000;

const sum = (lines: CostLine[]): Cents => lines.reduce((all, { cents }) => all + cents, 0);

function cost(kind: 'formation' | 'amendment' | 'dissolution', of: Company['type'] | Id): CostLine[] {
  const company = companies.get().items[of];
  const type = company?.type ?? (of as Company['type']);
  if (kind === 'formation')
    return [
      { label: 'Delaware filing fee', cents: baseFee('formation', type) },
      {
        label: 'Service fee',
        cents: SERVICE_FEE,
        note: 'With a registered agent for the first year, whom Delaware requires'
      }
    ];
  const owed = company && kind === 'dissolution' ? unpaidTaxes(company.id) : [];
  return [
    { label: 'Delaware filing fee', cents: baseFee(kind, type) },
    ...owed.map(({ tax, totalCents }) => ({ label: `Delaware tax for ${tax.year}`, cents: totalCents }))
  ];
}

async function checkName(name: string, type: Company['type'], except?: Id): Promise<NameAnswer> {
  const problem = nameProblem(name, type);
  if (problem) return { state: 'wrong', text: problem.text };
  // `takenBy` leaves out what is still being filed. Here that is a matter of seconds, and it would be the same person.
  const mine = Object.values(companies.get().items).find(
    (c) => c.id !== except && c.status !== 'dissolved' && sameName(c.legalName, name)
  );
  if (mine) return { state: 'taken', by: mine.legalName, text: 'You already have a company with this name.' };
  const taken = await takenBy(name, except);
  if (taken) return { state: taken.fileNumber ? 'taken' : 'real', by: taken.name };
  return { state: 'free', near: namesake(name)?.name };
}

const refusal = (answer: NameAnswer): string | null =>
  answer.state === 'free'
    ? null
    : (answer.text ??
      (answer.state === 'real'
        ? `${answer.by} is a real company. Choose another name.`
        : `${answer.by} is already registered in Delaware. Choose another name.`));

const working = new Set<string>();

const fileOnline: RegisterService['fileOnline'] = async (input, source) => {
  const legalName = input.legalName.trim();
  if (working.has(legalName)) return { ok: false, message: 'This is being filed already.' };
  working.add(legalName);
  try {
    const refused = refusal(await checkName(legalName, input.type));
    if (refused) return { ok: false, message: refused };
    const costCents = sum(cost('formation', input.type));
    const paid = charge({
      source,
      amountCents: costCents,
      merchant: 'COMPANY APP',
      memo: `Registration of ${legalName}`,
      category: 'legal',
      ref: 'company:formation'
    });
    if (!paid.ok) return { ok: false, message: paid.message };
    const at = clock.now();
    const company: Company = {
      id: newId('co'),
      name: shortName(legalName),
      legalName,
      type: input.type,
      state: 'Delaware',
      status: 'filing',
      sector: '',
      description: input.description.trim(),
      logoUrl: input.logoUrl,
      address: input.address,
      filedAt: at,
      sharesAuthorized: input.sharesAuthorized,
      holders: input.holders.map((h) => ({ ...h, class: 'common' as const }))
    };
    registry.set(
      (s) =>
        void (s.papers[company.id] = {
          companyId: company.id,
          via: 'company',
          registeredAgent: AGENT.name,
          parCents: PAR_CENTS,
          signedAt: at,
          signature: input.signature,
          officers: [`President, Secretary and Treasurer: ${input.holders[0].name}`]
        })
    );
    saveCompany(company, 'filed');
    const filing = newFiling({
      kind: 'formation',
      via: 'company',
      companyId: company.id,
      name: legalName,
      type: input.type,
      speed: 'online',
      costCents
    });
    subscribeAgent(company, source, at + 365 * DAY, AGENT.yearly, AGENT.name);
    return { ok: true, companyId: company.id, filingId: filing.id };
  } finally {
    working.delete(legalName);
  }
};

const changeOnline: RegisterService['changeOnline'] = async (kind, companyId, source, legalName) => {
  const company = companies.get().items[companyId];
  if (!company) return { ok: false, message: 'This company does not exist.' };
  if (kind === 'amendment') {
    const refused = refusal(await checkName(legalName ?? '', company.type, companyId));
    if (refused) return { ok: false, message: refused };
  }
  const result = fileChange(kind, companyId, 'online', source, legalName);
  return result.ok ? { ok: true, companyId, filingId: result.filing.id } : result;
};

const service: RegisterService = {
  checkName,
  cost,
  yearly: (type) => [
    type === 'LLC'
      ? { label: 'Delaware tax', cents: LLC_TAX, note: 'Due June 1' }
      : {
          label: 'Delaware tax and report',
          cents: CORPORATION_TAX + REPORT_FEE,
          note: 'Or more, due March 1'
        },
    { label: 'Registered agent', cents: AGENT.yearly, note: 'From the second year' }
  ],
  fileOnline,
  changeOnline,
  filings: (companyId) =>
    filingsOf(companyId).map(
      ({ speed: _speed, companyId: _company, type: _type, ...filing }): FilingView => filing
    ),
  papers: (companyId) => {
    const company = companies.get().items[companyId];
    const { papers, taxes } = registry.get();
    return company && papers[companyId]
      ? documentsOf(
          company,
          papers[companyId],
          filingsOf(companyId),
          Object.values(taxes).filter((t) => t.companyId === companyId)
        )
      : [];
  },
  registeredAgent: (companyId) => registry.get().papers[companyId]?.registeredAgent,
  registeredOffice: (companyId) => {
    const papers = registry.get().papers[companyId];
    const agent = papers && (AGENTS.find(({ name }) => name === papers.registeredAgent) ?? AGENTS[0]);
    return agent && `${agent.line}, ${agent.city}, DE ${agent.zip}`;
  },
  goodStanding: orderGoodStanding,
  dues: (companyId) =>
    unpaidTaxes(companyId).map(({ tax, totalCents }) => ({
      id: tax.id,
      label: `Delaware tax for ${tax.year}`,
      cents: totalCents,
      dueAt: tax.dueAt
    })),
  payDue: payFranchiseTax
};

export function startOnline(): (() => void)[] {
  provide('register', withAbroad(service));
  return [startOnlineMail()];
}
