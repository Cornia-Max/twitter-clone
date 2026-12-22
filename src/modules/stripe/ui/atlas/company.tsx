import { useState } from 'react';
import cn from 'clsx';
import { Check, Clock, Download, FileText, X } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { companies } from '@/world/company';
import { usd } from '@/world/money';
import { openUrl } from '@/os/api';
import { fileElection } from '../../registry/filings';
import {
  bylaws,
  certificate,
  einLetter,
  electionForm,
  filedCertificate,
  stockAgreement,
  taxReceipt
} from '../../registry/documents';
import { useMerchant } from '../../engine/state';
import { registry } from '../../registry/state';
import { owedOn } from '../../registry/taxes';
import { Badge, Button } from '../kit/controls';
import { day, dayTime } from '../kit/format';
import { Banner, Details, Empty, MoreMenu, Panel } from '../kit/layout';
import { useNav } from '../kit/nav';
import { ChangeDialog } from './change-dialog';
import type { Company } from '@/contracts/company';
import type { CompanyPapers, Filing, FranchiseTax } from '../../registry/state';
import type { Tone } from '../kit/controls';

const STATUS: Record<Company['status'], [string, Tone]> = {
  filing: ['Filing with Delaware', 'blue'],
  active: ['Active', 'green'],
  delinquent: ['Taxes overdue', 'red'],
  chapter11: ['Chapter 11', 'amber'],
  chapter7: ['Chapter 7', 'red'],
  dissolved: ['Dissolved', 'grey']
};
export const CompanyBadge = ({ company }: { company: Company }): React.JSX.Element => (
  <Badge tone={STATUS[company.status][1]}>{STATUS[company.status][0]}</Badge>
);

interface Stage {
  title: string;
  text: string;
  state: 'done' | 'now' | 'failed' | 'later';
  action?: React.ReactNode;
}

function stagesOf(
  company: Company,
  papers: CompanyPapers | undefined,
  formation: Filing | undefined,
  now: number
): Stage[] {
  const approved = !!company.incorporatedAt;
  const rejected = formation?.status === 'rejected';
  const stages: Stage[] = [
    { title: 'Documents signed', text: day(papers?.signedAt ?? company.filedAt, true), state: 'done' },
    {
      title: company.type === 'LLC' ? 'LLC formed in Delaware' : 'Incorporated in Delaware',
      text: approved
        ? `${day(company.incorporatedAt!, true)}, file number ${company.fileNumber}`
        : rejected
          ? (formation.reason ?? '')
          : `The state is reviewing your filing. Expected by ${dayTime(formation?.decidesAt ?? now)}.`,
      state: approved ? 'done' : rejected ? 'failed' : 'now'
    },
    {
      title: 'EIN issued by the IRS',
      text: company.ein
        ? company.ein
        : approved
          ? 'Requested. It usually takes one to two business days.'
          : 'Requested once your company exists.',
      state: company.ein ? 'done' : approved ? 'now' : 'later'
    }
  ];
  const election = papers?.election;
  if (company.type === 'C Corporation' && papers?.via === 'atlas')
    stages.push({
      title: '83(b) election',
      text: election?.filedAt
        ? `Mailed to the IRS on ${day(election.filedAt, true)}.`
        : election?.missed
          ? 'The 30-day deadline has passed. The IRS grants no extensions.'
          : election?.dueAt
            ? `Sign it by ${day(election.dueAt, true)}. After that you owe income tax on your shares as they vest.`
            : 'Due within 30 days of buying your shares.',
      state: election?.filedAt ? 'done' : election?.missed ? 'failed' : election?.dueAt ? 'now' : 'later',
      action:
        election?.dueAt && !election.filedAt && !election.missed ? (
          <Button kind='primary' onClick={() => fileElection(company.id)}>
            Sign and mail the election
          </Button>
        ) : undefined
    });
  return stages;
}

