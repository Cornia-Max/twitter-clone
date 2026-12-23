import { useMemo, useState } from 'react';
import cn from 'clsx';
import {
  ChevronDown,
  ChevronUp,
  CircleDollarSign,
  Cpu,
  List,
  Lock,
  LogIn,
  Scale,
  Search,
  SlidersHorizontal,
  Star,
  Table2,
  Type,
  X
} from 'lucide-react';
import { Spinner } from '@/ui/spinner';
import { fullName, isFree, useModels } from './engine/models';
import { openrouter, togglePin } from './engine/state';
import { Button, Card, day, focus, KIND_NAMES, MakerLogo, Modalities, price, Select, size } from './kit';
import type { ReactNode } from 'react';
import type { AiModelItem } from '@/contracts/mirror';
import type { Go } from './kit';

const SORTS = {
  newest: ['Newest', (a, b) => b.createdAt - a.createdAt],
  cheap: [
    'Pricing: Low to High',
    (a, b) => a.inputPerMUsd + a.outputPerMUsd - b.inputPerMUsd - b.outputPerMUsd
  ],
  dear: [
    'Pricing: High to Low',
    (a, b) => b.inputPerMUsd + b.outputPerMUsd - a.inputPerMUsd - a.outputPerMUsd
  ],
  context: ['Context: High to Low', (a, b) => b.contextLength - a.contextLength]
} satisfies Record<string, [string, (a: AiModelItem, b: AiModelItem) => number]>;

const CONTEXTS = [0, 32_000, 128_000, 200_000, 1_000_000];
const PRICES = [Infinity, 10, 3, 1, 0.3, 0];

function Group({
  icon,
  title,
  start,
  children
}: {
  icon: ReactNode;
  title: string;
  start?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(!!start);
  return (
    <div className='py-1'>
      <button
        type='button'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(focus, 'flex h-9 w-full items-center gap-2 rounded text-left font-medium')}
      >
        {icon} <span className='flex-1'>{title}</span>{' '}
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {open && <div className='grid gap-1 pb-3 pl-2'>{children}</div>}
    </div>
  );
}
const Tick = ({
  label,
  on,
  onChange
}: {
  label: string;
  on: boolean;
  onChange: () => void;
}): React.JSX.Element => (
  <label className='flex h-8 cursor-pointer items-center gap-2 text-(--soft)'>
    <input type='checkbox' className='size-4 accent-(--violet)' checked={on} onChange={onChange} />{' '}
    <span className='truncate'>{label}</span>
  </label>
);

const toggled = (set: ReadonlySet<string>, value: string): Set<string> => {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
};

export const Loading = ({ failed, reload }: { failed: boolean; reload: () => void }): React.JSX.Element =>
  failed ? (
    <Card className='px-5 py-14 text-center'>
      <p className='font-medium'>The model catalogue cannot be reached</p>
      <p className='mt-1 text-(--muted)'>Check your connection and try again.</p>
      <Button className='mt-4' onClick={reload}>
        Try again
      </Button>
    </Card>
  ) : (
    <div className='grid place-items-center py-24'>
      <Spinner size={24} />
    </div>
  );

