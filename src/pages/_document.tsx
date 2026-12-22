import { Head, Html, Main, NextScript } from 'next/document';

export default function Document(): React.JSX.Element {
  return (
    <Html lang='en'>
      <Head>
        <meta name='robots' content='noindex, nofollow' />
        <meta name='referrer' content='no-referrer' />
        <meta
          name='description'
          content='A private world simulator. Every other person in it is played by Claude.'
        />
        <meta name='theme-color' content='#000000' />
        <meta name='mobile-web-app-capable' content='yes' />
        <meta name='apple-mobile-web-app-status-bar-style' content='black-translucent' />
        <link rel='icon' href='/favicon.ico' />
        <link rel='apple-touch-icon' href='/logo192.png' />
        <link rel='manifest' href='/site.webmanifest' />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
