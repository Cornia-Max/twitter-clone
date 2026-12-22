import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronRight, History, X } from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { mirror } from '@/mirror';
import { shortDate, timeAgo } from '@/ui/format';
import { getActor, useActor } from '@/world/actors';
import { pagesOn, placeOf, sites, versionsOf } from '@/world/sites';
import type { SiteChange, SitePage } from '@/contracts/sites';

/** 'changed': a real page with edits. 'added': a page only this world has. 'invented': so is the whole site. */
export type Difference = 'changed' | 'added' | 'invented';

interface ChangedProps {
  kind: Difference;
  url: string;
  changes: SiteChange[];
  page?: SitePage;
  untouched: boolean;
  /** Absent when there is no real page behind it. */
  onToggle?: (untouched: boolean) => void;
  onNavigate: (url: string) => void;
}

const LABEL: Record<Difference, string> = {
  changed: 'Changed in this world',
  added: 'Only in this world',
  invented: 'Only in this world'
};

function Entry({
  byId,
  host,
  title,
  line,
  onOpen
}: {
  byId: string;
  host: string;
  title: string;
  line: string;
  onOpen?: () => void;
}): React.JSX.Element {
  const actor = useActor(byId);
  const name = actor?.name ?? host;
  const body = (
    <>
      <Avatar
        src={actor?.avatarUrl ?? mirror.faviconUrl(host)}
        name={name}
        size={28}
        square
        className='mt-0.5'
      />
      <span className='min-w-0 flex-1'>
        <span className='block text-[13.5px] leading-[19px]'>{title}</span>
        <span className='mt-0.5 block text-xs text-[#5f6368] dark:text-[#9aa0a6]'>
          {name} · {line}
        </span>
      </span>
      {onOpen && <ChevronRight aria-hidden className='mt-1 size-4 shrink-0 opacity-50' />}
    </>
  );
  return onOpen ? (
    <button
      type='button'
      onClick={onOpen}
      className='flex w-full gap-3 rounded-lg px-4 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5'
    >
      {body}
    </button>
  ) : (
    <div className='flex gap-3 px-4 py-2'>{body}</div>
  );
}

const Heading = ({ children }: { children: string }): React.JSX.Element => (
  <h3 className='px-4 pt-3 pb-1 text-xs font-medium text-[#5f6368] dark:text-[#9aa0a6]'>{children}</h3>
);

