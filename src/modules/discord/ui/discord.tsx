import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { HelpCircle } from 'lucide-react';
import { openApp } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { useSize } from '@/ui/gestures';
import { restrictionOf, signOut, useAccount } from '@/world/accounts';
import { dmWith } from '../engine/dms';
import { channelsInOrder, firstChannel } from '../engine/servers';
import { channelOf, guilds, live, SERVICE, serverOf, useMe, useServer } from '../engine/state';
import { actorOf } from '../engine/people';
import { Backdrop, Card, Login, Register } from './auth';
import { Chat } from './chat';
import { bring } from './composer';
import { Discover } from './discover-page';
import { asTab, Friends } from './friends';
import { BellIcon, CompassIcon, HomeIcon, InboxIcon } from './icons';
import { Inbox } from './inbox';
import { InvitePage } from './invite-page';
import { homeOf } from './invites';
import { Button, Empty, IconButton, Pop, ShellContext, Skin, useShell } from './kit';
import { Landing } from './landing';
import { ModalHost } from './modals';
import { ChannelsAndRoles } from './place';
import { ProfilePop, UserMenu } from './profile';
import { Badge, Rail } from './rail';
import { nextOf, routeOf } from './routes';
import { DmSidebar, ServerSidebar, UserPanel } from './sidebar';
import { Store } from './store';
import { useBadges } from './use-badges';
import { ServerIcon, UserAvatar } from './user-bits';
import { You } from './you';
import type { SurfaceProps } from '@/contracts/module';
import type { Id } from '@/contracts/common';
import type { ModalState, Shell } from './kit';
import type { Route } from './routes';

/** Below this the phone layout is used. The same number is in the container queries (44rem). */
const PHONE = 704;

export default function Discord({ path, host, surface, navigate, back }: SurfaceProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const login = useAccount(SERVICE);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [peek, setPeek] = useState<{ userId: Id; anchor: Element; serverId?: Id } | null>(null);
  const [menu, setMenu] = useState<{ userId: Id; at: { x: number; y: number }; serverId?: Id } | null>(null);
  const [note, setNote] = useState<{ id: number; text: string } | null>(null);
  const [seen, setSeen] = useState(path);
  const [headed, setHeaded] = useState(path);
  const depth = useRef(0);
  const narrow = width > 0 && width < PHONE;

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 2800);
    return () => clearTimeout(timer);
  }, [note]);

  // A notification or a link from elsewhere leads to its place, not behind whatever was open.
  if (path !== seen) {
    setSeen(path);
    if (path !== headed) setModal(null);
  }

  const go = useCallback(
    (to: string, options?: { replace?: boolean }) => {
      if (to === path) return;
      setHeaded(to);
      if (!options?.replace) depth.current++;
      setPeek(null);
      navigate(to, options);
    },
    [navigate, path]
  );
  const shell = useMemo<Shell>(
    () => ({
      path,
      narrow,
      width,
      go,
      back: () => {
        if (depth.current > 0) {
          depth.current--;
          back();
        } else navigate('/channels/@me', { replace: true });
      },
      open: setModal,
      peek: (userId, anchor, serverId) =>
        narrow ? setModal({ kind: 'profile', userId, serverId }) : setPeek({ userId, anchor, serverId }),
      menu: (userId, at, serverId) => setMenu({ userId, at, serverId }),
      toast: (text) => setNote({ id: Date.now(), text })
    }),
    [path, narrow, width, go, back, navigate]
  );
  const route = routeOf(path, host);
  const menuServer = useServer(menu?.serverId);

  // Whoever signs in lands where they were headed.
  const inside = !!login;
  useEffect(() => {
    if (
      inside &&
      (route.at === 'login' || route.at === 'register' || (route.at === 'home' && surface === 'app'))
    )
      navigate(nextOf(path) ?? '/channels/@me', { replace: true });
  }, [inside, route.at, path, surface, navigate]);

  useEffect(() => {
    const files = new URLSearchParams(path.split('?')[1] ?? '').get('share');
    if (!inside || !files) return;
    bring(files.split(','));
    navigate('/channels/@me', { replace: true });
  }, [inside, path, navigate]);

  const restriction = restrictionOf(SERVICE);
  const page = (): React.JSX.Element | null => {
    if (route.at === 'invite' && restriction?.kind !== 'suspended' && restriction?.kind !== 'banned')
      return (
        <InvitePage
          key={route.code}
          code={route.code}
          accepted={/[?&]accept=1/.test(path)}
          signedIn={inside}
          go={go}
          enter={(to) => {
            go(narrow ? homeOf(to) : to, { replace: true });
            if (narrow) go(to);
          }}
        />
      );
    if (!login) {
      if (route.at === 'home' && surface === 'web') return <Landing go={go} />;
      const suffix = nextOf(path)
        ? `?${path.split('?')[1]}`
        : route.at !== 'login' && route.at !== 'register' && route.at !== 'home'
          ? `?next=${encodeURIComponent(path)}`
          : '';
      return route.at === 'register' ? (
        <Register go={(to) => go(to + suffix, { replace: true })} />
      ) : (
        <Login go={(to) => go(to + suffix, { replace: true })} />
      );
    }
    if (restriction && restriction.kind !== 'limited')
      return (
        <Suspended
          banned={restriction.kind === 'banned'}
          reason={restriction.reason}
          until={restriction.until}
        />
      );
    if (!width) return null;
    return (
      <>
        {restriction && (
          <div
            role='alert'
            className='shrink-0 bg-[#ea9800] px-4 py-2 text-center text-[14px] font-medium text-black'
          >
            Your account is limited: {restriction.reason} Check your email to appeal.
          </div>
        )}
        <Main route={route} />
      </>
    );
  };
  return (
    <ShellContext value={shell}>
      <Skin
        ref={root}
        data-discord-root
        className='relative flex h-full flex-col overflow-hidden bg-(--d-lowest) text-[16px] leading-[1.25]'
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && inside) {
            event.preventDefault();
            setModal(modal?.kind === 'switcher' ? null : { kind: 'switcher' });
          }
          const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
          const at = route.at === 'server' && !modal ? serverOf(route.serverId) : undefined;
          if (event.altKey && step && at && route.at === 'server') {
            event.preventDefault();
            const list = channelsInOrder(at);
            const here = list.findIndex(({ id }) => id === route.channelId);
            const next = list[(here + step + list.length) % list.length];
            if (next) go(`/channels/${at.id}/${next.id}`);
          }
        }}
      >
        {page()}
        {inside && <ModalHost modal={modal} onClose={() => setModal(null)} />}
        <ProfilePop peek={peek} onClose={() => setPeek(null)} />
        {menu && <UserMenu id={menu.userId} server={menuServer} at={menu.at} onClose={() => setMenu(null)} />}
        {note && (
          <div
            key={note.id}
            role='status'
            className='pointer-events-none absolute inset-x-0 bottom-24 z-40 flex justify-center px-6'
          >
            <span className='rounded-full border border-(--d-line) bg-(--d-highest) px-4 py-2 text-center text-[14px] font-medium text-(--d-strong) shadow-lg'>
              {note.text}
            </span>
          </div>
        )}
      </Skin>
    </ShellContext>
  );
}

