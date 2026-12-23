import cn from 'clsx';
import { Menu } from '@/ui/menu';
import { shortDate } from '@/ui/format';
import { openTab } from '../../engine/browser';
import { ended, marked, partsOf, siteName } from '../../search/rank';
import { outletOnHost } from '../../press/outlets';
import { copyLink } from '../browser/actions';
import { Favicon } from '../browser/favicon';
import { StoryPicture } from '../browser/story-card';
import { Icon } from '../icon';
import type { Query, Result } from '../../search/rank';

export const LINK = 'text-[#1558d6] @3xl:text-[#1a0dab] dark:text-[#99c3ff] @3xl:dark:text-[#99c3ff]';
export const SOFT = 'text-[#5e5e5e] dark:text-[#bdc1c6]';
export const LINE = 'border-[#dadce0] dark:border-[#3c4043]';
export const INK = 'text-[#1f1f1f] dark:text-[#e8eaed]';

const KIND: Record<NonNullable<Result['world']>, { title: string; text: string }> = {
  player: {
    title: 'Your page',
    text: 'You published this. It is in the results because it is public and has been indexed.'
  },
  press: {
    title: 'From this world',
    text: 'An article by an invented publication of this world, written by AI.'
  },
  other: { title: 'From this world', text: 'This page exists only in this world.' }
};

/** What a real newsroom would write about something that happened only here. */
const SIMULATED = {
  title: 'Simulated',
  text: 'Written by AI for this game. The real newsroom did not publish this.'
};

/** An address the way Google writes it: "https://example.com > docs > start". */
function Breadcrumb({ url }: { url: string }): React.JSX.Element {
  const { origin, steps } = partsOf(url);
  return (
    <span className='truncate text-[12px] leading-[18px] text-[#4d5156] dark:text-[#bdc1c6]'>
      {origin}
      {steps.length > 0 && <span className={SOFT}> › {steps.join(' › ')}</span>}
    </span>
  );
}

export function ResultItem({
  result,
  query,
  onOpen
}: {
  result: Result;
  query: Query;
  onOpen: (url: string) => void;
}): React.JSX.Element {
  const invented = result.world && KIND[result.world];
  const kind = result.world === 'press' && !outletOnHost(new URL(result.url).host) ? SIMULATED : invented;
  return (
    <article className='mb-1.5 bg-white px-4 py-4 @3xl:mb-7 @3xl:bg-transparent @3xl:p-0 dark:bg-[#1f1f1f] @3xl:dark:bg-transparent'>
      <div className='flex items-center gap-3'>
        <span className='grid size-7 shrink-0 place-items-center rounded-full border border-[#ecedef] bg-[#f1f3f4] dark:border-[#5f6368] dark:bg-[#303134]'>
          <Favicon url={result.url} size={18} />
        </span>
        <button
          className='flex min-w-0 flex-col text-left'
          tabIndex={-1}
          aria-hidden
          onClick={() => onOpen(result.url)}
        >
          <span className={cn('truncate text-sm leading-5', INK)}>
            {siteName(result.url, result.title, result.site)}
          </span>
          <Breadcrumb url={result.url} />
        </button>
        <Menu
          align='start'
          label='About this result'
          className='w-80 rounded-2xl bg-white p-4 font-google text-[#1f1f1f] shadow-[0_4px_20px_rgb(0_0_0/0.24)] dark:bg-[#303134] dark:text-[#e8eaed]'
          trigger={
            <button
              aria-label='About this result'
              className={cn(
                'ml-auto grid size-8 shrink-0 place-items-center rounded-full hover:bg-black/5 @3xl:ml-0 dark:hover:bg-white/10',
                SOFT
              )}
            >
              <Icon name='more_vert' size={18} />
            </button>
          }
        >
          {(close) => (
            <>
              <p className='text-[15px] font-medium'>{kind?.title ?? 'A real result from the web'}</p>
              <p className={cn('mt-1 text-[13.5px] leading-5', SOFT)}>
                {kind?.text ??
                  `Found by a live web search. Chrome shows ${result.site} as a read-only copy, unless the site is rebuilt in this world.`}
              </p>
              <div className='mt-3 flex flex-col text-sm'>
                <button
                  className='flex min-h-10 items-center gap-3 text-left'
                  onClick={() => (close(), void openTab(result.url, { background: true }))}
                >
                  <Icon name='add' size={18} /> Open in new tab
                </button>
                <button
                  className='flex min-h-10 items-center gap-3 text-left'
                  onClick={() => (close(), void copyLink(result.url))}
                >
                  <Icon name='link' size={18} /> Copy link
                </button>
              </div>
            </>
          )}
        </Menu>
        {kind && (
          <span className='shrink-0 rounded-full bg-[#e8f0fe] px-2 py-0.5 text-[11px] font-medium text-[#174ea6] dark:bg-[#28354a] dark:text-[#a8c7fa]'>
            {kind.title}
          </span>
        )}
      </div>
      <div className='flex gap-4'>
        <div className='min-w-0 flex-1'>
          <h3 className={cn('mt-1.5 text-xl leading-[1.3] @3xl:mt-1', LINK)}>
            <a
              href={result.url}
              className='hover:underline'
              onClick={(event) => {
                event.preventDefault();
                onOpen(result.url);
              }}
            >
              {result.title}
            </a>
          </h3>
          <p className='mt-1 line-clamp-4 text-sm leading-[1.58] break-words text-[#474747] @3xl:line-clamp-3 dark:text-[#bdc1c6]'>
            {result.at && <span className={SOFT}>{shortDate(result.at)} — </span>}
            {marked(ended(result.snippet), query).map(({ text, hit }, i) =>
              hit ? (
                <em key={i} className='font-bold text-[#5e5e5e] not-italic dark:text-[#dadce0]'>
                  {text}
                </em>
              ) : (
                text
              )
            )}
          </p>
        </div>
        <StoryPicture url={result.imageUrl} className='mt-2 size-24 shrink-0 rounded-lg' />
      </div>
    </article>
  );
}
