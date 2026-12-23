import { useLayoutEffect, useRef, useState } from 'react';
import { mirror } from '@/mirror';
import { hostOf, internalPage, queryOf, shownAddress } from '../../engine/address';
import { currentEntry, tabTitle } from '../../engine/browser';
import { GoogleLogo } from '../google-logo';
import { Incognito } from '../icon';
import { Favicon } from './favicon';
import { pictureOf } from './page-picture';
import type { Tab } from '../../engine/browser';
import type { PagePicture } from './page-picture';

/** The page itself, small and still. */
function Still({ picture }: { picture: PagePicture }): React.JSX.Element {
  const box = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const frame = box.current;
    if (!frame) return;
    setScale(frame.clientWidth / picture.width);
    frame.firstElementChild?.replaceChildren(picture.page);
    const parts = picture.page.querySelectorAll('*');
    for (const [i, top] of picture.scrolled) if (parts[i]) parts[i].scrollTop = top;
  }, [picture]);
  return (
    <span
      ref={box}
      inert
      aria-hidden
      className='block h-52 w-full overflow-hidden rounded-xl bg-white dark:bg-[#1f1f1f]'
    >
      <span
        className='block origin-top-left text-left'
        style={{ width: picture.width, height: picture.height, transform: `scale(${scale})` }}
      />
    </span>
  );
}

/**
 * What a tab looks like in the switcher: its page as it was left. Of a tab that has not been open since the start, and of
 * a page inside a frame, the card shows what is known about it: where it is and what is written there.
 */
export function Preview({ tab }: { tab: Tab }): React.JSX.Element {
  const { url, icon } = currentEntry(tab);
  const page = internalPage(url);
  const query = queryOf(url);
  const box =
    'flex h-52 w-full flex-col items-center justify-center overflow-hidden rounded-xl bg-white px-4 text-center text-[#1f1f1f] dark:bg-[#1f1f1f] dark:text-[#e3e3e3]';
  if (tab.incognito && page)
    return (
      <span className={`${box} bg-[#202124]! text-[#9aa0a6]!`}>
        <Incognito size={52} />
      </span>
    );
  const picture = pictureOf(tab.id, url);
  if (picture) return <Still picture={picture} />;
  if (page === 'newtab')
    return (
      <span className={box}>
        <GoogleLogo width={92} />
        <span className='mt-4 h-5 w-full rounded-full bg-[#eef1f8] dark:bg-[#35363a]' />
        <span className='mt-4 grid w-full grid-cols-4 gap-2'>
          {[0, 1, 2, 3].map((n) => (
            <span key={n} className='mx-auto size-5 rounded-full bg-[#eef1f8] dark:bg-[#35363a]' />
          ))}
        </span>
      </span>
    );
  if (query)
    return (
      <span className={`${box} justify-start! pt-6`}>
        <GoogleLogo width={64} />
        <span className='mt-3 line-clamp-2 w-full rounded-2xl border border-[#dadce0] px-3 py-1.5 text-left text-xs dark:border-[#5f6368]'>
          {query}
        </span>
        {[90, 70, 80, 55].map((width) => (
          <span
            key={width}
            className='mt-2.5 h-1.5 self-start rounded-full bg-[#e8eaed] dark:bg-[#3c4043]'
            style={{ width: `${width}%` }}
          />
        ))}
      </span>
    );
  const { host, rest } = shownAddress(url);
  return (
    <span className={box}>
      <Favicon url={url} icon={icon ?? (page ? undefined : mirror.faviconUrl(hostOf(url), 64))} size={40} />
      <span className='mt-3 line-clamp-3 text-[13px] leading-[17px] font-medium'>{tabTitle(tab)}</span>
      <span className='mt-1 line-clamp-1 w-full text-[11px] opacity-60'>{host + rest}</span>
    </span>
  );
}
