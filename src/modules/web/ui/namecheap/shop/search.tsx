import { useEffect, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import { usd } from '@/world/money';
import { cleanDomain, domainProblem, relatedNames, TLDS } from '../../../engine';
import { ideasFor } from '../../../engine/names/ideas';
import { premiumPrice, priceOf } from '../../../engine/tlds';
import { blend, useFreeNames } from '../../shared/free-names';
import { namecheap, REGISTRAR } from '../engine/state';
import { Button, focus, Notice, Select, Switch } from '../kit';
import { CartBar, NameRow } from './row';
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

const TABS = [
  ['results', 'Results'],
  ['ideas', 'Generator'],
  ['all', 'All endings'],
  ['favorites', 'Favorites']
] as const;
const PRICES = [5, 15, 50];
const SORTS = {
  best: 'Best match',
  low: 'Price: low to high',
  high: 'Price: high to low',
  short: 'Shortest',
  az: 'A to Z'
};

/** What an agency would call it, or undefined while it is thinking and [] when nobody could be asked. */
function useIdeas(query: string): string[] | undefined {
  const [ideas, setIdeas] = useState<string[]>();
  useEffect(() => {
    let open = true;
    void ideasFor(query).then(
      (names) => open && setIdeas(names),
      () => open && setIdeas([])
    );
    return () => void (open = false);
  }, [query]);
  return ideas;
}

function Ideas({ query, go, want }: { query: string; go: Go; want: number }): React.JSX.Element | null {
  const ideas = useIdeas(query);
  const { quotes, free, taken } = useFreeNames(undefined, ideas ?? [], want, REGISTRAR);
  if (ideas && !free.length && !(taken.length && want > 9))
    return want > 9 ? (
      <p className='py-10 text-center text-(--muted)'>No ideas right now. Try again in a moment.</p>
    ) : null;
  return (
    <section>
      <h2 className='mt-8 mb-2 flex items-center gap-2 text-xl font-light text-(--muted)'>
        <Sparkles size={18} className='text-(--orange)' /> Ideas for you
      </h2>
      <ul className='border-t border-(--hair)'>
        {ideas
          ? [...free, ...(want > 9 ? taken : [])].map((name) => (
              <NameRow key={name} name={name} quote={quotes[name]} go={go} />
            ))
          : Array.from({ length: 3 }, (_, i) => (
              <li key={i} className='flex h-18 items-center border-b border-(--hair) px-4'>
                <span className='h-5 w-44 animate-pulse rounded bg-(--hair)' />
              </li>
            ))}
      </ul>
    </section>
  );
}

export function Results({ query, go }: { query: string; go: Go }): React.JSX.Element {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('results');
  const [want, setWant] = useState(10);
  const [showTaken, setShowTaken] = useState(false);
  const [open, setOpen] = useState(false);
  const [maxPrice, setMaxPrice] = useState(0);
  const [ending, setEnding] = useState('');
  const [sort, setSort] = useState<keyof typeof SORTS>('best');
  const [premium, setPremium] = useState(true);
  const { favourites = [] } = namecheap.use((s) => ({ favourites: s.favourites }));
  const [typed, ...usual] = namesFor(query);
  const label = typed?.split('.')[0] ?? '';

  const firstCents = (name: string): number => priceOf(name, REGISTRAR).first;
  const every = Object.keys(TLDS)
    .map((tld) => `${label}.${tld}`)
    .filter((name) => name !== typed && !domainProblem(name));
  const pool = {
    results: ending ? [`${label}.${ending}`, ...relatedNames(label, [ending])] : usual,
    all: ending ? every.filter((name) => name.endsWith(`.${ending}`)) : every,
    favorites: favourites,
    ideas: []
  }[tab];
  const others = pool
    .filter((name) => tab === 'favorites' || name !== typed)
    .filter((name) => !maxPrice || firstCents(name) <= maxPrice * 100)
    .filter((name) => premium || premiumPrice(name) === null);
  if (sort !== 'best')
    others.sort((a, b) =>
      sort === 'az'
        ? a.localeCompare(b)
        : sort === 'short'
          ? a.length - b.length
          : (firstCents(a) - firstCents(b)) * (sort === 'low' ? 1 : -1)
    );
  // Of the favourites none is hidden: they were chosen, taken or not.
  const found = useFreeNames(typed, others, tab === 'favorites' ? Infinity : want, REGISTRAR);
  const { quotes, more } = found;
  const free = tab === 'favorites' ? others : found.free;
  const taken = tab === 'favorites' ? [] : found.taken;
  const wantedTld = cleanDomain(query).split('.').slice(1).join('.');
  const typedQuote = typed ? quotes[typed] : undefined;
  const gone = typedQuote && !typedQuote.available && !typedQuote.unknown;
  const filters = Number(!!maxPrice) + Number(!!ending) + Number(sort !== 'best') + Number(!premium);
  const row = (name: string): React.JSX.Element => (
    <NameRow key={name} name={name} quote={quotes[name]} go={go} />
  );

  return (
    <div className='mx-auto max-w-4xl px-4 py-8'>
      <SearchBox key={query} start={query} go={go} />
      {/^[\p{L}\p{N}.-]+$/u.test(wantedTld) && !TLDS[wantedTld] && typed && (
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
          <div className='mt-4 flex items-center border-b border-(--line)'>
            <div role='tablist' className='flex min-w-0 flex-1 overflow-x-auto'>
              {TABS.map(([id, text]) => (
                <button
                  key={id}
                  type='button'
                  role='tab'
                  aria-selected={tab === id}
                  onClick={() => {
                    setTab(id);
                    setWant(id === 'all' ? 20 : 10);
                  }}
                  className={cn(
                    focus,
                    '-mb-px border-b-3 px-3 py-3 text-sm font-bold whitespace-nowrap',
                    tab === id ? 'border-(--orange) text-(--strong)' : 'border-transparent text-(--muted)'
                  )}
                >
                  {text}
                </button>
              ))}
              <button
                type='button'
                onClick={() => go(`/domains/beast-mode/?keywords=${encodeURIComponent(label)}`)}
                className={cn(focus, 'px-3 py-3 text-sm font-bold whitespace-nowrap text-(--teal-ink)')}
              >
                Beast Mode
              </button>
            </div>
            {tab !== 'ideas' && (
              <button
                type='button'
                aria-label='Filters'
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className={cn(
                  focus,
                  'flex h-11 min-w-11 items-center justify-center gap-1 text-sm font-bold',
                  filters ? 'text-(--orange)' : 'text-(--muted)'
                )}
              >
                <SlidersHorizontal size={18} /> {filters || ''}
              </button>
            )}
          </div>
          {open && tab !== 'ideas' && (
            <div className='grid grid-cols-2 gap-3 bg-(--panel) p-4 @xl:grid-cols-4'>
              <Select
                aria-label='Price'
                value={maxPrice}
                onChange={(event) => setMaxPrice(Number(event.target.value))}
              >
                <option value={0}>Any price</option>
                {PRICES.map((price) => (
                  <option key={price} value={price}>
                    Up to ${price}
                  </option>
                ))}
              </Select>
              <Select aria-label='Ending' value={ending} onChange={(event) => setEnding(event.target.value)}>
                <option value=''>Any ending</option>
                {Object.keys(TLDS).map((tld) => (
                  <option key={tld} value={tld}>
                    .{tld}
                  </option>
                ))}
              </Select>
              <Select
                aria-label='Sort'
                value={sort}
                onChange={(event) => setSort(event.target.value as keyof typeof SORTS)}
              >
                {Object.entries(SORTS).map(([id, text]) => (
                  <option key={id} value={id}>
                    {text}
                  </option>
                ))}
              </Select>
              <span className='flex items-center gap-3 text-sm text-(--muted)'>
                <Switch label='Premium names' on={premium} onChange={setPremium} /> Premium
              </span>
            </div>
          )}
          {tab !== 'favorites' && (
            <ul className='mt-6'>
              <NameRow name={typed} quote={typedQuote} first go={go} />
            </ul>
          )}
          {tab === 'ideas' && <Ideas key={query} query={query} go={go} want={18} />}
          {tab !== 'ideas' && (
            <>
              {tab === 'results' && !filters && <Ideas key={query} query={query} go={go} want={4} />}
              <h2 className='mt-8 mb-2 text-xl font-light text-(--muted)'>
                {tab === 'favorites'
                  ? 'Your favorites'
                  : tab === 'all'
                    ? `${label} with every ending`
                    : gone
                      ? 'You can have these'
                      : 'More names for you'}
              </h2>
              <ul className='border-t border-(--hair)'>{free.map(row)}</ul>
              {!free.length && !more && (
                <p className='py-10 text-center text-(--muted)'>
                  {tab === 'favorites'
                    ? 'Tap the heart next to a name to keep it here.'
                    : 'Nothing fits these filters.'}
                </p>
              )}
              {more && (
                <div className='mt-6 text-center'>
                  <Button onClick={() => setWant(want + 10)}>Show more</Button>
                </div>
              )}
            </>
          )}
          {tab !== 'ideas' && taken.length > 0 && (
            <div className='mt-8 border-t border-(--hair)'>
              <button
                type='button'
                aria-expanded={showTaken}
                className={cn(focus, 'flex w-full items-center gap-2 px-4 py-4 text-left text-(--muted)')}
                onClick={() => setShowTaken(!showTaken)}
              >
                Owned by others ({taken.length}): make them an offer
                <ChevronDown size={17} className={cn('transition-transform', showTaken && 'rotate-180')} />
              </button>
              {showTaken && <ul className='border-t border-(--hair)'>{taken.map(row)}</ul>}
            </div>
          )}
        </>
      )}
      <CartBar go={go} />
    </div>
  );
}
