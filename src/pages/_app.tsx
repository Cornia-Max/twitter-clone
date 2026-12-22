import '@/styles/globals.css';
import { install } from '@/kernel/compat';
import type { AppProps } from 'next/app';

install();

export default function App({ Component, pageProps }: AppProps): React.JSX.Element {
  return <Component {...pageProps} />;
}
