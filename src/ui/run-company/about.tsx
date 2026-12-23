import { useEffect, useState } from 'react';
import cn from 'clsx';
import { brainAvailable } from '@/brain';
import { openUrl } from '@/os/api';
import { wikidataAbout } from '@/mirror/wikidata';
import { compact } from '@/ui/format';
import { useActor } from '@/world/actors';
import { hostOf } from '@/world/employers';
import { usd } from '@/world/money';
import { useMovedTo } from '@/world/offices';
import { factsAbout, publicFacts } from '@/world/public-facts';
import { CompanyLogo } from './logo';
import type { ReactNode } from 'react';
import type { Id } from '@/contracts/common';
import type { WikidataCompany } from '@/mirror/wikidata';
import type { Known } from '@/world/public-facts';

interface Fact {
  label: string;
  value: string;
  /** Published by somebody, or worked out. */
  kind: 'fact' | 'estimate';
  from: string;
  url?: string;
}

const host = (url: string): string => new URL(url).hostname.replace(/^www\./, '');
const WIKIDATA = 'Wikidata';

/** What there is to know, each with where it comes from. */
export function rowsOf(data: WikidataCompany | null, known?: Known): Fact[] {
  const facts = known?.facts;
  const sources = known?.sources ?? [];
  const cite = (
    kind: 'public' | 'estimate',
    source: number | null,
    basis: string
  ): Omit<Fact, 'label' | 'value'> => {
    const url = source ? sources[source - 1]?.url : undefined;
    return kind === 'public' && url
      ? { kind: 'fact', from: host(url), url }
      : { kind: 'estimate', from: basis };
  };
  // Said by Claude without a number of a source: it counts as published only where one of the pages really says it.
  const said = (value: string): Omit<Fact, 'label' | 'value'> => {
    const page = sources.find(({ title, snippet }) => `${title} ${snippet}`.includes(value));
    return page
      ? { kind: 'fact', from: host(page.url), url: page.url }
      : { kind: 'estimate', from: 'Common knowledge, not checked' };
  };
  const wiki = { kind: 'fact' as const, from: WIKIDATA, url: data?.url };
  const number = (of: string) => facts?.numbers.find((n) => n.of === of);
  const other = (words: RegExp) => facts?.others.find(({ label }) => words.test(label));
  const rows: (Fact | undefined | false)[] = [
    data?.founded
      ? { label: 'Founded', value: data.founded, ...wiki }
      : !!facts?.founded && { label: 'Founded', value: facts.founded, ...said(facts.founded) },
    data?.headquarters
      ? { label: 'Seat', value: data.headquarters, ...wiki }
      : !!facts?.offices[0] && {
          label: 'Seat',
          value: facts.offices[0],
          ...said(facts.offices[0].split(',')[0])
        }
  ];
  const staff = number('staff');
  rows.push(
    staff
      ? {
          label: 'People',
          value: Math.round(staff.value).toLocaleString('en-US'),
          ...cite(staff.kind, staff.source, staff.basis)
        }
      : !!data?.staff && {
          label: 'People',
          value: `${data.staff.count.toLocaleString('en-US')}${data.staff.year ? ` (${data.staff.year})` : ''}`,
          ...wiki
        }
  );
  const worth = other(/valu|worth|market cap/i);
  if (worth)
    rows.push({ label: 'Worth', value: worth.value, ...cite(worth.kind, worth.source, worth.basis) });
  const revenue = number('revenue');
  rows.push(
    data?.revenue
      ? {
          label: 'Revenue in a year',
          value: `${new Intl.NumberFormat('en-US', { style: 'currency', currency: data.revenue.currency, notation: 'compact', maximumFractionDigits: 1 }).format(data.revenue.amount)}${data.revenue.year ? ` (${data.revenue.year})` : ''}`,
          ...wiki
        }
      : !!revenue &&
          revenue.value > 0 && {
            label: 'Revenue in a month',
            value: usd(revenue.value * 100, { compact: true }),
            ...cite(revenue.kind, revenue.source, revenue.basis)
          }
  );
  const customers = number('customers');
  if (customers && customers.value >= 1 && facts)
    rows.push({
      label: facts.unit.trim() || 'Customers',
      value:
        customers.value >= 100_000
          ? compact(customers.value)
          : Math.round(customers.value).toLocaleString('en-US'),
      ...cite(customers.kind, customers.source, customers.basis)
    });
  if (data?.head)
    rows.push({
      label: 'At the top today',
      value: `${data.head.name}, ${data.head.title.toLowerCase()}`,
      ...wiki
    });
  else if (facts?.head)
    rows.push({
      label: 'At the top today',
      value: `${facts.head.name}, ${facts.head.title}`,
      ...said(facts.head.name)
    });
  return rows.filter((row) => !!row);
}

