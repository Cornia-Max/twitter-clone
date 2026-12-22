import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  BriefcaseBusiness,
  CalendarDays,
  ChevronRight,
  FileText,
  House,
  ListChecks,
  MessageSquare
} from 'lucide-react';
import { signOut, useAccount } from '@/world/accounts';
import { playerName } from '@/world/player';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { SimMark } from '@/ui/sim-mark';
import { enterPortal } from '../../engine/portal';
import { law } from '../../engine/state';
import { ClioGem } from '../marks';
import { routeOf, visit } from '../route';
import styles from '../law.module.css';
import { Bills } from './bills';
import { DocumentView, Documents } from './documents';
import { Home } from './home';
import { Events, Tasks } from './lists';
import { Messages } from './messages';
import { INK, Initials, matterNumber, SOFT } from './parts';
import { SignIn } from './sign-in';
import type { Engagement } from '../../engine/state';
import type { SurfaceProps } from '@/contracts/module';

const TABS = [
  { id: '', name: 'Home', icon: House },
  { id: 'messages', name: 'Messages', icon: MessageSquare },
  { id: 'tasks', name: 'Tasks', icon: ListChecks },
  { id: 'documents', name: 'Documents', icon: FileText },
  { id: 'events', name: 'Events', icon: CalendarDays }
];

