import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  CircleCheck,
  CircleUserRound,
  CircleX,
  Clock,
  EllipsisVertical,
  FileText,
  FolderOpen,
  House,
  LayoutTemplate,
  LogOut,
  Menu as Bars,
  PenLine,
  Plus,
  Search,
  SquarePen,
  TriangleAlert,
  X
} from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { signOut } from '@/world/accounts';
import { moreActions, startBlank, startFromFile } from './actions';
import { Admin } from './admin';
import { Detail } from './detail';
import { FOLDERS, isFolder } from './list';
import { SERVICE } from './login';
import { Empty, Logo, Menu, ROOT } from './parts';
import { useRows } from './rows';
import { Templates } from './templates';
import type { ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';
import type { Go } from './actions';
import type { Row, RowStatus } from './rows';

const SHORT: Record<RowStatus, string> = {
  draft: 'Draft',
  sign: 'Needs to sign',
  waiting: 'Waiting for others',
  completed: 'Completed',
  declined: 'Declined',
  expired: 'Expired',
  voided: 'Voided'
};
const ICON: Record<RowStatus, ReactNode> = {
  draft: <SquarePen size={22} />,
  sign: <TriangleAlert size={24} fill='#5c5c5c' stroke='#fff' />,
  waiting: <Clock size={22} />,
  completed: <CircleCheck size={24} fill='#00803e' stroke='#fff' />,
  declined: <CircleX size={22} />,
  expired: <CircleX size={22} />,
  voided: <CircleX size={22} />
};
const shortDate = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'numeric', day: '2-digit', year: '2-digit' });

const FILTERS = {
  required: ['Action Required', ({ status }: Row) => status === 'sign'],
  waiting: ['Waiting for Others', ({ status }: Row) => status === 'waiting']
} as const;

