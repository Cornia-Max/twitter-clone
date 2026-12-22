import { useCallback, useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { Bookmark, BriefcaseBusiness, Check, ExternalLink, SquarePen } from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { mirror, useMirror } from '@/mirror';
import { openUrl, share, toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { plural } from '@/ui/format';
import { Markdown } from '@/ui/markdown';
import { useCompany } from '@/world/company';
import { useHoldings } from '@/world/holdings';
import { getPlayer } from '@/world/player';
import { BOARD_NAMES, boardJobs, matching, plainAd, realJob } from '../../engine/boards';
import { layJobs, leadsPage, ownPosting, pages, takeOff } from '../../engine/pages';
import { candidatesFor, hiring, linkedin, PAGE } from '../../engine/state';
import { usd } from '../../engine/words';
import { Icon } from './icons';
import {
  Bones,
  Button,
  Card,
  Empty,
  Face,
  Go,
  RoundButton,
  Small,
  SubBar,
  Trouble,
  useDark,
  useNav
} from './kit';
import { since } from './post';
import type { RealJob } from '../../engine/boards';
import type { Job } from '../../engine/types';

/** Real positions from public job boards. The boards come in one after the other, each shows up as soon as it is there. */
export function useRealJobs(words: string): {
  jobs: RealJob[];
  state: 'loading' | 'ready' | 'failed';
  retry: () => void;
} {
  const [all, setAll] = useState<RealJob[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let alive = true;
    void (async () => {
      let reached = 0;
      const got = new Map<string, RealJob[]>();
      for (let i = 0; i < BOARD_NAMES.length && alive; i += 3) {
        await Promise.all(
          BOARD_NAMES.slice(i, i + 3).map((board) =>
            boardJobs(board).then(
              (jobs) => {
                reached++;
                got.set(board, jobs);
              },
              () => undefined
            )
          )
        );
        if (alive) setAll([...got.values()].flat());
        // The first three did not answer: there is no connection.
        if (!reached) break;
      }
      if (alive) setState(reached ? 'ready' : 'failed');
    })();
    return () => void (alive = false);
  }, [turn]);
  const changed = pages.use((s) => s.byId);
  // What the companies here took down or put up is in every list at once.
  const jobs = useMemo(() => matching(layJobs(all, changed), words), [all, words, changed]);
  const retry = useCallback(() => {
    setState('loading');
    setTurn((n) => n + 1);
  }, []);
  return { jobs, state, retry };
}

const toggleSaved = (id: string): void =>
  linkedin.set(
    (s) =>
      void (s.savedJobs = s.savedJobs.includes(id)
        ? s.savedJobs.filter((x) => x !== id)
        : [id, ...s.savedJobs])
  );

function SaveButton({ id }: { id: string }): React.JSX.Element {
  const saved = linkedin.use((s) => s.savedJobs.includes(id));
  return (
    <RoundButton
      aria-label={saved ? 'Unsave job' : 'Save job'}
      aria-pressed={saved}
      onClick={() => toggleSaved(id)}
    >
      <Bookmark size={20} className={saved ? 'fill-current text-(--li-blue)' : undefined} />
    </RoundButton>
  );
}

export function JobRows({ jobs }: { jobs: RealJob[] }): React.JSX.Element {
  const now = useNow(MINUTE);
  const applied = linkedin.use((s) => s.appliedJobs);
  return (
    <ul>
      {jobs.map((job) => (
        <li key={job.id} className='flex items-start gap-1 border-t border-(--li-line) pr-1 first:border-0'>
          <Go to={`/jobs/view/${job.id}`} className='flex min-w-0 flex-1 gap-3 py-3 pl-4'>
            <Avatar
              name={job.company}
              src={mirror.faviconUrl(job.domain, 128)}
              size={48}
              square
              className='rounded-[2px]! bg-white'
            />
            <span className='min-w-0 flex-1'>
              <b className='line-clamp-2 text-[16px] leading-5 font-semibold text-(--li-blue)'>{job.title}</b>
              <span className='block text-[14px] leading-5'>{job.company}</span>
              <span className='line-clamp-1 text-[14px] leading-5 text-(--li-soft)'>{job.location}</span>
              <Small className='mt-1'>
                {applied[job.id] ? <span className='text-(--li-green)'>Applied · </span> : null}
                {job.at ? since(job.at, now) : ''}
              </Small>
            </span>
          </Go>
          <span className='pt-2'>
            <SaveButton id={job.id} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What somebody with this headline would look for. */
const wishFrom = (headline: string): string => {
  const title = headline.split(/ at | \| |,/)[0].trim();
  return /founder|ceo|student|owner/i.test(title) ? '' : title.split(' ').slice(-2).join(' ');
};

export function JobsHome({
  words: start,
  saved: only
}: {
  words: string;
  saved?: boolean;
}): React.JSX.Element {
  const { navigate } = useNav();
  const me = linkedin.use((s) => s.me);
  const { savedJobs, appliedJobs } = linkedin.use((s) => ({
    savedJobs: s.savedJobs,
    appliedJobs: s.appliedJobs
  }));
  const [words, setWords] = useState(start);
  const [query, setQuery] = useState(start);
  const [shown, setShown] = useState(20);
  const mine = hiring.use((s) => Object.values(s.jobs));
  const { jobs, state, retry } = useRealJobs(query);
  const wish = useRealJobs(wishFrom(me?.headline ?? '')).jobs;
  const list = only
    ? jobs.filter((j) => savedJobs.includes(j.id) || appliedJobs[j.id])
    : query
      ? jobs
      : wish.length
        ? wish
        : jobs;
  const row =
    'flex items-center gap-3 px-4 py-2.5 text-[16px] font-semibold text-(--li-soft) hover:bg-(--li-hover)';
  return (
    <div className='flex h-full flex-col'>
      {only && <SubBar title='My jobs' />}
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto grid max-w-[1128px] items-start gap-2 @3xl:gap-6 @3xl:px-4 @3xl:py-6 @4xl:grid-cols-[225px_minmax(0,1fr)] @7xl:px-0'>
          <div className='space-y-2'>
            <Card className='flex py-1 @4xl:block @4xl:py-2'>
              <Go to='/my-items/saved-jobs' className={cn(row, 'flex-1 justify-center @4xl:justify-start')}>
                <Bookmark size={20} /> My jobs
              </Go>
              <Go to='/hiring' className={cn(row, 'flex-1 justify-center @4xl:justify-start')}>
                <BriefcaseBusiness size={20} /> {mine.length ? `Your job posts (${mine.length})` : 'Hiring'}
              </Go>
            </Card>
            <button
              type='button'
              className='hidden h-10 w-full items-center justify-center gap-2 rounded-full text-[14px] font-semibold text-(--li-blue) shadow-[inset_0_0_0_1px_var(--li-blue)] hover:bg-(--li-blue-wash) @4xl:flex'
              onClick={() => navigate('/hiring/new')}
            >
              <SquarePen size={18} /> Post a job
            </button>
          </div>
          <div className='min-w-0 space-y-2'>
            {!only && (
              <Card className='p-3'>
                <form
                  role='search'
                  className='flex gap-2'
                  onSubmit={(event) => {
                    event.preventDefault();
                    setQuery(words.trim());
                    setShown(20);
                  }}
                >
                  <span className='relative flex-1'>
                    <Icon
                      name='search'
                      size={16}
                      className='absolute top-1/2 left-3 -translate-y-1/2 text-(--li-soft)'
                    />
                    <input
                      value={words}
                      aria-label='Title, skill or company'
                      placeholder='Title, skill or company'
                      className='h-9 w-full rounded-[4px] bg-(--li-field) pr-2 pl-9 text-[14px] outline-none placeholder:text-(--li-soft)'
                      onChange={({ target }) => setWords(target.value)}
                    />
                  </span>
                  <Button type='submit' className='h-9'>
                    Search
                  </Button>
                </form>
              </Card>
            )}
            <Card className='pt-4 pb-2'>
              <h2 className='px-4 text-[20px] leading-7 font-semibold'>
                {only ? 'Saved and applied' : query ? `${query} jobs` : 'Top job picks for you'}
              </h2>
              <Small className='px-4 pb-1'>
                {only
                  ? 'Positions you kept or applied to'
                  : 'Real positions from the public job boards of these companies'}
                {query && state === 'ready' ? ` · ${plural(jobs.length, 'result')}` : ''}
              </Small>
              <JobRows jobs={list.slice(0, shown)} />
              {state === 'loading' && list.length < 3 && <Bones rows={4} />}
              {state === 'failed' && !list.length && (
                <Trouble text='The job boards cannot be reached right now.' onRetry={retry} />
              )}
              {state === 'ready' && !list.length && (
                <Empty
                  title={only ? 'No saved jobs yet' : 'No matching jobs found'}
                  text={only ? 'Tap the bookmark on a job to keep it here.' : 'Try fewer or other words.'}
                >
                  {only && <Button onClick={() => navigate('/jobs')}>Search for jobs</Button>}
                </Empty>
              )}
              {list.length > shown && (
                <button
                  type='button'
                  className='w-full border-t border-(--li-line) py-3 text-[16px] font-semibold text-(--li-soft) hover:bg-(--li-hover)'
                  onClick={() => setShown(shown + 20)}
                >
                  Show more
                </button>
              )}
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

export function JobView({ id }: { id: string }): React.JSX.Element {
  const own = hiring.use((s) => s.jobs[id]);
  return (
    <div className='flex h-full flex-col'>
      <SubBar title='Job'>
        <SaveButton id={id} />
      </SubBar>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[780px] space-y-2 @3xl:px-4 @3xl:py-6'>
          {own ? <OwnJob job={own} /> : <Real id={id} />}
        </div>
      </div>
    </div>
  );
}

const Facts = ({ items }: { items: React.ReactNode[] }): React.JSX.Element => (
  <p className='mt-1 text-[14px] leading-5 text-(--li-soft)'>
    {items.filter(Boolean).map((item, i) => (
      <span key={i}>
        {i > 0 && ' · '}
        {item}
      </span>
    ))}
  </p>
);

export const payRange = (job: Pick<Job, 'salaryMinCents' | 'salaryMaxCents'>): string =>
  job.salaryMaxCents ? `${kilo(job.salaryMinCents)}/yr - ${kilo(job.salaryMaxCents)}/yr` : '';
const kilo = (cents: number): string => (cents % 100_000 === 0 ? `$${cents / 100_000}K` : usd(cents));

function OwnJob({ job }: { job: Job }): React.JSX.Element {
  const { navigate } = useNav();
  const now = useNow(MINUTE);
  const company = useCompany();
  const applicants = candidatesFor(job.id).filter(({ source }) => source === 'applied').length;
  const pay = payRange(job);
  return (
    <>
      <Card className='px-4 py-5 @3xl:px-6'>
        <div className='flex items-center gap-2 text-[14px] font-semibold'>
          <Face id={PAGE} size={32} /> {company?.name}
        </div>
        <h1 className='mt-3 text-[24px] leading-[30px] font-semibold'>{job.title}</h1>
        <Facts
          items={[
            job.location || company?.address,
            since(job.postedAt, now),
            <span key='n' className={applicants < 10 ? 'font-semibold text-(--li-green)' : undefined}>
              {plural(applicants, 'applicant')}
            </span>
          ]}
        />
        <div className='mt-3 flex flex-wrap gap-2 text-[14px]'>
          {[pay, job.workplace, job.type].filter(Boolean).map((t) => (
            <span
              key={t}
              className='flex items-center gap-1 rounded-full px-3 py-1 font-semibold text-(--li-button) shadow-[inset_0_0_0_1px_var(--li-rule)]'
            >
              {t !== pay && <Check size={14} />} {t}
            </span>
          ))}
        </div>
        <div className='mt-4 flex flex-wrap gap-2'>
          <Button size='md' onClick={() => navigate(`/hiring/jobs/${job.id}/applicants`)}>
            View applicants
          </Button>
          <Button size='md' look='line' onClick={() => navigate(`/hiring/jobs/${job.id}`)}>
            Manage job
          </Button>
        </div>
        {job.status !== 'open' && (
          <p className='mt-3 text-[14px] text-(--li-red)'>
            {job.status === 'paused'
              ? 'Paused: nobody sees this job right now.'
              : 'No longer accepting applications'}
          </p>
        )}
      </Card>
      <Card className='px-4 py-5 @3xl:px-6'>
        <h2 className='mb-2 text-[20px] font-semibold'>About the job</h2>
        <Ad text={job.description} />
        {job.skills.length > 0 && (
          <p className='mt-4 text-[14px] leading-5'>
            <b>Skills:</b> {job.skills.join(', ')}
          </p>
        )}
      </Card>
    </>
  );
}
const Ad = ({ text }: { text: string }): React.JSX.Element => {
  const dark = useDark();
  return (
    <div
      className={cn(
        dark && 'dark',
        'text-[14px] leading-6 [&_h3]:mt-4 [&_h3]:mb-1 [&_h3]:text-[16px] [&_h3]:font-semibold [&_li]:my-1 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5'
      )}
    >
      <Markdown text={text} />
    </div>
  );
};

function Real({ id }: { id: string }): React.JSX.Element {
  const now = useNow(MINUTE);
  const { navigate } = useNav();
  const changed = pages.use((s) => s.byId);
  const { data, loading, failed, reload } = useMirror(() => realJob(id), [id, changed]);
  const applied = linkedin.use((s) => s.appliedJobs[id]);
  const [asking, setAsking] = useState(false);
  const text = useMemo(() => (data ? (data.text ?? plainAd(data.html)) : ''), [data]);
  const boss = useHoldings().find(
    ({ domain, companyId }) => domain === data?.job.domain && leadsPage(companyId)
  );
  if (!data && loading)
    return (
      <Card>
        <Bones rows={5} />
      </Card>
    );
  if (!data)
    return (
      <Card>
        {failed ? (
          <Trouble text='This job cannot be loaded right now.' onRetry={reload} />
        ) : (
          <Empty
            title='No longer accepting applications'
            text='The company took this position off its job board.'
          >
            <Button look='line' onClick={() => navigate('/jobs')}>
              Search for jobs
            </Button>
          </Empty>
        )}
      </Card>
    );
  const { job } = data;
  return (
    <>
      <Card className='px-4 py-5 @3xl:px-6'>
        <div className='flex items-center gap-2 text-[14px] font-semibold'>
          <Avatar
            name={job.company}
            src={mirror.faviconUrl(job.domain, 128)}
            size={32}
            square
            className='rounded-[2px]! bg-white'
          />{' '}
          {job.company}
        </div>
        <h1 className='mt-3 text-[24px] leading-[30px] font-semibold'>{job.title}</h1>
        <Facts items={[job.location, job.at ? since(job.at, now) : '']} />
        {applied ? (
          <p className='mt-4 flex items-center gap-2 text-[14px] text-(--li-green)'>
            <Check size={18} /> Applied {since(applied.at, now)}
          </p>
        ) : (
          <div className='mt-4 flex flex-wrap gap-2'>
            {!ownPosting(id) && (
              <Button
                size='md'
                onClick={() => {
                  setAsking(true);
                  openUrl(job.url);
                }}
              >
                Apply <ExternalLink size={16} />
              </Button>
            )}
            {boss && (
              <Button
                size='md'
                look='line'
                onClick={() => {
                  takeOff(boss.companyId, job);
                  toast(`“${job.title}” is no longer on LinkedIn.`);
                  navigate(`/company/${boss.companyId}`);
                }}
              >
                Take down
              </Button>
            )}
            <Button size='md' look='line' onClick={() => void share({ title: job.title, url: job.url })}>
              Share
            </Button>
          </div>
        )}
        {asking && !applied && (
          <div className='mt-4 rounded-lg bg-(--li-box) p-3 text-[14px] leading-5'>
            <b>Did you apply?</b>
            <p>Let us know, and we’ll keep track of your application.</p>
            <div className='mt-2 flex gap-2'>
              <Button
                look='line'
                onClick={() => {
                  linkedin.set(
                    (s) =>
                      void (s.appliedJobs[id] = {
                        at: clock.now(),
                        title: job.title,
                        company: job.company,
                        url: job.url
                      })
                  );
                  toast(`Good luck, ${getPlayer()?.firstName ?? 'and all the best'}!`);
                }}
              >
                Yes
              </Button>
              <Button look='grey' onClick={() => setAsking(false)}>
                No
              </Button>
            </div>
          </div>
        )}
        <Small className='mt-3'>
          {ownPosting(id)
            ? `Posted by ${job.company} in this world.`
            : `Real position from the public job board of ${job.company}. Applications open on the company’s own page.`}
        </Small>
      </Card>
      <Card className='px-4 py-5 @3xl:px-6'>
        <h2 className='mb-2 text-[20px] font-semibold'>About the job</h2>
        <Ad text={text} />
      </Card>
    </>
  );
}
