import Head from 'next/head';
import { BootScreen } from '@/os/shell/boot';

export default function NotFound(): React.JSX.Element {
  return (
    <>
      <Head>
        <title>Page not found – Mirrorworld</title>
        <meta name='viewport' content='width=device-width, initial-scale=1, viewport-fit=cover' />
      </Head>
      <BootScreen note='There is nothing at this address. Everything happens on the phone.'>
        {/* A new start on purpose: the world is not part of this page. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href='/'
          className='mt-6 rounded-full bg-white px-6 py-2.5 text-[15px] font-medium text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white'
        >
          Open the phone
        </a>
      </BootScreen>
    </>
  );
}
