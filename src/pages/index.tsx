import dynamic from 'next/dynamic';
import Head from 'next/head';
import { BootScreen } from '@/os/shell/boot';

/** The world lives in the browser only, so nothing of it is rendered on the server. */
const Phone = dynamic(
  async () => {
    const [{ World }, { MODULES }] = await Promise.all([import('@/os/shell/world'), import('@/modules')]);
    return function Phone(): React.JSX.Element {
      return <World modules={MODULES} />;
    };
  },
  { ssr: false, loading: () => <BootScreen /> }
);

export default function Home(): React.JSX.Element {
  return (
    <>
      <Head>
        <title>Mirrorworld</title>
        <meta
          name='viewport'
          content='width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content'
        />
      </Head>
      <Phone />
    </>
  );
}
