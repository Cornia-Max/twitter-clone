import { useMemo, useState } from 'react';
import cn from 'clsx';
import { ChevronDown } from 'lucide-react';
import { domainProblem, TLDS } from '../../../engine';
import { hacksOf } from '../../../engine/names/ideas';
import { priceOf } from '../../../engine/tlds';
import { useFreeNames } from '../../shared/free-names';
import { addToCart, namecheap, REGISTRAR } from '../engine/state';
import { Button, Field, focus, Input, Notice, Switch } from '../kit';
import { CartBar, NameRow } from './row';
import type { Go } from './frame';

const MOST = 5000;
const AT_ONCE = 50;
const SETS: Record<string, string[]> = {
  Popular: ['com', 'net', 'org', 'ai', 'io', 'co', 'app', 'dev', 'xyz', 'me'],
  Tech: ['ai', 'io', 'dev', 'app', 'tech', 'cloud', 'systems', 'software', 'codes', 'computer', 'digital'],
  Business: ['com', 'co', 'biz', 'company', 'group', 'agency', 'ventures', 'solutions', 'services', 'global'],
  'Under $5': Object.keys(TLDS).filter((tld) => TLDS[tld].first < 500)
};

const words = (text: string): string[] => [
  ...new Set(
    text
      .toLowerCase()
      .split(/[\s,;]+/)
      .map((word) => word.replace(/[^a-z0-9.-]/g, ''))
      .filter(Boolean)
  )
];

interface Search {
  keywords: string;
  prefixes: string;
  suffixes: string;
  endings: string[];
  min: string;
  max: string;
  hacks: boolean;
}

/** Every name the settings make, the plain keyword before the longer ones. */
export function beastNames(search: Search): string[] {
  const keys = words(search.keywords).slice(0, MOST);
  const before = ['', ...words(search.prefixes)];
  const after = ['', ...words(search.suffixes)];
  const [min, max] = [Number(search.min) || 0, Number(search.max) || Infinity];
  const found = new Set<string>();
  const add = (name: string): void => {
    if (found.size >= MOST || domainProblem(name)) return;
    const { first } = priceOf(name, REGISTRAR);
    if (first >= min * 100 && first <= max * 100) found.add(name);
  };
  // A keyword that comes with its ending is meant as it is.
  for (const key of keys) if (key.includes('.')) add(key);
  const plain = keys.filter((key) => !key.includes('.'));
  for (const a of before)
    for (const b of after)
      for (const tld of search.endings) for (const key of plain) add(`${a}${key}${b}.${tld}`);
  if (search.hacks) for (const key of plain) hacksOf(key).forEach(add);
  return [...found];
}

