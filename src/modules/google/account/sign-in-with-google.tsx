import { lazy, Suspense } from 'react';
import { provide } from '@/kernel/services';
import { openSheet } from '@/os/api';
import type { SimAccount } from '@/contracts/identity';
import type { Unsubscribe } from '@/contracts/common';

const Chooser = lazy(() => import('./chooser'));

/** "Continue with Google" for every app and site: chooser, consent, and sign-up when there is no account yet. */
export function startSignIn(): Unsubscribe {
  provide('googleSignIn', async ({ service, appName }) => {
    const account = await openSheet<SimAccount>((close) => (
      <Suspense fallback={<div className='h-72' />}>
        <Chooser service={service} appName={appName} close={close} />
      </Suspense>
    ));
    return account?.email
      ? { id: account.id, name: account.displayName, email: account.email, avatarUrl: account.avatarUrl }
      : null;
  });
  return () => undefined;
}
