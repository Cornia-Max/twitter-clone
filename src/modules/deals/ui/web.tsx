import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowRight,
  Building2,
  ChevronDown,
  CircleHelp,
  FileUp,
  LayoutTemplate,
  Mail,
  PenLine,
  Search
} from 'lucide-react';
import { openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { signOut } from '@/world/accounts';
import { usd } from '@/world/money';
import { deals } from '../engine/state';
import { greeting, startBlank, startFromFile } from './actions';
import { Admin } from './admin';
import { Detail, lifeOf } from './detail';
import { FOLDERS, isFolder, List } from './list';
import { SERVICE } from './login';
import { Button, Empty, Logo, longDate, Menu, Tag, usDate } from './parts';
import { expiresSoon, useRows } from './rows';
import { Mark } from './signature';
import { Templates } from './templates';
import type { ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';
import type { Agreement } from '@/contracts/agreements';
import type { Go } from './actions';

const TABS = [
  ['Home', '/'],
  ['Agreements', '/agreements'],
  ['Templates', '/templates'],
  ['Insights', '/insights'],
  ['Admin', '/admin']
] as const;

/** app.docusign.com on a wide screen. */
export function Web({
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
  const [route, query = ''] = path.split('?');
  const [area = '', item = ''] = route.split('/').filter(Boolean);
  const [search, setSearch] = useState('');
  const active = `/${area === 'parties' ? 'agreements' : area}`;
  const params = new URLSearchParams(query);
  const wanted = params.get('q') ?? '';

  const start = (full?: boolean): React.JSX.Element => (
    <Menu
      align='start'
      matchWidth={full}
      items={[
        { label: 'Upload a Document', icon: <FileUp size={16} />, onSelect: () => void startFromFile(go) },
        { label: 'Write a Document', icon: <PenLine size={16} />, onSelect: () => startBlank(go) },
        { label: 'Use a Template', icon: <LayoutTemplate size={16} />, onSelect: () => go('/templates') }
      ]}
      trigger={
        <Button className={cn('text-[15px]!', full && 'w-full')}>
          Start <ChevronDown size={16} />
        </Button>
      }
    />
  );

  const side = (label: string, to: string, on: boolean, icon?: ReactNode): React.JSX.Element => (
    <button
      key={to}
      type='button'
      aria-current={on ? 'page' : undefined}
      onClick={() => go(to)}
      className={cn(
        'flex h-[38px] w-full items-center gap-3 border-l-[3px] pr-3 text-left text-[14px]',
        icon ? 'pl-5' : 'pl-[49px]',
        on ? 'border-[#130032] bg-[#dedce2] font-semibold' : 'border-transparent hover:bg-[#eae8ec]'
      )}
    >
      {icon}
      {label}
    </button>
  );
  const sidebar = area === 'agreements' || area === 'parties' || area === 'templates';

  return (
    <div className='flex h-full flex-col bg-white'>
      <header className='flex h-16 shrink-0 items-center border-b border-[#19182326] px-6'>
        <button type='button' aria-label='Home' onClick={() => go('/')}>
          <Logo height={22} />
        </button>
        <nav className='ml-8 flex h-full gap-1'>
          {TABS.map(([label, to]) => (
            <button
              key={to}
              type='button'
              aria-current={active === to ? 'page' : undefined}
              onClick={() => go(to)}
              className={cn(
                'h-full border-b-[3px] px-4 pt-[3px] text-[15px]',
                active === to ? 'border-[#130032] font-semibold' : 'border-transparent hover:bg-[#1300320a]'
              )}
            >
              {label}
            </button>
          ))}
        </nav>
        <form
          className='relative ml-auto'
          onSubmit={(event) => {
            event.preventDefault();
            go(`/agreements?q=${encodeURIComponent(search)}`);
          }}
        >
          <Search size={17} className='absolute top-[9px] left-3' />
          <input
            value={search}
            onChange={({ target }) => setSearch(target.value)}
            placeholder='Search'
            aria-label='Search'
            className='h-9 w-[120px] rounded-full border border-[#13003280] pr-3 pl-9 text-[14px] transition-[width] outline-none focus:w-[220px] focus:border-[#37039e]'
          />
        </form>
        <button
          type='button'
          aria-label='Help'
          onClick={() => openUrl('https://support.docusign.com')}
          className='ml-3 rounded-full p-2 hover:bg-[#1300320d]'
        >
          <CircleHelp size={20} />
        </button>
        <Menu
          items={[
            { label: 'My Account', description: account.email, onSelect: () => go('/admin') },
            'divider',
            { label: 'Log Out', onSelect: () => signOut(SERVICE) }
          ]}
          trigger={
            <button type='button' aria-label='Account' className='ml-2 rounded-full'>
              <Avatar src={account.avatarUrl} name={account.displayName} size={32} />
            </button>
          }
        />
      </header>
      <div className='flex min-h-0 flex-1'>
        {sidebar && (
          <aside className='w-[226px] shrink-0 overflow-y-auto bg-[#f4f3f5] py-4'>
            <div className='mb-4 px-3'>{start(true)}</div>
            {area === 'templates'
              ? side('My Templates', '/templates', true, <LayoutTemplate size={18} />)
              : [
                  ...Object.entries(FOLDERS).map(([key, label]) =>
                    side(
                      label,
                      key ? `/agreements/${key}` : '/agreements',
                      area === 'agreements' && item === key,
                      key ? undefined : <Mail size={18} />
                    )
                  ),
                  <hr key='line' className='mx-3 my-4 border-[#19182326]' />,
                  side('Parties', '/parties', area === 'parties', <Building2 size={18} />)
                ]}
          </aside>
        )}
        <main className='min-w-0 flex-1 overflow-y-auto'>
          {area === 'agreements' && isFolder(item) ? (
            <List key={`${item}?${wanted}`} folder={item} search={wanted} go={go} />
          ) : area === 'agreements' ? (
            <Detail key={item} id={item} go={go} back={back} />
          ) : area === 'parties' ? (
            <Parties go={go} />
          ) : area === 'templates' ? (
            <Templates go={go} />
          ) : area === 'insights' ? (
            <Insights go={go} />
          ) : area === 'admin' ? (
            <Admin account={account} />
          ) : (
            <Home account={account} go={go} start={start()} />
          )}
        </main>
      </div>
    </div>
  );
}

function Home({ account, go, start }: { account: SimAccount; go: Go; start: ReactNode }): React.JSX.Element {
  const rows = useRows().filter(({ deleted }) => !deleted);
  const { signature } = deals.use((s) => ({ signature: s.signature }));
  const count = (test: (row: (typeof rows)[number]) => boolean): number => rows.filter(test).length;
  const tiles = [
    ['Action Required', count(({ status }) => status === 'sign'), '/agreements/progress'],
    ['Waiting for Others', count(({ status }) => status === 'waiting'), '/agreements/progress'],
    [
      'Expiring Soon',
      count(({ agreement }) => !!agreement && expiresSoon(agreement)),
      '/agreements/progress'
    ],
    ['Completed', count(({ status }) => status === 'completed'), '/agreements/completed']
  ] as const;
  const tasks = rows.filter(({ status }) => status === 'sign' || status === 'draft').slice(0, 5);
  return (
    <>
      <section className='bg-[#260559] text-white'>
        <div className='mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-6 px-8 py-8'>
          <div className='flex items-center gap-5'>
            <button
              type='button'
              onClick={() => go('/admin')}
              className='flex h-[76px] w-[220px] flex-col justify-center rounded-[4px] bg-white px-3 text-left text-[#130032]'
            >
              <span className='text-[10px] font-semibold'>{signature ? 'Signed by:' : 'Your signature'}</span>
              {signature ? (
                <Mark style={signature} height={34} />
              ) : (
                <span className='text-[14px] text-[#4100ca] underline'>Create your signature</span>
              )}
            </button>
            <div>
              <p className='text-[24px] leading-8 font-light'>
                {greeting()}, {account.displayName.split(' ')[0]}
              </p>
              <p className='text-[13px] opacity-80'>{account.email}</p>
            </div>
          </div>
          {start}
        </div>
      </section>
      <div className='mx-auto max-w-[1120px] px-8 py-8'>
        <h2 className='text-[20px] leading-7'>Overview</h2>
        <div className='mt-3 grid grid-cols-4 gap-4'>
          {tiles.map(([label, number, to]) => (
            <button
              key={label}
              type='button'
              onClick={() => go(to)}
              className='rounded-[8px] border border-[#19182326] px-5 py-4 text-left hover:border-[#4c00ff]'
            >
              <span className='block text-[32px] leading-10 font-light text-[#4100ca]'>{number}</span>
              <span className='text-[14px]'>{label}</span>
            </button>
          ))}
        </div>
        <div className='mt-9 flex items-center justify-between'>
          <h2 className='text-[20px] leading-7'>Tasks</h2>
          <button
            type='button'
            onClick={() => go('/agreements')}
            className='flex items-center gap-1.5 text-[14px] font-medium text-[#4100ca] hover:underline'
          >
            View Agreements <ArrowRight size={16} />
          </button>
        </div>
        <ul className='mt-3 rounded-[8px] border border-[#19182326]'>
          {tasks.map((row) => (
            <li
              key={row.id}
              className='flex items-center gap-4 border-t border-[#19182326] px-5 py-3.5 first:border-0'
            >
              <div className='min-w-0 flex-1'>
                <p className='truncate text-[15px] font-medium'>{row.title}</p>
                <p className='truncate text-[13px] text-[#130032b3]'>
                  {row.people}
                  {row.agreement?.expiresAt ? ` \u00b7 Sign by ${longDate(row.agreement.expiresAt)}` : ''}
                </p>
              </div>
              <Button
                small
                look={row.draft ? 'outline' : 'primary'}
                onClick={() => go(row.draft ? `/send/${row.id}` : `/sign/${row.id}`)}
              >
                {row.draft ? 'Continue' : 'Sign'}
              </Button>
            </li>
          ))}
          {!tasks.length && (
            <li className='px-5 py-8 text-center text-[14px] text-[#130032b3]'>
              Nothing is waiting for you right now.
            </li>
          )}
        </ul>
      </div>
    </>
  );
}

const signedOnly = (rows: ReturnType<typeof useRows>): Agreement[] =>
  rows.flatMap(({ agreement }) => (agreement ? [agreement] : []));

function Parties({ go }: { go: Go }): React.JSX.Element {
  const all = signedOnly(useRows());
  const parties = [...new Set(all.map(({ counterpartyId }) => counterpartyId))].map((id) => {
    const items = all.filter(({ counterpartyId }) => counterpartyId === id);
    return {
      id,
      name: items[0].counterpartyName,
      email: items.find(({ counterpartyEmail }) => counterpartyEmail)?.counterpartyEmail ?? '',
      total: items.length,
      active: items.filter(({ status }) => status === 'signed').length,
      last: Math.max(...items.map(({ signedAt, offeredAt }) => signedAt ?? offeredAt))
    };
  });
  return (
    <div className='px-6 pt-7'>
      <h1 className='text-[28px] leading-9 font-light text-[#130032]'>Parties</h1>
      {parties.length ? (
        <table className='mt-6 w-full table-fixed text-left text-[14px]'>
          <thead>
            <tr className='h-10 text-[12px]'>
              {['Name', 'Email', 'Agreements', 'Active', 'Last Agreement'].map((label) => (
                <th key={label} className='pr-4 font-semibold'>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {parties.map(({ id, name, email, total, active, last }) => (
              <tr
                key={id}
                className='h-[52px] cursor-pointer border-b border-[#19182326] hover:bg-[#f7f6f7]'
                onClick={() => go(`/agreements?q=${encodeURIComponent(name)}`)}
              >
                <td className='truncate pr-4 font-medium'>{name}</td>
                <td className='truncate pr-4'>{email}</td>
                <td>{total}</td>
                <td>{active}</td>
                <td>{usDate(last)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty title='No parties yet'>Everybody you have an agreement with is listed here.</Empty>
      )}
    </div>
  );
}

/** Numbers about what was agreed and what is coming. */
function Insights({ go }: { go: Go }): React.JSX.Element {
  const all = signedOnly(useRows()).filter(({ signedAt }) => signedAt);
  const active = all.filter(({ status }) => status === 'signed');
  const duties = all
    .flatMap(({ obligations }) => obligations)
    .filter(({ check }) => check?.kind !== 'exclusivity');
  const settled = duties.filter(({ status }) => status === 'met' || status === 'missed');
  const kept = settled.filter(({ status }) => status === 'met').length;
  const sum = (pick: (a: Agreement) => number | undefined): number =>
    all.reduce((total, agreement) => total + (pick(agreement) ?? 0), 0);
  const coming = active
    .flatMap((agreement) =>
      agreement.obligations
        .filter(({ status, dueAt }) => (status === 'open' || status === 'missed') && dueAt)
        .map((duty) => ({ agreement, duty }))
    )
    .sort((a, b) => (a.duty.dueAt ?? 0) - (b.duty.dueAt ?? 0))
    .slice(0, 12);
  const numbers = [
    ['Active agreements', String(active.length)],
    ['Duties done on time', settled.length ? `${Math.round((kept / settled.length) * 100)}%` : '-'],
    ['Paid by you', usd(sum(({ paid }) => paid?.byPlayer))],
    ['Paid to you', usd(sum(({ paid }) => paid?.byCounterparty))]
  ];
  return (
    <div className='mx-auto max-w-[1120px] px-8 py-8'>
      <h1 className='text-[28px] leading-9 font-light text-[#130032]'>Insights</h1>
      <div className='mt-6 grid grid-cols-4 gap-4'>
        {numbers.map(([label, value]) => (
          <div key={label} className='rounded-[8px] border border-[#19182326] px-5 py-4'>
            <p className='text-[13px] text-[#130032b3]'>{label}</p>
            <p className='mt-1 truncate text-[28px] leading-9 font-light'>{value}</p>
          </div>
        ))}
      </div>
      <h2 className='mt-9 text-[20px] leading-7'>Upcoming obligations</h2>
      {coming.length ? (
        <table className='mt-3 w-full table-fixed text-left text-[14px]'>
          <thead>
            <tr className='h-10 text-[12px]'>
              <th className='w-[42%] font-semibold'>Obligation</th>
              <th className='font-semibold'>Agreement</th>
              <th className='w-[110px] font-semibold'>Due</th>
              <th className='w-[130px] font-semibold'>Status</th>
            </tr>
          </thead>
          <tbody>
            {coming.map(({ agreement, duty }) => (
              <tr
                key={duty.id}
                onClick={() => go(`/agreements/${agreement.id}`)}
                className='h-[56px] cursor-pointer border-b border-[#19182326] hover:bg-[#f7f6f7]'
              >
                <td className='truncate pr-4'>{duty.text}</td>
                <td className='truncate pr-4'>{agreement.title}</td>
                <td>{usDate(duty.dueAt ?? 0)}</td>
                <td>
                  {duty.status === 'missed' ? <Tag tone='magenta'>Overdue</Tag> : <Tag tone='teal'>Open</Tag>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty title='Nothing is due'>
          {all.length
            ? `${lifeOf(all[0]).label}: ${all[0].title}`
            : 'Obligations of signed agreements show up here.'}
        </Empty>
      )}
    </div>
  );
}