function Main({ route }: { route: Route }): React.JSX.Element {
  const { narrow } = useShell();
  return narrow ? <Phone route={route} /> : <Desktop route={route} />;
}

/** The conversation an address means, if it means one. */
function useTarget(route: Route): { server?: ReturnType<typeof useServer>; channelId?: Id; messageId?: Id } {
  const mine = useMe();
  const { go } = useShell();
  const server = useServer(route.at === 'server' ? route.serverId : undefined);
  guilds.use((s) => ({ channels: s.channels }));
  const actorId = route.at === 'actor' ? route.actorId : undefined;
  // '/channels/@me/actor/<id>' opens the conversation with that person and moves on to its own address.
  useEffect(() => {
    if (actorId && actorOf(actorId)) go(`/channels/@me/${dmWith(actorId).id}`, { replace: true });
    else if (actorId) go('/channels/@me', { replace: true });
  }, [actorId, go]);
  if (route.at === 'dm') return { channelId: route.channelId, messageId: route.messageId };
  if (route.at !== 'server') return {};
  const known = channelOf(route.channelId) ? route.channelId : undefined;
  const last = channelOf(mine.lastChannel[route.serverId]) ? mine.lastChannel[route.serverId] : undefined;
  return {
    server,
    channelId: route.channelId ? (known ?? route.channelId) : (last ?? (server && firstChannel(server)?.id)),
    messageId: route.messageId
  };
}

/* ------------------------------------------------------ desktop -------------------------------------------------- */

