import { ChevronRight, Plus } from 'lucide-react';
import { companies } from '@/world/company';
import { registry } from '../../registry/state';
import { StripeWordmark } from '../kit/card-mark';
import { Button } from '../kit/controls';
import { BackLink } from '../kit/layout';
import { A, parsePath, useNav } from '../kit/nav';
import CompanyPage, { CompanyBadge } from './company';
import Incorporate from './incorporate';

const STEPS = [
  ['Tell us about your company', 'Name, address, founders and who owns what. It takes about 15 minutes.'],
  ['We file it in Delaware', 'Most companies are approved within one business day.'],
  ['We get your EIN from the IRS', 'With it you open a bank account and accept payments.'],
  ['You buy your shares', 'We mail your 83(b) election to the IRS in time.']
];

function Companies(): React.JSX.Element {
  const { go } = useNav();
  const { items } = companies.use((s) => ({ items: s.items }));
  const { draft } = registry.use((s) => ({ draft: s.draft }));
  const mine = Object.values(items).sort((a, b) => b.filedAt - a.filedAt);
  return (
    <>
      {mine.length > 0 && (
        <section className='mb-10'>
          <div className='mb-4 flex items-center justify-between gap-3'>
            <h1 className='text-[28px] leading-9 font-bold text-[#1a1b25]'>Your companies</h1>
            <Button
              kind='primary'
              icon={<Plus size={14} strokeWidth={2.5} />}
              onClick={() => go('/atlas/start')}
            >
              {draft ? 'Continue application' : 'New company'}
            </Button>
          </div>
          <div className='rounded-lg shadow-[0_0_0_1px_#d8dee4]'>
            {mine.map((c) => (
              <button
                key={c.id}
                type='button'
                onClick={() => go(`/atlas/${c.id}`)}
                className='flex w-full items-center gap-3 border-b border-[#ebeef1] px-4 py-3.5 text-left last:border-0 hover:bg-[#f7f8fa]'
              >
                <span className='min-w-0 flex-1 text-[14px] leading-5'>
                  <span className='block truncate font-semibold'>{c.legalName}</span>
                  <span className='block truncate text-[13px] text-[#6a7383]'>
                    {c.type}
                    {c.fileNumber && `, file number ${c.fileNumber}`}
                  </span>
                </span>
                <CompanyBadge company={c} />
                <ChevronRight size={16} className='text-[#6a7383]' />
              </button>
            ))}
          </div>
        </section>
      )}
      {mine.length === 0 && (
        <section className='max-w-[640px]'>
          <h1 className='text-[32px] leading-10 font-bold tracking-[-0.01em] text-[#1a1b25]'>
            Start your company with Stripe Atlas
          </h1>
          <p className='mt-3 mb-6 text-[16px] leading-6 text-[#596171]'>
            Incorporate in Delaware, get your tax ID, issue stock to founders and be ready to charge
            customers. $500, everything included.
          </p>
          <Button kind='primary' size='large' onClick={() => go('/atlas/start')}>
            {draft ? 'Continue your application' : 'Start your company'}
          </Button>
          <ol className='mt-10 space-y-5'>
            {STEPS.map(([title, text], i) => (
              <li key={title} className='flex gap-4 text-[14px] leading-5'>
                <span className='grid size-6 shrink-0 place-items-center rounded-full bg-[#eeecff] text-[12px] font-bold text-[#533afd]'>
                  {i + 1}
                </span>
                <span>
                  <span className='block font-semibold'>{title}</span>
                  <span className='text-[#596171]'>{text}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <p className='mt-8 max-w-[640px] text-[13px] leading-5 text-[#6a7383]'>
        Would you rather file yourself? The <A to='https://corp.delaware.gov/'>Division of Corporations</A>{' '}
        accepts filings directly, also for an LLC or a sole proprietorship, and the{' '}
        <A to='https://www.irs.gov/ein'>IRS</A> issues an EIN for free.
      </p>
    </>
  );
}

export default function Atlas(): React.JSX.Element {
  const { path, go } = useNav();
  const [, id] = parsePath(path).parts;
  if (id === 'start') return <Incorporate />;
  return (
    <div className='light @container/page flex h-full flex-col bg-white font-sans text-[#353a44]'>
      <header className='flex h-14 shrink-0 items-center gap-2.5 border-b border-[#ebeef1] px-5'>
        <button
          type='button'
          aria-label='Atlas home'
          onClick={() => go('/atlas')}
          className='flex items-center gap-2 text-[18px] font-semibold text-[#1a1b25]'
        >
          <StripeWordmark width={52} /> Atlas
        </button>
        <A to='/dashboard' className='ml-auto text-[14px] font-semibold text-[#533afd]'>
          Go to Dashboard
        </A>
      </header>
      <main className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[980px] px-5 pt-8 pb-16 @3xl/page:px-10'>
          {id && <BackLink to='/atlas'>Companies</BackLink>}
          {id ? <CompanyPage key={id} id={id} /> : <Companies />}
        </div>
      </main>
    </div>
  );
}
