import { useState } from 'react';
import { ArrowLeft, Lock } from 'lucide-react';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { getActor } from '@/world/actors';
import { Avatar } from '@/ui/avatar';
import { count, timeAgo } from '@/ui/format';
import { listings, publicText, setListing } from '../../deals/listings';
import { refusedLately, startPursuit, usePursuits } from '../../deals/state';
import { say } from '../../deals/talk';
import { Area, Btn, Card, Chip, Fact, Label } from '../deals/look';
import { stageName } from '../deals/room';
import { useBuyer, WhoBuys } from '../deals/who-buys';
import type { Listing } from '../../deals/listings';

export function ListingPage({
  id,
  navigate
}: {
  id: string;
  navigate: (path: string) => void;
}): React.JSX.Element {
  const l = listings.use((s) => s.items[id]);
  if (!l)
    return (
      <div>
        <h1 className='mb-3 text-[28px] font-bold text-[#25224a]'>This listing is gone</h1>
        <Btn onClick={() => navigate('/')}>Back to the marketplace</Btn>
      </div>
    );
  const open = l.access === 'granted';
  const ratio = (base: number): string => (base > 0 ? `${(l.askCents / base).toFixed(1)}x` : 'n/a');
  return (
    <div className='text-[14px] leading-[23px] text-[#464154]'>
      <button
        type='button'
        onClick={() => navigate('/')}
        className='mb-5 flex items-center gap-1.5 text-[14px] font-medium text-[#3e50f7]'
      >
        <ArrowLeft size={16} /> Marketplace
      </button>
      <div className='grid items-start gap-6 @4xl:grid-cols-[minmax(0,1fr)_360px]'>
        <div className='space-y-5'>
          <div className='rounded-[0_26px_26px_26px] bg-[#dee8ff] p-6 @3xl:p-9'>
            <div className='flex flex-wrap items-center gap-2 text-[13px]'>
              <span className='text-[#6f6a86]'>Startup type</span>
              <b className='text-[#25224a]'>{l.type}</b>
              {l.status !== 'live' && (
                <Chip>
                  {l.status === 'under_offer' ? 'Under offer' : l.status === 'sold' ? 'Sold' : 'Withdrawn'}
                </Chip>
              )}
            </div>
            <h1 className='mt-3 text-[24px] leading-[31px] font-bold tracking-[-0.3px] text-[#25224a] @3xl:text-[32px] @3xl:leading-10'>
              {open ? l.name : publicText(l, l.headline)}
            </h1>
            {open && (
              <p className='mt-2 text-[15px]'>
                {l.headline} <span className='text-[#3e50f7]'>{l.domain}</span>
              </p>
            )}
            <dl className='mt-7 grid grid-cols-2 gap-x-6 gap-y-5 @lg:grid-cols-3'>
              <Fact
                label='Asking price'
                value={
                  <>
                    {usd(l.askCents)}
                    {l.previousAskCents && l.previousAskCents !== l.askCents ? (
                      <s className='ml-2 text-[13px] font-normal text-[#7f798d]'>{usd(l.previousAskCents)}</s>
                    ) : null}
                  </>
                }
              />
              <Fact label='TTM revenue' value={usd(l.revenueCents)} />
              <Fact label='TTM profit' value={usd(l.profitCents)} />
              <Fact label='Revenue multiple' value={ratio(l.revenueCents)} />
              <Fact label='Profit multiple' value={ratio(l.profitCents)} />
              <Fact
                label='Monthly growth'
                value={`${l.growth > 0 ? '+' : ''}${(l.growth * 100).toFixed(1)}%`}
              />
            </dl>
            <p className='mt-6 text-[12px] text-[#6f6a86]'>
              Figures as stated by the seller. Listed {timeAgo(l.postedAt, { style: 'long' })}, seen{' '}
              {count(l.views)} times.
            </p>
          </div>
          <Card title='About the business'>
            <p className='whitespace-pre-wrap'>{publicText(l, l.description)}</p>
          </Card>
          <Card title='The company'>
            <dl className='grid grid-cols-2 gap-x-6 gap-y-5 @lg:grid-cols-4'>
              <Fact label='Founded' value={l.foundedYear} />
              <Fact label='Team' value={l.team} />
              <Fact label='Customers' value={count(l.customers)} />
              <Fact label='Based in' value={l.country} />
            </dl>
            <h3 className='mt-6 mb-2 text-[13px] text-[#7f798d]'>Tech stack</h3>
            <div className='flex flex-wrap gap-2'>
              {l.techStack.map((t) => (
                <Chip key={t}>{t}</Chip>
              ))}
            </div>
          </Card>
          <Card title='Why it is for sale'>
            <p>{publicText(l, l.reason)}</p>
          </Card>
          <Card title='Competitors'>
            <p>{publicText(l, l.competitors)}</p>
          </Card>
        </div>
        <Contact l={l} navigate={navigate} />
      </div>
    </div>
  );
}

