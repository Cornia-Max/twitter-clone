import cn from 'clsx';
import { useMemo, useState } from 'react';
import { SECOND, useNow } from '@/kernel/clock';
import { openApp, openUrl } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { plural, timeAgo } from '@/ui/format';
import { getActor } from '@/world/actors';
import { heardAbout, subjectOf, whatFollowed } from '@/world/buzz';
import { hostOf } from '../../engine/address';
import { currentEntry, tabTitle } from '../../engine/browser';
import { Icon } from '../icon';
import type { Follow, Heard } from '@/world/buzz';
import type { Tab } from '../../engine/browser';

const QUIET = 'text-[#5f6368] dark:text-[#9aa0a6]';
const ACTION =
  'flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[#eef1f8] text-[14px] font-medium hover:bg-[#e1e7f3] dark:bg-white/8 dark:hover:bg-white/14';

/** The part of a title that says whose page it is: 'Pricing | Tidewell'. */
const ownerIn = (title: string): string =>
  title
    .split(/\s[|\u2013\u2014:\u00b7-]\s/)
    .at(-1)
    ?.trim() ?? '';

function Said({ item, now, onOpen }: { item: Heard; now: number; onOpen: () => void }): React.JSX.Element {
  return (
    <li>
      <button
        type='button'
        onClick={() => {
          onOpen();
          if ('url' in item.open) openUrl(item.open.url);
          else openApp(item.open.app, item.open.path);
        }}
        className='flex w-full gap-3 px-5 py-3 text-left hover:bg-black/4 dark:hover:bg-white/6'
      >
        <span className='mt-0.5 shrink-0'>
          <BrandLogo brand={item.brand} size={22} mono={item.brand === 'x'} />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='flex items-baseline gap-2 text-[13px]'>
            <span className='truncate font-medium'>{item.who}</span>
            <span className={cn('ml-auto shrink-0', QUIET)}>{timeAgo(item.at, { now })}</span>
          </span>
          <span className='mt-0.5 line-clamp-4 block text-[14.5px] leading-snug [overflow-wrap:anywhere]'>
            {item.text}
          </span>
          <span className={cn('mt-1 block truncate text-[12.5px]', QUIET)}>
            {item.where === item.who ? 'Article' : item.where}
            {item.more && ` \u00b7 ${item.more}`}
          </span>
        </span>
      </button>
    </li>
  );
}

function Step({ step, now }: { step: Follow; now: number }): React.JSX.Element {
  const { at, because } = step;
  const who = step.kind === 'deed' ? step.link.name : (getActor(step.headline.actorId ?? '')?.name ?? '');
  const text = step.kind === 'deed' ? step.link.text : step.headline.title;
  return (
    <li className='relative border-l-2 border-[#0b57d0]/30 pb-4 pl-4 last:pb-0 dark:border-[#a8c7fa]/40'>
      <span className={cn('block text-[12.5px]', QUIET)}>
        {timeAgo(at, { now })}
        {who && !text.startsWith(who) && ` \u00b7 ${who}`}
      </span>
      <span className='block text-[14.5px] leading-snug [overflow-wrap:anywhere]'>{text}</span>
      <span className={cn('mt-0.5 block text-[12.5px]', QUIET)}>
        because of &ldquo;{because.title}&rdquo;
      </span>
    </li>
  );
}

/** Everything this world says about the page in front, newest first, and what came of it. The page itself stays as it is. */
export function PageTalk({ tab, onClose }: { tab: Tab; onClose: () => void }): React.JSX.Element {
  const now = useNow(5 * SECOND);
  const [steps, setSteps] = useState(false);
  const { url } = currentEntry(tab);
  const title = tabTitle(tab);
  const { heard, followed } = useMemo(() => {
    const subject = subjectOf(url, [ownerIn(title)], [title]);
    return { heard: now ? heardAbout(subject) : [], followed: whatFollowed(subject.news) };
  }, [url, title, now]);
  const join = (run: () => void) => () => {
    onClose();
    run();
  };
  return (
    <div className='flex max-h-[78cqh] flex-col font-google text-[#1f1f1f] dark:text-[#e3e3e3]'>
      <header className='flex items-start gap-2 pr-2 pb-2 pl-5'>
        <div className='min-w-0 flex-1 pt-1.5'>
          <h2 className='text-[18px] leading-tight font-medium'>What people say about this page</h2>
          <p className={cn('mt-0.5 truncate text-[13px]', QUIET)}>
            {hostOf(url)}
            {heard.length > 0 && ` \u00b7 ${heard.length} in this world`}
          </p>
        </div>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className='grid size-11 shrink-0 place-items-center rounded-full hover:bg-black/6 dark:hover:bg-white/10'
        >
          <Icon name='close' size={22} />
        </button>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain'>
        {followed.length > 0 && (
          <section className='mx-4 mb-2 rounded-2xl bg-[#f3f6fc] px-4 dark:bg-white/6'>
            <button
              type='button'
              aria-expanded={steps}
              onClick={() => setSteps(!steps)}
              className='flex min-h-12 w-full items-center gap-2 text-left text-[14.5px] font-medium'
            >
              <span className='flex-1'>What it set off</span>
              <span className={cn('text-[13px] font-normal', QUIET)}>{plural(followed.length, 'step')}</span>
              <Icon
                name='keyboard_arrow_down'
                size={20}
                className={cn('transition-transform', steps && 'rotate-180')}
              />
            </button>
            {steps && (
              <ol className='pt-1 pb-4'>
                {followed.map((step) => (
                  <Step key={step.kind === 'deed' ? step.link.id : step.headline.id} step={step} now={now} />
                ))}
              </ol>
            )}
          </section>
        )}
        {heard.length ? (
          <ul>
            {heard.map((item) => (
              <Said key={`${item.brand}${item.id}`} item={item} now={now} onOpen={onClose} />
            ))}
          </ul>
        ) : (
          <p className={cn('px-5 py-8 text-center text-[14.5px] leading-relaxed text-pretty', QUIET)}>
            Nobody has said anything about this page yet. When somebody does, on X, on Hacker News, in the
            papers, on Discord or in a mail to you, it shows up here.
          </p>
        )}
      </div>
      <div className='flex gap-2 px-4 pt-3 pb-1'>
        <button
          type='button'
          className={ACTION}
          onClick={join(() => openApp('x', `/compose/post?url=${encodeURIComponent(url)}`))}
        >
          <BrandLogo brand='x' size={18} mono /> Post about it
        </button>
        <button
          type='button'
          className={ACTION}
          onClick={join(() =>
            openUrl(
              `https://news.ycombinator.com/submitlink?u=${encodeURIComponent(url)}&t=${encodeURIComponent(title)}`
            )
          )}
        >
          <BrandLogo brand='hackernews' size={18} /> Hacker News
        </button>
      </div>
    </div>
  );
}
