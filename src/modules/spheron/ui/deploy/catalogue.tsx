import { useState } from 'react';
import { Check, Search, SearchX, X } from 'lucide-react';
import { Spinner } from '@/ui/spinner';
import { regionName } from '../../engine/catalog';
import {
  choices,
  filterGroups,
  filterPath,
  isFiltered,
  matchesName,
  NO_FILTERS,
  PAGE_SIZE,
  readFilters,
  SORTS
} from '../../engine/filters';
import { useBalance, useInstances, useMarket, useSshKeys } from '../hooks';
import { Empty, Input, LinkButton, Note, Outline, Primary, Select, Tabs } from '../kit/controls';
import { Box, Caps, PageHead, Panel, Square } from '../kit/panel';
import { moment } from '../labels';
import { GpuCard, SoldOutCard } from './gpu-card';
import type { Filters, Sort } from '../../engine/filters';

type Go = (to: string, options?: { replace?: boolean }) => void;

/** What a new team still has to do before it can deploy. */
function FirstSteps({ go }: { go: Go }): React.JSX.Element | null {
  const { balanceCents } = useBalance();
  const keys = useSshKeys();
  const instances = useInstances();
  const steps = [
    {
      done: balanceCents > 0,
      title: 'Add credits',
      text: 'Credits start at $15 by card and are billed by the second.',
      action: 'Add credits',
      to: '/billing'
    },
    {
      done: keys.length > 0,
      title: 'Add your SSH key',
      text: 'Create one with ssh-keygen and save the public half. It is how you sign in to every instance.',
      action: 'Add SSH key',
      to: '/settings/ssh-keys?add=1'
    },
    {
      done: instances.length > 0,
      title: 'Deploy a GPU',
      text: 'Pick a GPU below. Provisioning usually takes less than a minute and is not billed.',
      action: null,
      to: ''
    }
  ];
  if (steps[0].done && steps[1].done) return null;
  const next = steps.findIndex((step) => !step.done);
  return (
    <Panel className='mt-6 p-5'>
      <p className='flex items-center gap-2'>
        <Square />
        <Caps>Get started</Caps>
      </p>
      <ol className='mt-4 grid gap-3 @4xl:grid-cols-3'>
        {steps.map((step, i) => (
          <li key={step.title}>
            <Box className='flex h-full flex-col p-4' mark={i === next ? 'blue' : 'grey'}>
              <p className='flex items-center gap-2 font-mono text-sm'>
                <span className='text-(--accent-ink)'>{`0${i + 1}`}</span>
                {step.title}
                {step.done && <Check aria-label='Done' size={14} className='text-(--good)' />}
              </p>
              <p className='mt-1.5 text-xs leading-5 text-(--muted)'>{step.text}</p>
              {step.action && !step.done && (
                <div className='mt-auto pt-3'>
                  {i === next ? (
                    <Primary className='h-8 px-4' icon={null} onClick={() => go(step.to)}>
                      {step.action}
                    </Primary>
                  ) : (
                    <Outline onClick={() => go(step.to)}>{step.action}</Outline>
                  )}
                </div>
              )}
            </Box>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

const Pages = ({
  page,
  pages,
  onPage
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
}): React.JSX.Element => (
  <nav aria-label='Pages' className='mt-6 flex flex-wrap items-center gap-1.5'>
    <span className='mr-auto text-xs text-(--muted)'>
      Page {page} of {pages}
    </span>
    <Outline disabled={page === 1} className='hidden @md:inline-flex' onClick={() => onPage(1)}>
      First
    </Outline>
    <Outline disabled={page === 1} onClick={() => onPage(page - 1)}>
      Previous
    </Outline>
    {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
      <Outline
        key={n}
        aria-current={n === page ? 'page' : undefined}
        aria-label={`Page ${n}`}
        className={n === page ? 'border-(--accent)! px-2.5 text-(--accent-ink)!' : 'px-2.5'}
        onClick={() => onPage(n)}
      >
        {n}
      </Outline>
    ))}
    <Outline disabled={page === pages} onClick={() => onPage(page + 1)}>
      Next
    </Outline>
    <Outline disabled={page === pages} className='hidden @md:inline-flex' onClick={() => onPage(pages)}>
      Last
    </Outline>
  </nav>
);

export function Catalogue({ query, go }: { query: URLSearchParams; go: Go }): React.JSX.Element {
  const market = useMarket();
  const filters = readFilters(query);
  const [q, setQ] = useState(filters.q);
  const set = (patch: Partial<Filters>): void =>
    go(filterPath({ ...filters, q, page: 1, ...patch }), { replace: true });

  const { providers, regions, links } = choices(market.groups);
  const found = filterGroups(market.groups, filters);
  const gone = market.soldOut.filter((gpu) => !filters.q || matchesName(filters.q, gpu.gpuName, gpu.gpuType));
  const soldOut = filters.view === 'all' ? gone : [];
  const total = found.length + soldOut.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(filters.page, pages);
  const first = (page - 1) * PAGE_SIZE;
  const cards = [
    ...found.map((group) => ({ key: `${group.gpuType}:${group.bareMetal}`, group, gpu: null })),
    ...soldOut.map((gpu) => ({ key: gpu.gpuType, group: null, gpu }))
  ].slice(first, first + PAGE_SIZE);
  const any = (label: string): { value: string; label: string } => ({ value: '', label });

  return (
    <>
      <PageHead
        title='Deploy GPUs'
        hint='Configure, deploy, and scale your GPU instances with our streamlined wizard.'
        aside={
          <span className='flex items-center gap-2 font-mono text-xs text-(--muted)'>
            <span
              aria-hidden
              className={`size-1.5 ${market.live ? 'animate-pulse bg-(--good)' : 'bg-(--warn)'}`}
            />
            {market.live ? 'LIVE PRICES' : 'LAST KNOWN PRICES'}
          </span>
        }
      />
      <FirstSteps go={go} />
      {!market.loading && !market.live && (
        <Note tone='amber' className='mt-6'>
          The live offer list cannot be reached right now. Prices are the last known ones from{' '}
          {moment(market.at)}, and stock may have changed since.{' '}
          <LinkButton onClick={() => void market.reload()}>Try again</LinkButton>
        </Note>
      )}
      <div className='mt-7 flex flex-wrap items-end justify-between gap-3'>
        <div>
          <h2 className='font-mono text-base'>Select GPU Configuration</h2>
          <p className='mt-1 text-xs text-(--muted)'>
            {market.loading
              ? 'Reading offers from all providers'
              : total
                ? `Showing ${first + 1}-${first + cards.length} of ${total} GPU configurations`
                : 'Choose from available GPU offers across multiple providers'}
          </p>
        </div>
        <Tabs
          mono
          label='Stock'
          value={filters.view}
          onChange={(view) => set({ view })}
          tabs={[
            { id: 'available', label: `Available ${market.groups.filter((g) => g.offers.length).length}` },
            {
              id: 'all',
              label: `All ${market.groups.filter((g) => g.offers.length).length + market.soldOut.length}`
            }
          ]}
        />
      </div>
      <form
        role='search'
        className='mt-4 grid grid-cols-2 gap-2.5 @3xl:grid-cols-4 @5xl:grid-cols-6'
        onSubmit={(event) => {
          event.preventDefault();
          set({});
        }}
      >
        <div className='relative col-span-2 @3xl:col-span-4 @5xl:col-span-6'>
          <Search aria-hidden size={15} className='absolute top-1/2 left-3 -translate-y-1/2 text-(--muted)' />
          <Input
            aria-label='Search'
            value={q}
            placeholder='Search GPU models, providers, regions...'
            className='pr-9 pl-9'
            onChange={(event) => {
              setQ(event.target.value);
              set({ q: event.target.value });
            }}
          />
          {q && (
            <button
              type='button'
              aria-label='Clear search'
              className='absolute top-1/2 right-2 grid size-7 -translate-y-1/2 cursor-pointer place-items-center text-(--muted) hover:text-(--ink)'
              onClick={() => {
                setQ('');
                set({ q: '' });
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>
        <Select
          label='Provider'
          value={filters.provider}
          onChange={(provider) => set({ provider })}
          options={[any('All providers'), ...providers.map((p) => ({ value: p.id, label: p.name }))]}
        />
        <Select
          label='Region'
          value={filters.region}
          onChange={(region) => set({ region })}
          options={[any('All regions'), ...regions.map((r) => ({ value: r, label: regionName(r) }))]}
        />
        <Select
          label='Instance type'
          value={filters.type}
          onChange={(type) => set({ type })}
          options={[
            { value: '', label: 'All types' },
            { value: 'spot', label: 'Spot' },
            { value: 'dedicated', label: 'Dedicated' }
          ]}
        />
        <Select
          label='Interconnect'
          value={filters.link}
          onChange={(link) => set({ link })}
          options={[any('Any interconnect'), ...links.map((l) => ({ value: l, label: l }))]}
        />
        <Select
          label='Price'
          value={filters.max}
          onChange={(max) => set({ max })}
          options={[
            { value: 0, label: 'Any price' },
            ...[0.5, 1, 2, 3, 5].map((usd) => ({
              value: usd,
              label: `Up to $${usd.toFixed(2)} per GPU`
            }))
          ]}
        />
        <Select<Sort>
          label='Sort'
          value={filters.sort}
          onChange={(sort) => set({ sort })}
          options={Object.entries(SORTS).map(([value, label]) => ({ value: value as Sort, label }))}
        />
      </form>
      {market.loading ? (
        <div className='grid place-items-center gap-3 py-24 text-xs text-(--muted)'>
          <Spinner size={26} color='var(--accent)' />
          Loading GPU offers
        </div>
      ) : cards.length ? (
        <>
          <div className='mt-5 grid gap-4 @3xl:grid-cols-2 @7xl:grid-cols-3'>
            {cards.map(({ key, group, gpu }) =>
              group ? (
                <GpuCard
                  key={key}
                  group={group}
                  onPick={(offer) => go(`/deploy/${encodeURIComponent(offer.id)}`)}
                />
              ) : (
                <SoldOutCard key={key} gpu={gpu} />
              )
            )}
          </div>
          <Pages page={page} pages={pages} onPage={(to) => set({ page: to })} />
        </>
      ) : (
        <div className='mt-5'>
          <Empty
            icon={<SearchX size={18} />}
            title='No GPU configurations found'
            action={
              isFiltered(filters) ? (
                <Outline
                  onClick={() => {
                    setQ('');
                    go(filterPath({ ...NO_FILTERS, view: filters.view }), { replace: true });
                  }}
                >
                  Clear filters
                </Outline>
              ) : (
                <Outline onClick={() => void market.reload()}>Try again</Outline>
              )
            }
          >
            {isFiltered(filters)
              ? filters.view === 'available' && gone.length > 0 && filters.q
                ? 'Nothing in stock matches. Switch to All to see sold-out GPUs and be told when they return.'
                : 'Try another name, provider or region.'
              : 'The offer list is empty right now.'}
          </Empty>
        </div>
      )}
    </>
  );
}
