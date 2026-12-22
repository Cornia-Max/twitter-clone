import cn from 'clsx';
import { mirror, useMirror } from '@/mirror';
import { os } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { player } from '@/world/player';
import { Avatar } from '@/ui/avatar';
import { compact } from '@/ui/format';
import { destination, searchUrl } from '../../engine/address';
import { canListen, front, listen, searchWithPicture } from '../browser/actions';
import { OmniboxField } from '../browser/omnibox';
import { GoogleLogo } from '../google-logo';
import { GoogleLens, GoogleMic, Icon } from '../icon';
import { AppsMenu } from './apps-menu';

const LINK = 'hover:underline';

export function SignIn({
  onOpen,
  size = 32
}: {
  onOpen: (url: string) => void;
  size?: number;
}): React.JSX.Element {
  const account = useAccount('google');
  return account ? (
    <button
      aria-label={`Google Account: ${account.displayName}`}
      onClick={() => onOpen('https://myaccount.google.com/')}
      className='rounded-full p-1'
    >
      <Avatar src={account.avatarUrl} name={account.displayName} size={size} />
    </button>
  ) : (
    <button
      onClick={() => onOpen('https://accounts.google.com/')}
      className='h-10 shrink-0 rounded-full bg-[#0b57d0] px-5 font-google text-sm font-medium text-white hover:bg-[#0a4fbf] dark:bg-[#a8c7fa] dark:text-[#062e6f]'
    >
      Sign in
    </button>
  );
}

/** The search field, with the microphone and the lens. */
export function SearchField({
  value,
  className,
  onOpen,
  extra,
  build = searchUrl
}: {
  value: string;
  className: string;
  onOpen: (url: string) => void;
  extra?: React.ReactNode;
  build?: (query: string) => string;
}): React.JSX.Element {
  return (
    <OmniboxField
      value={value}
      placeholder=''
      onGo={(text) => onOpen(build(text))}
      onOpen={onOpen}
      className={className}
      inputClassName='text-base text-[#1f1f1f] dark:text-[#e8eaed]'
      leading={
        extra === undefined ? (
          <Icon name='search' size={20} className='mr-3 ml-4 text-[#9aa0a6]' />
        ) : (
          <span className='w-5' />
        )
      }
      trailing={
        <span className='flex items-center pr-2'>
          {canListen() && (
            <button
              aria-label='Search by voice'
              className='grid size-10 place-items-center'
              onClick={() => listen((text) => onOpen(build(text)))}
            >
              <GoogleMic size={22} />
            </button>
          )}
          <button
            aria-label='Search by image'
            className='grid size-10 place-items-center'
            onClick={() => void searchWithPicture(front()?.id)}
          >
            <GoogleLens size={22} />
          </button>
          {extra}
        </span>
      }
    />
  );
}

function Trending({ onOpen }: { onOpen: (url: string) => void }): React.JSX.Element | null {
  const country = player.get().me?.home.countryCode ?? 'US';
  const { data } = useMirror(() => mirror.trends(country), [country]);
  if (!data?.length) return null;
  return (
    <section aria-label='Trending searches' className='mt-9 px-4 font-google @3xl:hidden'>
      <h2 className='text-xl leading-7 text-[#16171a] dark:text-[#e8eaed]'>Trending searches</h2>
      <ul>
        {data
          .filter(({ title }) => title.length > 2)
          .slice(0, 8)
          .map((trend) => (
            <li key={trend.title} className='border-b border-[#d2d2d2] last:border-0 dark:border-[#3c4043]'>
              <button
                className='flex min-h-13 w-full items-center gap-4 py-2 text-left'
                onClick={() => onOpen(searchUrl(trend.title))}
              >
                <Icon name='trending_up' size={22} className='text-[#656773] dark:text-[#9aa0a6]' />
                <span className='min-w-0 flex-1'>
                  <span className='block truncate text-base leading-5 text-[#16171a] dark:text-[#e8eaed]'>
                    {trend.title}
                  </span>
                  <span className='block truncate text-sm leading-5 text-[#656773] dark:text-[#9aa0a6]'>
                    {trend.news[0]?.title ?? `${compact(trend.traffic)}+ searches`}
                  </span>
                </span>
              </button>
            </li>
          ))}
      </ul>
    </section>
  );
}

function Footer({ onOpen }: { onOpen: (url: string) => void }): React.JSX.Element {
  const { theme } = os.use((s) => ({ theme: s.theme }));
  const link = (label: string, url: string): React.JSX.Element => (
    <button key={label} className={LINK} onClick={() => onOpen(url)}>
      {label}
    </button>
  );
  const about = [
    link('About', 'https://about.google/'),
    link('Advertising', 'https://ads.google.com/home/'),
    link('Business', 'https://business.google.com/us/google-ads/'),
    link('How Search works', 'https://www.google.com/search/howsearchworks/')
  ];
  const rights = [
    link('Privacy', 'https://policies.google.com/privacy'),
    link('Terms', 'https://policies.google.com/terms'),
    link('Settings', 'chrome://settings')
  ];
  return (
    <footer className='mt-auto bg-[#f4f6f7] px-5 py-3.5 text-sm text-[#16171a] @3xl:bg-white dark:bg-[#171717] dark:text-[#c4c7c5] @3xl:dark:bg-[#1f1f1f]'>
      <div className='flex flex-wrap justify-center gap-x-7 gap-y-3 @3xl:justify-between'>
        <span className='order-2 flex flex-wrap justify-center gap-x-7 gap-y-3 @3xl:order-1'>{about}</span>
        <span className='order-1 flex flex-wrap justify-center gap-x-7 gap-y-3 @3xl:order-2'>
          <button
            className={cn(LINK, '@3xl:hidden')}
            onClick={() => os.set((s) => void (s.theme = theme === 'dark' ? 'light' : 'dark'))}
          >
            Dark theme: {theme === 'dark' ? 'on' : 'off'}
          </button>
          {rights}
        </span>
      </div>
    </footer>
  );
}

