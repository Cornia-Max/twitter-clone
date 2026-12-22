import { Head, Html, Main, NextScript } from 'next/document';

export default function Document(): React.JSX.Element {
  return (
    <Html lang='en'>
      <Head>
        <meta name='robots' content='noindex, nofollow' />
        <meta name='referrer' content='no-referrer' />
        <link rel='icon' href='/favicon.ico' />
        <link rel='manifest' href='/site.webmanifest' />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