const Timeline = ({ stages }: { stages: Stage[] }): React.JSX.Element => (
  <ol className='mb-9'>
    {stages.map((s, i) => (
      <li key={s.title} className='relative flex gap-4 pb-6 last:pb-0'>
        {i < stages.length - 1 && (
          <span
            className={cn(
              'absolute top-6 bottom-0 left-[11px] w-0.5',
              s.state === 'done' ? 'bg-[#675dff]' : 'bg-[#ebeef1]'
            )}
          />
        )}
        <span
          className={cn(
            'grid size-6 shrink-0 place-items-center rounded-full',
            {
              done: 'bg-[#675dff] text-white',
              now: 'bg-[#eeecff] text-[#675dff]',
              failed: 'bg-[#df1b41] text-white',
              later: 'bg-white shadow-[inset_0_0_0_2px_#d8dee4]'
            }[s.state]
          )}
        >
          {s.state === 'done' ? (
            <Check size={14} strokeWidth={3} />
          ) : s.state === 'failed' ? (
            <X size={14} strokeWidth={3} />
          ) : (
            s.state === 'now' && <Clock size={14} />
          )}
        </span>
        <div className='min-w-0 pt-0.5 text-[14px] leading-5'>
          <p className={cn('font-semibold', s.state === 'later' && 'text-[#6a7383]')}>{s.title}</p>
          <p className='text-[#596171]'>{s.text}</p>
          {s.action && <div className='mt-2.5'>{s.action}</div>}
        </div>
      </li>
    ))}
  </ol>
);

const FILED: Record<'amendment' | 'dissolution', string> = {
  amendment: 'Certificate of Amendment',
  dissolution: 'Certificate of Dissolution'
};

