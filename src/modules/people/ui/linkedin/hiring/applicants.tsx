import { useState } from 'react';
import cn from 'clsx';
import { Columns3, List, SquarePen } from 'lucide-react';
import { brainAvailable } from '@/brain';
import { MINUTE, useNow } from '@/kernel/clock';
import { plural } from '@/ui/format';
import { isOpenCandidate, moveTo, STAGE_NAME } from '../../../engine/candidates';
import { hiring } from '../../../engine/state';
import { STAGES } from '../../../engine/types';
import { usd } from '../../../engine/words';
import {
  Button,
  Card,
  Chip,
  Empty,
  Face,
  look,
  RoundButton,
  Silent,
  Small,
  SubBar,
  useNav,
  useWho
} from '../kit';
import { age } from '../post';
import { CandidateView } from './candidate';
import type { Id } from '@/contracts/common';
import type { Candidate, Job, Stage } from '../../../engine/types';

const FILTERS = [
  { id: 'open', label: 'In process', test: isOpenCandidate },
  { id: 'new', label: 'New', test: (c: Candidate) => !c.seen && isOpenCandidate(c) },
  { id: 'good', label: 'Good fit', test: (c: Candidate) => c.rating === 'good' },
  { id: 'maybe', label: 'Maybe', test: (c: Candidate) => c.rating === 'maybe' },
  { id: 'no', label: 'Not a fit', test: (c: Candidate) => c.rating === 'no' },
  { id: 'gone', label: 'Archived', test: (c: Candidate) => !isOpenCandidate(c) }
] as const;
/** Columns one can drag people into; the later ones follow from what happened. */
const FREE: Stage[] = ['applied', 'screen', 'interview'];

