import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { openUrl } from '@/os/api';
import { count } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { labEntry } from '../../engine/race/labs';
import { getBrand } from '@/ui/brands';
import { BOARDS, boardId, useBoard } from './boards';
import { ArenaMenu, Button, LabLogo, RING } from './kit';
import type { ArenaBoardId } from '@/contracts/mirror';
import type { Row } from './boards';

const SMALL = new Set(['and', 'of', 'the', 'to']);
const title = (category: string): string =>
  category
    .replace(/^industry_/, '')
    .replace(/-/g, ' ')
    .split('_')
    .map((word) => (SMALL.has(word) ? word : word === 'ocr' ? 'OCR' : word[0].toUpperCase() + word.slice(1)))
    .join(' ');
const slug = (board: ArenaBoardId): string => board.replace(/_/g, '-');

const ALIAS: Record<string, string> = { alibaba: 'qwen' };
const labFor = (lab: string): ReturnType<typeof labEntry> => labEntry(ALIAS[lab] ?? lab);
function Logo({ lab }: { lab: string }): React.JSX.Element {
  const brand = labFor(lab)?.brand ?? (getBrand(lab) ? lab : undefined);
  if (brand) return <LabLogo brand={brand} size={16} />;
  return (
    <span
      className='grid size-4 shrink-0 place-items-center rounded bg-(--select) text-[10px] font-semibold uppercase'
      aria-hidden
    >
      {lab[0]}
    </span>
  );
}
const labName = (lab: string): string => labFor(lab)?.name ?? title(lab);
/** Most boards rate in points like chess; the agent board measures shares around zero. */
const score = (value: number): string =>
  Math.abs(value) < 10 ? `${value > 0 ? '+' : ''}${value.toFixed(3)}` : String(Math.round(value));

/** Half of the interval, in the unit of the board. */
const margin = ({ rating, low, high }: Row): string =>
  ((high - low) / 2).toFixed(Math.abs(rating) < 10 ? 3 : 0);

