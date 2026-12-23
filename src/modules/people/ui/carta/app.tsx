import { useState } from 'react';
import cn from 'clsx';
import { Check, Mail } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { Donut } from '@/ui/charts';
import { Menu } from '@/ui/menu';
import { shortDate, timeAgo } from '@/ui/format';
import { signOut, useAccount } from '@/world/accounts';
import { actors } from '@/world/actors';
import { useAgreement } from '@/world/agreements';
import { useCompany } from '@/world/company';
import { authorized, fullyDiluted, priceRound } from '../../engine/captable';
import { investable, stepsOf } from '../../engine/investors';
import { funding, investors, members } from '../../engine/state';
import { usd } from '../../engine/words';
import { SignIn } from '../gusto/entry';
import {
  amount,
  Btn,
  Card,
  Facts,
  full,
  GustoNav,
  Input,
  look,
  Note,
  Nothing,
  Page,
  Pill,
  Title
} from '../gusto/kit';
import { Table } from '../gusto/pay';
import tint from './carta.module.css';
import type { Company } from '@/contracts/company';
import type { SurfaceProps } from '@/contracts/module';
import type { Deal } from '../../engine/types';

const SERVICE = 'carta';
const Mark = (): React.JSX.Element => (
  <span aria-label='Carta' className='text-[27px] leading-none font-semibold tracking-[-0.05em]'>
    carta
  </span>
);
const PAGES = [
  ['/cap-table', 'Cap table'],
  ['/fundraising', 'Fundraising'],
  ['/scenario', 'Scenario modeling'],
  ['/investors', 'Investor relations']
] as const;

/** app.carta.com: who owns the company, and what the next round would do to that. */
/** The open tab is seen as a whole on a narrow phone. Only the row moves, never the page. */
const intoView = (tab: HTMLButtonElement | null): void => {
  const row = tab?.parentElement;
  if (tab && row) row.scrollLeft = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
};

