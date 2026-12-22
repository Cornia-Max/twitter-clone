import { useCallback } from 'react';
import cn from 'clsx';
import { openApp } from '@/os/api';
import { signOut, useAccount } from '@/world/accounts';
import { dateTime } from '../shared/labels';
import { AuditLog } from './audit';
import { Billing } from './billing';
import { RunpodLogo } from './brand';
import { Deploy } from './deploy';
import { Home } from './home';
import { Button, THEME } from './kit';
import { Login } from './login';
import { Marketing } from './marketing';
import { Pods } from './pods';
import { Serverless } from './serverless';
import { SettingsPage } from './settings';
import { Shell } from './shell';
import { Storage } from './storage';
import { Templates } from './templates';
import type { SurfaceProps } from '@/contracts/module';
import type { Restriction } from '@/contracts/identity';

function Suspended({ restriction }: { restriction: Restriction }): React.JSX.Element {
  const banned = restriction.kind === 'banned';
  return (
    <div
      className={cn(
        THEME,
        'grid h-full place-items-center overflow-y-auto bg-(--rp-page) px-5 py-10 font-sans text-neutral-200'
      )}
    >
      <div className='grid grid-cols-1 w-full max-w-md gap-4 rounded-lg border border-(--rp-line) bg-(--rp-card) p-6'>
        <span className='text-neutral-50'>
          <RunpodLogo height={22} />
        </span>
        <h1 className='text-xl font-medium text-neutral-50'>
          {banned ? 'This account has been closed' : 'Your account has been suspended'}
        </h1>
        <p className='text-sm text-neutral-300'>{restriction.reason}</p>
        <p className='text-sm text-neutral-400'>
          Since {dateTime(restriction.since)}
          {restriction.until ? `, until ${dateTime(restriction.until)}` : ''}. Your Pods are stopped and you
          cannot deploy new ones.
        </p>
        <div className='flex flex-wrap gap-2'>
          {!banned && (
            <Button
              tone='primary'
              onClick={() =>
                openApp('gmail', '/compose?to=help@runpod.io&subject=Appeal%20of%20my%20account%20suspension')
              }
            >
              Contact support
            </Button>
          )}
          <Button onClick={() => signOut('runpod')}>Sign out</Button>
        </div>
      </div>
    </div>
  );
}

function Console({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const account = useAccount('runpod');
  const { pathname, searchParams, hash } = new URL(path, 'https://console.runpod.io');
  // The real console keeps the pages about the account below /user.
  const route = pathname.replace(/^\/user(?=\/)/, '').replace(/\/+$/, '') || '/';
  const go = useCallback((to: string) => navigate(to), [navigate]);

  if (!account) return <Login signup={route === '/signup'} wanted={path} navigate={navigate} />;
  if (account.restriction && account.restriction.kind !== 'limited')
    return <Suspended restriction={account.restriction} />;

  const [, section = '', id] = route.split('/');
  const page = ((): React.JSX.Element => {
    switch (section) {
      case 'deploy':
        return <Deploy key={searchParams.toString()} query={searchParams} go={go} />;
      case 'pods':
        return <Pods openId={id} go={go} back={back} replace={(to) => navigate(to, { replace: true })} />;
      case 'serverless':
        return <Serverless go={go} />;
      case 'storage':
        return <Storage key={searchParams.toString()} startNew={searchParams.has('new')} go={go} />;
      case 'templates':
        return <Templates go={go} />;
      case 'billing':
        return <Billing />;
      case 'settings':
        return <SettingsPage section={hash.slice(1)} />;
      case 'audit':
        return <AuditLog />;
      default:
        return <Home go={go} />;
    }
  })();
  return (
    <Shell path={route} go={go}>
      {page}
    </Shell>
  );
}

/** runpod.io shows the company's site; console.runpod.io and the app show the console. */
export default function Runpod(props: SurfaceProps): React.JSX.Element {
  const marketing = props.surface === 'web' && !props.host.includes('console');
  return marketing ? <Marketing {...props} /> : <Console {...props} />;
}
