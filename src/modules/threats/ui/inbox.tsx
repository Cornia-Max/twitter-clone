import { useState } from 'react';
import cn from 'clsx';
import { Search } from 'lucide-react';
import { useActor } from '@/world/actors';
import { Avatar } from '@/ui/avatar';
import { bounty } from '../engine/bounty';
import { Input, price, SeverityPill, Stamp, STATE, StateDot } from './kit';
import type { Report } from '../engine/bounty';
import type { Go } from './shell';

const VIEWS = {
  new: { label: 'New', has: (r: Report) => r.state === 'new' },
  triaged: { label: 'Triaged', has: (r: Report) => r.state === 'triaged' },
  info: { label: 'Needs more info', has: (r: Report) => r.state === 'needs-more-info' },
  bounty: {
    label: 'Pending bounty',
    has: (r: Report) => ['triaged', 'resolved'].includes(r.state) && !r.bountyCents
  },
  all: { label: 'All', has: () => true }
};
type View = keyof typeof VIEWS;

function Row({ report, go }: { report: Report; go: Go }): React.JSX.Element {
  const actor = useActor(report.actorId);
  const last = report.activity.at(-1)?.at ?? report.at;
  return (
    <li className='border-b border-(--line)'>
      <button
        type='button'
        onClick={() => go(`/reports/${report.number}`)}
        className={cn(
          'flex w-full gap-3 px-4 py-3.5 text-left hover:bg-[#f6f7f9]',
          !report.readAt && 'bg-[#f4f4ff]'
        )}
      >
        <Avatar name={actor?.name ?? '?'} src={actor?.avatarUrl} size={38} />
        <span className='min-w-0 flex-1'>
          <span className={cn('block text-[16px]/snug', !report.readAt && 'font-semibold')}>
            {report.title}
          </span>
          <span className='mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-(--soft)'>
            <span className='inline-flex items-center gap-1.5'>
              <StateDot state={report.state} /> {STATE[report.state].label}
            </span>
            <span>#{report.number}</span>
            <span>by {actor?.name}</span>
            {report.bountyCents > 0 && (
              <b className='font-semibold text-[#2f855a]'>{price(report.bountyCents)}</b>
            )}
            <Stamp at={last} />
          </span>
        </span>
        <span className='hidden shrink-0 @md:block'>
          <SeverityPill severity={report.severity} />
        </span>
      </button>
    </li>
  );
}

export function Inbox({ go }: { go: Go }): React.JSX.Element {
  const reports = Object.values(bounty.use((s) => s.reports)).sort(
    (a, b) => (b.activity.at(-1)?.at ?? b.at) - (a.activity.at(-1)?.at ?? a.at)
  );
  const [view, setView] = useState<View>(reports.some(VIEWS.new.has) ? 'new' : 'all');
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLowerCase();
  const shown = reports
    .filter(VIEWS[view].has)
    .filter(
      (r) => !wanted || `${r.title} ${r.number} ${r.asset} ${r.weakness}`.toLowerCase().includes(wanted)
    );
  return (
    <div>
      <div
        role='tablist'
        aria-label='Views'
        className='flex overflow-x-auto border-b border-(--line) px-2 [scrollbar-width:none]'
      >
        {(Object.keys(VIEWS) as View[]).map((key) => (
          <button
            key={key}
            type='button'
            role='tab'
            aria-selected={view === key}
            onClick={() => setView(key)}
            className={cn(
              'flex min-h-13 shrink-0 items-center gap-1.5 border-b-[3px] px-3 text-[15px]',
              view === key ? 'border-(--pink) font-semibold' : 'border-transparent'
            )}
          >
            {VIEWS[key].label}
            <span className='rounded-[3px] bg-[#fbd9ec] px-1.5 text-[13px] font-medium text-[#7a0a4c]'>
              {reports.filter(VIEWS[key].has).length}
            </span>
          </button>
        ))}
      </div>
      <div className='relative m-4'>
        <Search size={18} className='absolute top-3.5 left-3' />
        <Input
          aria-label='Search reports'
          placeholder='Search'
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className='pl-10'
        />
      </div>
      {shown.length ? (
        <ul className='border-t border-(--line)'>
          {shown.map((report) => (
            <Row key={report.id} report={report} go={go} />
          ))}
        </ul>
      ) : (
        <p className='px-6 py-16 text-center text-[15px] text-(--soft)'>
          {reports.length
            ? 'No reports match this view.'
            : 'No reports yet. New reports by hackers show up here.'}
        </p>
      )}
    </div>
  );
}