const SOFT = 'text-[#5a616d] dark:text-[#a2a9b5]';

/** One page about an organisation, from public facts, before the player takes its chair. */
export function CompanyAbout({
  id,
  links = true,
  children
}: {
  id: Id;
  /** Sources can be opened. Not while the phone is being set up. */
  links?: boolean;
  /** What there is to decide, before the numbers: those fill in slowly and would push it away. */
  children?: ReactNode;
}): React.JSX.Element {
  const actor = useActor(id);
  const known = publicFacts.use((s) => ({ known: s.byId[id] })).known;
  const [data, setData] = useState<{ for: Id; found: WikidataCompany | null }>();
  const [state, setState] = useState<'reading' | 'done' | 'failed'>('reading');
  const able = brainAvailable('live');
  const domain = actor?.website ? hostOf(actor.website) : undefined;
  const name = actor?.name ?? '';

  useEffect(() => {
    if (!actor) return;
    let gone = false;
    void wikidataAbout(actor.name, domain)
      .catch(() => null)
      .then((found) => gone || setData({ for: id, found }));
    void (known ? Promise.resolve(known) : factsAbout(actor, 'live')).then(
      () => gone || setState('done'),
      () => gone || setState('failed')
    );
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once for each organisation
  }, [id]);

  const found = data?.for === id ? data.found : null;
  const moved = useMovedTo(id);
  const rows = rowsOf(found, known);
  if (moved) rows.unshift({ label: 'Moved to', value: moved, kind: 'fact', from: 'Decided in this world' });
  const text = known?.facts.description ?? (actor?.bio || found?.about);
  const waiting = able && !known && state === 'reading';
  return (
    <div>
      <div className='flex items-center gap-4'>
        <CompanyLogo name={name} domain={domain} src={actor?.avatarUrl} size={76} />
        <div className='min-w-0'>
          <h2 className='text-[28px] leading-8 font-semibold tracking-[-0.025em] [overflow-wrap:anywhere]'>
            {name}
          </h2>
          <p className={cn('mt-0.5 truncate text-[15px]', SOFT)}>{known?.facts.sector ?? domain}</p>
        </div>
      </div>
      {text && <p className='mt-5 text-[16px] leading-6 text-pretty first-letter:uppercase'>{text}</p>}
      {children}
      <dl className='mt-7' aria-busy={waiting}>
        {rows.map((row) => (
          <div key={row.label} className='border-t border-black/8 py-3 dark:border-white/10'>
            <div className='flex items-baseline justify-between gap-4'>
              <dt className={cn('text-[15px] first-letter:uppercase', SOFT)}>{row.label}</dt>
              <dd className='min-w-0 text-right text-[17px] font-medium tabular-nums'>{row.value}</dd>
            </div>
            <p className={cn('mt-0.5 text-[13px] leading-[18px]', SOFT)}>
              {row.kind === 'fact' ? 'Published by ' : 'Estimate. '}
              {links && row.url ? (
                <button
                  type='button'
                  className='underline underline-offset-2'
                  onClick={() => openUrl(row.url!)}
                >
                  {row.from}
                </button>
              ) : (
                row.from
              )}
            </p>
          </div>
        ))}
        {waiting &&
          Array.from({ length: Math.max(1, 5 - rows.length) }, (_, i) => (
            <div
              key={i}
              aria-hidden
              className='flex justify-between border-t border-black/8 py-4 dark:border-white/10'
            >
              <span className='h-4 w-24 animate-pulse rounded-full bg-black/8 dark:bg-white/10' />
              <span className='h-4 w-32 animate-pulse rounded-full bg-black/8 dark:bg-white/10' />
            </div>
          ))}
      </dl>
      {waiting && (
        <p className={cn('text-[14px]', SOFT)} role='status'>
          Reading what is public about {name}. You do not have to wait for it.
        </p>
      )}
      {!waiting && !rows.length && (
        <p className={cn('text-[14px] leading-5', SOFT)}>
          {able
            ? `Nothing with a number was found about ${name}. The game estimates what it needs.`
            : 'Without Claude only the open register can be read, and nobody inside can answer. Connect it in Settings.'}
        </p>
      )}
      <p className='mt-4 rounded-[18px] bg-black/5 px-4 py-3 text-[14px] leading-5 text-pretty dark:bg-white/8'>
        Everything inside is invented by this game: the staff, the board, the talks, the plans. It says
        nothing about what really goes on at {name}.
      </p>
    </div>
  );
}
