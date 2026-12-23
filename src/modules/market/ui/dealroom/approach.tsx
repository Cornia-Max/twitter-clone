import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { X } from 'lucide-react';
import { mirror, useMirror } from '@/mirror';
import { brainAvailable } from '@/brain';
import { actors, getActor } from '@/world/actors';
import { ORGS, orgActor, orgOf } from '@/world/orgs';
import { far, near, plainName } from '@/world/find-company';
import { holdingOf } from '@/world/holdings';
import { roleIn } from '@/world/inname';
import { usd } from '@/world/money';
import { openUrl } from '@/os/api';
import { timeAgo } from '@/ui/format';
import { Spinner } from '@/ui/spinner';
import { useQuote } from '../../engine/book';
import { shortName } from '../../engine/book';
import { companyIdOf, meetCompany, tickerOf, useKnownFacts } from '../../engine/register';
import { approach } from '../../engine';
import { lookFor, onMarket, percent, pursuitOf, refusedLately, urlOf } from '../../deals/state';
import { purse } from '../../deals/buyer';
import { launchTender, TENDER_DAYS } from '../../deals/steps';
import { worthOf } from '../../deals/worth';
import { Area, Btn, Card, Chip, Fact, Field, Label, Mark, readMoney } from '../deals/look';
import { useBuyer, WhoBuys } from '../deals/who-buys';
import { Head } from './index';
import type { Worth } from '../../deals/worth';
import type { SurfaceProps } from '@/contracts/module';

interface Target {
  id: string;
  name: string;
  domain?: string;
  ticker?: string;
}

const FOR_SALE = ORGS.filter(({ sector }) => sector !== 'government' && sector !== 'regulator');
const targetOf = (id: string): Target | undefined => {
  const actor = getActor(id);
  if (actor)
    return {
      id,
      name: orgOf(actor)?.name ?? actor.name,
      domain: orgOf(actor)?.domain,
      ticker: tickerOf(actor)
    };
  const symbol = id.startsWith('stock:') ? id.slice(6) : undefined;
  return symbol ? { id, name: holdingOf(id)?.name ?? symbol, ticker: symbol } : undefined;
};

export function Approach({
  company,
  buyer,
  navigate
}: { company: string; /** Company the player came for. */ buyer: string | null } & Pick<
  SurfaceProps,
  'navigate'
>): React.JSX.Element {
  const [target, setTarget] = useState<Target | undefined>(() => targetOf(company));
  useEffect(() => {
    if (buyer !== null) lookFor(roleIn(buyer)?.companyId ?? null);
  }, [buyer]);
  return (
    <>
      <Head>New approach</Head>
      <div className='max-w-[760px] text-[15px] leading-6'>
        <WhoBuys className='mb-6' />
        {target ? (
          <Letter key={target.id} target={target} drop={() => setTarget(undefined)} navigate={navigate} />
        ) : (
          <Pick onPick={setTarget} />
        )}
      </div>
    </>
  );
}

