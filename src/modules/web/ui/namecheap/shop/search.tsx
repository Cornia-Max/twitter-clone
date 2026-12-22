import { useState } from 'react';
import cn from 'clsx';
import { Check, ChevronDown, Search, ShoppingCart } from 'lucide-react';
import { usd } from '@/world/money';
import { cleanDomain, domainProblem, relatedNames, TLDS } from '../../../engine';
import { blend, useFreeNames } from '../../shared/free-names';
import { addToCart, namecheap, priceFor, REGISTRAR, removeFromCart } from '../engine/state';
import { Button, focus, Notice, PANEL } from '../kit';
import type { Go } from './frame';

export function SearchBox({
  start = '',
  go,
  big
}: {
  start?: string;
  go: Go;
  big?: boolean;
}): React.JSX.Element {
  const [text, setText] = useState(start);
  return (
    <form
      role='search'
      className={cn(
        'flex w-full overflow-hidden rounded border-2 border-(--orange) bg-white',
        big ? 'h-14' : 'h-12'
      )}
      onSubmit={(event) => {
        event.preventDefault();
        const name = text.trim();
        if (name) go(`/domains/registration/results/?domain=${encodeURIComponent(name)}`);
      }}
    >
      <input
        value={text}
        type='search'
        autoCapitalize='off'
        spellCheck={false}
        aria-label='Domain name'
        placeholder='Register a domain name to get started'
        onChange={(event) => setText(event.target.value)}
        className='min-w-0 flex-1 px-4 text-base text-(--ink) outline-none placeholder:text-(--faint)'
      />
      <button
        type='submit'
        aria-label='Search'
        className='grid w-14 place-items-center bg-(--orange) text-white hover:bg-(--orange-hover)'
      >
        <Search size={22} />
      </button>
    </form>
  );
}

const SHOWN = ['com', 'net', 'org', 'ai', 'io', 'dev', 'app', 'xyz'];

export function Home({ go }: { go: Go }): React.JSX.Element {
  return (
    <>
      <section className='bg-(--teal-soft) px-5 py-12 text-center @3xl:py-20'>
        <h1 className='text-[34px] leading-[40px] font-bold text-(--strong) @3xl:text-5xl @3xl:leading-[56px]'>
          Make more online, for less
        </h1>
        <p className='mt-3 text-lg text-(--muted)'>Buy a domain and everything else you need.</p>
        <div className='mx-auto mt-8 max-w-2xl'>
          <SearchBox go={go} big />
        </div>
        <div className='mx-auto mt-8 grid max-w-3xl grid-cols-2 gap-3 @lg:grid-cols-4'>
          {SHOWN.map((tld) => (
            <div key={tld} className='rounded bg-white py-4 shadow-sm'>
              <p className='text-xl font-bold text-(--strong)'>.{tld}</p>
              <p className='mt-1 text-(--orange)'>
                <b>{usd(TLDS[tld].first)}</b>
                <span className='text-xs'>/yr</span>
              </p>
            </div>
          ))}
        </div>
      </section>
      <section className='mx-auto grid max-w-5xl gap-8 px-6 pt-14 @3xl:grid-cols-3'>
        {[
          [
            'Free privacy protection',
            'Your name and address stay out of public WHOIS data, for as long as the domain is with us.'
          ],
          [
            'Your own DNS',
            'Edit every record in the Advanced DNS tab, or point the domain to any other nameservers.'
          ],
          ['Bring your domains', 'Transfer a domain to us and get one more year of registration with it.']
        ].map(([title, text]) => (
          <div key={title}>
            <h2 className='text-lg font-bold text-(--strong)'>{title}</h2>
            <p className='mt-2 leading-7 text-(--muted)'>{text}</p>
          </div>
        ))}
      </section>
    </>
  );
}

const ENDINGS = [
  'com',
  'net',
  'org',
  'ai',
  'io',
  'co',
  'app',
  'dev',
  'xyz',
  'me',
  'online',
  'store',
  'tech',
  'site',
  'shop',
  'info',
  'cloud',
  'studio',
  'pro',
  'live',
  'us',
  'uk',
  'de',
  'eu'
];

/** The name that was typed (with .com when it has no ending), and what else could be had in its place. */
function namesFor(query: string): string[] {
  const clean = cleanDomain(query.replace(/[^\w.-]+/g, ''));
  const [label, ...rest] = clean.split('.');
  const tld = rest.join('.');
  const [first, ...others] = [...(TLDS[tld] ? [tld] : []), ...ENDINGS.filter((e) => e !== tld)]
    .map((e) => `${label}.${e}`)
    .filter((name) => !domainProblem(name));
  return first ? [first, ...blend(others, relatedNames(label))] : [];
}