export default function Carta({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const account = useAccount(SERVICE);
  const company = useCompany();
  const at = PAGES.find(([to]) => path.startsWith(to))?.[0] ?? '/cap-table';
  const why = company ? investable() : null;
  return (
    <GustoNav.Provider value={{ path, navigate, back }}>
      <div className={cn(look.root, tint.root, '@container flex h-full flex-col overflow-hidden bg-white')}>
        {!account ? (
          <SignIn
            service={SERVICE}
            name='Carta'
            mark={<Mark />}
            known={false}
            headline='Know who owns your company'
            text='Create an account to manage your cap table, SAFEs and priced rounds.'
          />
        ) : (
          <>
            <header className='flex h-14 shrink-0 items-center gap-4 border-b border-(--g-line) px-4 @4xl:px-8'>
              <Mark />
              <span className='min-w-0 flex-1 truncate border-l border-(--g-line) pl-4 text-[14px] font-medium'>
                {company?.legalName}
              </span>
              <Menu
                align='end'
                trigger={
                  <button type='button' aria-label='Account' className='rounded-full'>
                    <Avatar name={account.displayName} src={account.avatarUrl} size={32} />
                  </button>
                }
                items={[{ label: 'Sign out', onSelect: () => signOut(SERVICE) }]}
              />
            </header>
            {!company ? (
              <Page title='Your company comes first'>
                <Nothing
                  title='There are no shares yet'
                  text='Shares exist once your company is incorporated. Found a Delaware corporation (Inc.) for that.'
                >
                  <Btn onClick={() => openApp('company')}>Start a company</Btn>
                </Nothing>
              </Page>
            ) : (
              <>
                <nav
                  aria-label='Main'
                  className='flex shrink-0 gap-6 overflow-x-auto border-b border-(--g-line) px-4 [scrollbar-width:none] @4xl:px-8'
                >
                  {PAGES.map(([to, label]) => (
                    <button
                      key={to}
                      ref={at === to ? intoView : undefined}
                      type='button'
                      aria-current={at === to ? 'page' : undefined}
                      onClick={() => navigate(to)}
                      className={cn(
                        '-mb-px h-12 shrink-0 border-b-2 text-[14px] font-medium',
                        at === to ? 'border-black' : 'border-transparent text-(--g-soft) hover:text-black'
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </nav>
                <main key={at} className='min-h-0 flex-1 overflow-y-auto'>
                  {why && at !== '/cap-table' ? (
                    <Page title='Fundraising'>
                      <Nothing
                        title='Nobody can invest yet'
                        text={`${why.charAt(0).toUpperCase()}${why.slice(1)}.`}
                      />
                    </Page>
                  ) : at === '/fundraising' ? (
                    <Fundraising />
                  ) : at === '/scenario' ? (
                    <Scenario company={company} />
                  ) : at === '/investors' ? (
                    <Relations company={company} />
                  ) : (
                    <CapTable company={company} />
                  )}
                </main>
              </>
            )}
          </>
        )}
      </div>
    </GustoNav.Provider>
  );
}

const CLASS = { common: 'Common', preferred: 'Preferred', option: 'Options', safe: 'SAFE' };
const COLORS = { common: '#1f5fd0', preferred: '#12397f', option: '#8fb1ee', safe: '#c5c9cf' };
const count = (n: number): string => Math.round(n).toLocaleString('en-US');
const percent = (part: number): string => `${(part * 100).toFixed(part > 0 && part < 0.0001 ? 4 : 2)}%`;

/** One row per name and class: a holder may have got shares on several occasions. */
function merged(holders: Company['holders']): Company['holders'] {
  const out = new Map<string, Company['holders'][number]>();
  for (const h of holders) {
    const key = `${h.name}|${h.class}`;
    const known = out.get(key);
    out.set(
      key,
      known
        ? {
            ...known,
            shares: known.shares + h.shares,
            investedCents: (known.investedCents ?? 0) + (h.investedCents ?? 0) || undefined
          }
        : h
    );
  }
  return [...out.values()].sort((a, b) => b.shares - a.shares);
}

function CapTable({ company }: { company: Company }): React.JSX.Element {
  const { safes } = funding.use();
  const all = fullyDiluted(company.holders);
  const rows = merged(company.holders.filter((h) => h.class !== 'safe'));
  const raised = company.holders.reduce((sum, h) => sum + (h.investedCents ?? 0), 0);
  const paid = rows.reduce((sum, h) => sum + (h.investedCents ?? 0), 0);
  return (
    <Page wide title='Cap table'>
      <div className='grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_360px]'>
        <Card className='p-5'>
          {all > 0 ? (
            <Donut
              label='Ownership by class'
              data={(['common', 'preferred', 'option'] as const).map((kind) => ({
                label: CLASS[kind],
                color: COLORS[kind],
                value: rows.filter((h) => h.class === kind).reduce((sum, h) => sum + h.shares, 0)
              }))}
              format={count}
            >
              <span className='text-[13px] text-(--g-soft)'>{(all / 1e6).toFixed(1)}M shares</span>
            </Donut>
          ) : (
            <p className='text-[15px] text-(--g-soft)'>No shares have been issued.</p>
          )}
        </Card>
        <Card className='px-5 py-1'>
          <Facts
            rows={[
              ['Fully diluted', count(all)],
              ['Authorized', count(authorized(company))],
              ['Total raised', usd(raised)],
              [
                'Last valuation',
                company.valuationCents ? usd(company.valuationCents, { compact: true }) : 'None yet'
              ]
            ]}
          />
        </Card>
      </div>
      <Title>Stakeholders</Title>
      <div className='overflow-x-auto'>
        <Table
          head={['Name', 'Class', 'Shares', 'Fully diluted', 'Invested']}
          rows={rows.map((h) => [
            h.name,
            CLASS[h.class],
            count(h.shares),
            percent(all ? h.shares / all : 0),
            h.investedCents ? usd(h.investedCents) : ''
          ])}
          foot={['Total', '', count(all), all ? '100.00%' : '', paid ? usd(paid) : '']}
        />
      </div>
      {safes.length > 0 && (
        <>
          <Title>SAFEs</Title>
          <div className='overflow-x-auto'>
            <Table
              head={['Investor', 'Amount', 'Valuation cap', 'Discount', 'At the cap']}
              rows={safes.map((s) => [
                s.holder,
                usd(s.investedCents),
                s.capCents ? usd(s.capCents, { compact: true }) : 'None',
                s.discount ? `${Math.round(s.discount * 100)}%` : 'None',
                s.capCents ? percent(s.investedCents / s.capCents) : 'Open'
              ])}
            />
          </div>
          <p className='mt-2 text-[14px] text-(--g-soft)'>
            They become preferred shares in the next priced round.
          </p>
        </>
      )}
    </Page>
  );
}

const DEAL: Record<Deal['status'], [string, 'blue' | 'warn' | 'good' | 'plain']> = {
  offered: ['Waiting for you', 'blue'],
  signed: ['Closing', 'warn'],
  closed: ['Closed', 'good'],
  dead: ['Did not happen', 'plain']
};
function Fundraising(): React.JSX.Element {
  const deals = funding.use((s) => [...s.deals].reverse());
  members.use();
  actors.use();
  const talking = investors().filter(
    ({ member }) => member.investor!.status === 'talking' || member.investor!.status === 'offered'
  );
  return (
    <Page
      title='Fundraising'
      action={
        <Btn onClick={() => openApp('linkedin', '/search/results/people?keywords=investor')}>
          Find investors
        </Btn>
      }
    >
      <Title>Deals</Title>
      {!deals.length && (
        <Nothing
          title='No offers yet'
          text='Write to investors on LinkedIn or by email: what you build, who pays for it and what you need. Whoever is convinced sends papers, and they show up here.'
        />
      )}
      <div className='space-y-4'>
        {deals.map((deal) => (
          <DealCard key={deal.id} deal={deal} />
        ))}
      </div>
      {talking.length > 0 && (
        <>
          <Title>In conversation</Title>
          <ul className='divide-y divide-(--g-line) border-y border-(--g-line)'>
            {talking.map(({ actor, member }) => (
              <li key={actor.id} className='flex items-center gap-3 py-3 text-[15px] leading-5'>
                <Avatar name={actor.name} src={actor.avatarUrl} size={40} />
                <span className='min-w-0 flex-1'>
                  <b className='block font-semibold'>{actor.name}</b>
                  <span className='text-[14px] text-(--g-soft)'>
                    {member.investor!.firm} · {usd(member.investor!.minCents, { compact: true })} to{' '}
                    {usd(member.investor!.maxCents, { compact: true })}
                  </span>
                </span>
                <Btn look='line' onClick={() => openApp('linkedin', `/messaging/${actor.id}`)}>
                  Message
                </Btn>
              </li>
            ))}
          </ul>
        </>
      )}
    </Page>
  );
}
function DealCard({ deal }: { deal: Deal }): React.JSX.Element {
  const [word, tone] = DEAL[deal.status];
  const steps = stepsOf(deal);
  return (
    <Card className='p-5'>
      <div className='flex items-start justify-between gap-3'>
        <div>
          <h3 className='text-[17px] leading-6 font-semibold'>{deal.investorName}</h3>
          <p className='text-[15px] leading-6 text-(--g-soft)'>
            {usd(deal.investCents)} {deal.kind === 'safe' ? 'through a SAFE' : 'priced round'}
          </p>
        </div>
        <Pill tone={tone}>{word}</Pill>
      </div>
      <Facts
        rows={[
          deal.capCents !== undefined && ['Valuation cap', usd(deal.capCents)],
          !!deal.discount && ['Discount', `${Math.round(deal.discount * 100)}%`],
          deal.preMoneyCents !== undefined && ['Pre-money valuation', usd(deal.preMoneyCents)],
          deal.preMoneyCents !== undefined && [
            'They would own',
            percent(deal.investCents / (deal.preMoneyCents + deal.investCents))
          ],
          !!deal.optionPool && ['Option pool after the round', percent(deal.optionPool)],
          !!deal.boardSeat && ['Board seat', 'One'],
          !!deal.conditions && ['Conditions', deal.conditions]
        ]}
      />
      {(deal.status === 'signed' || deal.status === 'closed') && (
        <ol className='mt-2 space-y-2 text-[14px] leading-5'>
          {steps.map((step) => {
            const done = deal.paperwork.find(({ text }) => text === step);
            return (
              <li key={step} className={cn('flex items-center gap-2.5', !done && 'text-(--g-soft)')}>
                <span
                  className={cn(
                    'grid size-5 place-items-center rounded-full border',
                    done ? 'border-(--g-teal) bg-(--g-teal) text-white' : 'border-(--g-edge)'
                  )}
                >
                  {done && <Check size={14} strokeWidth={3} />}
                </span>
                <span className='flex-1'>{step}</span>
                {done && <span className='text-(--g-soft)'>{shortDate(done.at)}</span>}
              </li>
            );
          })}
        </ol>
      )}
      {deal.status === 'signed' && deal.held && (
        <p className='mt-3 text-[14px] leading-5 text-(--g-soft)'>
          On hold since {shortDate(deal.held.at)}: {deal.held.because}
        </p>
      )}
      <Btn
        look={deal.status === 'offered' ? 'fill' : 'line'}
        className='mt-4'
        onClick={() => openApp('docusign', `/agreements/${deal.agreementId}`)}
      >
        {deal.status === 'offered' ? 'Read and sign' : 'Documents'}
      </Btn>
    </Card>
  );
}

/** What a round would do to everybody, before anybody signs. */
function Scenario({ company }: { company: Company }): React.JSX.Element {
  const { safes, paid } = funding.use();
  const [raise, setRaise] = useState('2,000,000');
  const [pre, setPre] = useState(
    String(Math.round((company.valuationCents ?? 800_000_000) / 100).toLocaleString('en-US'))
  );
  const [pool, setPool] = useState('10');
  const investedCents = amount(raise);
  const preMoneyCents = amount(pre);
  const optionPool = Math.min(0.4, (Number(pool) || 0) / 100);
  const ready = investedCents > 0 && preMoneyCents > 0;
  const round = ready
    ? priceRound(company.holders, safes, {
        investor: 'New investor',
        investedCents,
        preMoneyCents,
        optionPool,
        protectedPrices: paid
      })
    : null;
  const before = fullyDiluted(company.holders);
  const after = round ? fullyDiluted(round.holders) : 0;
  const sums = (list: Company['holders']): Map<string, number> => {
    const out = new Map<string, number>();
    for (const h of list) out.set(h.name, (out.get(h.name) ?? 0) + h.shares);
    return out;
  };
  const was = sums(company.holders);
  const will = sums(round?.holders ?? []);
  return (
    <Page wide title='Scenario modeling' text='Try a priced round. Nothing here changes your company.'>
      <div className='grid gap-4 @2xl:grid-cols-3'>
        <Input
          label='New money ($)'
          inputMode='numeric'
          value={raise}
          onChange={({ target }) => setRaise(target.value)}
        />
        <Input
          label='Pre-money valuation ($)'
          inputMode='numeric'
          value={pre}
          onChange={({ target }) => setPre(target.value)}
        />
        <Input
          label='Option pool after the round (%)'
          inputMode='decimal'
          value={pool}
          onChange={({ target }) => setPool(target.value)}
        />
      </div>
      {round ? (
        <>
          <Card className='mt-5 px-5 py-1'>
            <Facts
              rows={[
                ['Price per share', `$${(round.priceCents / 100).toFixed(4)}`],
                ['Post-money valuation', full(round.postMoneyCents).replace('.00', '')],
                safes.length > 0 && [
                  'SAFEs become',
                  `${count(Object.values(round.safeShares).reduce((a, b) => a + b, 0))} preferred shares`
                ]
              ]}
            />
          </Card>
          {round.downRound && (
            <div className='mt-4'>
              <Note tone='warn'>
                This is a down round: the price is below what earlier investors paid. They get extra shares to
                make up for it, and the founders carry most of that.
              </Note>
            </div>
          )}
          <Title>Ownership</Title>
          <div className='overflow-x-auto'>
            <Table
              head={['Name', 'Today', 'After', 'Change', 'Worth after']}
              rows={[...will]
                .sort((a, b) => b[1] - a[1])
                .map(([name, shares]) => {
                  const old = before ? (was.get(name) ?? 0) / before : 0;
                  const now = shares / after;
                  return [
                    name,
                    was.get(name) ? percent(old) : '',
                    percent(now),
                    was.get(name) ? `${((now - old) * 100).toFixed(2)} pts` : 'New',
                    usd(Math.round(shares * round.priceCents), { compact: true })
                  ];
                })}
            />
          </div>
        </>
      ) : (
        <p role='alert' className='mt-5 text-[15px] text-(--g-red)'>
          Enter an amount and a valuation.
        </p>
      )}
    </Page>
  );
}

/** Those who have invested expect to hear from the founder every month. */
function Relations({ company }: { company: Company }): React.JSX.Element {
  members.use();
  actors.use();
  const now = useNow(MINUTE);
  const list = investors().filter(({ member }) => member.investor!.status === 'invested');
  const month = new Date(now).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const write = (): void => {
    const to = list
      .map(({ actor }) => actor.handles.email)
      .filter(Boolean)
      .join(',');
    openApp(
      'gmail',
      `/compose?to=${encodeURIComponent(to)}&subject=${encodeURIComponent(`${company.name}: update for ${month}`)}&body=${encodeURIComponent('Highlights\n\n\nNumbers\nCash in the bank: \nRevenue: \nRunway: \n\nWhere I need help\n\n')}`
    );
  };
  if (!list.length)
    return (
      <Page title='Investor relations'>
        <Nothing
          title='Nobody has invested yet'
          text='Your investors appear here, with the date they last heard from you.'
        />
      </Page>
    );
  return (
    <Page
      title='Investor relations'
      text='Send an update every month. People who hear nothing get nervous.'
      action={
        <Btn onClick={write}>
          <Mail size={18} /> Write the {month.split(' ')[0]} update
        </Btn>
      }
    >
      <Consents company={company} />
      <ul className='divide-y divide-(--g-line) border-y border-(--g-line)'>
        {list.map(({ actor, member }) => {
          const heard = member.investor!.updatedAt;
          const late = now - (heard ?? 0) > 33 * 86_400_000;
          return (
            <li key={actor.id} className='flex flex-wrap items-center gap-3 py-3.5 text-[15px] leading-5'>
              <Avatar name={actor.name} src={actor.avatarUrl} size={40} />
              <span className='min-w-0 flex-1 basis-52'>
                <b className='block font-semibold'>{actor.name}</b>
                <span className='text-[14px] text-(--g-soft)'>
                  {member.investor!.firm} · {usd(member.investor!.investedCents ?? 0)}
                </span>
              </span>
              <Pill tone={late ? 'warn' : 'good'}>
                {heard ? `Heard from you ${timeAgo(heard, { style: 'long', now })}` : 'Never heard from you'}
              </Pill>
            </li>
          );
        })}
      </ul>
    </Page>
  );
}

/** The whole company is to be sold: who still has to sign, and who will not. */
function Consents({ company }: { company: Company }): React.JSX.Element | null {
  const sale = funding.use((s) => s).sales.findLast((s) => s.companyId === company.id);
  const status = useAgreement(sale?.agreementId ?? '')?.status;
  if (!sale || (status !== 'offered' && status !== 'signed')) return null;
  return (
    <Card className='mb-8 px-5 py-4'>
      <h2 className='text-[18px] font-semibold'>Consent to the sale</h2>
      <p className='mt-1 text-[14px] text-(--g-soft)'>
        {sale.buyer} buys {company.name} for {usd(sale.cents)}. Preferred stockholders have to agree before
        the shares change hands.
      </p>
      <ul className='mt-3 divide-y divide-(--g-line) border-t border-(--g-line)'>
        {sale.votes.map((v) => (
          <li key={v.investorId} className='flex flex-wrap items-start gap-3 py-3 text-[15px] leading-5'>
            <span className='min-w-0 flex-1 basis-52'>
              <b className='block font-semibold'>{v.name}</b>
              {v.why && <span className='text-[14px] text-(--g-soft)'>{v.why}</span>}
            </span>
            <Pill tone={v.answer === 'yes' ? 'good' : v.answer === 'no' ? 'bad' : 'warn'}>
              {v.answer === 'yes' ? 'Signed' : v.answer === 'no' ? 'Refused' : 'Awaiting signature'}
            </Pill>
          </li>
        ))}
      </ul>
    </Card>
  );
}