function Desktop({ route }: { route: Route }): React.JSX.Element {
  const shell = useShell();
  const badges = useBadges();
  const { server, channelId, messageId } = useTarget(route);
  const [inbox, setInbox] = useState<Element | null>(null);
  const voice = live.use((s) => ({ on: !!s.voice })).on;
  const current = route.at === 'server' ? route.serverId : route.at === 'discover' ? 'discover' : '@me';
  const lost = route.at === 'server' && (!server || !badges);
  return (
    <>
      <div className='flex h-9 shrink-0 items-center px-3 text-[14px] font-medium text-(--d-subtle)'>
        <span className='flex-1' />
        <span className='flex min-w-0 items-center gap-2'>
          {server ? (
            <ServerIcon server={server} size={18} className='rounded-[5px]' />
          ) : route.at === 'discover' ? (
            <CompassIcon size={18} />
          ) : (
            <BrandLogo brand='discord' mono size={16} />
          )}
          <span className='truncate'>
            {server?.name ??
              { discover: 'Discover', store: 'Nitro' }[route.at as string] ??
              'Direct Messages'}
          </span>
        </span>
        <span className='flex flex-1 justify-end gap-1'>
          <IconButton label='Inbox' side='bottom' onClick={(event) => setInbox(event.currentTarget)}>
            <span className='relative'>
              <InboxIcon size={20} />
              {badges.total > 0 && (
                <span className='absolute -top-0.5 -right-0.5 size-2 rounded-full bg-[#d22d39]' />
              )}
            </span>
          </IconButton>
          <IconButton
            label='Help'
            side='bottom'
            onClick={() =>
              openApp(
                'gmail',
                `/compose?to=support@discord.com&subject=${encodeURIComponent('Discord help')}`
              )
            }
          >
            <HelpCircle size={19} />
          </IconButton>
        </span>
      </div>
      <div className='flex min-h-0 flex-1'>
        <div className='relative flex shrink-0'>
          <Rail current={current} badges={badges} className={voice ? 'pb-32!' : 'pb-20!'} />
          <aside
            aria-label={server ? 'Channels' : 'Private channels'}
            className={cn(
              'flex flex-col rounded-tl-lg border-t border-l border-(--d-line-muted) bg-(--d-lowest)',
              shell.width > 1150 ? 'w-[268px]' : 'w-[232px]',
              voice ? 'pb-[116px]' : 'pb-[68px]'
            )}
          >
            {server ? (
              <ServerSidebar server={server} currentId={channelId} badges={badges} />
            ) : route.at === 'discover' ? (
              <div className='p-2'>
                <h2 className='flex h-10 items-center px-2 text-[20px] font-bold text-(--d-strong)'>
                  Discover
                </h2>
                <button
                  type='button'
                  aria-current='page'
                  className='mt-2 flex h-10 w-full items-center gap-3 rounded-lg bg-(--d-selected) px-3 font-medium text-(--d-strong)'
                  onClick={() => shell.go('/discover')}
                >
                  <CompassIcon size={20} /> Servers
                </button>
              </div>
            ) : (
              <DmSidebar
                currentId={route.at === 'dm' ? route.channelId : undefined}
                tab={route.at === 'store' ? 'store' : route.at === 'dm' ? undefined : 'friends'}
                badges={badges}
              />
            )}
          </aside>
          <UserPanel />
        </div>
        <main className='flex min-w-0 flex-1 border-t border-l border-(--d-line-muted) bg-(--d-lower)'>
          {lost ? (
            <Lost />
          ) : server && channelId === 'customize' ? (
            <ChannelsAndRoles server={server} />
          ) : channelId ? (
            <Chat channelId={channelId} messageId={messageId} />
          ) : route.at === 'store' ? (
            <Store />
          ) : route.at === 'discover' ? (
            <Discover />
          ) : (
            <Friends tab={asTab(route.at === 'friends' ? route.tab : undefined)} />
          )}
        </main>
      </div>
      <Pop
        open={inbox !== null}
        anchor={inbox}
        onClose={() => setInbox(null)}
        side='bottom'
        align='end'
        label='Inbox'
        className='w-[480px]! overflow-hidden'
      >
        <Inbox onClose={() => setInbox(null)} />
      </Pop>
    </>
  );
}
const Lost = (): React.JSX.Element => {
  const shell = useShell();
  return (
    <div className='grid flex-1 place-items-center'>
      <Empty title='This server is not available' text='It was deleted, or you are no longer a member.'>
        <Button onClick={() => shell.go('/channels/@me')}>Go to Messages</Button>
      </Empty>
    </div>
  );
};

/* ------------------------------------------------------- phone --------------------------------------------------- */

