import { useState } from 'react';
import cn from 'clsx';
import { ChevronRight } from 'lucide-react';
import { useHoldings } from '@/world/holdings';
import { playerName } from '@/world/player';
import { usd } from '@/world/money';
import { timeAgo } from '@/ui/format';
import { onMarket, percent, priceOf, usePursuits } from '../../deals/state';
import { HouseContext, houseStyle, Btn, Card } from '../deals/look';
import { DealRoom, stageName } from '../deals/room';
import { useTop } from '../deals/use-top';
import { Sale } from '../deals/sale';
import { Approach } from './approach';
import type { SurfaceProps } from '@/contracts/module';

const STYLE = { ...houseStyle('vale'), fontFamily: '"Source Sans 3 Variable", sans-serif' };
const SERIF = { fontFamily: 'Georgia, "Times New Roman", serif' };
const NAV = [
  { path: '/', name: 'Deals' },
  { path: '/new', name: 'New approach' },
  { path: '/holdings', name: 'Holdings' },
  { path: '/company', name: 'Your company' }
];

/** Fairbairn Vale, the adviser that keeps the deal rooms for stakes and takeovers of larger companies. */
export default function DealRooms({ path, navigate }: SurfaceProps): React.JSX.Element {
  const top = useTop<HTMLDivElement>(path);
  const [route, query = ''] = path.split('?');
  const [area = '', id = ''] = route.split('#')[0].split('/').filter(Boolean);
  const deals = usePursuits().filter((p) => !onMarket(p));
  const deal = area === 'deals' ? deals.find((p) => p.id === id) : undefined;
  const active = !area || area === 'deals' ? '/' : `/${area}`;
  return (
    <HouseContext.Provider value='vale'>
      <div style={STYLE} className='@container flex min-h-full flex-col bg-white text-(--d-body)'>
        <header ref={top} className='bg-(--d-head) text-white'>
          <div className='mx-auto flex h-[72px] max-w-[1200px] items-center justify-between gap-6 px-5 @3xl:px-10'>
            <button
              type='button'
              onClick={() => navigate('/')}
              style={SERIF}
              className='text-[23px] leading-7 whitespace-nowrap'
            >
              Fairbairn Vale
            </button>
            <span className='truncate text-[14px] text-white/70'>{playerName()}</span>
          </div>
          <nav className='mx-auto flex max-w-[1200px] gap-7 overflow-x-auto px-5 @3xl:px-10'>
            {NAV.map((n) => (
              <button
                key={n.path}
                type='button'
                aria-current={active === n.path ? 'page' : undefined}
                onClick={() => navigate(n.path)}
                className={cn(
                  'h-11 shrink-0 border-b-2 text-[15px]',
                  active === n.path
                    ? 'border-white font-semibold'
                    : 'border-transparent text-white/70 hover:text-white'
                )}
              >
                {n.name}
              </button>
            ))}
          </nav>
        </header>
        <main className='mx-auto w-full max-w-[1200px] flex-1 px-5 py-8 @3xl:px-10 @3xl:py-11'>
          {deal ? (
            <DealRoom deal={deal} />
          ) : area === 'new' ? (
            <Approach
              key={query}
              company={new URLSearchParams(query).get('company') ?? ''}
              buyer={new URLSearchParams(query).get('for')}
              navigate={navigate}
            />
          ) : area === 'holdings' ? (
            <Holdings navigate={navigate} />
          ) : area === 'company' ? (
            <>
              <Head>Your company</Head>
              <div className='max-w-[820px]'>
                <Sale />
              </div>
            </>
          ) : area && area !== 'deals' ? (
            <>
              <Head>This page does not exist</Head>
              <Btn onClick={() => navigate('/')}>Back to your deals</Btn>
            </>
          ) : (
            <List navigate={navigate} deals={deals} />
          )}
        </main>
        <footer className='border-t border-(--d-line) px-5 py-5 text-center text-[13px] text-(--d-muted)'>
          Fairbairn Vale is an invented adviser. Nothing here reaches a real company.
        </footer>
      </div>
    </HouseContext.Provider>
  );
}

export const Head = ({ children }: { children: string }): React.JSX.Element => (
  <h1
    style={SERIF}
    className='mb-7 text-[32px] leading-10 text-(--d-ink) @3xl:text-[40px] @3xl:leading-[48px]'
  >
    {children}
  </h1>
);

