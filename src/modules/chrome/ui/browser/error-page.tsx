import { useEffect, useRef, useState } from 'react';
import { DinoGame } from './dino';
import { Icon } from '../icon';

interface Problem {
  title: string;
  lines: (string | { heading: string; tips: string[] })[];
  code: string;
  offline?: boolean;
}

export function problemOf(input: { code: string; host: string }): Problem {
  const { code, host } = input;
  switch (code) {
    case 'ERR_INTERNET_DISCONNECTED':
      return {
        title: 'No internet',
        lines: [
          {
            heading: 'Try:',
            tips: [
              'Turning off airplane mode',
              'Turning on mobile data or Wi-Fi',
              'Checking the signal in your area'
            ]
          }
        ],
        code,
        offline: true
      };
    case 'DNS_PROBE_FINISHED_NXDOMAIN':
      return { title: 'This site can’t be reached', lines: [`Check if there is a typo in ${host}.`], code };
    case 'ERR_SSL_PROTOCOL_ERROR':
      return {
        title: 'This site can’t provide a secure connection',
        lines: [`${host} sent an invalid response.`],
        code
      };
    case 'ERR_CONNECTION_REFUSED':
      return {
        title: 'This site can’t be reached',
        lines: [
          `${host} refused to connect.`,
          { heading: 'Try:', tips: ['Checking the connection', 'Checking the proxy and the firewall'] }
        ],
        code
      };
    case 'ERR_CONNECTION_TIMED_OUT':
      return {
        title: 'This site can’t be reached',
        lines: [
          `${host} took too long to respond.`,
          { heading: 'Try:', tips: ['Checking the connection', 'Checking the proxy and the firewall'] }
        ],
        code
      };
    case 'HTTP ERROR 503':
      return {
        title: 'This page isn’t working',
        lines: [`${host} is currently unable to handle this request.`],
        code
      };
    default:
      return { title: 'This page isn’t working', lines: [`${host} didn’t send any data.`], code };
  }
}

const SadPage = (): React.JSX.Element => (
  <svg
    width='72'
    height='72'
    viewBox='0 0 72 72'
    fill='none'
    aria-hidden
    className='text-[#5f6368] dark:text-[#9aa0a6]'
  >
    <path d='M14 6h30l14 14v46H14z' stroke='currentColor' strokeWidth='4' />
    <path d='M42 6v16h16' stroke='currentColor' strokeWidth='4' />
    <path
      d='M27 34v5M45 34v5M27 53c3-5 15-5 18 0'
      stroke='currentColor'
      strokeWidth='4'
      strokeLinecap='square'
    />
  </svg>
);

