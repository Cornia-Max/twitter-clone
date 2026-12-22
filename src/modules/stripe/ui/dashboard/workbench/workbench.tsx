import { useState } from 'react';
import cn from 'clsx';
import { ChevronRight, Link as LinkIcon, Maximize2, MessageSquare, Minimize2, X } from 'lucide-react';
import { copyText } from '@/ui/code-block';
import { parsePath, useNav } from '../../kit/nav';
import { useDashboard } from '../live';
import { ErrorList, Overview } from './overview';
import { DarkButton, LINE } from './parts';
import { Events, Inspector, Logs } from './records';
import { ShellTab } from './shell-tab';
import { Webhooks } from './webhooks';

const TABS = ['Overview', 'Errors', 'Inspector', 'Logs', 'Events', 'Webhooks', 'Shell'];

/** The developer panel over the lower part of every dashboard page. */
export function Workbench({ tab, onClose }: { tab: string; onClose: () => void }): React.JSX.Element {
  const { path, go } = useNav();
  const { live } = useDashboard();
  const { parts, query } = parsePath(path);
  const [tall, setTall] = useState(true);
  const [copied, setCopied] = useState(false);
  const id = query.get('id') ?? undefined;
  const current = TABS.find((t) => t.toLowerCase() === tab) ?? 'Overview';
  const open = (next: string, item?: string): void =>
    go(`/${parts.join('/')}?workbench=${next.toLowerCase()}${item ? `&id=${encodeURIComponent(item)}` : ''}`);
  return (
    <section
      aria-label='Workbench'
      className={cn(
        '@container/bench absolute inset-x-0 bottom-0 z-30 flex flex-col bg-[#15171c] font-sans text-[#d3d8e0] shadow-[0_-8px_30px_#0004]',
        tall ? 'top-14' : 'h-[45%]'
      )}
    >
      <header className={cn('flex h-11 shrink-0 items-center gap-2 border-b pr-2 pl-4', LINE)}>
        <div role='tablist' className='no-scrollbar flex h-full min-w-0 flex-1 gap-5 overflow-x-auto'>
          {TABS.map((t) => (
            <button
              key={t}
              type='button'
              role='tab'
              aria-selected={t === current}
              onClick={() => open(t)}
              className={cn(
                'shrink-0 border-b-2 pt-0.5 text-[14px] font-semibold outline-none',
                t === current
                  ? 'border-[#7f75ff] text-[#7f75ff]'
                  : 'border-transparent text-[#8a93a3] hover:text-[#e6e9ee]'
              )}
            >
              {t}
            </button>
          ))}
        </div>
        <DarkButton className='hidden @4xl/bench:inline-flex' onClick={() => go('/support')}>
          <MessageSquare size={13} /> Send feedback
        </DarkButton>
        <DarkButton
          className='hidden @4xl/bench:inline-flex'
          onClick={() => {
            void copyText(
              `https://dashboard.stripe.com/${live ? '' : 'test/'}workbench/${current.toLowerCase()}${id ? `/${id}` : ''}`
            ).then(setCopied);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          <LinkIcon size={13} /> {copied ? 'Copied' : 'Copy link'}
        </DarkButton>
        <button
          type='button'
          aria-label={tall ? 'Make smaller' : 'Make larger'}
          onClick={() => setTall(!tall)}
          className='grid size-7 place-items-center rounded hover:bg-[#262932]'
        >
          {tall ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
        <button
          type='button'
          aria-label='Close Workbench'
          onClick={onClose}
          className='grid size-7 place-items-center rounded hover:bg-[#262932]'
        >
          <X size={17} />
        </button>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        {current === 'Overview' && <Overview open={open} />}
        {current === 'Errors' && (
          <div className='mx-auto max-w-[760px] p-5'>
            <ErrorList onOpen={open} />
          </div>
        )}
        {current === 'Inspector' && <Inspector key={id} id={id} open={open} />}
        {current === 'Logs' && <Logs id={id} open={open} />}
        {current === 'Events' && <Events id={id} open={open} />}
        {current === 'Webhooks' && <Webhooks id={id} open={open} />}
        {current === 'Shell' && <ShellTab key={String(live)} />}
      </div>
      {current !== 'Shell' && (
        <button
          type='button'
          onClick={() => open('Shell')}
          className={cn(
            'flex h-10 shrink-0 items-center gap-2 border-t bg-[#1c1e24] px-4 font-mono text-[14px] text-[#8a93a3]',
            LINE
          )}
        >
          Shell
          {live && (
            <span className='rounded bg-[#0a2a6b] px-1.5 py-0.5 font-sans text-[12px] font-medium text-[#4aa8ff]'>
              Read only
            </span>
          )}
          <ChevronRight size={15} />
        </button>
      )}
    </section>
  );
}