export function ModelsPage({
  author,
  start,
  go
}: {
  author?: string;
  start?: string;
  go: Go;
}): React.JSX.Element {
  const { data = [], failed, reload } = useModels();
  const { pinned } = openrouter.use((s) => ({ pinned: s.pinned }));
  const [query, setQuery] = useState(start ?? '');
  const [sort, setSort] = useState<keyof typeof SORTS>('newest');
  const [kinds, setKinds] = useState<ReadonlySet<string>>(new Set());
  const [makers, setMakers] = useState<ReadonlySet<string>>(new Set(author ? [author] : []));
  const [least, setLeast] = useState(0);
  const [most, setMost] = useState(0);
  const [open, setOpen] = useState(false);
  const [weights, setWeights] = useState(false);
  const [starred, setStarred] = useState(false);
  const [table, setTable] = useState(false);
  const [shown, setShown] = useState(40);
  const [compared, setCompared] = useState<string[] | null>(null);

  const all = useMemo(() => {
    const count = new Map<string, { name: string; n: number }>();
    for (const m of data) {
      const id = m.id.split('/')[0];
      count.set(id, { name: count.get(id)?.name ?? m.vendor, n: (count.get(id)?.n ?? 0) + 1 });
    }
    return [...count].sort(([, a], [, b]) => b.n - a.n);
  }, [data]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const list = data
    .filter(
      (m) =>
        words.every((word) => `${fullName(m)} ${m.id} ${m.description}`.toLowerCase().includes(word)) &&
        [...kinds].every((kind) => m.modalities.includes(kind)) &&
        (!makers.size || makers.has(m.id.split('/')[0])) &&
        m.contextLength >= CONTEXTS[least] &&
        m.inputPerMUsd <= PRICES[most] &&
        (!weights || m.openWeights) &&
        (!starred || pinned.includes(m.id))
    )
    .toSorted(SORTS[sort][1]);
  const range = 'w-full accent-(--violet)';
  const filters = (
    <>
      <Group icon={<LogIn size={16} />} title='Modalities' start>
        {KIND_NAMES.map(([id, name]) => (
          <Tick key={id} label={name} on={kinds.has(id)} onChange={() => setKinds(toggled(kinds, id))} />
        ))}
      </Group>
      <Group icon={<Cpu size={16} />} title='Context length' start>
        <input
          type='range'
          min={0}
          max={CONTEXTS.length - 1}
          value={least}
          aria-label='Least context length'
          className={range}
          onChange={(e) => setLeast(Number(e.target.value))}
        />
        <span className='text-xs text-(--muted)'>{least ? `At least ${size(CONTEXTS[least])}` : 'Any'}</span>
      </Group>
      <Group icon={<CircleDollarSign size={16} />} title='Prompt pricing' start>
        <input
          type='range'
          min={0}
          max={PRICES.length - 1}
          value={most}
          aria-label='Highest prompt price'
          className={range}
          onChange={(e) => setMost(Number(e.target.value))}
        />
        <span className='text-xs text-(--muted)'>
          {most === 0 ? 'Any' : PRICES[most] ? `At most ${price(PRICES[most])}/M` : 'Free only'}
        </span>
      </Group>
      <Group icon={<Type size={16} />} title='Model authors' start={!!author}>
        <div className='max-h-72 overflow-y-auto pr-1'>
          {all.map(([id, { name, n }]) => (
            <Tick
              key={id}
              label={`${name} (${n})`}
              on={makers.has(id)}
              onChange={() => setMakers(toggled(makers, id))}
            />
          ))}
        </div>
      </Group>
      <Group icon={<Lock size={16} />} title='Weights'>
        <Tick label='Open weights only' on={weights} onChange={() => setWeights(!weights)} />
      </Group>
    </>
  );
  const pick = (id: string): void =>
    setCompared(
      compared?.includes(id) ? compared.filter((c) => c !== id) : [...(compared ?? []), id].slice(-3)
    );
  const star = (m: AiModelItem): React.JSX.Element => (
    <button
      type='button'
      aria-label={`Pin ${m.name}`}
      aria-pressed={pinned.includes(m.id)}
      onClick={() => togglePin(m.id)}
      className={cn(focus, 'rounded p-1 text-(--muted) hover:text-(--ink)')}
    >
      <Star size={15} className={pinned.includes(m.id) ? 'fill-(--violet) text-(--violet)' : ''} />
    </button>
  );
  return (
    <div className='relative flex h-full'>
      <aside className='hidden w-[264px] shrink-0 overflow-y-auto border-r border-(--line) px-8 py-4 @4xl:block'>
        {filters}
      </aside>
      {open && (
        <div className='absolute inset-0 z-10 flex flex-col bg-(--page) @4xl:hidden'>
          <div className='flex h-12 shrink-0 items-center justify-between border-b border-(--line) px-4'>
            <b className='text-base'>Filter</b>
            <button
              type='button'
              aria-label='Close filters'
              onClick={() => setOpen(false)}
              className={cn(focus, 'rounded p-1')}
            >
              <X size={20} />
            </button>
          </div>
          <div className='min-h-0 flex-1 overflow-y-auto px-4 py-3'>{filters}</div>
          <div className='border-t border-(--line) p-3'>
            <Button look='primary' className='h-10 w-full' onClick={() => setOpen(false)}>
              Show {list.length} models
            </Button>
          </div>
        </div>
      )}
      <div className='min-w-0 flex-1 overflow-y-auto px-4 pt-3 pb-24 @4xl:px-6'>
        <div className='flex h-10 items-center justify-between'>
          <h1 className='font-(family-name:--head) text-[21px] font-bold'>Models</h1>
          <Button
            aria-pressed={!!compared}
            onClick={() => setCompared(compared ? null : [])}
            className='aria-pressed:bg-(--chosen)'
          >
            <Scale size={15} /> Compare
          </Button>
        </div>
        <div className='mt-2 flex flex-wrap gap-2'>
          <span className='relative min-w-0 flex-1 basis-full @xl:basis-52'>
            <Search size={15} className='absolute top-2.5 left-3 text-(--muted)' />
            <input
              type='search'
              value={query}
              aria-label='Search models'
              placeholder='Search models...'
              onChange={(e) => {
                setQuery(e.target.value);
                setShown(40);
              }}
              className='h-9 w-full rounded-md border border-(--line) bg-(--card) pr-2 pl-9 text-base outline-none placeholder:text-(--muted) focus:border-(--violet) @md:text-sm'
            />
          </span>
          <Select
            aria-label='Sort'
            className='w-auto! flex-1 @xl:max-w-52'
            value={sort}
            onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}
          >
            {Object.entries(SORTS).map(([id, [label]]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
          <Button
            className='h-9 aria-pressed:border-(--violet) aria-pressed:text-(--violet)'
            aria-pressed={starred}
            onClick={() => setStarred(!starred)}
          >
            <Star size={15} /> Pinned
          </Button>
          <span className='flex h-9 overflow-hidden rounded-md border border-(--line) bg-(--hover) p-0.5'>
            {(
              [
                [false, 'List', List],
                [true, 'Table', Table2]
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={label}
                type='button'
                aria-label={label}
                aria-pressed={table === value}
                onClick={() => setTable(value)}
                className={cn(
                  focus,
                  'flex items-center gap-1.5 rounded px-2.5 text-(--soft) aria-pressed:bg-(--card) aria-pressed:text-(--violet) aria-pressed:shadow-xs'
                )}
              >
                <Icon size={15} /> <span className='hidden @xl:inline'>{label}</span>
              </button>
            ))}
          </span>
        </div>
        <p className='mt-4 mb-3 border-b border-(--line) pb-2 text-(--soft)'>
          <span className='border-b-2 border-(--violet) pb-2 font-medium text-(--violet)'>All</span>
          <span className='ml-3'>{list.length} models</span>
        </p>
        {!data.length ? (
          <Loading failed={failed} reload={reload} />
        ) : !list.length ? (
          <Card className='px-5 py-14 text-center text-(--muted)'>
            No models found. Remove a filter or search for something else.
          </Card>
        ) : table ? (
          <div className='overflow-x-auto rounded-lg border border-(--line) bg-(--card)'>
            <table className='w-full min-w-[640px] text-[13px]'>
              <thead>
                <tr className='border-b border-(--line) text-left text-(--soft) [&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium'>
                  <th>Model</th>
                  <th className='text-right'>Input /M</th>
                  <th className='text-right'>Output /M</th>
                  <th className='text-right'>Context</th>
                  <th>Released</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, shown).map((m) => (
                  <tr
                    key={m.id}
                    onClick={() => (compared ? pick(m.id) : go(`/${m.id}`))}
                    className={cn(
                      'cursor-pointer border-b border-(--line) last:border-0 hover:bg-(--hover) [&>td]:px-4 [&>td]:py-2',
                      compared?.includes(m.id) && 'bg-(--chosen)'
                    )}
                  >
                    <td>
                      <button type='button' className={cn(focus, 'text-left font-medium')}>
                        {fullName(m)}
                      </button>
                    </td>
                    <td className='text-right tabular-nums'>{price(m.inputPerMUsd)}</td>
                    <td className='text-right tabular-nums'>{price(m.outputPerMUsd)}</td>
                    <td className='text-right tabular-nums'>{size(m.contextLength)}</td>
                    <td className='whitespace-nowrap'>{day(m.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ul className='grid gap-2'>
            {list.slice(0, shown).map((m) => (
              <li
                key={m.id}
                className={cn(
                  'rounded-lg border bg-(--card) p-4 @2xl:p-5',
                  compared?.includes(m.id) ? 'border-(--violet)' : 'border-(--line)'
                )}
              >
                <div className='flex items-start gap-2'>
                  <MakerLogo author={m.id.split('/')[0]} name={m.vendor} size={24} />
                  <span className='flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1'>
                    <button
                      type='button'
                      onClick={() => (compared ? pick(m.id) : go(`/${m.id}`))}
                      className={cn(focus, 'rounded text-left text-base font-semibold hover:underline')}
                    >
                      {fullName(m)}
                    </button>
                    <Modalities inputs={m.modalities} />
                    {isFree(m) && (
                      <span className='rounded bg-(--chosen) px-1.5 text-xs font-medium text-(--violet)'>
                        free
                      </span>
                    )}
                  </span>
                  <span className='hidden whitespace-nowrap text-(--soft) @xl:block'>
                    {size(m.contextLength)} tokens
                  </span>
                  {star(m)}
                </div>
                <p className='mt-1.5 line-clamp-2 text-(--soft)'>{m.description}</p>
                <div className='mt-2.5 overflow-hidden'>
                  <p className='-ml-2 flex flex-wrap items-center text-(--soft) *:-ml-px *:border-l *:border-(--line) *:px-2'>
                    <span>
                      by{' '}
                      <button
                        type='button'
                        onClick={() => go(`/${m.id.split('/')[0]}`)}
                        className={cn(focus, 'underline underline-offset-2')}
                      >
                        {m.id.split('/')[0]}
                      </button>
                    </span>
                    <span>{day(m.createdAt)}</span>
                    <span className='@xl:hidden'>{size(m.contextLength)} tokens</span>
                    <span>{price(m.inputPerMUsd)}/M input tokens</span>
                    <span>{price(m.outputPerMUsd)}/M output tokens</span>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {list.length > shown && (
          <div className='mt-5 text-center'>
            <Button className='h-9' onClick={() => setShown(shown + 40)}>
              Show more
            </Button>
          </div>
        )}
      </div>
      <button
        type='button'
        onClick={() => setOpen(true)}
        className={cn(
          focus,
          'absolute right-4 bottom-5 flex h-10 items-center gap-2 rounded-full border border-(--line) bg-(--page) px-4 font-medium shadow-lg @4xl:hidden',
          compared && 'hidden'
        )}
      >
        <SlidersHorizontal size={16} /> Filter
      </button>
      {compared && (
        <div className='absolute inset-x-0 bottom-0 flex items-center gap-3 border-t border-(--line) bg-(--page) px-4 py-3 shadow-lg @4xl:left-[264px]'>
          <span className='min-w-0 flex-1 truncate text-(--soft)'>
            {compared.length
              ? compared.map((id) => data.find((m) => m.id === id)?.name).join(', ')
              : 'Choose 2 or 3 models'}
          </span>
          <Button onClick={() => setCompared(null)}>Cancel</Button>
          <Button
            look='primary'
            disabled={compared.length < 2}
            onClick={() => go(`/compare/${compared.join('/')}`)}
          >
            Compare
          </Button>
        </div>
      )}
    </div>
  );
}

export function ComparePage({ ids, go }: { ids: string[]; go: Go }): React.JSX.Element {
  const { data = [], failed, reload } = useModels();
  const chosen = ids.flatMap((id) => data.find((m) => m.id === id) ?? []);
  const rows: [string, (m: AiModelItem) => ReactNode][] = [
    ['Author', (m) => m.vendor],
    ['Released', (m) => day(m.createdAt)],
    ['Context', (m) => `${size(m.contextLength)} tokens`],
    ['Input /M', (m) => price(m.inputPerMUsd)],
    ['Output /M', (m) => price(m.outputPerMUsd)],
    ['Modalities', (m) => <Modalities key='m' inputs={m.modalities} />],
    ['Weights', (m) => (m.openWeights ? 'Open' : 'Closed')],
    ['About', (m) => <span className='text-(--soft)'>{m.description}</span>]
  ];
  return (
    <div className='mx-auto max-w-5xl px-4 py-8 @4xl:px-6'>
      <h1 className='mb-6 font-(family-name:--head) text-2xl font-bold'>Compare models</h1>
      {!data.length ? (
        <Loading failed={failed} reload={reload} />
      ) : (
        <div className='overflow-x-auto rounded-lg border border-(--line) bg-(--card)'>
          <table className='w-full min-w-[620px] table-fixed'>
            <thead>
              <tr className='border-b border-(--line)'>
                <th className='w-28' />
                {chosen.map((m) => (
                  <th key={m.id} className='p-4 text-left'>
                    <button
                      type='button'
                      onClick={() => go(`/${m.id}`)}
                      className={cn(
                        focus,
                        'flex items-center gap-2 rounded text-left font-semibold hover:underline'
                      )}
                    >
                      <MakerLogo author={m.id.split('/')[0]} name={m.vendor} size={22} /> {m.name}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, cell]) => (
                <tr key={label} className='border-b border-(--line) align-top last:border-0'>
                  <th className='p-4 text-left font-medium text-(--soft)'>{label}</th>
                  {chosen.map((m) => (
                    <td key={m.id} className='p-4'>
                      {cell(m)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className='mt-5 flex gap-2'>
        <Button className='h-9' onClick={() => go('/models')}>
          Choose others
        </Button>
        {chosen.length > 0 && (
          <Button
            look='primary'
            className='h-9'
            onClick={() => go(`/chat?models=${chosen.map((m) => encodeURIComponent(m.id)).join(',')}`)}
          >
            Ask them all
          </Button>
        )}
      </div>
    </div>
  );
}