export function Applicants({ jobId, candidateId }: { jobId: Id; candidateId?: Id }): React.JSX.Element {
  const { navigate } = useNav();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('open');
  const [board, setBoard] = useState(false);
  const [order, setOrder] = useState<'new' | 'pay' | 'years'>('new');
  const job = hiring.use((s) => s.jobs[jobId]);
  const all = hiring.use((s) => Object.values(s.candidates).filter((c) => c.jobId === jobId));
  if (!job)
    return (
      <Empty title='This job no longer exists'>
        <Button look='line' onClick={() => navigate('/hiring')}>
          Your job posts
        </Button>
      </Empty>
    );
  const test = FILTERS.find((f) => f.id === filter)!.test;
  const list = all
    .filter(test)
    .sort((a, b) =>
      order === 'pay'
        ? a.asksCents - b.asksCents
        : order === 'years'
          ? b.years - a.years
          : b.appliedAt - a.appliedAt
    );
  const chosen = all.find((c) => c.id === candidateId);
  const base = `/hiring/jobs/${jobId}/applicants`;
  return (
    <div className='flex h-full flex-col'>
      {!chosen && (
        <SubBar title={job.title}>
          <RoundButton aria-label='Edit job' onClick={() => navigate(`/hiring/jobs/${jobId}`)}>
            <SquarePen size={20} />
          </RoundButton>
        </SubBar>
      )}
      <div
        className={cn(
          'shrink-0 border-b border-(--li-line) bg-(--li-bar) px-3 py-2 @3xl:px-6',
          chosen && 'hidden @3xl:block'
        )}
      >
        <div className='mx-auto flex max-w-[1128px] flex-wrap items-center gap-2'>
          <div className='hidden min-w-0 @3xl:block'>
            <h1 className='truncate text-[20px] leading-7 font-semibold'>{job.title}</h1>
            <Small>
              {[job.location, job.workplace, plural(all.length, 'applicant'), plural(job.views, 'view')]
                .filter(Boolean)
                .join(' · ')}
              {job.status !== 'open' && ` · ${job.status === 'paused' ? 'Paused' : 'Closed'}`}
            </Small>
          </div>
          <div className={cn('flex min-w-0 flex-1 gap-1.5 overflow-x-auto @3xl:justify-end', look.hideBar)}>
            {!board &&
              FILTERS.map(({ id, label, test: match }) => (
                <Chip key={id} on={id === filter} onClick={() => setFilter(id)}>
                  {label} {all.filter(match).length || ''}
                </Chip>
              ))}
          </div>
          <RoundButton
            aria-label={board ? 'Show as a list' : 'Show as a board'}
            aria-pressed={board}
            onClick={() => setBoard(!board)}
          >
            {board ? <List size={22} /> : <Columns3 size={22} />}
          </RoundButton>
          <Button
            look='line'
            className='hidden @3xl:inline-flex'
            onClick={() => navigate(`/hiring/jobs/${jobId}`)}
          >
            Edit job
          </Button>
        </div>
      </div>
      {!all.length ? (
        <Waiting job={job} />
      ) : board && !chosen ? (
        <Board all={all} base={base} />
      ) : (
        <div className='mx-auto flex min-h-0 w-full max-w-[1128px] flex-1 @3xl:gap-4 @3xl:p-4'>
          <Card
            className={cn(
              'flex min-h-0 flex-col overflow-hidden @3xl:w-[340px] @3xl:shrink-0',
              chosen ? 'hidden @3xl:flex' : 'w-full'
            )}
          >
            <label className='flex items-center justify-between border-b border-(--li-line) px-4 py-2 text-[12px] text-(--li-soft)'>
              {plural(list.length, 'person', 'people')}
              <select
                value={order}
                aria-label='Sort'
                className='bg-transparent font-semibold text-(--li-text) [&>option]:bg-(--li-card)'
                onChange={({ target }) => setOrder(target.value as typeof order)}
              >
                <option value='new'>Newest</option>
                <option value='pay'>Lowest salary wish</option>
                <option value='years'>Most experience</option>
              </select>
            </label>
            <ul className='min-h-0 flex-1 overflow-y-auto'>
              {list.map((c) => (
                <Row key={c.id} candidate={c} on={c.id === candidateId} to={`${base}/${c.id}`} />
              ))}
              {!list.length && <Empty art='people' title='Nobody here' text='Choose another filter.' />}
            </ul>
          </Card>
          <div className={cn('min-h-0 min-w-0 flex-1', !chosen && 'hidden @3xl:block')}>
            {chosen ? (
              <CandidateView key={chosen.id} id={chosen.id} job={job} />
            ) : (
              <Card className='h-full'>
                <Empty
                  art='people'
                  title='Select an applicant'
                  text='Their resume, answers and everything that follows opens here.'
                />
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Waiting({ job }: { job: Job }): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <div className='mx-auto w-full max-w-[780px] @3xl:p-6'>
      <Card>
        <Empty
          art='people'
          title='No applicants yet'
          text={
            job.status === 'open'
              ? 'The first people usually apply within a few hours. You get a notification. Until then, look for people yourself.'
              : 'Nobody sees this job while it is not open.'
          }
        >
          <Button
            look='line'
            onClick={() => navigate(`/search/results/people?keywords=${encodeURIComponent(job.title)}`)}
          >
            Search for people
          </Button>
          <Button look='grey' onClick={() => navigate(`/jobs/view/${job.id}`)}>
            View job
          </Button>
        </Empty>
        {!brainAvailable('react') && <Silent what='Nobody can apply' />}
      </Card>
    </div>
  );
}

const DOT = { good: '#057642', maybe: '#c37d16', no: '#cb112d' };
const money = (cents: number): string => `${usd(Math.round(cents / 100_000) * 100_000)}`;

function Row({ candidate: c, on, to }: { candidate: Candidate; on: boolean; to: string }): React.JSX.Element {
  const { navigate, path } = useNav();
  const { name } = useWho(c.actorId);
  const now = useNow(MINUTE);
  return (
    <li>
      <button
        type='button'
        aria-current={on}
        className={cn(
          'flex w-full items-start gap-3 border-b border-(--li-line) px-4 py-3 text-left hover:bg-(--li-hover)',
          on && 'bg-(--li-blue-wash)'
        )}
        // From one applicant to the next: Back leads to the list, not through everybody.
        onClick={() => navigate(to, { replace: /applicants\/./.test(path) })}
      >
        <Face id={c.actorId} size={48} />
        <span className='min-w-0 flex-1 text-[14px] leading-5'>
          <span className='flex items-center gap-1.5'>
            <b className={cn('truncate', c.seen && 'font-semibold')}>{name}</b>
            {c.rating && (
              <span className='size-2 shrink-0 rounded-full' style={{ background: DOT[c.rating] }} />
            )}
            {!c.seen && (
              <span className='shrink-0 rounded-[2px] bg-(--li-green) px-1 text-[11px] leading-4 font-semibold text-(--li-card)'>
                New
              </span>
            )}
          </span>
          <span className='line-clamp-1'>{c.current}</span>
          <Small className='mt-0.5'>
            {STAGE_NAME[c.stage]} · {age(c.appliedAt, now)} · {plural(c.years, 'year')} · {money(c.asksCents)}
          </Small>
        </span>
      </button>
    </li>
  );
}

/** The pipeline as columns. People can be dragged between the first ones. */
function Board({ all, base }: { all: Candidate[]; base: string }): React.JSX.Element {
  const [over, setOver] = useState<Stage>();
  return (
    <div className='flex min-h-0 flex-1 gap-3 overflow-x-auto p-3 @3xl:px-6'>
      {STAGES.map((stage) => {
        const list = all.filter((c) => c.stage === stage).sort((a, b) => b.stageAt - a.stageAt);
        const free = FREE.includes(stage);
        if (!list.length && ['rejected', 'withdrawn', 'hired'].includes(stage)) return null;
        return (
          <section
            key={stage}
            aria-label={STAGE_NAME[stage]}
            className={cn(
              'flex w-[260px] shrink-0 flex-col rounded-lg bg-(--li-box) p-2',
              over === stage && 'outline-2 outline-(--li-blue)'
            )}
            onDragOver={(event) => {
              if (!free) return;
              event.preventDefault();
              setOver(stage);
            }}
            onDragLeave={() => setOver(undefined)}
            onDrop={(event) => {
              setOver(undefined);
              const c = all.find(({ id }) => id === event.dataTransfer.getData('text/plain'));
              if (c && free && c.stage !== stage && isOpenCandidate(c)) moveTo(c.id, stage);
            }}
          >
            <h2 className='flex justify-between px-1 pb-2 text-[14px] font-semibold'>
              {STAGE_NAME[stage]} <span className='text-(--li-soft)'>{list.length}</span>
            </h2>
            <ul className='min-h-0 flex-1 space-y-2 overflow-y-auto'>
              {list.map((c) => (
                <Tile key={c.id} candidate={c} to={`${base}/${c.id}`} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
function Tile({ candidate: c, to }: { candidate: Candidate; to: string }): React.JSX.Element {
  const { navigate } = useNav();
  const { name } = useWho(c.actorId);
  const now = useNow(MINUTE);
  return (
    <li
      draggable={isOpenCandidate(c)}
      onDragStart={(event) => event.dataTransfer.setData('text/plain', c.id)}
      className='cursor-pointer rounded-lg border border-(--li-line) bg-(--li-card) p-3 hover:shadow-[0_0_0_1px_var(--li-rule)]'
    >
      <button type='button' className='flex w-full gap-2 text-left' onClick={() => navigate(to)}>
        <Face id={c.actorId} size={36} />
        <span className='min-w-0 text-[14px] leading-5'>
          <b className='block truncate'>{name}</b>
          <Small className='line-clamp-2'>{c.current}</Small>
          <Small className='mt-1'>
            {money(c.asksCents)} · {age(c.stageAt, now)}
          </Small>
        </span>
      </button>
    </li>
  );
}