export function Results({ query, go }: { query: string; go: Go }): React.JSX.Element {
  const [want, setWant] = useState(10);
  const [showTaken, setShowTaken] = useState(false);
  const cart = namecheap.use((s) => s.cart);
  const [typed, ...others] = namesFor(query);
  const { quotes, free, taken, more } = useFreeNames(typed, others, want, REGISTRAR);
  const wantedTld = cleanDomain(query).split('.').slice(1).join('.');
  const gone = quotes[typed] && !quotes[typed].available && !quotes[typed].unknown;

  const row = (name: string, first: boolean): React.JSX.Element => {
    const quote = quotes[name];
    const inCart = cart.some((item) => item.name === name);
    const mine = quote?.reason?.includes('own');
    return (
      <li
        key={name}
        className={cn(
          'flex min-h-18 flex-wrap items-center gap-x-5 gap-y-2 border-b border-(--hair) px-4 py-3',
          first && 'rounded border-0 bg-(--teal-soft) py-5'
        )}
      >
        <div className='min-w-0 flex-1 basis-44'>
          <p
            className={cn(
              'truncate',
              first ? 'text-xl font-bold' : 'text-lg',
              quote && !quote.available ? 'text-(--faint)' : 'text-(--strong)'
            )}
          >
            {name}
          </p>
          {quote && !quote.available && <p className='text-[13px] text-(--muted)'>{quote.reason}</p>}
          {quote?.available && quote.minYears > 1 && (
            <p className='text-[13px] text-(--muted)'>Minimum registration: {quote.minYears} years</p>
          )}
          {quote?.available && quote.premium && (
            <span className='mt-1 inline-block rounded-sm bg-[#ffc423] px-1.5 text-[11px] font-bold text-(--strong)'>
              PREMIUM
            </span>
          )}
        </div>
        {quote === undefined ? (
          <span className='h-9 w-40 animate-pulse rounded bg-(--hair)' />
        ) : quote?.available ? (
          <>
            <p className='text-right'>
              <span className='text-lg font-bold text-(--strong)'>{usd(quote.priceCents)}</span>
              <span className='text-[13px] text-(--muted)'>/yr</span>
              <span className='block text-[13px] text-(--muted)'>Retail {usd(quote.renewalCents)}/yr</span>
            </p>
            <Button
              look={inCart ? 'grey' : 'orange'}
              className='h-10 w-36'
              aria-pressed={inCart}
              onClick={() => (inCart ? removeFromCart(name) : addToCart(quote))}
            >
              {inCart ? (
                <>
                  <Check size={15} /> In cart
                </>
              ) : (
                'Add to cart'
              )}
            </Button>
          </>
        ) : mine ? (
          <Button onClick={() => go(`${PANEL}/Domains/DomainControlPanel/${name}/domain`)}>Manage</Button>
        ) : (
          <span className='text-xs font-bold text-(--muted) uppercase'>
            {quote && !quote.unknown ? 'Taken' : 'No answer'}
          </span>
        )}
      </li>
    );
  };

  return (
    <div className='mx-auto max-w-4xl px-4 py-8'>
      <SearchBox key={query} start={query} go={go} />
      {wantedTld && !TLDS[wantedTld] && typed && (
        <div className='mt-5'>
          <Notice kind='warning'>.{wantedTld} domains are not sold here. These endings are.</Notice>
        </div>
      )}
      {!typed ? (
        <div className='mt-5'>
          <Notice kind='error'>
            Enter a name with letters, numbers and hyphens, such as my-idea.com.{' '}
            {query && `“${query}” cannot be registered.`}
          </Notice>
        </div>
      ) : (
        <>
          <ul className='mt-6'>{row(typed, true)}</ul>
          <h2 className='mt-8 mb-2 text-xl font-light text-(--muted)'>
            {gone ? 'You can have these' : 'More names for you'}
          </h2>
          <ul className='border-t border-(--hair)'>{free.map((name) => row(name, false))}</ul>
          {more && (
            <div className='mt-6 text-center'>
              <Button onClick={() => setWant(want + 10)}>Show more</Button>
            </div>
          )}
          {taken.length > 0 && (
            <div className='mt-8 border-t border-(--hair)'>
              <button
                type='button'
                aria-expanded={showTaken}
                className={cn(focus, 'flex w-full items-center gap-2 px-4 py-4 text-left text-(--muted)')}
                onClick={() => setShowTaken(!showTaken)}
              >
                Already registered by others ({taken.length})
                <ChevronDown size={17} className={cn('transition-transform', showTaken && 'rotate-180')} />
              </button>
              {showTaken && (
                <ul className='border-t border-(--hair)'>{taken.map((name) => row(name, false))}</ul>
              )}
            </div>
          )}
        </>
      )}
      {cart.length > 0 && (
        <div className='sticky bottom-3 mt-6 flex items-center gap-4 rounded bg-(--strong) px-4 py-3 text-white shadow-xl'>
          <ShoppingCart size={18} />
          <span className='min-w-0 flex-1'>
            {cart.length} {cart.length === 1 ? 'item' : 'items'}
            <b className='ml-3'>{usd(cart.reduce((sum, item) => sum + priceFor(item), 0))}</b>
          </span>
          <Button look='orange' className={focus} onClick={() => go('/shoppingcart/')}>
            Checkout
          </Button>
        </div>
      )}
    </div>
  );
}
