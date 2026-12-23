import cn from 'clsx';
import { CircleHelp } from 'lucide-react';
import { useMe } from '../../engine/me';
import { findEndpoint, endpoints } from '../../engine/endpoints/state';
import { btn, Drop, Face, useNav } from '../kit';
import { Catalog } from './catalog';
import { blue, Go, useGo } from './kit';
import { List } from './list';
import { New } from './new';
import { Detail } from './detail';

/** endpoints.huggingface.co */
export function Endpoints(): React.JSX.Element {
  const { pathname, query } = useNav();
  const me = useMe();
  endpoints.use((s) => s.byId);
  const [first, second, third, tab] = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const screen = (): React.JSX.Element => {
    if (first === 'catalog' || (!first && !me)) return <Catalog />;
    if (first === 'new')
      return <New key={query.get('repository') ?? ''} repository={query.get('repository') ?? ''} />;
    if (!me) return <SignIn />;
    if (!first || !second || (second === 'endpoints' && !third)) return <List owner={first} />;
    const found = second === 'endpoints' && third ? findEndpoint(first, third) : undefined;
    return found ? <Detail key={found.id} endpoint={found} tab={tab ?? 'overview'} /> : <Missing />;
  };
  return (
    <div className='flex min-h-full flex-1 flex-col bg-gray-50/70 dark:bg-[#0d1220]'>
      <Top />
      {screen()}
    </div>
  );
}

const Missing = (): React.JSX.Element => (
  <main className='mx-auto max-w-md flex-1 px-4 py-20 text-center'>
    <h1 className='text-xl font-semibold'>This endpoint does not exist</h1>
    <p className='mt-1 text-gray-500'>It was deleted, or it belongs to somebody else.</p>
    <Go to='/' className={cn(btn, 'mt-5')}>
      All endpoints
    </Go>
  </main>
);

export function SignIn(): React.JSX.Element {
  return (
    <main className='mx-auto max-w-md flex-1 px-4 py-20 text-center'>
      <h1 className='text-xl font-semibold'>Log in to Hugging Face first</h1>
      <p className='mt-1 text-gray-500'>
        Endpoints belong to your Hugging Face account or to one of your organizations.
      </p>
      <Go to='https://huggingface.co/login' className={cn(blue, 'mt-5 h-9')}>
        Log In
      </Go>
    </main>
  );
}

function Top(): React.JSX.Element {
  const me = useMe();
  const go = useGo();
  const { pathname } = useNav();
  const tab = (to: string, label: string, on: boolean): React.JSX.Element => (
    <Go
      to={to}
      aria-current={on ? 'page' : undefined}
      className={cn(
        'flex h-full items-center px-2.5 text-[.95rem]',
        on ? 'font-semibold' : 'text-gray-600 hover:text-black dark:text-gray-400 dark:hover:text-white'
      )}
    >
      {label}
    </Go>
  );
  return (
    <header className='flex h-12 shrink-0 items-center border-b border-gray-200 bg-white pr-3 dark:border-gray-800 dark:bg-[#0b0f19]'>
      <Go
        to='/'
        aria-label='Inference Endpoints'
        className='flex h-full items-center gap-2 border-r border-gray-200 px-3 dark:border-gray-800'
      >
        <svg viewBox='0 0 24 24' width='22' height='22' aria-hidden>
          <path d='M13 3 4 12l9 9h4l-5-9 5-9z' fill='currentColor' />
          <circle cx='19' cy='12' r='2.6' fill='#ff2f4e' />
        </svg>
        <span className='font-semibold @max-xl:hidden'>Inference Endpoints</span>
      </Go>
      <nav className='flex h-full items-center pl-1'>
        {me && tab('/', 'Endpoints', pathname === '/' || pathname.includes('/endpoints'))}
        {tab('/catalog', 'Catalog', pathname === '/catalog')}
        {tab('/new', 'Deploy', pathname === '/new')}
      </nav>
      <div className='ml-auto flex items-center gap-3'>
        <Go
          to='https://huggingface.co/docs/inference-endpoints/index'
          aria-label='Help'
          className='text-gray-600 hover:text-black dark:text-gray-400 dark:hover:text-white'
        >
          <CircleHelp size={18} />
        </Go>
        {me ? (
          <Drop
            label='Account'
            align='end'
            items={[
              { label: me.username, onSelect: () => go(`https://huggingface.co/${me.username}`) },
              { label: 'Access Tokens', onSelect: () => go('https://huggingface.co/settings/tokens') },
              { label: 'Billing', onSelect: () => go('https://huggingface.co/settings/billing') }
            ]}
            trigger={
              <button type='button' aria-label='Account' className='flex cursor-pointer'>
                <Face src={me.avatarUrl} name={me.username} size={26} />
              </button>
            }
          />
        ) : (
          <Go to='https://huggingface.co/login' className={cn(blue, 'h-7 rounded-full! px-3 text-sm')}>
            Log In
          </Go>
        )}
      </div>
    </header>
  );
}
