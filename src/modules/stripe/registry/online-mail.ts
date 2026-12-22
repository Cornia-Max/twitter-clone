import { clock, SECOND } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { os } from '@/os/api';
import { companies } from '@/world/company';
import { deliverEmail, greeting, notify } from '@/world/comms';
import { usd } from '@/world/money';
import { documentsOf } from './papers';
import { filingsOf, registry } from './state';
import type { Company } from '@/contracts/company';
import type { Id, Ms } from '@/contracts/common';
import type { CompanyPapers, Filing } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'register.papers': { companyId: Id; filingId: Id };
  }
}

/** What the Company app itself writes. The state's own letters come from the state. */
export const COMPANY_APP = { name: 'Company', email: 'papers@company.app' };
/** Whoever is watching gets to see the certificate before the phone rings about it. */
const AFTER: Ms = 12 * SECOND;

/** For somebody who left the app while it was filing. */
export function tellOnline(filing: Filing, title: string, body: string): void {
  if (os.get().front === 'company' && document.visibilityState === 'visible') return;
  notify({ appId: 'company', title, body, path: `/${filing.companyId}` });
}

export function mailFounded(company: Company, _papers: CompanyPapers, filing: Filing, at: Ms): void {
  tellOnline(filing, `${company.legalName} is registered`, `File number ${company.fileNumber}`);
  schedule(
    'register.papers',
    { companyId: company.id, filingId: filing.id },
    { at: at + AFTER, key: `register.papers:${company.id}` }
  );
}

export const startOnlineMail = (): (() => void) =>
  onTask('register.papers', ({ companyId, filingId }, task) => {
    const company = companies.get().items[companyId];
    const { filings, papers } = registry.get();
    const filing = filings[filingId];
    if (!company?.incorporatedAt || !filing || !papers[companyId]) return;
    const attachments = documentsOf(company, papers[companyId], filingsOf(companyId), []).map(
      ({ title: _title, at: _at, ...file }) => file
    );
    deliverEmail({
      from: COMPANY_APP,
      subject: `${filing.name} is registered`,
      text: [
        greeting(),
        '',
        `${filing.name} exists. Delaware approved it on ${new Date(company.incorporatedAt).toLocaleDateString('en-US', { dateStyle: 'long' })}.`,
        '',
        `File number: ${company.fileNumber}`,
        `EIN: ${company.ein}`,
        `Registered agent: ${papers[companyId].registeredAgent}`,
        '',
        `Paid: ${usd(filing.costCents)}. The receipt is attached, together with ${company.type === 'LLC' ? 'the certificate of formation, the operating agreement' : 'the certificate of incorporation, the bylaws, the stock agreement'} and the EIN letter that banks ask for. The same papers are in Files, under Documents.`,
        '',
        company.type === 'LLC'
          ? 'Every year by June 1 Delaware wants its $400 tax. You will hear from us in time.'
          : 'Every year by March 1 Delaware wants the franchise tax and the annual report. You will hear from us in time.',
        '',
        'Company'
      ].join('\n'),
      category: 'primary',
      important: true,
      brand: 'company',
      attachments,
      at: Math.min(task.at, clock.now())
    });
  });
