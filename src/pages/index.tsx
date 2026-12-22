import { useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import { loadModules } from '@/modules';
import { BootScreen } from '@/os/shell/boot';

const NotLoaded = (): React.JSX.Element => (
  <BootScreen note='The phone could not be loaded. Check your internet connection. Your world is safe in this browser.'>
    <button
      className='mt-6 rounded-full bg-white px-6 py-2.5 text-[15px] font-medium text-black'
      onClick={() => location.reload()}
    >
      Try again
    </button>
  </BootScreen>
);

/** The world lives in the browser only, so nothing of it is rendered on the server. */
const Phone = dynamic(
  async () => {
    const { World } = await import('@/os/shell/world');
    return function Phone(): React.JSX.Element {
      return <World modules={loadModules} />;
    };
  },
  { ssr: false, loading: ({ error }) => (error ? <NotLoaded /> : <BootScreen />) }
);

const VIEWPORT =
  'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content';
/** Safari on an iPhone zooms into every small field that is tapped, and stays there. This stops it. */
const NO_JUMP = `${VIEWPORT}, maximum-scale=1`;
const onApple = (): boolean =>
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export default function Home(): React.JSX.Element {
  const apple = useSyncExternalStore(
    () => () => undefined,
    onApple,
    () => false
  );
  return (
    <>
      <Head>
        <title>Mirrorworld</title>
        <meta name='viewport' content={apple ? NO_JUMP : VIEWPORT} />
      </Head>
      <Phone />
    </>
  );
}
