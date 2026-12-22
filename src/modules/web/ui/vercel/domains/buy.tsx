import { useState } from 'react';
import cn from 'clsx';
import { Check, Search, ShoppingCart, X } from 'lucide-react';
import { service } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { cleanDomain, domainProblem, relatedNames, TLDS } from '../../../engine';
import { blend, useFreeNames } from '../../shared/free-names';
import { SERVICE } from '../engine/state';
import { Button, Checkbox, Input, ring } from '../kit/controls';
import { Card, Empty, Modal, Note, Pill, Skeleton } from '../kit/surface';
import type { PaySource } from '@/contracts/money';
import type { DomainQuote } from '@/contracts/web';

/** Endings that fit a word without one, the usual first. */
const ENDINGS = [
  'com',
  'ai',
  'dev',
  'app',
  'io',
  'co',
  'net',
  'org',
  'xyz',
  'sh',
  'tech',
  'me',
  'cloud',
  'studio'
];

export function namesFor(query: string): string[] {
  const clean = cleanDomain(query.replace(/[^\w.-]+/g, ''));
  if (!clean) return [];
  const dot = clean.indexOf('.');
  const label = dot < 0 ? clean : clean.slice(0, dot);
  const tld = dot < 0 ? '' : clean.slice(dot + 1);
  const [first, ...others] = [...(TLDS[tld] ? [tld] : []), ...ENDINGS.filter((e) => e !== tld)]
    .map((e) => `${label}.${e}`)
    .filter((name) => !domainProblem(name));
  return first ? [first, ...blend(others, relatedNames(label))] : [];
}

export const payLook = {
  list: 'divide-y divide-(--edge) overflow-hidden rounded-lg shadow-[0_0_0_1px_var(--edge)]',
  row: 'px-3 py-2.5 hover:bg-(--hover)',
  radio: 'size-4 shrink-0 accent-(--ink)',
  title: 'text-sm font-medium',
  detail: 'text-[13px] text-(--muted)',
  add: 'flex w-full items-center gap-3 px-3 py-3 text-left text-sm hover:bg-(--hover)'
};

