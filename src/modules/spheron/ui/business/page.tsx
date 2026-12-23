import { useState } from 'react';
import { BadgeCheck, X } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { mailTo } from './contact';
import { usd } from '@/world/money';
import { changeFile, isApproved, missing, useFile } from '@/world/account-desk/files';
import { reservations, spheronActor, unpaidStep } from '../../engine/reserve';
import { Badge, IconButton, Note, Outline, Primary } from '../kit/controls';
import { Caps, PageHead, Panel, SectionHead } from '../kit/panel';
import { day } from '../labels';
import { Clusters } from './clusters';
import { Invoices, Pay } from './invoices';
import { OrderForm } from './order';
import { Papers } from './papers';
import type { CustomerFile, CustomerInvoice } from '@/contracts/account-desk';
import type { ReactNode } from 'react';

const STATUS: Record<
  CustomerFile['status'],
  { label: string; tone: 'grey' | 'blue' | 'green' | 'amber' | 'red' }
> = {
  open: { label: 'Not verified', tone: 'amber' },
  review: { label: 'In review', tone: 'blue' },
  approved: { label: 'Verified', tone: 'green' },
  declined: { label: 'Declined', tone: 'red' },
  frozen: { label: 'On hold', tone: 'red' },
  closed: { label: 'Closed', tone: 'grey' }
};

const REQUEST: Partial<typeof STATUS> = {
  open: { label: 'New request', tone: 'amber' },
  review: { label: 'Request in review', tone: 'blue' },
  declined: { label: 'Request declined', tone: 'red' }
};

const Fact = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <div className='min-w-0'>
    <Caps>{label}</Caps>
    <p className='mt-1 text-[14px] break-words'>{children}</p>
  </div>
);

function nextStep(file: CustomerFile, contract: boolean): string {
  const left = missing(file).filter(({ kind }) => kind !== 'money').length;
  if (file.reason && file.status !== 'open') return file.reason;
  if (file.status === 'review') return 'Everything has arrived. Our team is checking it.';
  if (contract) return 'Your contract is ready to sign.';
  if (left) return `${left} ${left === 1 ? 'item is' : 'items are'} still missing.`;
  return file.requirements.length ? 'Everything has arrived.' : 'Our team answers by email.';
}