function Pick({ onPick }: { onPick: (t: Target) => void }): React.JSX.Element {
  const [text, setText] = useState('');
  const wanted = text.trim().toLowerCase();
  const byId = actors.use((s) => s.byId);
  const { data: found, loading } = useMirror(
    () => (wanted.length > 1 ? mirror.tickers(wanted) : Promise.resolve([])),
    [wanted]
  );
  const known = useMemo(() => {
    if (!wanted) return [];
    const orgs = FOR_SALE.filter((o) =>
      `${o.name} ${o.domain} ${o.ticker ?? ''}`.toLowerCase().includes(wanted)
    ).slice(0, 7);
    return [
      ...orgs.map((o) => ({
        key: o.domain,
        name: o.name,
        domain: o.domain,
        sub: o.ticker ? `${o.domain} · ${o.ticker}` : `${o.domain} · private`,
        pick: (): Target => targetOf(orgActor(o).id)!
      })),
      ...Object.values(byId)
        .filter((a) => a.kind === 'org' && !a.real && a.name.toLowerCase().includes(wanted))
        .slice(0, 4)
        .map((a) => ({
          key: a.id,
          name: a.name,
          domain: undefined,
          sub: a.occupation ?? 'private',
          pick: (): Target => targetOf(a.id)!
        }))
    ];
  }, [wanted, byId]);
  // Everybody else there is: Stability AI, Replit, the bakery around the corner. The registers know them.
  const [more, setMore] = useState<{ for: string; hits: Awaited<ReturnType<typeof far>> }>({
    for: '',
    hits: []
  });
  const [opening, setOpening] = useState('');
  const [trouble, setTrouble] = useState('');
  useEffect(() => {
    if (wanted.length < 2) return;
    let late = false;
    const timer = setTimeout(
      () =>
        void far(wanted)
          .catch(() => [])
          .then((hits) => late || setMore({ for: wanted, hits })),
      450
    );
    return () => {
      late = true;
      clearTimeout(timer);
    };
  }, [wanted]);
  const listed = (found ?? []).filter((hit) => !FOR_SALE.some((o) => o.ticker === hit.symbol)).slice(0, 6);
  const taken = new Set(
    [...known.map(({ name }) => name), ...listed.map(({ name }) => shortName(name))].map(plainName)
  );
  const others = [...near(wanted), ...(more.for === wanted ? more.hits : [])].filter((hit, i, all) => {
    const name = plainName(hit.name);
    return (
      !taken.has(name) &&
      !known.some(({ domain }) => domain && domain === hit.domain) &&
      all.findIndex((one) => plainName(one.name) === name) === i
    );
  });
  const searching = loading || (wanted.length > 1 && more.for !== wanted);
  const open = async (hit: (typeof others)[number]): Promise<void> => {
    setOpening(hit.key);
    setTrouble('');
    const target = targetOf((await Promise.resolve(hit.pick()).catch(() => null)) ?? '');
    setOpening('');
    if (target) onPick(target);
    else setTrouble(`We found no address of ${hit.name}. Try its website.`);
  };
  return (
    <>
      <Label text='Which company?'>
        <Field
          autoFocus
          name='company'
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='Name, website or ticker'
          className='h-12 text-[16px]'
        />
      </Label>
      <ul className='mt-3 divide-y divide-(--d-line)'>
        {known.map((o) => (
          <Hit key={o.key} name={o.name} sub={o.sub} domain={o.domain} onClick={() => onPick(o.pick())} />
        ))}
        {listed.map((hit) => (
          <Hit
            key={hit.symbol}
            name={shortName(hit.name)}
            sub={hit.symbol}
            onClick={() =>
              onPick(
                targetOf(companyIdOf(hit.symbol))
                  ? { ...targetOf(companyIdOf(hit.symbol))!, name: shortName(hit.name) }
                  : { id: companyIdOf(hit.symbol), name: shortName(hit.name), ticker: hit.symbol }
              )
            }
          />
        ))}
        {others.map((hit) => (
          <Hit
            key={hit.key}
            name={hit.name}
            sub={opening === hit.key ? 'Looking for its address' : hit.detail || 'private'}
            domain={hit.domain}
            onClick={() => void open(hit)}
          />
        ))}
      </ul>
      {trouble && (
        <p role='alert' className='py-3 text-(--d-bad)'>
          {trouble}
        </p>
      )}
      {searching && wanted.length > 1 && (
        <div className='py-4'>
          <Spinner size={20} />
        </div>
      )}
      {!wanted && (
        <Btn tone='text' className='mt-4' onClick={() => openUrl('https://app.acquire.com/')}>
          Or look through small companies that are for sale
        </Btn>
      )}
      {!searching && wanted.length > 1 && !known.length && !listed.length && !others.length && (
        <p className='py-4 text-(--d-muted)'>We do not know a company by that name.</p>
      )}
    </>
  );
}

const Hit = ({
  name,
  sub,
  domain,
  onClick
}: {
  name: string;
  sub: string;
  domain?: string;
  onClick: () => void;
}): React.JSX.Element => (
  <li>
    <button
      type='button'
      onClick={onClick}
      className='flex w-full items-center gap-4 py-3 text-left hover:bg-(--d-tint)'
    >
      <Mark name={name} domain={domain} />
      <span className='min-w-0'>
        <b className='block truncate text-(--d-ink)'>{name}</b>
        <span className='block truncate text-[13px] leading-5 text-(--d-muted)'>{sub}</span>
      </span>
    </button>
  </li>
);