function Contact({ l, navigate }: { l: Listing; navigate: (path: string) => void }): React.JSX.Element {
  const [text, setText] = useState('');
  const deal = usePursuits().find((p) => p.listingId === l.id && p.stage !== 'over');
  const refused = refusedLately(l.founder.id);
  const founder = getActor(l.founder.id);
  const open = l.access === 'granted';
  const buyer = useBuyer(text);
  const request = (): void => {
    const p = startPursuit({
      companyId: l.founder.id,
      share: 1,
      listingId: l.id,
      buyerId: buyer?.companyId,
      name: open ? l.name : `${l.type} startup`
    });
    if (l.access === 'none' || l.access === 'declined')
      setListing(l.id, (d) => void (d.access = 'requested'));
    say(p.id, text.trim());
    navigate(`/deals/${p.id}`);
  };
  return (
    <aside className='space-y-5 rounded-[0_26px_26px_26px] bg-[#272459] p-6 text-[#afbbe0] @4xl:sticky @4xl:top-6'>
      <div className='flex items-center gap-3'>
        {open ? (
          <Avatar name={l.founder.name} src={founder?.avatarUrl} size={46} />
        ) : (
          <span className='grid size-[46px] place-items-center rounded-full bg-white/10 text-white'>
            <Lock size={19} />
          </span>
        )}
        <div>
          <b className='block text-[16px] leading-5 text-white'>{open ? l.founder.name : 'Founder'}</b>
          <span className='text-[13px]'>{l.founder.role}</span>
        </div>
      </div>
      {deal ? (
        <>
          <p>
            {l.access === 'requested'
              ? 'You asked for access. The founder decides who sees the name, the website and the books.'
              : `Your deal: ${stageName(deal).toLowerCase()}.`}
          </p>
          <Btn className='w-full' onClick={() => navigate(`/deals/${deal.id}`)}>
            Open the conversation
          </Btn>
        </>
      ) : l.status === 'sold' || l.status === 'withdrawn' ? (
        <p>
          {l.note ||
            (l.status === 'sold'
              ? 'Somebody else bought it.'
              : 'The founder does not want to sell any more.')}
        </p>
      ) : refused ? (
        <p>{refused.ended?.reason} You can write again in a few weeks.</p>
      ) : (
        <form
          className='space-y-4 [--d-muted:#afbbe0]'
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) request();
          }}
        >
          <p>
            Name, website and books are private until the founder lets you in. Say who you are and what you
            would do with it.
          </p>
          <WhoBuys said={text} className='[--d-ink:#fff] [--d-tint:#ffffff22]' />
          <Label text={`Message from ${playerName()}`}>
            <Area
              name='request'
              className='[--d-muted:#7f798d]'
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Label>
          <Btn type='submit' disabled={!text.trim()} className='w-full'>
            Request access
          </Btn>
        </form>
      )}
    </aside>
  );
}