function Panel({
  kind,
  url,
  changes,
  page,
  untouched,
  onToggle,
  onNavigate,
  onClose
}: ChangedProps & {
  onClose: () => void;
}): React.JSX.Element {
  const { host } = placeOf(url);
  const box = useRef<HTMLDivElement>(null);
  const [allShown, setAllShown] = useState(false);
  // The lists come from the whole slice; this keeps them fresh while the panel is open.
  sites.use((s) => s.changes.length + Object.keys(s.pages).length);
  const versions = versionsOf(host);
  const news = pagesOn(host).filter(
    (one) => one.url !== page?.url && !changes.some(({ pageUrl }) => pageUrl === one.url)
  );
  const elsewhere = versions.filter(
    ({ change, live }) =>
      live && !changes.includes(change) && !news.some(({ url: to }) => to === change.pageUrl)
  );
  const past = versions.filter(({ live }) => !live);
  const owner = getActor(page?.byId ?? changes[0]?.byId ?? '')?.name ?? host;
  useEffect(() => box.current?.focus({ preventScroll: true }), []);

  return (
    <div className='absolute inset-0 z-20' onKeyDown={(event) => event.key === 'Escape' && onClose()}>
      <button
        type='button'
        tabIndex={-1}
        aria-label='Close'
        className='absolute inset-0 cursor-default'
        onClick={onClose}
      />
      <div
        ref={box}
        role='dialog'
        aria-label={LABEL[kind]}
        tabIndex={-1}
        className='absolute inset-x-2 bottom-2 max-h-[72%] overflow-y-auto rounded-2xl bg-white pb-3 font-google text-[#1f1f1f] shadow-[0_4px_24px_rgb(0_0_0/0.28)] outline-none @2xl:right-auto @2xl:left-3 @2xl:w-[380px] dark:bg-[#28292a] dark:text-[#e3e3e3]'
      >
        <div className='flex items-start gap-2 pt-4 pr-2 pb-2 pl-4'>
          <div className='min-w-0 flex-1'>
            <h2 className='text-base font-medium'>
              {kind === 'changed' ? 'Changed in this world' : 'Exists only in this world'}
            </h2>
            <p className='mt-1 text-[13px] leading-[18px] text-[#5f6368] dark:text-[#9aa0a6]'>
              {kind === 'invented'
                ? `${host} is an invented website, designed and written by Claude.`
                : `Simulated by Claude. The real ${owner} did not publish this.`}
            </p>
          </div>
          <button
            type='button'
            aria-label='Close'
            onClick={onClose}
            className='grid size-9 shrink-0 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/10'
          >
            <X className='size-[18px]' />
          </button>
        </div>
        {onToggle && (
          <div
            role='radiogroup'
            aria-label='Version'
            className='mx-4 mb-2 flex rounded-full border border-[#747775] p-0.5 text-[13px] font-medium dark:border-[#8e918f]'
          >
            {[false, true].map((real) => (
              <button
                key={String(real)}
                type='button'
                role='radio'
                aria-checked={untouched === real}
                onClick={() => onToggle(real)}
                className={cn(
                  'h-8 flex-1 rounded-full',
                  untouched === real
                    ? 'bg-[#c2e7ff] text-[#001d35] dark:bg-[#004a77] dark:text-[#c2e7ff]'
                    : 'hover:bg-black/5 dark:hover:bg-white/5'
                )}
              >
                {real ? 'Real page' : 'This world'}
              </button>
            ))}
          </div>
        )}
        {page && (
          <Entry
            byId={page.byId}
            host={host}
            title={`Published “${page.title}”`}
            line={timeAgo(page.publishedAt, { style: 'long' })}
          />
        )}
        {[...changes].reverse().map((change) => (
          <Entry
            key={change.id}
            byId={change.byId}
            host={host}
            title={change.summary}
            line={`${timeAgo(change.at, { style: 'long' })}${change.until ? `, until ${shortDate(change.until)}` : ''}`}
            onOpen={
              change.pageUrl && change.pageUrl !== page?.url ? () => onNavigate(change.pageUrl!) : undefined
            }
          />
        ))}
        {(news.length > 0 || elsewhere.length > 0) && <Heading>{`Elsewhere on ${host}`}</Heading>}
        {news.slice(0, 5).map((one) => (
          <Entry
            key={one.url}
            byId={one.byId}
            host={host}
            title={one.title}
            line={timeAgo(one.publishedAt, { style: 'long' })}
            onOpen={() => onNavigate(one.url)}
          />
        ))}
        {elsewhere.slice(0, 5).map(({ change }) => (
          <Entry
            key={change.id}
            byId={change.byId}
            host={host}
            title={change.summary}
            line={timeAgo(change.at, { style: 'long' })}
            onOpen={() => onNavigate(`https://${host}${change.path === '*' ? '/' : change.path}`)}
          />
        ))}
        {past.length > 0 && !allShown && (
          <button
            type='button'
            onClick={() => setAllShown(true)}
            className='mx-2 mt-1 flex h-9 items-center gap-2 rounded-full px-3 text-[13px] font-medium text-[#0b57d0] hover:bg-[#0b57d0]/8 dark:text-[#a8c7fa]'
          >
            <History className='size-4' /> Earlier versions ({past.length})
          </button>
        )}
        {allShown && <Heading>No longer there</Heading>}
        {allShown &&
          past.map(({ change }) => (
            <Entry
              key={change.id}
              byId={change.byId}
              host={host}
              title={change.summary}
              line={`${shortDate(change.at)} to ${shortDate(change.endedAt ?? change.until ?? change.at)}`}
            />
          ))}
      </div>
    </div>
  );
}

/** The small print every changed or invented page carries, and what it opens. */
export function Changed(props: ChangedProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const { untouched, kind } = props;
  return (
    <>
      <button
        type='button'
        aria-haspopup='dialog'
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className='absolute bottom-3 left-3 z-10 flex h-[26px] items-center gap-1.5 rounded-full border border-white/20 bg-[#1f1f1f]/90 px-2.5 font-google text-[11.5px] font-medium text-white shadow-[0_1px_4px_rgb(0_0_0/0.3)] hover:bg-[#1f1f1f]'
      >
        <span
          aria-hidden
          className={cn('size-1.5 rounded-full', untouched ? 'bg-[#9aa0a6]' : 'bg-[#a8c7fa]')}
        />
        {untouched ? 'Real page' : LABEL[kind]}
      </button>
      {open && <Panel {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
