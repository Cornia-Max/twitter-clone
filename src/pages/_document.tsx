import { Head, Html, Main, NextScript } from 'next/document';

const TITLE = 'Mirrorworld – a private simulation';
const ABOUT =
  'A simulated phone in a simulated world. Everybody else in it is played by an AI. It is not the real X, Google or any bank, and nothing you do in it happens for real.';
/** Link previews want the whole address. The host of the site names it while it builds. */
const HOST = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const PICTURE = `${HOST ? `https://${HOST}` : ''}/preview.png`;

export default function Document(): React.JSX.Element {
  return (
    <Html lang='en'>
      <Head>
        <meta name='robots' content='noindex, nofollow' />
        <meta name='referrer' content='no-referrer' />
        <meta name='description' content={ABOUT} />
        <meta property='og:type' content='website' />
        <meta property='og:site_name' content='Mirrorworld' />
        <meta property='og:title' content={TITLE} />
        <meta property='og:description' content={ABOUT} />
        <meta property='og:image' content={PICTURE} />
        <meta property='og:image:width' content='1200' />
        <meta property='og:image:height' content='630' />
        <meta
          property='og:image:alt'
          content='Mirrorworld: a private simulation. Not a real X, Google or bank.'
        />
        <meta name='twitter:card' content='summary_large_image' />
        <meta name='theme-color' content='#000000' />
        <meta name='mobile-web-app-capable' content='yes' />
        <meta name='apple-mobile-web-app-capable' content='yes' />
        <meta name='apple-mobile-web-app-title' content='Mirrorworld' />
        <meta name='apple-mobile-web-app-status-bar-style' content='black-translucent' />
        <link rel='icon' href='/favicon.ico' />
        <link rel='apple-touch-icon' href='/logo192.png' />
        <link rel='manifest' href='/site.webmanifest' />
      </Head>
      <body>
        <Main />
        <noscript>
          <p
            style={{
              position: 'fixed',
              inset: 'auto 24px 96px',
              color: '#fff',
              textAlign: 'center',
              zIndex: 1
            }}
          >
            Mirrorworld runs in this browser and needs JavaScript.
          </p>
        </noscript>
        <NextScript />
      </body>
    </Html>
  );
}