function Letter({
  target,
  drop,
  navigate
}: { target: Target; drop: () => void } & Pick<SurfaceProps, 'navigate'>): React.JSX.Element {
  const buyer = useBuyer();
  const held = holdingOf(target.id);
  const owned = buyer
    ? held?.parent?.companyId === buyer.companyId
      ? held.parent.share
      : 0
    : (held?.share ?? 0);
  const rest = Math.max(0, 1 - owned);
  const [way, setWay] = useState<'letter' | 'tender'>('letter');
  const [part, setPart] = useState(rest < 0.999 ? String(Math.floor(rest * 1000) / 10) : '100');
  const [price, setPrice] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const share = Math.min(Number(part.replace(',', '.')) / 100 || 0, rest);
  const cents = readMoney(price);
  const running = pursuitOf(target.id);
  const refused = refusedLately(target.id);
  const quote = useQuote(target.ticker ?? '');
  const facts = useKnownFacts(target.ticker ?? '');
  const shares = facts?.sharesOutstanding;
  const cost = way === 'tender' && shares ? shares * share * cents : 0;
  const go = (): void => {
    if (way === 'tender') {
      const result = launchTender({
        companyId: target.id,
        share,
        perShare: cents / 100,
        buyerId: buyer?.companyId
      });
      if (!result.ok) return setError(result.message);
      return navigate(`/deals/${result.id}`, { replace: true });
    }
    navigate(
      `/deals/${approach({ companyId: target.id, share, bidCents: cents || undefined, message: text.trim(), buyerId: buyer?.companyId })}`,
      { replace: true }
    );
  };
  const ready = share > 0 && (way === 'tender' ? cents > 0 : !!text.trim() && (!price || cents > 0));
  return (
    <div className='space-y-6'>
      <div className='flex items-center gap-4 border-b border-(--d-line) pb-5'>
        <Mark name={target.name} domain={target.domain} size={48} />
        <div className='min-w-0 flex-1'>
          <b className='block truncate text-[22px] leading-7 text-(--d-ink)'>{target.name}</b>
          <span className='text-[14px] text-(--d-muted)'>
            {[target.domain, target.ticker].filter(Boolean).join(' · ') || 'Private company'}
            {owned ? ` · ${buyer ? `${buyer.name} owns` : 'you own'} ${percent(owned)}` : ''}
          </span>
        </div>
        <button
          type='button'
          aria-label='Choose another company'
          onClick={drop}
          className='grid size-10 place-items-center text-(--d-muted) hover:text-(--d-ink)'
        >
          <X size={20} />
        </button>
      </div>
      <Value target={target} />
      {buyer?.companyId === target.id ? (
        <p>{buyer.name} cannot buy itself. Choose who buys above, or another company.</p>
      ) : running ? (
        <Card title='You are talking to them already'>
          <Btn
            onClick={() => (onMarket(running) ? openUrl(urlOf(running)) : navigate(`/deals/${running.id}`))}
          >
            Open the deal
          </Btn>
        </Card>
      ) : (
        <form
          className='space-y-5'
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) go();
          }}
        >
          {refused?.ended && (
            <Card title={`Your last attempt ended ${timeAgo(refused.ended.at, { style: 'long' })}`}>
              <p>{refused.ended.reason}</p>
              <p className='mt-2 text-(--d-muted)'>They will remember it when they read this letter.</p>
            </Card>
          )}
          {target.ticker && (
            <div role='radiogroup' aria-label='How' className='grid gap-3 @lg:grid-cols-2'>
              {(
                [
                  ['letter', 'Write to the board', 'Private at first. They may talk, refuse or stay silent.'],
                  [
                    'tender',
                    'Offer to all shareholders',
                    `Public at once, open for ${TENDER_DAYS} trading days, even if the board is against it.`
                  ]
                ] as const
              ).map(([id, name, what]) => (
                <button
                  key={id}
                  type='button'
                  role='radio'
                  aria-checked={way === id}
                  onClick={() => setWay(id)}
                  className={cn(
                    'border p-4 text-left',
                    way === id ? 'border-(--d-accent) bg-(--d-tint)' : 'border-(--d-line)'
                  )}
                >
                  <b className='block text-(--d-ink)'>{name}</b>
                  <span className='mt-1 block text-[13px] leading-5'>{what}</span>
                </button>
              ))}
            </div>
          )}
          <div className='grid gap-5 @lg:grid-cols-2'>
            <Label
              text='Part of the company, in percent'
              hint={
                share > 0.05 && target.ticker
                  ? 'Above 5% the purchase has to be disclosed.'
                  : share > 0.5
                    ? 'More than half: you would control it.'
                    : undefined
              }
            >
              <Field
                name='share'
                inputMode='decimal'
                value={part}
                onChange={(e) => setPart(e.target.value)}
              />
            </Label>
            <Label
              text={way === 'tender' ? 'Price per share' : 'Your price for that part (optional)'}
              hint={
                price && !cents
                  ? 'Write it like 250,000 or 2.5B.'
                  : way === 'tender'
                    ? quote
                      ? `Last price $${quote.price.toFixed(2)}${cost ? `, up to ${usd(cost, { compact: true })} in all` : ''}`
                      : undefined
                    : cents
                      ? usd(cents)
                      : 'Without a number they may ask for one.'
              }
            >
              <Field name='price' value={price} onChange={(e) => setPrice(e.target.value)} placeholder='$' />
            </Label>
          </div>
          {way === 'letter' && (
            <Label text='Your letter'>
              <Area
                name='letter'
                rows={7}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder='Who you are, why this company, and what would change'
              />
            </Label>
          )}
          <p className='text-[14px] text-(--d-muted)'>
            {buyer ? `${buyer.name} has` : 'You have'}{' '}
            {usd(purse({ buyer: buyer ?? undefined }), { compact: !!buyer })} in cash. A purchase can be paid
            partly by banks or investors later on.
            {buyer?.seated &&
              ` Above ${usd(buyer.aloneCents, { compact: true })} the board of ${buyer.name} has to agree.`}
          </p>
          {error && (
            <p role='alert' className='text-(--d-bad)'>
              {error}
            </p>
          )}
          <Btn type='submit' disabled={!ready}>
            {way === 'tender' ? 'Publish the offer' : 'Send the letter'}
          </Btn>
        </form>
      )}
    </div>
  );
}

