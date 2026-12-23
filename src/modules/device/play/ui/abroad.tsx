import { useEffect, useState } from 'react';
import cn from 'clsx';
import { isOnline, openUrl, share } from '@/os/api';
import { shortDate } from '@/ui/format';
import { Spinner } from '@/ui/spinner';
import { clock } from '@/kernel/clock';
import { Btn, Empty, Icon, IconBtn, TAP } from '../../shared/kit';
import { abroad, readAbroad, searchAbroad, short } from '../real';
import { Pictures } from './pictures';
import type { MirrorPlayApp } from '@/contracts/mirror';
import type { SurfaceProps } from '@/contracts/module';

/* Real apps that nobody has rebuilt in this world: found, shown as the real store shows them, but not to be installed. */

const Face = ({ app, size }: { app: MirrorPlayApp; size: number }): React.JSX.Element =>
  app.icon ? (
    <img
      src={`${app.icon}=s${size * 2}`}
      alt=''
      width={size}
      height={size}
      referrerPolicy='no-referrer'
      style={{ width: size, height: size }}
      className='shrink-0 rounded-[20%] bg-(--high) shadow-[0_1px_2px_rgb(60_64_67/0.3)]'
    />
  ) : (
    <span
      style={{ width: size, height: size }}
      className='grid shrink-0 place-items-center rounded-[20%] bg-(--high) text-(--sub)'
    >
      <Icon name='apps' size={size / 2} />
    </span>
  );

