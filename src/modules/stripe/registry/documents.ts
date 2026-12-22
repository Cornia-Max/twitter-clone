import { baseFee } from './fees';
import { AGENTS } from './register';
import { pdfAttachment } from './pdf';
import type { Company } from '@/contracts/company';
import type { Ms } from '@/contracts/common';
import type { CompanyPapers, Filing, FranchiseTax } from './state';
import type { PdfLine } from './pdf';
import { usd } from '@/world/money';

/** The papers of a company, written from its own record. Every page says that it belongs to the simulation. */

const day = (at: Ms): string =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(at);
const footer: PdfLine[] = [
  { rule: true, gap: 30 },
  {
    text: 'Simulated document created in Mirrorworld. It has no legal effect and was not issued by any authority.',
    size: 8,
    align: 'center'
  }
];
const article = (title: string, text: string): PdfLine[] => [
  { text: title, bold: true, gap: 14 },
  { text, gap: 2 }
];

export function certificate(company: Company, papers: CompanyPapers) {
  const llc = company.type === 'LLC';
  const agent = AGENTS.find((a) => a.name === papers.registeredAgent) ?? AGENTS[0];
  const title = llc ? 'CERTIFICATE OF FORMATION' : 'CERTIFICATE OF INCORPORATION';
  const at = company.incorporatedAt ?? company.filedAt;
  return pdfAttachment(`${title.toLowerCase().replace(/ /g, '-')}.pdf`, [
    { text: 'State of Delaware', align: 'center', bold: true, size: 20 },
    { text: 'Secretary of State, Division of Corporations', align: 'center' },
    { text: `Filed ${day(at)}`, align: 'right', size: 9, gap: 6 },
    { text: `File number ${company.fileNumber}`, align: 'right', size: 9 },
    { text: title, align: 'center', bold: true, size: 15, gap: 18 },
    { text: 'OF', align: 'center' },
    { text: company.legalName.toUpperCase(), align: 'center', bold: true, size: 14 },
    ...article(
      'FIRST',
      `The name of the ${llc ? 'limited liability company' : 'corporation'} is ${company.legalName}.`
    ),
    ...article(
      'SECOND',
      `The address of its registered office in the State of Delaware is ${agent.line}, in the city of ${agent.city}, ${agent.zip}. The name of its registered agent at such address is ${agent.name}`
    ),
    ...(llc
      ? []
      : [
          ...article(
            'THIRD',
            'The purpose of the corporation is to engage in any lawful act or activity for which corporations may be organized under the General Corporation Law of Delaware.'
          ),
          ...article(
            'FOURTH',
            `The total number of shares of common stock which the corporation shall have authority to issue is ${company.sharesAuthorized.toLocaleString('en-US')}, with a par value of $0.00001 per share.`
          ),
          ...article(
            'FIFTH',
            `The incorporator is ${papers.via === 'atlas' ? 'Stripe Atlas, 354 Oyster Point Blvd, South San Francisco, CA 94080' : (company.holders[0]?.name ?? 'the undersigned')}.`
          )
        ]),
    { text: 'IN WITNESS WHEREOF, the undersigned has executed this certificate.', gap: 22 },
    {
      text: `/s/ ${papers.via === 'atlas' ? 'Stripe Atlas, Incorporator' : (company.holders[0]?.name ?? 'Authorized Person')}`,
      gap: 20
    },
    ...footer
  ]);
}