function Value({ target }: { target: Target }): React.JSX.Element {
  const [worth, setWorth] = useState<Worth | null>(null);
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading');
  useEffect(() => {
    let alive = true;
    void meetCompany(target.id, target.name).catch(() => undefined);
    worthOf(target.id)
      .then((w) => {
        if (!alive) return;
        setWorth(w);
        setState(w ? 'done' : 'failed');
      })
      .catch(() => alive && setState('failed'));
    return () => void (alive = false);
  }, [target.id, target.name]);
  if (state === 'loading')
    return (
      <div className='flex items-center gap-3 text-(--d-muted)'>
        <Spinner size={18} /> Our analysts estimate its value
      </div>
    );
  if (!worth)
    return (
      <p className='text-(--d-muted)'>
        {!target.ticker && !brainAvailable('live')
          ? 'No estimate without a connection to Claude.'
          : 'We have no reliable value for this company right now.'}
      </p>
    );
  return (
    <div className='bg-(--d-tint) p-5'>
      <dl>
        <Fact
          label='Estimated value of the whole company'
          value={
            <span className='text-[26px] leading-9'>{usd(worth.cents, { compact: worth.cents >= 1e8 })}</span>
          }
        />
      </dl>
      <p className='mt-2 text-[14px] leading-[21px]'>{worth.basis}</p>
      <div className='mt-3 flex flex-wrap items-center gap-2 text-[14px]'>
        <Chip tone='accent'>Decision</Chip>
        {worth.controller}
      </div>
    </div>
  );
}