export function BuyDialog({
  quote,
  onClose,
  onBought
}: {
  quote: DomainQuote | null;
  onClose: () => void;
  onBought: (name: string) => void;
}): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [renew, setRenew] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const years = quote?.minYears ?? 1;
  const buy = async (): Promise<void> => {
    if (!quote || !source) return;
    setBusy(true);
    setError(null);
    try {
      const domain = await service('web').registerDomain(quote.name, {
        registrar: 'Vercel',
        years,
        autoRenew: renew,
        privacy: true,
        source
      });
      setMethodOnFile(SERVICE, source);
      toast(`${domain.name} is yours`);
      onBought(domain.name);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The purchase did not go through.');
    }
    setBusy(false);
  };
  return (
    <Modal
      open={!!quote}
      onClose={() => {
        setError(null);
        onClose();
      }}
      title={`Buy ${quote?.name ?? ''}`}
      text='Your domain is registered with WHOIS privacy and uses Vercel’s nameservers.'
      action={`Buy for ${usd((quote?.priceCents ?? 0) * years)}`}
      busy={busy}
      disabled={!source}
      onAction={() => void buy()}
    >
      <div className='grid gap-5'>
        <dl className='space-y-2 text-sm'>
          {[
            [`Registration, ${years} ${years > 1 ? 'years' : 'year'}`, usd((quote?.priceCents ?? 0) * years)],
            ['Renewal per year', usd(quote?.renewalCents ?? 0)],
            ['WHOIS privacy', 'Included']
          ].map(([label, value]) => (
            <div key={label} className='flex justify-between'>
              <dt className='text-(--muted)'>{label}</dt>
              <dd className='tabular-nums'>{value}</dd>
            </div>
          ))}
        </dl>
        <Checkbox checked={renew} onChange={setRenew}>
          Renew automatically every year
        </Checkbox>
        <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
        {error && <Note kind='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

/** Search field and results with real availability. */
export function DomainSearch({
  start,
  onSearch,
  onBuy
}: {
  start: string;
  onSearch: (query: string) => void;
  onBuy: (quote: DomainQuote) => void;
}): React.JSX.Element {
  const [text, setText] = useState(start);
  const [want, setWant] = useState(8);
  const [typed, ...others] = namesFor(start);
  const { quotes, free, more } = useFreeNames(typed, others, want, 'Vercel');
  const names = typed ? [typed, ...free] : [];

  return (
    <div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setWant(8);
          onSearch(text.trim());
        }}
      >
        <Input
          type='search'
          size='large'
          value={text}
          autoCapitalize='off'
          spellCheck={false}
          before={<Search size={18} />}
          after={
            text ? (
              <Button type='submit' size='small'>
                Search
              </Button>
            ) : undefined
          }
          aria-label='Search for a domain'
          placeholder='Search for a domain or a word'
          className='h-12! rounded-lg'
          onChange={(event) => setText(event.target.value)}
        />
      </form>
      {start && !names.length && (
        <div className='mt-6'>
          <Empty icon={<Search size={24} />} title='No Domains Found'>
            Use letters, numbers and hyphens, such as <b>my-idea.com</b>.
          </Empty>
        </div>
      )}
      {names.length > 0 && (
        <Card className='mt-6 overflow-hidden'>
          <ul>
            {names.map((name, i) => {
              const quote = quotes[name];
              return (
                <li
                  key={name}
                  className={cn(
                    'flex min-h-14 items-center gap-3 px-4 py-2.5 not-first:border-t not-first:border-(--edge)',
                    i === 0 && 'bg-(--hover) @lg:py-4'
                  )}
                >
                  <span className='min-w-0 flex-1'>
                    <span
                      className={cn(
                        'block truncate font-medium',
                        i === 0 && 'text-lg',
                        quote && !quote.available && 'text-(--faint)'
                      )}
                    >
                      {name}
                    </span>
                    {quote && !quote.available && (
                      <span className='text-[13px] text-(--muted)'>
                        {quote.reason ?? 'Already registered'}
                      </span>
                    )}
                    {quote?.available && quote.minYears > 1 && (
                      <span className='text-[13px] text-(--muted)'>
                        Sold for {quote.minYears} years at a time
                      </span>
                    )}
                  </span>
                  {quote?.premium && quote.available && <Pill tone='amber'>Premium</Pill>}
                  {quote === undefined ? (
                    <Skeleton className='h-8 w-28' />
                  ) : quote?.available ? (
                    <>
                      <span className='text-right tabular-nums'>
                        {usd(quote.priceCents)}
                        <span className='block text-xs text-(--muted)'>renews {usd(quote.renewalCents)}</span>
                      </span>
                      <Button size='small' icon={<ShoppingCart size={14} />} onClick={() => onBuy(quote)}>
                        Buy
                      </Button>
                    </>
                  ) : quote?.taken ? (
                    <Button
                      size='small'
                      look='secondary'
                      onClick={() => openUrl(`https://www.namecheap.com/domains/offers/?domain=${name}`)}
                    >
                      Make Offer
                    </Button>
                  ) : (
                    <span className='flex items-center gap-1 text-[13px] text-(--muted)'>
                      {quote?.reason?.includes('own') ? <Check size={14} /> : <X size={14} />}
                      {quote?.reason?.includes('own')
                        ? 'Yours'
                        : quote && !quote.unknown
                          ? 'On its way'
                          : 'Unknown'}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {typed && more && (
        <button
          type='button'
          onClick={() => setWant(want + 10)}
          className={cn(
            ring,
            'mx-auto mt-4 block rounded-full px-4 py-2 shadow-[0_0_0_1px_var(--edge)] hover:bg-(--hover)'
          )}
        >
          Show More
        </button>
      )}
    </div>
  );
}