export const bylaws = (company: Company, papers: CompanyPapers) =>
  company.type === 'LLC'
    ? pdfAttachment('operating-agreement.pdf', [
        { text: 'LIMITED LIABILITY COMPANY AGREEMENT', bold: true, size: 15, align: 'center' },
        { text: `of ${company.legalName}`, align: 'center' },
        ...article(
          '1. Members',
          company.holders
            .map((h) => `${h.name}: ${((h.shares / company.sharesAuthorized) * 100).toFixed(2)}%`)
            .join('; ')
        ),
        ...article(
          '2. Formation and purpose',
          `The company was formed under the Delaware Limited Liability Company Act by filing its certificate of formation${company.fileNumber ? `, file number ${company.fileNumber}` : ''}. It may carry on any lawful business${company.description ? `, at present: ${company.description.replace(/\.$/, '')}` : ''}. Its office is ${company.address ?? 'where the members decide'}.`
        ),
        ...article(
          '3. Management',
          'The company is managed by its members. Decisions need the consent of members holding a majority of the interests.'
        ),
        ...article(
          '4. Who may sign',
          `${company.holders[0]?.name ?? 'The managing member'} is the ${company.holders.length > 1 ? 'managing member' : 'sole member and manager'} and may sign contracts, orders, account applications and payment instructions for the company, alone and without a limit in amount. Others may sign only with a written power of attorney.`
        ),
        ...article(
          '5. Contributions and distributions',
          'Members are not obliged to pay in more than they agreed to. Profits and losses are allocated and distributed in proportion to the interests.'
        ),
        ...article(
          '6. Liability and indemnity',
          'No member is liable for debts of the company because of being a member. The company indemnifies members for what they do for it in good faith.'
        ),
        ...article(
          '7. Transfer, withdrawal and end',
          'An interest may be transferred only with the consent of the other members. The company ends by decision of the members or when the law requires it; what remains after its debts goes to the members in proportion to their interests.'
        ),
        ...article(
          '8. Tax status',
          'The members intend the company to be treated as a disregarded entity or a partnership for federal income tax purposes.'
        ),
        ...article(
          '9. Law and changes',
          'The law of Delaware governs this agreement. It can be changed only in writing, signed by all members.'
        ),
        { text: `Signed ${day(papers.signedAt ?? company.filedAt)}`, gap: 24 },
        ...company.holders.map((h) => ({ text: `/s/ ${h.name}`, gap: 8 })),
        ...footer
      ])
    : pdfAttachment('bylaws.pdf', [
        { text: `BYLAWS OF ${company.legalName.toUpperCase()}`, bold: true, size: 15, align: 'center' },
        ...article(
          'Article I. Stockholders',
          'An annual meeting of stockholders is held for the election of directors. A majority of the voting shares is a quorum.'
        ),
        ...article(
          'Article II. Directors',
          'The business of the corporation is managed by its board. Directors hold office until their successors are elected.'
        ),
        ...article(
          'Article III. Officers',
          `${papers.officers?.join('; ') ?? 'The officers are a President, a Secretary and a Treasurer.'} The President signs contracts, orders, account applications and payment instructions for the corporation, alone and without a limit in amount. Others sign only with a written authority of the board.`
        ),
        ...article(
          'Article IV. Stock',
          'Shares issued to founders vest monthly over four years with a one-year cliff, unless the board decides otherwise. Transfers need the consent of the board.'
        ),
        { text: `Adopted ${day(company.incorporatedAt ?? company.filedAt)}`, gap: 24 },
        ...footer
      ]);

export const stockAgreement = (company: Company) =>
  pdfAttachment('founder-stock-purchase-agreements.pdf', [
    { text: 'COMMON STOCK PURCHASE AGREEMENTS', bold: true, size: 15, align: 'center' },
    { text: company.legalName, align: 'center' },
    ...company.holders
      .filter((h) => h.class === 'common')
      .flatMap((h) =>
        article(
          h.name,
          `${h.shares.toLocaleString('en-US')} shares of common stock at $0.00001 per share, ${usd(Math.max(1, Math.round(h.shares * 0.001)))} in total, paid with the assignment of intellectual property to the corporation. Vesting: 48 months, 12-month cliff.`
        )
      ),
    ...footer
  ]);

export const einLetter = (company: Company, at: Ms) =>
  pdfAttachment('irs-cp575-ein.pdf', [
    { text: 'DEPARTMENT OF THE TREASURY', bold: true },
    { text: 'INTERNAL REVENUE SERVICE', bold: true },
    { text: 'CINCINNATI OH 45999-0023' },
    { text: `Date of this notice: ${day(at)}`, align: 'right', gap: 10 },
    { text: `Employer Identification Number: ${company.ein}`, align: 'right', bold: true },
    { text: 'Form: SS-4    Notice: CP 575 A', align: 'right' },
    { text: company.legalName.toUpperCase(), gap: 16 },
    { text: company.address?.toUpperCase() ?? '' },
    { text: 'WE ASSIGNED YOU AN EMPLOYER IDENTIFICATION NUMBER', bold: true, gap: 22 },
    {
      text: `Thank you for applying for an Employer Identification Number (EIN). We assigned you EIN ${company.ein}. This EIN will identify you, your business accounts, tax returns, and documents, even if you have no employees. Please keep this notice in your permanent records.`,
      gap: 8
    },
    ...footer
  ]);

