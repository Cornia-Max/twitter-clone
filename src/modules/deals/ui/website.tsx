import { useCallback, useEffect, useRef, useState } from 'react';
import { openUrl } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import { Spinner } from '@/ui/spinner';
import { changesOn, editsOf } from '@/world/sites';
import { Button, Empty } from './parts';
import type { PageMessage } from '@/contracts/mirror';
import type { SurfaceProps } from '@/contracts/module';
import type { PageEdit } from '@/contracts/sites';
import type { LivePageHandle } from '@/ui/live-page';

/** A frame whose request never got through sends no message at all. */
const PATIENCE_MS = 25_000;

/** Docusign keeps a white sheet over its page, and its top bar hidden, until its own scripts have run. Here they never do. */
const UNCOVER: PageEdit[] = [
  { selector: '[data-id="blank-overlay"]', op: 'remove', value: '' },
  { selector: '.css-hmrvqh', op: 'style', value: 'visibility: visible' }
];

/** www.docusign.com as it really is. Its login and sign-up lead to the account of this world. */
export function Website({ path, navigate }: Pick<SurfaceProps, 'path' | 'navigate'>): React.JSX.Element {
  const frame = useRef<LivePageHandle>(null);
  const box = useRef<HTMLDivElement>(null);
  const answered = useRef(false);
  const [broken, setBroken] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [shown, setShown] = useState('');
  const url = `https://www.docusign.com${path}`;

  useEffect(() => {
    answered.current = false;
    const timer = setTimeout(() => setBroken(!answered.current), navigator.onLine ? PATIENCE_MS : 0);
    return () => clearTimeout(timer);
  }, [url, attempt]);

  const uncover = useCallback(
    () => frame.current?.send({ type: 'mirror:edit', edits: [...editsOf(changesOn(url)), ...UNCOVER] }),
    [url]
  );

  // The page only keeps the last list it got, and LivePage may send its own, shorter one at any time.
  useEffect(() => {
    const listen = ({ source, data }: MessageEvent<PageMessage | undefined>): void => {
      if (data?.type !== 'mirror:edited') return;
      if (source !== box.current?.querySelector('iframe')?.contentWindow) return;
      if (data.results.length >= editsOf(changesOn(url)).length + UNCOVER.length) setShown(url);
      else uncover();
    };
    addEventListener('message', listen);
    return () => removeEventListener('message', listen);
  }, [uncover, url]);

  const receive = useCallback(
    (message: PageMessage) => {
      if (message.type === 'mirror:loaded') {
        answered.current = true;
        setBroken(!!message.error);
        if (!message.error) uncover();
      }
      if (message.type !== 'mirror:navigate') return;
      const target = new URL(message.url);
      if (
        /^(accounts?|apps?|go)\.docusign\.(com|net)$/.test(target.host) ||
        /free-?trial/.test(target.pathname)
      )
        openUrl('https://account.docusign.com/', { newTab: message.newTab });
      else if (/^(www\.)?docusign\.com$/.test(target.host) && !message.newTab)
        navigate(target.pathname + target.search);
      else openUrl(target.href, { newTab: message.newTab });
    },
    [navigate, uncover]
  );

  if (broken)
    return (
      <div className='h-full bg-white'>
        <Empty title='This page could not be loaded'>
          <p>The website of Docusign is not reachable right now.</p>
          <div className='mt-5 flex flex-wrap justify-center gap-3'>
            <Button
              look='outline'
              onClick={() => {
                setBroken(false);
                setShown('');
                setAttempt(attempt + 1);
              }}
            >
              Try Again
            </Button>
            <Button onClick={() => openUrl('https://account.docusign.com/', { newTab: false })}>
              Log In
            </Button>
          </div>
        </Empty>
      </div>
    );
  return (
    <div ref={box} className='relative h-full bg-white'>
      <LivePage
        key={`${url}:${attempt}`}
        ref={frame}
        url={url}
        theme='light'
        onMessage={receive}
        className='h-full w-full bg-white'
      />
      {shown !== url && (
        <div role='status' aria-label='Loading' className='absolute inset-0 grid place-items-center bg-white'>
          <Spinner size={28} color='#4c00ff' />
        </div>
      )}
    </div>
  );
}
