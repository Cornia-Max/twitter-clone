import { useState } from 'react';
import cn from 'clsx';
import { Copy, Pause, Play, SquarePen, Trash2 } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { openApp, openUrl, toast } from '@/os/api';
import { plural } from '@/ui/format';
import { Menu } from '@/ui/menu';
import { useCompany } from '@/world/company';
import { isOpenCandidate } from '../../../engine/candidates';
import { deleteJob, setJobStatus } from '../../../engine/jobs';
import { offerBlock } from '../../../engine/offers';
import { hiring, PAGE } from '../../../engine/state';
import { usd } from '../../../engine/words';
import {
  Block,
  Button,
  Card,
  Empty,
  Face,
  Go,
  RoundButton,
  Sheet,
  Small,
  SubBar,
  Tabs,
  useNav
} from '../kit';
import { age, Dots } from '../post';
import { Applicants } from './applicants';
import { JobForm } from './job-form';
import type { Job } from '../../../engine/types';

/** `/hiring`, `/hiring/new`, `/hiring/jobs/<id>` and `/hiring/jobs/<id>/applicants[/<candidate>]` */
export function Hiring({ at, query }: { at: string[]; query: URLSearchParams }): React.JSX.Element {
  const [first, id, section, candidate] = at;
  if (first === 'new') return <JobForm copyOf={query.get('copy') ?? undefined} />;
  if (first === 'jobs' && id)
    return section === 'applicants' ? (
      <Applicants jobId={id} candidateId={candidate} />
    ) : (
      <JobForm key={id} jobId={id} />
    );
  return <JobPosts />;
}

/** Follows the way out of a dead end that `offerBlock` names. */
export function useWayOut(): (path: string) => void {
  return (path) =>
    path.startsWith('gusto:') ? openApp('gusto', path.slice(6)) : openUrl(path, { preferApp: true });
}

function JobPosts(): React.JSX.Element {
  const { navigate } = useNav();
  const company = useCompany();
  const [tab, setTab] = useState<'open' | 'paused' | 'closed'>('open');
  const jobs = hiring.use((s) => Object.values(s.jobs).sort((a, b) => b.postedAt - a.postedAt));
  const list = jobs.filter((j) => j.status === tab);
  const of = (status: Job['status']): number => jobs.filter((j) => j.status === status).length;
  const go = useWayOut();
  const block = company ? offerBlock() : null;
  return (
    <div className='flex h-full flex-col'>
      <SubBar title='Your job posts' />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[880px] space-y-2 @3xl:px-4 @3xl:py-6'>
          <Card>
            <div className='flex items-center justify-between gap-3 px-4 pt-4 @3xl:px-6'>
              <h1 className='text-[20px] font-semibold'>Hire on LinkedIn</h1>
              <Button onClick={() => navigate('/hiring/new')}>
                <SquarePen size={16} /> Post a job
              </Button>
            </div>
            <Tabs
              className='px-2 @3xl:px-4'
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'open', label: `Open (${of('open')})` },
                { id: 'paused', label: `Paused (${of('paused')})` },
                { id: 'closed', label: `Closed (${of('closed')})` }
              ]}
            />
          </Card>
          {jobs.length > 0 && block && (
            <Block title='Before you can make an offer'>
              <p className='text-[14px] leading-5'>{block.text}</p>
              <Button look='line' className='mt-3' onClick={() => go(block.path)}>
                {block.why === 'company' ? 'Start a company' : 'Set up payroll'}
              </Button>
            </Block>
          )}
          <Card>
            <ul>
              {list.map((job) => (
                <JobRow key={job.id} job={job} />
              ))}
            </ul>
            {!list.length && (
              <Empty
                title={tab === 'open' ? 'No open jobs' : `No ${tab} jobs`}
                text={
                  tab === 'open'
                    ? 'Describe who you need. The first applications usually come within a few hours.'
                    : undefined
                }
              >
                {tab === 'open' && <Button onClick={() => navigate('/hiring/new')}>Post a job</Button>}
              </Empty>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function JobRow({ job }: { job: Job }): React.JSX.Element {
  const now = useNow(MINUTE);
  const { navigate } = useNav();
  const people = hiring.use((s) => Object.values(s.candidates).filter((c) => c.jobId === job.id));
  const fresh = people.filter((c) => !c.seen).length;
  const [deleting, setDeleting] = useState(false);
  return (
    <li className='flex items-start gap-3 border-t border-(--li-line) px-4 py-4 first:border-0 @3xl:px-6'>
      <Face id={PAGE} size={48} />
      <div className='min-w-0 flex-1 text-[14px] leading-5'>
        <Go
          to={`/hiring/jobs/${job.id}/applicants`}
          className='text-[16px] leading-6 font-semibold hover:text-(--li-blue) hover:underline'
        >
          {job.title}
        </Go>
        <p className='text-(--li-soft)'>{[job.location, `(${job.workplace})`].filter(Boolean).join(' ')}</p>
        <Small className='mt-0.5'>
          Posted {age(job.postedAt, now) === 'now' ? 'just now' : `${age(job.postedAt, now)} ago`} ·{' '}
          {plural(job.views, 'view')}
          {job.dailyBudgetCents > 0
            ? ` · Promoted, ${usd(job.dailyBudgetCents)} a day, ${usd(job.spentCents)} spent`
            : ' · Free'}
        </Small>
        <p className='mt-2 flex flex-wrap gap-2'>
          <Button look='line' onClick={() => navigate(`/hiring/jobs/${job.id}/applicants`)}>
            {plural(people.length, 'applicant')}
          </Button>
          {fresh > 0 && <span className='self-center font-semibold text-(--li-green)'>{fresh} new</span>}
          {people.some((c) => c.stage === 'offer' && isOpenCandidate(c)) && (
            <span className='self-center text-(--li-soft)'>Offer out</span>
          )}
        </p>
      </div>
      <Menu
        align='end'
        trigger={
          <RoundButton aria-label={`Manage ${job.title}`} className='size-8'>
            <Dots />
          </RoundButton>
        }
        items={[
          {
            label: 'Edit job',
            icon: <SquarePen size={18} />,
            onSelect: () => navigate(`/hiring/jobs/${job.id}`)
          },
          {
            label: 'Copy job',
            icon: <Copy size={18} />,
            onSelect: () => navigate(`/hiring/new?copy=${job.id}`)
          },
          job.status === 'open'
            ? {
                label: 'Pause job',
                icon: <Pause size={18} />,
                onSelect: () => setJobStatus(job.id, 'paused')
              }
            : { label: 'Reopen job', icon: <Play size={18} />, onSelect: () => setJobStatus(job.id, 'open') },
          ...(job.status !== 'closed'
            ? [
                {
                  label: 'Close job',
                  icon: <Pause size={18} />,
                  onSelect: () => {
                    setJobStatus(job.id, 'closed');
                    toast('Your job is closed. Applicants stay where they are.');
                  }
                }
              ]
            : []),
          { label: 'Delete job', icon: <Trash2 size={18} />, danger: true, onSelect: () => setDeleting(true) }
        ]}
      />
      <Sheet
        open={deleting}
        onClose={() => setDeleting(false)}
        title='Delete this job?'
        width='w-[440px]'
        small
        footer={
          <>
            <Button look='grey' onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button onClick={() => deleteJob(job.id)}>Delete</Button>
          </>
        }
      >
        <p className={cn('text-[14px] leading-5')}>
          The posting disappears with {plural(people.length, 'applicant')}.{' '}
          {people.some(isOpenCandidate) ? 'Nobody tells them why; they remember that.' : ''}
        </p>
      </Sheet>
    </li>
  );
}