function Phone({ route }: { route: Route }): React.JSX.Element {
  const shell = useShell();
  const badges = useBadges();
  const { server, channelId, messageId } = useTarget(route);
  // A server without a channel in the address shows its channel list.
  const inChat = route.at === 'dm' || (route.at === 'server' && !!route.channelId);
  const slide = 'absolute inset-0 z-10 flex animate-[slide-in_.2s_ease-out] flex-col bg-(--d-lower)';
  const parent = server && channelId ? channelOf(channelId)?.parentId : undefined;
  const home =
    parent && channelOf(parent)?.kind !== 'category'
      ? `/channels/${server?.id}/${parent}`
      : server
        ? `/channels/${server.id}`
        : '/channels/@me';
  const leave = (): void => shell.go(home, { replace: true });
  const tabs = [
    {
      label: 'Home',
      path: '/channels/@me',
      on: route.at !== 'inbox' && route.at !== 'you',
      icon: <HomeIcon size={24} />,
      n: Object.values(badges.dms).reduce((sum, n) => sum + n, 0)
    },
    { label: 'Notifications', path: '/inbox', on: route.at === 'inbox', icon: <BellIcon size={24} />, n: 0 },
    { label: 'You', path: '/you', on: route.at === 'you', icon: <You24 />, n: 0 }
  ];
  return (
    <>
      <div className='flex min-h-0 flex-1'>
        {route.at === 'inbox' ? (
          <Inbox full />
        ) : route.at === 'you' ? (
          <You />
        ) : (
          <>
            <Rail
              current={route.at === 'server' ? route.serverId : '@me'}
              badges={badges}
              className='pt-2!'
            />
            <div className='mt-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-tl-3xl bg-(--d-lower)'>
              {route.at === 'server' ? (
                server ? (
                  <ServerSidebar server={server} currentId={channelId} badges={badges} narrow />
                ) : (
                  <Lost />
                )
              ) : (
                <DmSidebar badges={badges} narrow />
              )}
            </div>
          </>
        )}
      </div>
      <nav
        aria-label='Tabs'
        className='flex h-[58px] shrink-0 border-t border-(--d-line-muted) bg-(--d-lowest)'
      >
        {tabs.map(({ label, path, on, icon, n }) => (
          <button
            key={label}
            type='button'
            aria-current={on ? 'page' : undefined}
            className={cn(
              'flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
              on ? 'text-(--d-strong)' : 'text-(--d-muted)'
            )}
            onClick={() => shell.go(path)}
          >
            <span className='relative'>
              {icon}
              <Badge n={n} className='absolute -top-1 -right-2.5 box-content border-2 border-(--d-lowest)' />
            </span>
            {label}
          </button>
        ))}
      </nav>
      {inChat && channelId && (
        <div className={slide}>
          {server && channelId === 'customize' ? (
            <ChannelsAndRoles server={server} onBack={leave} />
          ) : (
            <Chat channelId={channelId} messageId={messageId} onBack={leave} />
          )}
        </div>
      )}
      {route.at === 'friends' && (
        <div className={slide}>
          <Friends tab={asTab(route.tab)} onBack={shell.back} />
        </div>
      )}
      {route.at === 'store' && (
        <div className={slide}>
          <Store onBack={shell.back} />
        </div>
      )}
      {route.at === 'discover' && (
        <div className={slide}>
          <Discover onBack={shell.back} />
        </div>
      )}
    </>
  );
}
function You24(): React.JSX.Element {
  const login = useAccount(SERVICE);
  return <UserAvatar id={login?.id ?? ''} size={24} />;
}

function Suspended({
  banned,
  reason,
  until
}: {
  banned: boolean;
  reason: string;
  until?: number;
}): React.JSX.Element {
  const login = useAccount(SERVICE);
  return (
    <Backdrop>
      <Card className='@min-[34rem]:max-w-[480px]'>
        <h1 className='text-center text-[24px] leading-[30px] font-bold text-(--d-strong)'>
          {banned ? 'Your account has been disabled' : 'Your account is suspended'}
        </h1>
        <p className='mt-3 text-(--d-subtle)'>
          Hey {login?.displayName}, your account broke Discord&apos;s Community Guidelines, so{' '}
          {banned
            ? 'it was permanently closed'
            : until
              ? `you cannot use it until ${new Date(until).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' })}`
              : 'you cannot use it for now'}
          .
        </p>
        <h2 className='mt-5 text-[14px] font-semibold text-(--d-strong)'>What you did</h2>
        <p className='mt-1 rounded-lg bg-[#d22d39]/12 p-3 text-(--d-critical)'>{reason}</p>
        {!banned && (
          <Button
            size='lg'
            className='mt-6 w-full'
            onClick={() =>
              openApp(
                'gmail',
                `/compose?to=support@discord.com&subject=${encodeURIComponent('Appeal: my Discord account')}`
              )
            }
          >
            Let us know if we made a mistake
          </Button>
        )}
        <Button look='plain' size='lg' className='mt-3 w-full' onClick={() => signOut(SERVICE)}>
          Log Out
        </Button>
      </Card>
    </Backdrop>
  );
}