/** Chrome's own page for everything that did not work. */
export function ErrorPage({
  code,
  host,
  onReload
}: {
  code: string;
  host: string;
  onReload: () => void;
}): React.JSX.Element {
  const problem = problemOf({ code, host });
  const [playing, setPlaying] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!problem.offline || playing) return;
    const start = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' && event.code !== 'ArrowUp') return;
      const target = event.target as HTMLElement;
      if (target.closest('input,textarea,button,[contenteditable]') || !page.current?.offsetParent) return;
      event.preventDefault();
      setPlaying(true);
    };
    document.addEventListener('keydown', start);
    return () => document.removeEventListener('keydown', start);
  }, [problem.offline, playing]);

  return (
    <div
      ref={page}
      data-page-title={problem.offline ? 'No internet' : host}
      className='flex h-full flex-col overflow-y-auto bg-white font-sans text-[#5f6368] dark:bg-[#202124] dark:text-[#9aa0a6]'
    >
      <div className='mx-auto flex w-full max-w-[600px] flex-1 flex-col px-6 pt-[90px] @2xl:px-0 @2xl:pt-[100px]'>
        {problem.offline ? <DinoGame playing={playing} onPlay={() => setPlaying(true)} /> : <SadPage />}
        <h1 className='mt-10 text-[22.5px] leading-7 font-medium text-[#202124] @2xl:text-2xl dark:text-[#e8eaed]'>
          {problem.title}
        </h1>
        {problem.lines.map((line) =>
          typeof line === 'string' ? (
            <p key={line} className='mt-4 text-[14.25px] leading-[23px] @2xl:text-[15px] @2xl:leading-6'>
              {line.includes(host) && host ? (
                <>
                  {line.split(host)[0]}
                  <strong className='font-semibold'>{host}</strong>
                  {line.split(host).slice(1).join(host)}
                </>
              ) : (
                line
              )}
            </p>
          ) : (
            <div
              key={line.heading}
              className='mt-4 text-[14.25px] leading-[23px] @2xl:text-[15px] @2xl:leading-6'
            >
              <p>{line.heading}</p>
              <ul className='mt-1 list-disc pl-7'>
                {line.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>
          )
        )}
        <p className='mt-4 text-xs leading-6 uppercase'>{problem.code}</p>
        <div className='mt-auto flex justify-end py-6 @2xl:mt-10 @2xl:py-0'>
          <button
            onClick={onReload}
            className='h-12 w-full rounded-full bg-[#1a73e8] text-sm font-medium text-white hover:bg-[#1b66c9] @2xl:h-8 @2xl:w-auto @2xl:px-4 @2xl:text-[13px] dark:bg-[#8ab4f8] dark:text-[#202124]'
          >
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}

const WHY: Record<string, string> = {
  'needs-js': 'This one is an app that only exists while its own code runs, and copies run none.',
  forbidden: 'This site does not let copies be made.',
  busy: 'This site is receiving too many requests right now, so wait a moment.',
  timeout: 'This one took too long to answer.',
  refused: 'This site refused the connection.',
  download: 'This address holds a file, not a page.',
  'private-address': 'Its address leads into a private network, and nothing is copied from there.'
};

/** A real site that does not let itself be shown inside another page. */
export function BlockedPage({
  host,
  reason,
  onRetry,
  onReader,
  onSearch
}: {
  host: string;
  reason?: string;
  onRetry: () => void;
  onReader: () => void;
  onSearch: () => void;
}): React.JSX.Element {
  const button =
    'h-10 rounded-full border border-[#dadce0] px-5 text-sm font-medium text-[#1a73e8] hover:bg-[#f6fafe] dark:border-[#5f6368] dark:text-[#8ab4f8] dark:hover:bg-white/5';
  return (
    <div
      data-unreachable
      className='h-full overflow-y-auto bg-white font-sans text-[#5f6368] dark:bg-[#202124] dark:text-[#9aa0a6]'
    >
      <div className='mx-auto w-full max-w-[600px] px-6 pt-[90px] pb-10'>
        <Icon name='cloud_off' size={64} />
        <h1 className='mt-8 text-[22.5px] leading-7 font-medium text-[#202124] dark:text-[#e8eaed]'>
          {host} can’t be mirrored
        </h1>
        <p className='mt-4 text-[15px] leading-6'>
          Real pages are shown here as a read-only copy.{' '}
          {WHY[reason ?? ''] ?? 'This one could not be copied.'} The site itself is probably fine.
        </p>
        <div className='mt-7 flex flex-wrap gap-2'>
          <button
            className='h-10 rounded-full bg-[#1a73e8] px-5 text-sm font-medium text-white dark:bg-[#8ab4f8] dark:text-[#202124]'
            onClick={onRetry}
          >
            Try again
          </button>
          {reason !== 'forbidden' && reason !== 'private-address' && (
            <button data-reader className={button} onClick={onReader}>
              Try reading mode
            </button>
          )}
          <button className={button} onClick={onSearch}>
            Search for it
          </button>
        </div>
      </div>
    </div>
  );
}

/** What a registrar shows at a name that leads nowhere yet, or whose owner has not paid. */
export function ParkedPage({
  domain,
  registrar,
  expired,
  onOpen
}: {
  domain: string;
  registrar: string;
  expired: boolean;
  onOpen: () => void;
}): React.JSX.Element {
  const seller = registrar.replace(/,? Inc\.?$/, '');
  return (
    <div data-page-title={domain} className='h-full overflow-y-auto bg-white font-sans text-[#4a4a4a]'>
      <div className='mx-auto flex min-h-full max-w-[720px] flex-col items-center px-6 pt-20 pb-10 text-center'>
        <h1 className='text-[30px] leading-9 font-semibold break-all text-[#2f2f2f] @2xl:text-[44px] @2xl:leading-[52px]'>
          {domain}
        </h1>
        <p className='mt-3 text-[17px]'>{expired ? 'This domain has expired' : `Registered at ${seller}`}</p>
        <p className='mt-8 max-w-md text-[15px] leading-6 text-[#6d6e70]'>
          {expired
            ? `If you are its owner, you can still renew it at ${seller}.`
            : `This domain was recently registered at ${seller}. Please check back later!`}
        </p>
        <button
          className='mt-8 flex h-11 items-center gap-2 rounded-xs border border-[#d9d9d9] px-5 text-sm font-semibold text-[#4a4a4a] hover:bg-[#f7f7f7]'
          onClick={onOpen}
        >
          {expired ? 'Renew this domain' : `Go to ${seller}`}
        </button>
        <p className='mt-auto pt-16 text-xs text-[#8a8a8a]'>
          The registrar places this page at names that do not lead to a website.
        </p>
      </div>
    </div>
  );
}