function List({
  deals,
  navigate
}: { deals: ReturnType<typeof usePursuits> } & Pick<SurfaceProps, 'navigate'>): React.JSX.Element {
  const sorted = deals
    .slice()
    .sort((a, b) => Number(a.stage === 'over') - Number(b.stage === 'over') || b.movedAt - a.movedAt);
  if (!sorted.length)
    return (
      <>
        <Head>Buy a company, or a part of one</Head>
        <p className='max-w-[620px] text-[17px] leading-7'>
          Write to the owners of any company, listed or private. They decide whether they answer, what they
          want and whether they let you see their books. We keep letters, documents, financing and approvals
          in one place until the shares are yours.
        </p>
        <Btn className='mt-8' onClick={() => navigate('/new')}>
          Start an approach
        </Btn>
      </>
    );
  return (
    <>
      <div className='flex flex-wrap items-start justify-between gap-4'>
        <Head>Your deals</Head>
        <Btn onClick={() => navigate('/new')}>New approach</Btn>
      </div>
      <ul className='divide-y divide-(--d-line) border-y border-(--d-line)'>
        {sorted.map((p) => {
          const price = priceOf(p);
          return (
            <li key={p.id}>
              <button
                type='button'
                onClick={() => navigate(`/deals/${p.id}`)}
                className='flex w-full items-center gap-5 py-5 text-left hover:bg-(--d-tint) @3xl:px-3'
              >
                <span className='min-w-0 flex-1'>
                  <b
                    className={cn(
                      'block truncate text-[18px] leading-6',
                      p.stage === 'over' ? 'text-(--d-muted)' : 'text-(--d-ink)'
                    )}
                  >
                    {p.name}
                  </b>
                  <span className='mt-1 block text-[14px] leading-5 text-(--d-muted)'>
                    {p.buyer ? `For ${p.buyer.name}, ` : ''}
                    {percent(p.share)}
                    {price ? ` for ${usd(price, { compact: price >= 1e8 })}` : ''} · {timeAgo(p.movedAt)}
                  </span>
                </span>
                <span className='text-right text-[14px] font-semibold text-(--d-accent)'>{stageName(p)}</span>
                <ChevronRight size={18} className='shrink-0 text-(--d-muted)' />
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Holdings({ navigate }: Pick<SurfaceProps, 'navigate'>): React.JSX.Element {
  const all = useHoldings()
    .filter(({ share, parent }) => share > 0 || parent)
    .toSorted((a, b) => b.costCents - a.costCents);
  const [open, setOpen] = useState('');
  return (
    <>
      <Head>Holdings</Head>
      {!all.length && <p>You own no part of any company yet.</p>}
      <div className='space-y-3'>
        {all.map((h) => (
          <Card key={h.companyId}>
            <button
              type='button'
              aria-expanded={open === h.companyId}
              onClick={() => setOpen(open === h.companyId ? '' : h.companyId)}
              className='flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-2 text-left'
            >
              <b className='text-[18px] text-(--d-ink)'>{h.name}</b>
              <span className='text-[15px]'>
                {h.parent
                  ? `${h.parent.name} owns ${percent(h.parent.share)}`
                  : `${percent(h.share)}${h.control ? ', you control it' : ''}`}
              </span>
            </button>
            {open === h.companyId && (
              <div className='mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-(--d-line) pt-4 text-[14px] leading-6'>
                <div>
                  {h.shares ? (
                    <p>
                      {h.shares.toLocaleString('en-US', { maximumFractionDigits: 2 })} shares
                      {h.ticker ? ` of ${h.ticker}` : ''}
                    </p>
                  ) : null}
                  <p>
                    Paid {usd(h.costCents)}, since{' '}
                    {new Date(h.since).toLocaleDateString('en-US', {
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric'
                    })}
                  </p>
                  {h.domain && <p className='text-(--d-muted)'>{h.domain}</p>}
                </div>
                {!h.parent && h.share < 0.999 && !h.companyId.startsWith('founder:') && (
                  <Btn
                    tone='line'
                    onClick={() => navigate(`/new?company=${encodeURIComponent(h.companyId)}`)}
                  >
                    Buy more
                  </Btn>
                )}
              </div>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