function documentsOf(
  company: Company,
  papers: CompanyPapers,
  filings: Filing[],
  taxes: FranchiseTax[]
): { name: string; url: string; at: number }[] {
  if (!company.incorporatedAt) return [];
  const at = company.incorporatedAt;
  const me = company.holders[0]?.name ?? '';
  return [
    ...(company.type === 'Sole Proprietorship' ? [] : [{ ...certificate(company, papers), at }]),
    ...(papers.via === 'atlas' ? [{ ...bylaws(company, papers), at }] : []),
    ...(papers.via === 'atlas' && company.type !== 'LLC' ? [{ ...stockAgreement(company), at }] : []),
    ...(company.ein ? [{ ...einLetter(company, at), at }] : []),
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
}

export default function CompanyPage({ id }: { id: string }): React.JSX.Element {
  const { go } = useNav();
  const merchant = useMerchant();
  const now = useNow(30_000);
  const { items, currentId } = companies.use((s) => ({ items: s.items, currentId: s.currentId }));
  const all = registry.use((s) => ({ filings: s.filings, papers: s.papers, taxes: s.taxes }));
  const [dialog, setDialog] = useState<'amendment' | 'dissolution' | 'correction' | null>(null);
  const company = items[id];
  if (!company) return <Empty title='We couldn’t find this company'>It may belong to another account.</Empty>;
  const papers = all.papers[id];
  const filings = Object.values(all.filings)
    .filter((f) => f.companyId === id)
    .sort((a, b) => b.submittedAt - a.submittedAt);
  const taxes = Object.values(all.taxes)
    .filter((t) => t.companyId === id)
    .sort((a, b) => b.year - a.year);
  const rejected = filings.find((f) => f.status === 'rejected');
  const pending = filings.find(
    (f) => f.status === 'pending' && f.kind !== 'formation' && f.kind !== 'trade_name'
  );
  const formation = filings.find((f) => f.kind === 'formation' || f.kind === 'trade_name');
  const documents = papers ? documentsOf(company, papers, filings, taxes) : [];
  const total = company.holders.reduce((sum, h) => sum + h.shares, 0);
  const alive = company.status === 'active' || company.status === 'delinquent';
  return (
    <>
      <div className='mb-6 flex items-start justify-between gap-3'>
        <div className='min-w-0'>
          <h1 className='text-[28px] leading-9 font-bold text-[#1a1b25]'>{company.legalName}</h1>
          <p className='mt-1.5 flex flex-wrap items-center gap-2 text-[14px] text-[#596171]'>
            <CompanyBadge company={company} /> Delaware{' '}
            {company.type === 'LLC' ? 'limited liability company' : company.type}
          </p>
        </div>
        <MoreMenu
          items={[
            currentId !== id &&
              company.status !== 'dissolved' && {
                label: 'Run this company',
                onSelect: () => companies.set((s) => void (s.currentId = id))
              },
            alive && !pending && { label: 'Change name', onSelect: () => setDialog('amendment') },
            !!company.fileNumber && {
              label: 'View public record',
              onSelect: () => openUrl(`https://corp.delaware.gov/entity/${company.fileNumber}`)
            },
            alive && 'divider',
            alive &&
              !pending && {
                label: 'Dissolve company',
                danger: true,
                onSelect: () => setDialog('dissolution')
              }
          ]}
        />
      </div>
      {rejected && (
        <Banner
          tone='red'
          title={`Delaware did not accept ${rejected.name}`}
          action={
            <Button kind='primary' onClick={() => setDialog('correction')}>
              Choose another name
            </Button>
          }
        >
          {rejected.reason}
        </Banner>
      )}
      {pending && (
        <Banner
          title={pending.kind === 'amendment' ? `Changing the name to ${pending.name}` : 'Dissolution filed'}
        >
          Submission {pending.number} is with the state. Expected by {dayTime(pending.decidesAt)}.
        </Banner>
      )}
      <div className='grid gap-x-14 @3xl/page:grid-cols-[1fr_300px]'>
        <div className='min-w-0'>
          {company.type !== 'Sole Proprietorship' && (
            <Timeline stages={stagesOf(company, papers, formation, now)} />
          )}
          <Panel title='Documents'>
            {documents.length === 0 && (
              <p className='py-3 text-[14px] text-[#6a7383]'>
                Your certificate appears here when the state has approved it.
              </p>
            )}
            {documents.map((d) => (
              <a
                key={d.name}
                href={d.url}
                download={d.name}
                className='flex items-center gap-3 border-b border-[#ebeef1] py-2.5 text-[14px] last:border-0 hover:text-[#533afd]'
              >
                <FileText size={16} className='text-[#6a7383]' />
                <span className='min-w-0 flex-1 truncate font-medium'>{d.name}</span>
                <span className='text-[#6a7383]'>{day(d.at)}</span>
                <Download size={15} className='text-[#6a7383]' />
              </a>
            ))}
          </Panel>
          {taxes.length > 0 && (
            <Panel title='Delaware taxes'>
              {taxes.map((t) => (
                <div
                  key={t.id}
                  className='flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[#ebeef1] py-3 text-[14px] last:border-0'
                >
                  <span className='min-w-0 flex-1'>
                    <span className='block font-medium'>
                      {t.type === 'LLC' ? 'Annual tax' : 'Franchise tax and annual report'} {t.year}
                    </span>
                    <span className='text-[13px] text-[#6a7383]'>
                      {t.status === 'paid'
                        ? `Paid ${day(t.paidAt!, true)}`
                        : `Due ${day(t.dueAt - 43_200_000, true)}`}
                    </span>
                  </span>
                  <span className='tabular-nums'>
                    {usd(t.status === 'paid' ? (t.paidCents ?? 0) : owedOn(t, now).totalCents)}
                  </span>
                  {t.status === 'open' && (
                    <Button
                      onClick={() => openUrl(`https://corp.delaware.gov/paytaxes?file=${company.fileNumber}`)}
                    >
                      File and pay
                    </Button>
                  )}
                </div>
              ))}
            </Panel>
          )}
        </div>
        <div>
          <Panel title='Details'>
            <Details
              stacked
              rows={[
                ['Legal name', company.legalName],
                company.fileNumber && ['Delaware file number', company.fileNumber],
                company.ein && ['EIN', company.ein],
                company.address && ['Address', company.address],
                papers &&
                  company.type !== 'Sole Proprietorship' && ['Registered agent', papers.registeredAgent],
                company.type !== 'Sole Proprietorship' &&
                  company.type !== 'LLC' && [
                    'Authorized shares',
                    company.sharesAuthorized.toLocaleString('en-US')
                  ]
              ]}
            />
          </Panel>
          <Panel title='Ownership'>
            {company.holders.map((h, i) => (
              <p key={i} className='flex justify-between gap-3 py-1.5 text-[14px]'>
                <span className='min-w-0 truncate'>{h.name}</span>
                <span className='shrink-0 text-[#596171] tabular-nums'>
                  {((h.shares / total) * 100).toFixed(1).replace(/\.0$/, '')}%
                </span>
              </p>
            ))}
          </Panel>
          {papers?.officers && company.type !== 'LLC' && (
            <Panel title='Officers and directors'>
              {papers.officers.map((line) => (
                <p key={line} className='py-1 text-[14px] leading-5'>
                  <span className='block text-[13px] text-[#6a7383]'>{line.split(': ')[0]}</span>
                  {line.split(': ')[1]}
                </p>
              ))}
            </Panel>
          )}
        </div>
      </div>
      {company.status === 'active' && company.ein && merchant?.status !== 'active' && (
        <Banner
          tone='violet'
          title='Accept payments with Stripe'
          action={<Button onClick={() => go('/account/onboarding')}>Set up payments</Button>}
        >
          Your company details are filled in already.
        </Banner>
      )}
      {dialog && (
        <ChangeDialog kind={dialog} company={company} rejected={rejected} onClose={() => setDialog(null)} />
      )}
    </>
  );
}