const lucky = async (onOpen: (url: string) => void, text: string): Promise<void> => {
  if (!text.trim()) return onOpen('https://doodles.google/');
  const [first] = await mirror.webSearch(text).catch(() => []);
  onOpen(first?.url ?? destination(text) ?? 'https://www.google.com/');
};

export function GoogleHome({
  onOpen,
  images
}: {
  onOpen: (url: string) => void;
  images?: boolean;
}): React.JSX.Element {
  const build = (query: string): string => searchUrl(query, images ? '&udm=2' : '');
  const typed = (event: React.MouseEvent): string =>
    (event.currentTarget.closest('[data-home]')?.querySelector('input')?.value ?? '').trim();
  const tab = 'grid h-11 place-items-center border-b-2 px-3 text-xs font-semibold';
  return (
    <div
      data-home
      data-page-title={images ? 'Google Images' : 'Google'}
      className='flex min-h-full flex-col bg-white font-roboto text-[#1f1f1f] dark:bg-[#1f1f1f] dark:text-[#e8eaed]'
    >
      <header className='flex h-14 shrink-0 items-center gap-1 px-3 text-sm @3xl:h-[60px] @3xl:gap-4 @3xl:px-5'>
        <span className='hidden gap-5 @3xl:flex'>
          <button className={LINK} onClick={() => onOpen('https://about.google/')}>
            About
          </button>
          <button className={LINK} onClick={() => onOpen('https://store.google.com/')}>
            Store
          </button>
        </span>
        <span className='flex @3xl:hidden'>
          <button
            className={cn(
              tab,
              images
                ? 'border-transparent text-[#5f6368] dark:text-[#9aa0a6]'
                : 'border-[#0b57d0] text-[#0b57d0] dark:border-[#a8c7fa] dark:text-[#a8c7fa]'
            )}
            onClick={() => onOpen('https://www.google.com/')}
          >
            ALL
          </button>
          <button
            className={cn(
              tab,
              images
                ? 'border-[#0b57d0] text-[#0b57d0] dark:border-[#a8c7fa] dark:text-[#a8c7fa]'
                : 'border-transparent text-[#5f6368] dark:text-[#9aa0a6]'
            )}
            onClick={() => onOpen('https://www.google.com/imghp')}
          >
            IMAGES
          </button>
        </span>
        <span className='flex-1' />
        <button
          className={cn(LINK, 'hidden text-[13px] @3xl:block')}
          onClick={() => onOpen('https://mail.google.com/')}
        >
          Gmail
        </button>
        <button
          className={cn(LINK, 'hidden text-[13px] @3xl:block')}
          onClick={() => onOpen('https://www.google.com/imghp')}
        >
          Images
        </button>
        <AppsMenu onOpen={onOpen} />
        <SignIn onOpen={onOpen} />
      </header>
      <div className='flex flex-col items-center px-4 pt-[52px] @3xl:pt-[min(16cqh,150px)]'>
        <div className='relative @3xl:hidden'>
          <GoogleLogo width={160} />
          {images && <span className='absolute right-0 -bottom-1 text-sm text-[#4285f4]'>Images</span>}
        </div>
        <div className='relative hidden @3xl:block'>
          <GoogleLogo width={272} />
          {images && <span className='absolute right-0 -bottom-1 text-lg text-[#4285f4]'>Images</span>}
        </div>
        <SearchField
          value=''
          build={build}
          onOpen={onOpen}
          className='mt-6 h-[50px] w-full max-w-[584px] rounded-[26px] border border-[#dadce0] bg-white shadow-[0_3px_10px_rgb(31_31_31/0.08)] data-[open=true]:rounded-b-none @3xl:mt-7 @3xl:h-[52px] dark:border-[#5f6368] dark:bg-[#303134]'
        />
        <div className='mt-7 hidden gap-3 font-google text-sm @3xl:flex'>
          <button
            onMouseDown={(event) => event.preventDefault()}
            className='h-9 rounded-lg border border-[#f8f9fa] bg-[#f8f9fa] px-4 hover:border-[#dadce0] dark:border-[#303134] dark:bg-[#303134] dark:hover:border-[#5f6368]'
            onClick={(event) => typed(event) && onOpen(build(typed(event)))}
          >
            Google Search
          </button>
          <button
            onMouseDown={(event) => event.preventDefault()}
            className='h-9 rounded-lg border border-[#f8f9fa] bg-[#f8f9fa] px-4 hover:border-[#dadce0] dark:border-[#303134] dark:bg-[#303134] dark:hover:border-[#5f6368]'
            onClick={(event) => void lucky(onOpen, typed(event))}
          >
            I’m Feeling Lucky
          </button>
        </div>
      </div>
      <Trending onOpen={onOpen} />
      <span className='h-8 shrink-0' />
      <Footer onOpen={onOpen} />
    </div>
  );
}