/** Everything a business settles with Spheron: verification, reserved clusters, their invoices and who looks after it. */
export function Business({ go }: { go: (to: string) => void }): React.JSX.Element {
  const now = useNow(MINUTE);
  const actorId = spheronActor();
  const file = useFile(actorId);
  const { items } = reservations.use((s) => ({ items: s.items }));
  const [asking, setAsking] = useState(false);
  const [paying, setPaying] = useState<CustomerInvoice | null>(null);
  const all = Object.values(items);
  const notices = file?.notices.filter(({ dismissed, until }) => !dismissed && (!until || until > now)) ?? [];
  const terms = file?.terms.filter(({ until }) => !until || until > now) ?? [];
  // Being a verified customer stays while a new request is still looked at.
  const status = STATUS[isApproved(file) ? 'approved' : (file?.status ?? 'open')];
  const asked = file && isApproved(file) && file.status !== 'approved' ? REQUEST[file.status] : undefined;
  const late = file?.invoices.find(
    ({ status, kind, dueAt }) => status === 'open' && kind === 'invoice' && dueAt < now
  );
  const cluster = late?.ref ? items[late.ref.split(':')[1]] : undefined;
  const next = late && cluster && unpaidStep(cluster, late);
  let step = 0;
  const number = (): string => String(++step).padStart(2, '0');
  return (
    <>
      <PageHead title='Business' hint='Verification, reserved clusters and invoices.' />
      {notices.map((notice) => (
        <Note key={notice.id} tone={notice.tone === 'warning' ? 'amber' : 'blue'} className='mt-5'>
          <span className='flex items-start gap-3'>
            <span className='flex-1 text-[13px]'>{notice.text}</span>
            <IconButton
              label='Close'
              onClick={() =>
                actorId &&
                changeFile(actorId, (f) => {
                  for (const one of f.notices) if (one.id === notice.id) one.dismissed = true;
                })
              }
            >
              <X size={14} />
            </IconButton>
          </span>
        </Note>
      ))}
      {late && (
        <Note tone='red' className='mt-5'>
          <span className='flex flex-wrap items-center gap-3'>
            <span className='min-w-0 flex-1 basis-48 text-[13px]'>
              Invoice {late.number} over {usd(late.amountCents)} was due on {day(late.dueAt)}.
              {next && ` Without a payment your cluster is ${next.what} on ${day(next.at)}.`}
            </span>
            <Primary icon={null} onClick={() => setPaying(late)}>
              Pay now
            </Primary>
          </span>
        </Note>
      )}
      {paying && file && <Pay invoice={paying} actorId={file.actorId} onClose={() => setPaying(null)} />}
      <Panel tone='balance' fill='balance' cut={17} className='mt-7 p-6'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <span className='flex items-center gap-2'>
            <BadgeCheck aria-hidden size={18} />
            <Caps className='text-[11px]'>Business verification</Caps>
          </span>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        <p className='mt-4 font-mono text-[20px] leading-7'>{file?.subject ?? 'Reserve a whole cluster'}</p>
        {asked && (
          <Badge tone={asked.tone} className='mt-2'>
            {asked.label}
          </Badge>
        )}
        <p className='mt-1.5 text-[14px] leading-6 text-(--soft)'>
          {file
            ? nextStep(
                file,
                all.some((r) => r.status === 'contract')
              )
            : 'From 64 GPUs for one month or longer, at a price below the hourly one.'}
        </p>
        {file && (
          <div className='mt-5 grid grid-cols-2 gap-4 border-t border-(--hair) pt-4 @2xl:grid-cols-4'>
            <Fact label='Customer'>{file.holder}</Fact>
            <Fact label='Number'>{file.number}</Fact>
            <Fact label='Contact'>
              {file.contact ? `${file.contact.name}, ${file.contact.role}` : 'Spheron team'}
            </Fact>
            {file.status === 'review' && file.review ? (
              <Fact label='Answer by'>{day(file.review.dueAt)}</Fact>
            ) : (
              <Fact label={isApproved(file) ? 'Verified' : file.decidedAt ? 'Decided' : 'Opened'}>
                {day((isApproved(file) && file.approvedAt) || (file.decidedAt ?? file.openedAt))}
              </Fact>
            )}
          </div>
        )}
        <div className='mt-5 flex flex-wrap gap-2.5'>
          <Primary icon={null} onClick={() => setAsking(true)}>
            {all.length || file ? 'Request a cluster' : 'Get started'}
          </Primary>
          {file && (
            <Outline className='h-9' onClick={() => mailTo(file)}>
              Email us
            </Outline>
          )}
        </div>
      </Panel>
      {all.length > 0 && (
        <section className='mt-9 grid gap-4'>
          <SectionHead number={number()} title='Clusters' hint='' />
          <Clusters items={items} go={go} />
        </section>
      )}
      {!!file?.invoices.length && (
        <section className='mt-9 grid gap-4'>
          <SectionHead number={number()} title='Invoices' hint='' />
          <Invoices file={file} />
        </section>
      )}
      {!!file?.requirements.length && (
        <section className='mt-9 grid gap-4'>
          <SectionHead number={number()} title='Documents' hint='Upload here or reply to our email' />
          <Papers file={file} />
        </section>
      )}
      {terms.length > 0 && (
        <section className='mt-9 grid gap-4'>
          <SectionHead number={number()} title='Your terms' hint='' />
          <Panel className='p-5'>
            <dl className='divide-y divide-(--hair)'>
              {terms.map(({ label, value, until }) => (
                <div
                  key={label}
                  className='flex flex-wrap justify-between gap-x-6 gap-y-1 py-2.5 text-[13px]'
                >
                  <dt className='text-(--muted)'>{label}</dt>
                  <dd className='font-mono'>
                    {value}
                    {until ? `, until ${day(until)}` : ''}
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        </section>
      )}
      {!!file?.log.length && (
        <section className='mt-9 grid gap-4'>
          <SectionHead number={number()} title='History' hint='' />
          <ol className='grid gap-2.5'>
            {file.log
              .slice(-12)
              .reverse()
              .map(({ at, by, text }, i) => (
                <li key={i} className='flex gap-4 text-[13px]'>
                  <span className='w-24 shrink-0 font-mono text-[11px] leading-5 text-(--muted)'>
                    {day(at)}
                  </span>
                  <span className='min-w-0'>
                    {by === 'player' ? 'You: ' : ''}
                    {text}
                  </span>
                </li>
              ))}
          </ol>
        </section>
      )}
      {asking && <OrderForm onClose={() => setAsking(false)} />}
    </>
  );
}