/** The Docusign app for Android. */
export function Phone({
  path,
  go,
  back,
  account
}: {
  path: string;
  go: Go;
  back: () => void;
  account: SimAccount;
}): React.JSX.Element {
  const [area = '', item = ''] = path.split('?')[0].split('/').filter(Boolean);
  const [drawer, setDrawer] = useState(false);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const rows = useRows();
  const filter = item === 'required' || item === 'waiting' ? item : null;
  const folder = area === 'agreements' && isFolder(item) ? item : null;
  const detail = area === 'agreements' && !!item && !folder && !filter;
  const home = !area;

  const listed = rows.filter((row) => {
    if (query && !`${row.title} ${row.people}`.toLowerCase().includes(query.toLowerCase())) return false;
    if (folder === 'deleted') return row.deleted;
    if (row.deleted) return false;
    if (filter) return FILTERS[filter][1](row);
    if (folder === 'drafts') return row.status === 'draft';
    if (folder === 'progress') return row.status === 'sign' || row.status === 'waiting';
    if (folder === 'completed') return row.status === 'completed';
    return true;
  });
  const title = home
    ? 'My Dashboard'
    : detail
      ? 'Agreement'
      : area === 'templates'
        ? 'Templates'
        : area === 'admin'
          ? 'Profile'
          : filter
            ? FILTERS[filter][0]
            : FOLDERS[folder ?? ''];

  const entry = (label: string, icon: ReactNode, run: () => void, on = false): React.JSX.Element => (
    <button
      key={label}
      type='button'
      onClick={() => {
        setDrawer(false);
        run();
      }}
      className={cn(
        'flex h-12 w-full items-center gap-5 px-5 text-left text-[15px]',
        on ? 'bg-[#e8f0fe] font-medium text-[#0a5fe0]' : 'hover:bg-[#f5f5f5]'
      )}
    >
      {icon}
      {label}
    </button>
  );
  const add = (label: string, icon: ReactNode, run: () => void): React.JSX.Element => (
    <button
      type='button'
      onClick={() => {
        setAdding(false);
        run();
      }}
      className='flex h-[52px] w-full items-center gap-6 px-6 text-left text-[16px] hover:bg-[#f5f5f5]'
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div className='relative flex h-full flex-col bg-[#f5f5f5] text-[#333]'>
      <header className='flex h-14 shrink-0 items-center gap-1 px-2'>
        {query === null ? (
          <>
            <button
              type='button'
              aria-label={home || folder !== null ? 'Menu' : 'Back'}
              onClick={() => (home || folder !== null ? setDrawer(true) : back())}
              className='rounded-full p-3 hover:bg-black/5'
            >
              {home || folder !== null ? <Bars size={22} /> : <ArrowLeft size={22} />}
            </button>
            <h1 className='min-w-0 flex-1 truncate pl-2 text-[18px] font-medium'>{title}</h1>
            {area === 'agreements' && !detail && (
              <button
                type='button'
                aria-label='Search'
                onClick={() => setQuery('')}
                className='rounded-full p-3 hover:bg-black/5'
              >
                <Search size={21} />
              </button>
            )}
            <button type='button' aria-label='Profile' onClick={() => go('/admin')} className='p-2'>
              <Avatar src={account.avatarUrl} name={account.displayName} size={30} />
            </button>
          </>
        ) : (
          <>
            <button
              type='button'
              aria-label='Close search'
              onClick={() => setQuery(null)}
              className='rounded-full p-3 hover:bg-black/5'
            >
              <ArrowLeft size={22} />
            </button>
            <input
              autoFocus
              value={query}
              onChange={({ target }) => setQuery(target.value)}
              placeholder='Search'
              aria-label='Search'
              className='min-w-0 flex-1 bg-transparent px-2 text-[17px] outline-none'
            />
          </>
        )}
      </header>
      <main className='min-h-0 flex-1 overflow-y-auto'>
        {detail ? (
          <Detail key={item} id={item} go={go} back={back} />
        ) : area === 'templates' ? (
          <Templates go={go} />
        ) : area === 'admin' ? (
          <Admin account={account} />
        ) : (
          <div className='px-4 pb-24'>
            {home && !query && (
              <div className='mb-3.5 grid grid-cols-2 gap-3.5'>
                {(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((key) => (
                  <button
                    key={key}
                    type='button'
                    onClick={() => go(`/agreements/${key}`)}
                    className='flex h-[128px] flex-col items-start rounded-[4px] bg-white px-6 pt-6 text-left'
                  >
                    <span className='block text-[30px] leading-9 font-semibold text-[#0a5fe0]'>
                      {rows.filter((row) => !row.deleted && FILTERS[key][1](row)).length}
                    </span>
                    <span className='mt-1.5 block w-[86px] text-[15px] leading-5 font-medium'>
                      {FILTERS[key][0]}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {listed.length ? (
              <ul className='rounded-[4px] bg-white py-2'>
                {listed.map((row) => (
                  <li key={row.id} className='flex items-start pr-1'>
                    <button
                      type='button'
                      onClick={() =>
                        go(
                          row.draft
                            ? `/send/${row.id}`
                            : row.status === 'sign'
                              ? `/sign/${row.id}`
                              : `/agreements/${row.id}`
                        )
                      }
                      className='flex min-w-0 flex-1 gap-4 py-4 pl-5 text-left'
                    >
                      <span className='flex w-6 shrink-0 justify-center text-[#5c5c5c]'>
                        {ICON[row.status]}
                      </span>
                      <span className='min-w-0 flex-1'>
                        <span className='block text-[16px] leading-[22px]'>{row.title}</span>
                        <span className='mt-1.5 flex justify-between text-[13px] text-[#6b6b6b]'>
                          <span className={cn(row.soon && 'text-[#c70547]')}>
                            {row.soon ? 'Expiring soon' : SHORT[row.status]}
                          </span>
                          {shortDate(row.changedAt)}
                        </span>
                      </span>
                    </button>
                    <Menu
                      items={moreActions(row, go)}
                      trigger={
                        <button
                          type='button'
                          aria-label='More actions'
                          className='mt-2 rounded-full p-2 text-[#6b6b6b]'
                        >
                          <EllipsisVertical size={18} />
                        </button>
                      }
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <div className='rounded-[4px] bg-white'>
                <Empty title={query ? 'No results' : 'Nothing here yet'}>
                  {query
                    ? null
                    : 'Documents that others send you to sign show up here. Start your own with Start New.'}
                </Empty>
              </div>
            )}
          </div>
        )}
      </main>
      {!detail && area !== 'admin' && (
        <button
          type='button'
          onClick={() => setAdding(true)}
          className='absolute right-4 bottom-5 flex h-14 items-center gap-4 rounded-[14px] bg-[#0a66f5] pr-5 pl-4 text-[16px] font-medium text-white shadow-[0_3px_10px_rgba(0,0,0,0.3)]'
        >
          <Plus size={24} /> Start New
        </button>
      )}

      <Dialog
        open={drawer}
        onClose={() => setDrawer(false)}
        placement='left'
        label='Menu'
        className={cn(ROOT, 'h-full w-[290px] bg-white')}
      >
        <div className='border-b border-black/10 px-5 pt-7 pb-5'>
          <Logo height={24} />
          <p className='mt-5 truncate text-[15px] font-medium'>{account.displayName}</p>
          <p className='truncate text-[13px] text-[#6b6b6b]'>{account.email}</p>
        </div>
        <nav className='py-2'>
          {entry('My Dashboard', <House size={21} />, () => go('/'), home)}
          {Object.entries(FOLDERS).map(([key, label]) =>
            entry(
              label,
              key === 'drafts' ? (
                <SquarePen size={21} />
              ) : key === 'completed' ? (
                <CircleCheck size={21} />
              ) : key === 'progress' ? (
                <Clock size={21} />
              ) : key === 'deleted' ? (
                <X size={21} />
              ) : (
                <FileText size={21} />
              ),
              () => go(key ? `/agreements/${key}` : '/agreements'),
              area === 'agreements' && item === key
            )
          )}
          {entry('Templates', <LayoutTemplate size={21} />, () => go('/templates'), area === 'templates')}
          {entry('Profile', <CircleUserRound size={21} />, () => go('/admin'), area === 'admin')}
          {entry('Log Out', <LogOut size={21} />, () => signOut(SERVICE))}
        </nav>
      </Dialog>
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        placement='sheet'
        label='Add a Document'
        className={cn(ROOT, 'w-full rounded-t-[14px] bg-white pt-3 pb-5 text-[#333]')}
      >
        <span className='mx-auto block h-1 w-11 rounded-full bg-[#8a8894]' />
        <div className='flex items-center justify-between px-6 pt-5 pb-2'>
          <h2 className='text-[16px] font-semibold'>Add a Document</h2>
          <button type='button' aria-label='Close' onClick={() => setAdding(false)} className='-mr-2 p-2'>
            <X size={24} />
          </button>
        </div>
        {add('Templates', <LayoutTemplate size={22} />, () => go('/templates'))}
        {add('Library', <FolderOpen size={22} />, () => void startFromFile(go))}
        {add('Write', <PenLine size={22} />, () => startBlank(go))}
      </Dialog>
    </div>
  );
}
