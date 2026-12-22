import {
  bylaws,
  certificate,
  einLetter,
  electionForm,
  filedCertificate,
  onlineReceipt,
  stockAgreement,
  taxReceipt
} from './documents';
import type { EmailAttachment } from '@/contracts/comms';
import type { Company } from '@/contracts/company';
import type { CompanyPapers, Filing, FranchiseTax } from './state';

export type Paper = EmailAttachment & { title: string; at: number };

const FILED: Record<'amendment' | 'dissolution', string> = {
  amendment: 'Certificate of Amendment',
  dissolution: 'Certificate of Dissolution'
};

const TITLES: Record<string, string> = {
  'certificate-of-formation.pdf': 'Certificate of Formation',
  'certificate-of-incorporation.pdf': 'Certificate of Incorporation',
  'operating-agreement.pdf': 'Operating agreement',
  'bylaws.pdf': 'Bylaws',
  'founder-stock-purchase-agreements.pdf': 'Stock purchase agreements',
  'irs-cp575-ein.pdf': 'EIN letter from the IRS',
  '83b-election.pdf': '83(b) election',
  'certificate-of-amendment.pdf': 'Certificate of Amendment',
  'certificate-of-dissolution.pdf': 'Certificate of Dissolution',
  'receipt.pdf': 'Receipt'
};

/** Everything on file for a company, oldest first. */
export function documentsOf(
  company: Company,
  papers: CompanyPapers,
  filings: Filing[],
  taxes: FranchiseTax[]
): Paper[] {
  if (!company.incorporatedAt) return [];
  const at = company.incorporatedAt;
  const me = company.holders[0]?.name ?? '';
  const formation = filings.find((f) => f.kind === 'formation');
  // A certificate keeps the name it was issued for, whatever the company is called later.
  const born = formation ? { ...company, legalName: formation.name } : company;
  const all: Omit<Paper, 'title'>[] = [
    ...(company.type === 'Sole Proprietorship' ? [] : [{ ...certificate(born, papers), at }]),
    ...(papers.via !== 'state' ? [{ ...bylaws(born, papers), at }] : []),
    ...(papers.via !== 'state' && company.type !== 'LLC' ? [{ ...stockAgreement(born), at }] : []),
    ...(company.ein ? [{ ...einLetter(born, at), at }] : []),
    ...(formation?.via === 'company'
      ? [{ ...onlineReceipt(formation, born), at: formation.submittedAt }]
      : []),
    ...(papers.election?.filedAt
      ? [{ ...electionForm(company, me, papers.election.filedAt), at: papers.election.filedAt }]
      : []),
    ...filings.flatMap((f) =>
      f.status === 'approved' && (f.kind === 'amendment' || f.kind === 'dissolution')
        ? [
            {
              ...filedCertificate(
                f,
                company,
                FILED[f.kind],
                f.kind === 'amendment'
                  ? `The name of the entity is changed to ${f.name}.`
                  : `${company.legalName} is dissolved.`
              ),
              at: f.decidedAt ?? f.submittedAt
            }
          ]
        : []
    ),
    ...taxes.filter((t) => t.status === 'paid').map((t) => ({ ...taxReceipt(t, company), at: t.paidAt! }))
  ];
  return all.map((paper) => ({
    ...paper,
    title: TITLES[paper.name] ?? paper.name.replace(/\.pdf$/, '').replace(/-/g, ' ')
  }));
}
