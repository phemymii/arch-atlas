import type { AppProps } from 'next/app';
import { Widget } from '../components/Widget';

export default function App({ Component, pageProps }: AppProps) {
  return (
    <>
      <Widget />
      <Component {...pageProps} />
    </>
  );
}
