import { useEffect } from 'react';
import { BrandLogo } from '@/ui/brand-logo';
import { useMe } from '../engine/account';
import { CLIENTS, goBack, grant, isGranted } from '../engine/oauth';
import { usePage } from './context';
import { Icon } from './icon';
import { Button } from './kit';

/** `/login/oauth/authorize`: another product asks to use the account. Asked once, afterwards it only leads back. */
export function Authorize({ query }: { query: URLSearchParams }): React.JSX.Element | null {
  const { navigate } = usePage();
  const me = useMe();
  const id = query.get('client_id') ?? '';
  const client = CLIENTS[id];
  const known = isGranted(id);
  useEffect(() => {
    if (client && known) goBack(query);
    else if (!client) navigate('/', { replace: true });
    // Once for this visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!client || known) return null;
  return (
    <main className='mx-auto flex w-full max-w-[420px] flex-col items-center px-4 py-8'>
      <div className='flex items-center gap-3'>
        <span className='grid size-16 place-items-center rounded-full border border-(--c-line) bg-(--c-bg)'>
          <BrandLogo brand={client.brand} size={32} mono />
        </span>
        <span className='w-8 border-t-2 border-dashed border-(--c-line)' />
        <span className='grid size-7 place-items-center rounded-full bg-(--c-open) text-white'>
          <Icon name='check' size={16} />
        </span>
        <span className='w-8 border-t-2 border-dashed border-(--c-line)' />
        <span className='grid size-16 place-items-center rounded-full border border-(--c-line)'>
          <Icon name='mark-github' size={40} />
        </span>
      </div>
      <h1 className='my-6 text-center text-2xl'>Authorize {client.name}</h1>
      <div className='w-full rounded-md border border-(--c-line)'>
        <p className='border-b border-(--c-line) p-4'>
          <b className='font-semibold'>{client.name}</b> wants to access your{' '}
          <b className='font-semibold'>{me?.username}</b> account
        </p>
        <ul className='grid gap-3 p-4'>
          {client.asks.map((ask) => (
            <li key={ask} className='flex gap-3'>
              <Icon name='check' size={16} className='mt-0.5 shrink-0 text-(--c-open)' />
              {ask}
            </li>
          ))}
        </ul>
        <div className='grid grid-cols-2 gap-3 border-t border-(--c-line) p-4'>
          <Button onClick={() => goBack(query)}>Cancel</Button>
          <Button
            look='primary'
            onClick={() => {
              grant(id);
              goBack(query);
            }}
          >
            Authorize {client.name}
          </Button>
        </div>
        <p className='px-4 pb-4 text-center text-xs text-(--c-fg2)'>
          Authorizing will take you to <b>{client.site}</b>
        </p>
      </div>
    </main>
  );
}