/** Clio for Clients: where a law firm and its client meet. */
export default function Clio({ path, navigate }: SurfaceProps): React.JSX.Element {
  const { parts, query } = routeOf(path);
  const [, id, tab = '', item] = parts;
  const account = useAccount('clio');
  const engagements = law.use((s) => s.engagements);
  const [wrongKey, setWrongKey] = useState(false);
  const [switching, setSwitching] = useState(false);
  const email = query.get('email');
  const key = query.get('key');

  useEffect(() => {
    if (!email || !key) return;
    let live = true;
    void enterPortal(email, key).then((ok) => {
      if (!live) return;
      setWrongKey(!ok);
      navigate(path.split('?')[0], { replace: true });
    });
    return () => void (live = false);
  }, [email, key, navigate, path]);

  if (email && key) return <div className='light h-full bg-[#f0f3f5]' />;
  if (!account) return <SignIn expired={wrongKey} />;

  const matters = Object.values(engagements).sort(
    (a, b) => Number(a.status === 'ended') - Number(b.status === 'ended') || b.at - a.at
  );
  const matter: Engagement | undefined = engagements[id ?? ''] ?? matters[0];
  if (!matter) return <Nothing name={playerName()} />;
  const go = (to: string): void => navigate(`/matters/${matter.id}${to && `/${to}`}`);
  const firm = law.get().firms[matter.firmId];
  const unread = matter.messages.filter(({ from, at }) => from === 'lawyer' && at > matter.readAt).length;
  const doc = tab === 'documents' ? matter.documents.find((d) => d.id === item) : undefined;

  return (
    <div className={cn(styles.clio, INK, 'light flex h-full flex-col bg-[#f7f9fa] text-[15px]')}>
      {doc ? (
        <DocumentView matter={matter} doc={doc} go={go} />
      ) : (
        <>
          <header className='flex shrink-0 items-center gap-3 border-b border-[#dde3e9] bg-white px-4 py-3'>
            <span className='grid size-10 shrink-0 place-items-center rounded-[8px] bg-[#2f394b] text-[13px] font-semibold text-white'>
              {firm?.name
                .split(/\W+/)
                .filter((w) => /^[A-Z]/.test(w))
                .slice(0, 2)
                .map((w) => w[0])
                .join('')}
            </span>
            <div className='min-w-0 flex-1'>
              <h1 className='truncate text-[18px] leading-6 font-semibold'>{firm?.name}</h1>
              <p className={cn(SOFT, 'truncate text-[13px]')}>
                {matterNumber(matter, playerName())} · {matter.matter}
              </p>
            </div>
            <SimMark provenance='simulated' />
            <button
              aria-label='Switch matter'
              className='rounded-full p-2 hover:bg-[#f0f3f5]'
              onClick={() => setSwitching(true)}
            >
              <BriefcaseBusiness className='size-[21px]' strokeWidth={1.8} />
            </button>
            <Menu
              items={[
                { label: account.email ?? playerName(), disabled: true, onSelect: () => undefined },
                { label: 'Sign out', onSelect: () => signOut('clio') }
              ]}
              trigger={
                <button aria-label='Account'>
                  <Initials name={playerName()} />
                </button>
              }
            />
          </header>
          <div className='flex min-h-0 flex-1 flex-col-reverse @4xl:flex-row'>
            <nav className='flex shrink-0 justify-around rounded-t-[16px] border-t border-[#dde3e9] bg-white px-1 pt-1.5 pb-1 shadow-[0_-2px_8px_rgba(30,38,53,.06)] @4xl:w-56 @4xl:flex-col @4xl:justify-start @4xl:gap-1 @4xl:rounded-none @4xl:border-t-0 @4xl:border-r @4xl:p-3 @4xl:shadow-none'>
              {TABS.map(({ id: to, name, icon: Icon }) => (
                <button
                  key={name}
                  aria-current={tab === to ? 'page' : undefined}
                  className={cn(
                    'relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-[24px] px-1 py-1.5 text-[11.5px] @4xl:flex-none @4xl:flex-row @4xl:gap-3 @4xl:rounded-[8px] @4xl:px-3 @4xl:py-2.5 @4xl:text-[15px]',
                    tab === to ? 'bg-[#e9edf1] font-medium text-[#0a4a9c]' : 'hover:bg-[#f0f3f5]'
                  )}
                  onClick={() => go(to)}
                >
                  <Icon className='size-[21px]' strokeWidth={1.8} />
                  {name}
                  {to === 'messages' && unread > 0 && (
                    <span className='absolute top-1 left-1/2 ml-1.5 rounded-full bg-[#c20e2b] px-1.5 text-[10px] leading-4 font-semibold text-white @4xl:static @4xl:ml-auto'>
                      {unread}
                    </span>
                  )}
                </button>
              ))}
            </nav>
            <main key={tab} className='min-h-0 flex-1 overflow-y-auto'>
              {tab === '' && <Home matter={matter} go={go} />}
              {tab === 'messages' && <Messages matter={matter} go={go} />}
              {tab === 'tasks' && <Tasks matter={matter} go={go} />}
              {tab === 'documents' && <Documents matter={matter} go={go} />}
              {tab === 'events' && <Events matter={matter} />}
              {tab === 'bills' && <Bills key={item} matter={matter} billId={item} go={go} />}
            </main>
          </div>
        </>
      )}
      <Dialog open={switching} onClose={() => setSwitching(false)} label='Matters' placement='sheet'>
        <div className={cn(styles.clio, INK, 'light rounded-t-[16px] bg-white p-4 @lg:rounded-[16px]')}>
          <h2 className='mb-2 text-[18px] font-semibold'>Matters</h2>
          {matters.map((m) => (
            <button
              key={m.id}
              className={cn(
                'flex w-full items-center gap-3 rounded-[8px] px-3 py-3 text-left hover:bg-[#f0f3f5]',
                m.id === matter.id && 'bg-[#e8f3fc]'
              )}
              onClick={() => {
                setSwitching(false);
                navigate(`/matters/${m.id}`);
              }}
            >
              <span className='min-w-0 flex-1'>
                <span className='block truncate font-medium'>{m.matter}</span>
                <span className={cn(SOFT, 'block truncate text-[13px]')}>
                  {law.get().firms[m.firmId]?.name}
                  {m.status === 'ended'
                    ? ', ended'
                    : m.status === 'proposed'
                      ? ', waiting for your signature'
                      : ''}
                </span>
              </span>
              <ChevronRight className='size-4' />
            </button>
          ))}
        </div>
      </Dialog>
    </div>
  );
}

const Nothing = ({ name }: { name: string }): React.JSX.Element => (
  <div
    className={cn(
      styles.clio,
      INK,
      'light flex h-full flex-col items-center justify-center bg-[#f0f3f5] p-6 text-center'
    )}
  >
    <ClioGem className='size-12 text-[#2f394b]' />
    <h1 className='mt-5 text-[20px] font-semibold'>Hello {name.split(' ')[0]}</h1>
    <p className={cn(SOFT, 'mt-2 max-w-sm')}>
      No law firm has shared a matter with you yet. When a lawyer takes you on, your messages, documents and
      bills are here.
    </p>
    <button
      className='mt-5 h-11 rounded-[6px] bg-[#006cd8] px-5 font-medium text-white'
      onClick={() => visit('https://www.upcounsel.com/lawyers')}
    >
      Find a lawyer
    </button>
    <button className='mt-4 text-[14px] text-[#006cd8]' onClick={() => signOut('clio')}>
      Sign out
    </button>
  </div>
);
