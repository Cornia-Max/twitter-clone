import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { useAccount } from '@/world/accounts';
import { Login, SERVICE } from './login';
import { Phone } from './phone';
import { Send } from './send';
import { SignPage } from './sign';
import { Web } from './web';
import { Website } from './website';
import { ROOT } from './parts';
import type { SurfaceProps } from '@/contracts/module';

/** Wide enough for the desktop layout of app.docusign.com. */
const WIDE = 896;

/**
 * The Docusign app and app.docusign.com. Everybody with the link can open a document; the list of agreements needs an
 * account. www.docusign.com is the real website.
 */
export default function Docusign({ path, host, navigate, back }: SurfaceProps): React.JSX.Element {
  const account = useAccount(SERVICE);
  const root = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState<boolean | null>(null);
  useEffect(() => {
    const { current } = root;
    if (!current) return;
    const observer = new ResizeObserver(([{ contentRect }]) => setWide(contentRect.width >= WIDE));
    observer.observe(current);
    return () => observer.disconnect();
  }, []);

  const [area, id = ''] = path.split(/[?#]/)[0].split('/').filter(Boolean);
  const go = (to: string): void => navigate(to);
  const marketing = /^(www\.)?docusign\.(com|net)$/.test(host) && area !== 'sign';

  const screen = marketing ? (
    <Website path={path} navigate={navigate} />
  ) : area === 'sign' ? (
    <SignPage id={id} go={go} />
  ) : !account ? (
    <Login />
  ) : area === 'send' ? (
    <Send key={id} id={id} go={go} />
  ) : wide === null ? null : wide ? (
    <Web path={path} go={go} back={back} account={account} />
  ) : (
    <Phone path={path} go={go} back={back} account={account} />
  );
  return (
    <div ref={root} className={cn(ROOT, 'relative h-full bg-white')}>
      {screen}
    </div>
  );
}
