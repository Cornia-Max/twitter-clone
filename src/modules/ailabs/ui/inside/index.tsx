import { useMemo } from 'react';
import cn from 'clsx';
import { openApp } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { useChair } from '../../engine/inside/lab';
import { features } from '../../engine/inside/features';
import { appKey } from '../../engine/inside/behaviour';
import { messages } from '../../engine/inside/messages';
import { anyModel, inside, internalById, wanted } from '../../engine/inside/state';
import { planById, whereIs } from '../../engine/inside/wanted';
import { people } from '../../engine/inside/users';
import { labEntry } from '../../engine/race/labs';
import { PAGES } from '../../engine/status';
import { Outline, RING } from '../chat/kit';
import { Context, useTheme } from './kit';
import { LaunchForm, NeverForm } from './launch';
import { Lineup } from './lineup';
import { ModelPage, Models } from './models';
import { Products } from './products';
import { Status } from './status';
import { Talk } from './talk';
import { FeaturePage, Team } from './team';
import { UserPage } from './users';
import { Behaviour, Behaviours } from './behaviour';
import { ChatPage, Messages } from './chats';
import { NewModel } from './wanted';
import type { SurfaceProps } from '@/contracts/module';
import type { LabContext } from './kit';

/** There are more tabs than a phone is wide. */
const intoView = (tab: HTMLElement | null): void =>
  tab?.scrollIntoView?.({ block: 'nearest', inline: 'center' });

/** One lab from the inside, for whoever is at its head. `path` begins after the lab: '/models/…'. */
export function LabInside({
  labId,
  path,
  go,
  bare
}: {
  labId: string;
  path: string;
  go: LabContext['go'];
  /** Without the bar on top, where somebody else already draws one. */
  bare?: boolean;
}): React.JSX.Element {
  const theme = useTheme(labId);
  const lab = labEntry(labId);
  const chair = useChair(labId);
  inside.use((s) => s.models);
  wanted.use((s) => s.became);
  const { ordered } = features.use((s) => ({ ordered: s.byId }));
  const { users } = people.use((s) => ({ users: s.users }));
  const { chats } = messages.use((s) => ({ chats: s.chats }));
  const context = useMemo(() => (lab && chair ? { lab, chair, go } : null), [lab, chair, go]);
  if (!context || !lab)
    return (
      <div
        className={cn(
          theme,
          'grid h-full place-content-center justify-items-center gap-3 bg-(--page) p-6 text-center'
        )}
      >
        <h1 className='text-[20px] font-medium'>
          Only the head of {lab?.name ?? 'the company'} gets in here
        </h1>
        <p className='max-w-sm leading-6 text-(--soft)'>
          Take the seat of a company, or buy it, in the Company app.
        </p>
        <Outline onClick={() => openApp('company', '/')}>Open Company</Outline>
      </div>
    );
  const [page = 'models', id = '', step] = path.split('/').filter(Boolean).map(decodeURIComponent);
  const model = id ? internalById(id) : undefined;
  const mine = model?.labId === labId ? model : undefined;
  const built =
    page === 'team' && ordered[id]?.labId === labId && ordered[id].stage !== 'dropped'
      ? ordered[id]
      : undefined;
  const user = page === 'users' ? users.find((one) => one.id === id && one.labId === labId) : undefined;
  const chat = page === 'messages' ? chats.find((one) => one.id === id && one.labId === labId) : undefined;
  // The people behind the chats have their page under the same tab.
  const tab = page === 'users' ? 'messages' : page;
  const tabs: [string, string][] = [
    ['team', 'Engineers'],
    ['lineup', 'Line-up'],
    ['messages', 'Messages'],
    ['behaviour', 'How it behaves'],
    ['models', 'Models'],
    ['products', 'Products'],
    ...(PAGES.some((entry) => entry.labId === labId) ? [['status', 'Status'] as [string, string]] : [])
  ];
  const content = (): React.JSX.Element => {
    if (page === 'team') return built ? <FeaturePage key={built.id} one={built} /> : <Team />;
    if (page === 'users') return user ? <UserPage key={user.id} user={user} /> : <Messages who />;
    if (page === 'messages')
      return chat ? (
        <ChatPage key={chat.id} chat={chat} user={users.find((one) => one.id === chat.userId)} />
      ) : (
        <Messages />
      );
    if (page === 'behaviour')
      return id === appKey(labId) || (id && anyModel(id)?.labId === labId) ? (
        <Behaviour key={id} id={id} />
      ) : (
        <Behaviours />
      );
    if (page === 'lineup' && id === 'new') return <NewModel key='new' />;
    if (page === 'lineup' && id === 'change' && step && planById(step))
      return <NewModel key={step} about={whereIs(step)} />;
    if (page === 'lineup') return <Lineup />;
    if (page === 'products') return <Products />;
    if (page === 'status') return <Status />;
    if (!mine) return <Models />;
    if (page === 'talk') return <Talk key={mine.id} model={mine} />;
    if (mine.state !== 'out' && step === 'launch') return <LaunchForm key={mine.id} model={mine} />;
    if (mine.state !== 'out' && step === 'never') return <NeverForm model={mine} />;
    return <ModelPage model={mine} />;
  };
  return (
    <Context.Provider value={context}>
      <div className='@container/app h-full'>
        <div className={cn(theme, 'flex h-full flex-col bg-(--page) text-[14px] leading-5 antialiased')}>
          {page !== 'talk' && (
            <nav
              aria-label={lab.name}
              className='no-scrollbar flex min-h-13 shrink-0 items-center gap-1 overflow-x-auto border-b border-(--line) px-3 @3xl/app:px-6'
            >
              {!bare && (
                <span className='mr-2 flex items-center gap-2 pl-1 text-[15px] font-semibold'>
                  <BrandLogo brand={lab.brand} size={24} variant='tile' />
                  <span className='hidden @md/app:inline'>{lab.name}</span>
                </span>
              )}
              {tabs.map(([key, name]) => (
                <button
                  key={key}
                  type='button'
                  aria-current={tab === key ? 'page' : undefined}
                  ref={tab === key ? intoView : undefined}
                  onClick={() => go(`/${key}`)}
                  className={cn(
                    'h-11 shrink-0 cursor-pointer rounded-lg px-3 text-[14px] whitespace-nowrap',
                    RING,
                    tab === key ? 'bg-(--select) font-medium' : 'text-(--soft) hover:bg-(--hover)'
                  )}
                >
                  {name}
                </button>
              ))}
            </nav>
          )}
          {page === 'talk' && mine ? (
            content()
          ) : (
            <main key={path} className='thin-scrollbar min-h-0 flex-1 overflow-y-auto'>
              {content()}
            </main>
          )}
        </div>
      </div>
    </Context.Provider>
  );
}

export default function LabApp({ path, navigate }: SurfaceProps): React.JSX.Element {
  const [labId = '', ...rest] = path.split('?')[0].split('/').filter(Boolean);
  return (
    <LabInside
      labId={labId}
      path={rest.join('/')}
      go={(to, options) => navigate(`/${labId}${to}`, options)}
    />
  );
}