function Found({ names, go }: { names: string[]; go: Go }): React.JSX.Element {
  const [want, setWant] = useState(25);
  const [showTaken, setShowTaken] = useState(false);
  const { cart } = namecheap.use((s) => ({ cart: s.cart }));
  const { quotes, free, taken, more } = useFreeNames(undefined, names, want, REGISTRAR);
  const buyable = free
    .flatMap((name) => (quotes[name]?.available ? [quotes[name]] : []))
    .filter(({ name }) => !cart.some((item) => item.name === name))
    .slice(0, AT_ONCE);
  return (
    <>
      <div className='mt-8 mb-2 flex items-center justify-between gap-3'>
        <h2 className='text-xl font-light text-(--muted)'>
          {names.length.toLocaleString('en-US')} {names.length === 1 ? 'name' : 'names'}
        </h2>
        {buyable.length > 1 && (
          <Button onClick={() => buyable.forEach(addToCart)}>Add all {buyable.length} to cart</Button>
        )}
      </div>
      <ul className='border-t border-(--hair)'>
        {free.map((name) => (
          <NameRow key={name} name={name} quote={quotes[name]} go={go} />
        ))}
      </ul>
      {!free.length && !more && (
        <p className='py-10 text-center text-(--muted)'>
          {names.length
            ? 'All of these belong to somebody. Add prefixes, suffixes or endings.'
            : 'Nothing fits. Try more endings or a wider price range.'}
        </p>
      )}
      {more && (
        <div className='mt-6 text-center'>
          <Button onClick={() => setWant(want + 25)}>Show more</Button>
        </div>
      )}
      {taken.length > 0 && (
        <div className='mt-8 border-t border-(--hair)'>
          <button
            type='button'
            aria-expanded={showTaken}
            onClick={() => setShowTaken(!showTaken)}
            className={cn(focus, 'flex w-full items-center gap-2 px-4 py-4 text-left text-(--muted)')}
          >
            Owned by others ({taken.length}): make them an offer
            <ChevronDown size={17} className={cn('transition-transform', showTaken && 'rotate-180')} />
          </button>
          {showTaken && (
            <ul className='border-t border-(--hair)'>
              {taken.map((name) => (
                <NameRow key={name} name={name} quote={quotes[name]} go={go} />
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

export function BeastMode({ start, go }: { start: string; go: Go }): React.JSX.Element {
  const [search, setSearch] = useState<Search>({
    keywords: start,
    // The plain word is nearly always taken, so the first try goes further than that.
    prefixes: 'get, try',
    suffixes: 'hq, labs, ai',
    endings: SETS.Popular,
    min: '',
    max: '',
    hacks: true
  });
  const [asked, setAsked] = useState<Search>();
  const [allEndings, setAllEndings] = useState(false);
  const names = useMemo(() => (asked ? beastNames(asked) : []), [asked]);
  const change = (patch: Partial<Search>): void => setSearch({ ...search, ...patch });
  const field = (
    label: string,
    key: 'prefixes' | 'suffixes' | 'min' | 'max',
    hint: string
  ): React.JSX.Element => (
    <Field label={label}>
      {(id) => (
        <Input
          id={id}
          value={search[key]}
          inputMode={key === 'min' || key === 'max' ? 'decimal' : undefined}
          autoCapitalize='off'
          autoComplete='off'
          spellCheck={false}
          placeholder={hint}
          onChange={(event) => change({ [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const same = (tlds: string[]): boolean =>
    tlds.length === search.endings.length && tlds.every((tld) => search.endings.includes(tld));
  const chip = (on: boolean): string =>
    cn(
      focus,
      'h-9 rounded-[3px] border px-3 text-[13px] font-bold whitespace-nowrap',
      on ? 'border-(--teal) bg-(--teal-soft) text-(--teal-ink)' : 'border-[#cccccc] text-(--muted)'
    );
  return (
    <div className='mx-auto max-w-4xl px-4 py-8'>
      <h1 className='text-3xl font-light text-(--muted)'>Beast Mode</h1>
      <p className='mt-2 leading-7 text-(--muted)'>Search for up to 5,000 names at once.</p>
      <form
        className='mt-6 grid grid-cols-[minmax(0,1fr)] gap-5'
        onSubmit={(event) => {
          event.preventDefault();
          setAsked(search);
        }}
      >
        <Field label='Keywords or domains, one per line'>
          {(id) => (
            <textarea
              id={id}
              rows={4}
              value={search.keywords}
              autoCapitalize='off'
              spellCheck={false}
              onChange={(event) => change({ keywords: event.target.value })}
              className={cn(
                focus,
                'w-full rounded-[3px] border border-[#cccccc] bg-white px-3 py-2 text-base text-(--ink) @md:text-sm'
              )}
            />
          )}
        </Field>
        <div className='grid grid-cols-2 gap-4 @2xl:grid-cols-4'>
          {field('Prefixes', 'prefixes', 'get, try')}
          {field('Suffixes', 'suffixes', 'labs, hq')}
          {field('Min price, $', 'min', '0')}
          {field('Max price, $', 'max', 'Any')}
        </div>
        <fieldset>
          <legend className='mb-2 text-sm font-bold text-(--muted)'>Endings ({search.endings.length})</legend>
          <div className='flex flex-wrap gap-2'>
            {Object.entries(SETS).map(([label, tlds]) => (
              <button
                key={label}
                type='button'
                aria-pressed={same(tlds)}
                className={chip(same(tlds))}
                onClick={() => change({ endings: tlds })}
              >
                {label}
              </button>
            ))}
            <button
              type='button'
              aria-expanded={allEndings}
              className={chip(false)}
              onClick={() => setAllEndings(!allEndings)}
            >
              Choose
            </button>
          </div>
          {allEndings && (
            <div className='mt-3 flex max-h-64 flex-wrap gap-1.5 overflow-y-auto rounded bg-(--panel) p-3'>
              {Object.keys(TLDS).map((tld) => {
                const on = search.endings.includes(tld);
                return (
                  <button
                    key={tld}
                    type='button'
                    aria-pressed={on}
                    className={cn(chip(on), !on && 'bg-white')}
                    onClick={() =>
                      change({
                        endings: on ? search.endings.filter((e) => e !== tld) : [...search.endings, tld]
                      })
                    }
                  >
                    .{tld}
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>
        <span className='flex items-center gap-3 text-sm text-(--muted)'>
          <Switch label='Domain hacks' on={search.hacks} onChange={(hacks) => change({ hacks })} />
          Domain hacks, such as open.ai for openai
        </span>
        {!search.endings.length && <Notice kind='warning'>Choose at least one ending.</Notice>}
        <Button
          type='submit'
          look='orange'
          className='h-12 text-sm!'
          disabled={!search.keywords.trim() || !search.endings.length}
        >
          Generate
        </Button>
      </form>
      {asked && <Found key={JSON.stringify(asked)} names={names} go={go} />}
      <CartBar go={go} />
    </div>
  );
}