export const electionForm = (company: Company, name: string, at: Ms) =>
  pdfAttachment('83b-election.pdf', [
    { text: 'ELECTION UNDER SECTION 83(b)', bold: true, size: 15, align: 'center' },
    { text: 'of the Internal Revenue Code of 1986 (Form 15620)', align: 'center' },
    {
      text: `The taxpayer ${name} elects to include in gross income the excess of the fair market value of the following property over the amount paid for it.`,
      gap: 18
    },
    ...article(
      'Property',
      `${company.holders.find((h) => h.name === name)?.shares.toLocaleString('en-US') ?? ''} shares of common stock of ${company.legalName}`
    ),
    ...article(
      'Restrictions',
      'Vesting over four years; unvested shares can be repurchased when service ends.'
    ),
    ...article('Fair market value and amount paid', '$0.00001 per share'),
    { text: `Signed and mailed to the Internal Revenue Service on ${day(at)}`, gap: 20 },
    { text: `/s/ ${name}`, gap: 8 },
    ...footer
  ]);

export const filedCertificate = (filing: Filing, company: Company, title: string, text: string) =>
  pdfAttachment(`${title.toLowerCase().replace(/ /g, '-')}.pdf`, [
    { text: 'State of Delaware', align: 'center', bold: true, size: 20 },
    { text: 'Secretary of State, Division of Corporations', align: 'center' },
    { text: title.toUpperCase(), align: 'center', bold: true, size: 15, gap: 24 },
    { text: company.legalName.toUpperCase(), align: 'center', bold: true },
    { text, gap: 20 },
    {
      text: `File number ${company.fileNumber}. Submission ${filing.number}. Filed ${day(filing.decidedAt ?? filing.submittedAt)}.`,
      gap: 20
    },
    ...footer
  ]);

export const taxReceipt = (tax: FranchiseTax, company: Company) =>
  pdfAttachment(`delaware-franchise-tax-${tax.year}.pdf`, [
    {
      text: `STATE OF DELAWARE ${tax.type === 'LLC' ? 'ANNUAL TAX' : 'ANNUAL FRANCHISE TAX REPORT'} ${tax.year}`,
      bold: true,
      size: 14,
      align: 'center'
    },
    { text: `${company.legalName}, file number ${company.fileNumber}`, align: 'center' },
    ...article('Total paid', usd(tax.paidCents ?? 0)),
    ...article('Paid on', day(tax.paidAt ?? tax.dueAt)),
    ...footer
  ]);

export const goodStanding = (company: Company, number: string, at: Ms) =>
  pdfAttachment('certificate-of-good-standing.pdf', [
    { text: 'State of Delaware', align: 'center', bold: true, size: 20 },
    { text: 'Secretary of State, Division of Corporations', align: 'center' },
    { text: 'CERTIFICATE OF GOOD STANDING', align: 'center', bold: true, size: 15, gap: 24 },
    {
      text: `I certify that ${company.legalName.toUpperCase()} is duly ${company.type === 'LLC' ? 'formed' : 'incorporated'} under the laws of the State of Delaware, is in good standing and has a legal existence so far as the records of this office show, as of ${day(at)}.`,
      gap: 20
    },
    { text: `File number ${company.fileNumber}`, gap: 16 },
    { text: `Authentication number ${number}` },
    ...footer
  ]);

/** What the Company app charged for a formation: the state's fee and its own. */
export const onlineReceipt = (filing: Filing, company: Company) => {
  const state = baseFee('formation', filing.type);
  return pdfAttachment('receipt.pdf', [
    { text: 'RECEIPT', bold: true, size: 20 },
    { text: `Paid ${day(filing.submittedAt)}. Submission ${filing.number}.` },
    { text: `For ${filing.name}`, gap: 18, bold: true },
    ...article('Delaware filing fee', usd(state)),
    ...article('Service fee, registered agent for the first year included', usd(filing.costCents - state)),
    ...article('Total paid', usd(filing.costCents)),
    { text: `Billed to ${company.holders[0]?.name ?? company.legalName}`, gap: 18 },
    ...footer
  ]);
};