function Card({
  board,
  go
}: {
  board: (typeof BOARDS)[number];
  go: (to: string) => void;
}): React.JSX.Element {
  const { rows, state } = useBoard(board.id);
  return (
    <section className='flex min-w-0 flex-col rounded-2xl border border-(--line) bg-(--box)'>
      <button
        type='button'
        onClick={() => go(`/leaderboard/${slug(board.id)}`)}
        className={cn(
          'flex cursor-pointer items-center justify-between rounded-t-2xl px-4 pt-3.5 pb-2.5 text-left hover:opacity-75',
          RING
        )}
      >
        <span>
          <span className='block text-[16px] leading-6 font-semibold'>{board.name}</span>
          <span className='block text-[13px] text-(--soft)'>{board.text}</span>
        </span>
        <ChevronRight size={18} className='text-(--faint)' />
      </button>
      <table className='w-full text-[13px]'>
        <thead className='text-xs text-(--faint)'>
          <tr className='border-y border-(--line) [&>th]:py-1.5 [&>th]:font-medium'>
            <th className='w-13 pl-4 text-left'>Rank</th>
            <th className='text-left'>Model</th>
            <th className='w-16 text-right'>Score</th>
            <th className='w-20 pr-4 text-right'>Votes</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 10).map((row) => (
            <tr key={row.key} className='h-8.5 tabular-nums'>
              <td className='pl-4 text-(--soft)'>{row.rank}</td>
              <td className='max-w-0'>
                <span className='flex items-center gap-2'>
                  <Logo lab={row.lab} />
                  <span className='truncate' title={row.name}>
                    {row.name}
                  </span>
                  {row.sim && <SimMark provenance='simulated' />}
                </span>
              </td>
              <td className='text-right font-medium'>{score(row.rating)}</td>
              <td className='pr-4 text-right text-(--soft)'>{count(row.votes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <Nothing state={state} />}
      <div className='mt-auto px-2 pt-1 pb-2'>
        <Button look='bare' className='h-8! w-full' onClick={() => go(`/leaderboard/${slug(board.id)}`)}>
          View all
        </Button>
      </div>
    </section>
  );
}

const Preliminary = (): React.JSX.Element => (
  <span
    className='shrink-0 rounded border border-(--line) px-1 text-[11px] leading-4 text-(--soft)'
    title='Too few votes so far to rely on its place'
  >
    Preliminary
  </span>
);

const Nothing = ({ state }: { state: 'loading' | 'ready' | 'offline' }): React.JSX.Element => (
  <div className='grid min-h-40 place-items-center p-6 text-center text-(--soft)'>
    {state === 'loading' ? <Spinner size={20} /> : 'The published leaderboard cannot be reached right now.'}
  </div>
);

export function Leaderboards({
  board,
  category,
  go
}: {
  board: string;
  category: string;
  go: (to: string) => void;
}): React.JSX.Element {
  const id = boardId(board);
  return (
    <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 @3xl/app:px-8'>
      <div className='mx-auto max-w-[1180px] pt-5 pb-14'>
        <h1 className='text-[28px] leading-9 font-semibold tracking-[-0.02em]'>
          {id ? `${BOARDS.find((entry) => entry.id === id)?.name} Arena` : 'Leaderboard Overview'}
        </h1>
        <nav
          aria-label='Leaderboards'
          className='thin-scrollbar -mx-4 mt-4 mb-5 flex gap-1 overflow-x-auto border-b border-(--line) px-4 @3xl/app:mx-0 @3xl/app:px-0'
        >
          {[{ id: '', name: 'Overview' }, ...BOARDS].map((entry) => {
            const active = entry.id === (id ?? '');
            return (
              <button
                key={entry.id}
                type='button'
                aria-current={active ? 'page' : undefined}
                onClick={() =>
                  go(entry.id ? `/leaderboard/${slug(entry.id as ArenaBoardId)}` : '/leaderboard')
                }
                className={cn(
                  '-mb-px h-9 shrink-0 cursor-pointer border-b-2 px-2.5 text-[14px]',
                  RING,
                  active
                    ? 'border-(--ink) font-medium'
                    : 'border-transparent text-(--soft) hover:text-(--ink)'
                )}
              >
                {entry.name}
              </button>
            );
          })}
        </nav>
        {id ? (
          <Table key={`${id}${category}`} board={id} category={category || 'overall'} go={go} />
        ) : (
          <>
            <div className='grid gap-4 @4xl/app:grid-cols-2'>
              {BOARDS.slice(0, 8).map((entry) => (
                <Card key={entry.id} board={entry} go={go} />
              ))}
            </div>
            <Credit />
          </>
        )}
      </div>
    </div>
  );
}

function Credit({ publishedAt }: { publishedAt?: number }): React.JSX.Element {
  return (
    <p className='mt-6 text-[13px] leading-5 text-(--soft)'>
      Ratings and votes of real models:{' '}
      <button
        type='button'
        className='cursor-pointer text-(--link) hover:underline'
        onClick={() => openUrl('https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset')}
      >
        Arena leaderboard dataset
      </button>
      , CC BY 4.0
      {publishedAt
        ? `, published ${new Date(publishedAt).toLocaleDateString('en-US', { dateStyle: 'medium' })}`
        : ''}
      . Rows marked SIM are models and votes that exist only in this world.
    </p>
  );
}

const STEP = 100;
function Table({
  board,
  category,
  go
}: {
  board: ArenaBoardId;
  category: string;
  go: (to: string) => void;
}): React.JSX.Element {
  const { rows, categories, publishedAt, state } = useBoard(board, category);
  const [query, setQuery] = useState('');
  const [licence, setLicence] = useState<'all' | 'open' | 'closed'>('all');
  const [most, setMost] = useState(STEP);
  const wanted = query.trim().toLowerCase();
  const open = (row: Row): boolean => !/proprietary/i.test(row.licence);
  const hits = rows.filter(
    (row) =>
      (!wanted || `${row.name} ${labName(row.lab)}`.toLowerCase().includes(wanted)) &&
      (licence === 'all' || open(row) === (licence === 'open'))
  );
  const votes = rows.reduce((sum, row) => sum + row.votes, 0);
  return (
    <>
      <div className='mb-4 flex flex-wrap items-center gap-2'>
        {categories.length > 1 && (
          <ArenaMenu
            label='Category'
            trigger={
              <Button>
                {title(category)} <ChevronDown size={14} />
              </Button>
            }
            items={categories.map((entry) => ({
              label: title(entry),
              checked: entry === category,
              onSelect: () => go(`/leaderboard/${slug(board)}/${entry}`)
            }))}
          />
        )}
        <ArenaMenu
          label='Licence'
          trigger={
            <Button>
              {{ all: 'All licences', open: 'Open models', closed: 'Proprietary' }[licence]}{' '}
              <ChevronDown size={14} />
            </Button>
          }
          items={(['all', 'open', 'closed'] as const).map((entry) => ({
            label: { all: 'All licences', open: 'Open models', closed: 'Proprietary' }[entry],
            checked: entry === licence,
            onSelect: () => setLicence(entry)
          }))}
        />
        <label className='relative min-w-44 flex-1 @3xl/app:max-w-72'>
          <Search size={16} className='absolute top-2.5 left-3 text-(--faint)' />
          <input
            aria-label='Search models'
            placeholder='Search models or labs'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={cn(
              'h-9 w-full rounded-lg border border-(--line) bg-(--box) pr-3 pl-9 placeholder:text-(--faint)',
              RING
            )}
          />
        </label>
        {rows.length > 0 && (
          <span className='text-[13px] text-(--soft) @3xl/app:ml-auto'>
            {count(rows.length)} models · {count(votes)} votes
          </span>
        )}
      </div>
      <div className='overflow-hidden rounded-2xl border border-(--line) bg-(--box)'>
        <table className='w-full'>
          <thead className='text-[13px] text-(--soft)'>
            <tr className='border-b border-(--line) [&>th]:h-10 [&>th]:font-medium'>
              <th className='w-15 pl-4 text-left'>Rank</th>
              <th className='text-left'>Model</th>
              <th className='w-28 pr-4 text-right @3xl/app:pr-0'>Score</th>
              <th className='hidden w-28 text-right @3xl/app:table-cell'>Votes</th>
              <th className='hidden w-44 pr-4 pl-10 text-left @4xl/app:table-cell'>Licence</th>
            </tr>
          </thead>
          <tbody>
            {hits.slice(0, most).map((row) => (
              <tr
                key={row.key}
                className='border-b border-(--line) tabular-nums last:border-0 hover:bg-(--hover)/60'
              >
                <td className='py-2.5 pl-4 text-(--soft)'>{row.rank}</td>
                <td className='max-w-0'>
                  <span className='flex items-center gap-2.5'>
                    <Logo lab={row.lab} />
                    <span className='min-w-0'>
                      <span className='flex items-center gap-2'>
                        {row.url ? (
                          <button
                            type='button'
                            onClick={() => openUrl(row.url!)}
                            className={cn(
                              'cursor-pointer truncate rounded-sm text-left font-medium hover:underline',
                              RING
                            )}
                          >
                            {row.name}
                          </button>
                        ) : (
                          <span className='truncate font-medium'>{row.name}</span>
                        )}
                        {row.sim && <SimMark provenance='simulated' />}
                      </span>
                      <span className='flex items-center gap-2 text-xs text-(--soft)'>
                        <span className='truncate'>{labName(row.lab)}</span>
                        {row.preliminary && <Preliminary />}
                      </span>
                    </span>
                  </span>
                </td>
                <td className='pr-4 text-right @3xl/app:pr-0'>
                  <span className='font-medium'>{score(row.rating)}</span>
                  <span
                    className='ml-1.5 text-xs text-(--soft)'
                    title={`95% interval ${score(row.low)} to ${score(row.high)}`}
                  >
                    ±{margin(row)}
                  </span>
                </td>
                <td className='hidden text-right text-(--soft) @3xl/app:table-cell'>{count(row.votes)}</td>
                <td className='hidden max-w-44 truncate pr-4 pl-10 text-(--soft) @4xl/app:table-cell'>
                  {row.licence}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? (
          <Nothing state={state} />
        ) : (
          !hits.length && <p className='p-10 text-center text-(--soft)'>No model matches these filters.</p>
        )}
      </div>
      {hits.length > most && (
        <div className='mt-4 flex justify-center'>
          <Button onClick={() => setMost(most + STEP)}>Show more</Button>
        </div>
      )}
      <p className='mt-5 text-[13px] leading-5 text-(--soft)'>
        Rank is one more than the number of models whose interval lies entirely above. The ± is half of the
        95% interval.
      </p>
      <Credit publishedAt={publishedAt} />
    </>
  );
}