/** Below the apps of this world, once somebody has stopped typing. */
export function AbroadResults({
  query,
  go
}: {
  query: string;
  go: SurfaceProps['navigate'];
}): React.JSX.Element {
  const words = query.toLowerCase();
  const { found, pages } = abroad.use((s) => ({ found: s.found[words], pages: s.pages }));
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (words.length < 2) return;
    const wait = setTimeout(() => void searchAbroad(words).finally(() => setTried(true)), 700);
    return () => clearTimeout(wait);
  }, [words]);
  const list = (found ?? []).flatMap((id) => pages[id] ?? []);
  if (words.length < 2) return <></>;
  if (!found && !tried)
    return (
      <p role='status' className='flex items-center gap-3 pt-6 text-sm text-(--sub)'>
        <Spinner variant='android' size={20} /> Looking in the real Google Play
      </p>
    );
  if (!list.length)
    return (
      <p className='pt-6 text-sm leading-5 text-(--sub)'>
        {isOnline()
          ? `Nothing was found for “${query}” on the real Google Play.`
          : 'You’re offline, so only the apps of this phone’s store can be searched.'}{' '}
        <button
          type='button'
          className='font-medium text-(--primary)'
          onClick={() => openUrl(`https://www.google.com/search?q=${encodeURIComponent(query)}`)}
        >
          Search the web
        </button>
      </p>
    );
  return (
    <section className='pt-7'>
      <h2 className='font-google text-lg font-medium'>Also on the real Google Play</h2>
      <p className='pt-1 pb-2 text-[13px] leading-[18px] text-(--sub)'>
        These apps exist, but there is no copy of them in this world.
      </p>
      <div className='grid grid-cols-1 gap-x-14 @3xl:grid-cols-2'>
        {list.map((app) => (
          <button
            key={app.id}
            type='button'
            onClick={() => go(`/details/${app.id}`)}
            className={cn('flex w-full items-center gap-4 py-2.5 text-left', TAP)}
          >
            <Face app={app} size={56} />
            <span className='min-w-0 flex-1'>
              <span className='block truncate text-[15px] leading-5'>{app.title}</span>
              <span className='block truncate text-[13px] leading-[18px] text-(--sub)'>
                {[app.developer, app.category].filter(Boolean).join(' · ')}
              </span>
              {app.rating && (
                <span className='flex items-center gap-0.5 text-[13px] leading-[18px] text-(--sub)'>
                  {app.rating.toFixed(1)} <Icon name='star_fill' size={13} />
                  {app.downloads && <span className='pl-1.5'>{app.downloads}</span>}
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function AbroadPage({
  id,
  go,
  back
}: {
  id: string;
  go: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  const app = abroad.use((s) => s.pages[id]);
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => {
    let here = true;
    void readAbroad(id).finally(() => here && setFailed(abroad.get().pages[id] === undefined));
    return () => void (here = false);
  }, [id, tries]);
  const bar = (
    <header className='flex h-14 shrink-0 items-center px-1 @3xl:px-14'>
      <IconBtn icon='arrow_back' label='Back' onClick={back} />
      <span className='flex-1' />
      <IconBtn icon='search' label='Search apps' onClick={() => go('/search')} />
    </header>
  );
  if (!app)
    return (
      <>
        {bar}
        {app === null ? (
          <Empty icon='apps' title='Item not found'>
            <Btn onClick={() => go('/', { replace: true })}>Go to Google Play</Btn>
          </Empty>
        ) : failed ? (
          <Empty icon='cloud_off' title={isOnline() ? 'This page did not load' : 'You’re offline'}>
            <Btn
              look='outlined'
              onClick={() => {
                setFailed(false);
                setTries(tries + 1);
              }}
            >
              Retry
            </Btn>
          </Empty>
        ) : (
          <div className='grid flex-1 place-items-center'>
            <Spinner variant='android' size={36} />
          </div>
        )}
      </>
    );
  const real = `https://play.google.com/store/apps/details?id=${app.id}`;
  const facts: [React.ReactNode, string][] = [];
  if (app.rating)
    facts.push([
      <span key='stars' className='flex items-center gap-0.5'>
        {app.rating.toFixed(1)}
        <Icon name='star_fill' size={14} />
      </span>,
      app.ratings ? `${short(app.ratings)} reviews` : 'Rating'
    ]);
  if (app.downloads) facts.push([app.downloads, 'Downloads']);
  if (app.contentRating) facts.push([<Icon key='age' name='verified_user' size={20} />, app.contentRating]);
  const text = app.description ?? app.summary ?? '';
  return (
    <>
      {bar}
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto pb-12'>
        <div className='px-6 @3xl:px-18'>
          <div className='flex gap-6'>
            <Face app={app} size={72} />
            <div className='min-w-0'>
              <h1 className='font-google text-2xl leading-8 font-medium break-words'>{app.title}</h1>
              <p className='font-google text-base leading-6 font-medium text-(--primary)'>{app.developer}</p>
            </div>
          </div>
          <dl className='flex py-7'>
            {facts.map(([value, label], i) => (
              <div
                key={label}
                className={cn(
                  'flex min-w-0 flex-col items-center justify-center gap-0.5 px-4 text-center first:pl-0',
                  i > 0 && 'border-l border-(--line)'
                )}
              >
                <dd className='flex h-5 items-center font-google text-sm font-medium'>{value}</dd>
                <dt className='text-xs leading-4 whitespace-nowrap text-(--sub)'>{label}</dt>
              </div>
            ))}
          </dl>
          <p
            role='note'
            className='rounded-lg bg-(--high) px-4 py-3 text-sm leading-5 text-(--sub) @3xl:max-w-2xl'
          >
            {app.title} is a real app, but there is no copy of it in this world, so it cannot be installed on
            this phone. Everything on this page comes from the real Google Play.
          </p>
          <div className='flex flex-wrap gap-3 pt-4'>
            {app.website && (
              <button
                type='button'
                onClick={() => openUrl(app.website!)}
                className={cn(
                  'h-9 min-w-40 flex-1 rounded-lg bg-(--primary) font-google text-sm font-medium text-(--on-primary) @3xl:flex-none',
                  TAP
                )}
              >
                Open website
              </button>
            )}
            <a
              href={real}
              target='_blank'
              rel='noreferrer'
              className='grid h-9 min-w-40 flex-1 place-items-center rounded-lg border border-(--line) px-4 font-google text-sm font-medium text-(--primary) @3xl:flex-none'
            >
              Real Google Play
            </a>
          </div>
          <div className='flex justify-center pt-5 font-google text-sm font-medium text-(--primary) @3xl:justify-start'>
            <button
              type='button'
              onClick={() => void share({ url: real, title: app.title, text: `${app.title} on Google Play` })}
              className='flex h-9 items-center gap-2.5'
            >
              <Icon name='share' /> Share
            </button>
          </div>
        </div>
        {app.screenshots && <Pictures list={app.screenshots} name={app.title} />}
        <section className='max-w-3xl px-6 pt-9 @3xl:px-18'>
          <h2 className='font-google text-lg font-medium'>About this app</h2>
          <p
            className={cn(
              'pt-4 text-sm leading-5 break-words whitespace-pre-wrap text-(--sub)',
              !more && 'line-clamp-6'
            )}
          >
            {text}
          </p>
          {text.length > 280 && (
            <Btn className='mt-1 -ml-3' onClick={() => setMore(!more)}>
              {more ? 'Show less' : 'Read more'}
            </Btn>
          )}
          {app.updatedAt && (
            <p className='pt-5 text-sm leading-5'>
              Updated on
              <span className='block text-(--sub)'>
                {new Date(app.updatedAt).toLocaleDateString('en-US', { dateStyle: 'medium' })}
              </span>
            </p>
          )}
          {app.whatsNew && (
            <>
              <h2 className='pt-9 font-google text-lg font-medium'>What’s new</h2>
              <p className='pt-4 text-sm leading-5 whitespace-pre-wrap text-(--sub)'>{app.whatsNew}</p>
            </>
          )}
          <p className='pt-9 text-xs text-(--sub)'>
            As read from Google Play on {shortDate(app.at, clock.now())}.
          </p>
        </section>
      </div>
    </>
  );
}
