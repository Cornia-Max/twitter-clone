import cn from 'clsx';
import { SimMark } from '@/ui/sim-mark';
import { namespaces, useMe } from '../../engine/me';
import { endpoints } from '../../engine/endpoints/state';
import { nameOf, perHour } from '../../engine/endpoints/hardware';
import { dollars } from '../../engine/endpoints/wallet';
import { Icon, line, mono, Time } from '../kit';
import { blue, Go, pathOf, sheet, StageBadge } from './kit';

export function List({ owner }: { owner?: string }): React.JSX.Element {
  const me = useMe();
  const { byId, wallets } = endpoints.use((s) => ({ byId: s.byId, wallets: s.wallets }));
  const mine = new Set(namespaces().map((name) => name.toLowerCase()));
  const shown = Object.values(byId)
    .filter(
      (one) =>
        mine.has(one.owner.toLowerCase()) && (!owner || one.owner.toLowerCase() === owner.toLowerCase())
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  const wallet = me && wallets[me.username.toLowerCase()];
  const left = wallet?.credits ?? 0;
  const rate = shown
    .filter(({ stage }) => stage === 'running')
    .reduce((sum, { compute }) => sum + compute.usdPerHour, 0);
  return (
    <main className='mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-20'>
      <div className='mb-4 flex items-center justify-between gap-3'>
        <h1 className='text-xl font-bold'>Endpoints</h1>
        <Go to='/new' className={cn(blue, 'h-9')}>
          New
        </Go>
      </div>
      <p className='mb-4 text-sm text-gray-500'>
        {rate > 0
          ? `Running now: ${perHour(rate)} an hour. `
          : 'Nothing is running, so nothing costs anything. '}
        {left > 0
          ? `${dollars(left)} of credits left.`
          : wallet?.source
            ? 'Paid as you go with your card.'
            : ''}{' '}
        <Go to='https://huggingface.co/settings/billing' className='underline underline-offset-2'>
          Billing
        </Go>
      </p>
      {shown.length ? (
        <ul className={cn(sheet, 'divide-y divide-gray-200 overflow-hidden dark:divide-gray-800')}>
          {shown.map((one) => (
            <li key={one.id}>
              <Go to={pathOf(one)} className='block px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-900'>
                <span className='flex items-center gap-2'>
                  <span className='truncate font-semibold'>{one.name}</span>
                  {one.kind === 'played' && <SimMark provenance='simulated' />}
                  <span className='ml-auto'>
                    <StageBadge stage={one.stage} />
                  </span>
                </span>
                <span className={cn(mono, 'mt-1 block truncate text-xs text-gray-500')}>
                  {one.repository}
                </span>
                <span className='mt-1.5 flex flex-wrap gap-x-3 text-xs text-gray-500'>
                  <span>{`${one.compute.architecture}, ${nameOf(one.compute)}`}</span>
                  <span>{`${perHour(one.compute.usdPerHour)} / h`}</span>
                  <span>{`${dollars(one.micro)} so far`}</span>
                  <Time at={one.createdAt} />
                </span>
              </Go>
            </li>
          ))}
        </ul>
      ) : (
        <div className={cn(sheet, 'px-5 py-12 text-center')}>
          <Icon name='endpoints' className='mx-auto text-4xl text-indigo-500' />
          <h2 className='mt-3 text-lg font-semibold'>Put a model at an address of your own</h2>
          <p className='mx-auto mt-1 max-w-sm text-gray-500'>
            Choose a model of the Hub or one you have trained, and a machine. You get an address that Termux,
            your website and your team can call.
          </p>
          <div className='mt-5 flex justify-center gap-2'>
            <Go to='/new' className={cn(blue, 'h-9')}>
              Deploy a model
            </Go>
            <Go to='/catalog' className={cn('flex h-9 items-center rounded-lg border px-4', line)}>
              Catalog
            </Go>
          </div>
        </div>
      )}
    </main>
  );
}
