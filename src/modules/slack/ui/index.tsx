import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { Search } from 'lucide-react';
import { onBack } from '@/os/api';
import { useSize } from '@/ui/gestures';
import { clearNotifications } from '../engine/notify';
import { clock } from '@/kernel/clock';
import { lookAround } from '../engine/talk';
import { channelOf, editWs, live, open, slack, wsByKey } from '../engine/state';
import { Conversation, ThreadView } from './conversation';
import { domainOf } from '@/world/levers/reach';
import { heldUp, levers } from '@/world/levers';
import { Closed, Entry, SettingUp, Welcome } from './entry';
import { Activity, Dms, Home, More, Nothing, Page, Rail, Sidebar, TabBar, useLists } from './home';
import { HuddleStrip, HuddleView } from './huddle';
import { ShellContext, styles, useSkin } from './kit';
import {
  AllChannels,
  AllFiles,
  CatchUp,
  Drafts,
  Later,
  People,
  ProfileView,
  SearchPage,
  Threads
} from './panels';
import { Modals } from './sheets';
import type { SurfaceProps } from '@/contracts/module';
import type { Workspace } from '../engine/types';
import type { Modal, Shell } from './kit';

/** Below this it is the phone app. The same number is in the container queries (48rem). */
const PHONE = 768;

interface Route {
  key?: string;
  /** '', 'dms', 'activity' ... or 'channel', 'user'. */
  page: string;
  id?: string;
  thread?: string;
  query: URLSearchParams;
}
export function routeOf(path: string): Route {
  const [pathname, search = ''] = path.split('?');
  const query = new URLSearchParams(search);
  const [root, key, page = '', next, last] = pathname.split('/').filter(Boolean);
  if (root !== 'client' || !key) return { page: '', query };
  if (page === 'user') return { key, page, id: decodeURIComponent(next ?? ''), query };
  if (page.startsWith(`${key}-`))
    return { key, page: 'channel', id: page, thread: next === 'thread' ? last : undefined, query };
  return { key, page, query };
}

const TABS = ['', 'dms', 'activity', 'files', 'more'];

export default function Slack({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const skin = useSkin();
  const route = routeOf(path);
  const ws = slack.use((s) => ({
    w: Object.values(s.byId).find((w) => w.key === route.key || w.id === route.key),
    n: Object.keys(s.byId).length,
    current: s.current
  })).w;
  const running = ws && open(ws.id);
  levers.use((s) => s.holds);
  const held = ws && heldUp('workspace', domainOf(ws.id) ?? '');
  // The app opens where one works, not at a list of one.
  useEffect(() => {
    if (route.key || path.startsWith('/list')) return;
    const { byId, current } = slack.get();
    const all = Object.values(byId).filter((w) => open(w.id));
    const last = wsByKey(current ?? '') ?? (all.length === 1 ? all[0] : undefined);
    if (last && open(last.id)) navigate(`/client/${last.key}`, { replace: true });
  }, [route.key, path, navigate]);
  useEffect(() => {
    if (ws && running) slack.set((s) => void (s.current = ws.id));
  }, [ws, running]);

  let page: React.ReactNode = null;
  if (!ws || !running) page = <Entry go={navigate} />;
  else if (held?.mode === 'off') page = <Closed ws={ws} hold={held} go={() => navigate('/list')} />;
  else if (ws.stage !== 'ready') page = <SettingUp ws={ws} go={() => navigate('/list')} />;
  else if (!ws.entered) page = <Welcome ws={ws} />;
  else if (width)
    page = (
      <Client
        key={ws.id}
        ws={ws}
        route={route}
        path={path}
        narrow={width < PHONE}
        navigate={navigate}
        back={back}
      />
    );
  return (
    <div
      ref={root}
      className={cn(skin, '@container relative h-full w-full overflow-hidden bg-[var(--s-bg)]')}
    >
      {page}
    </div>
  );
}

function Client({
  ws,
  route,
  path,
  narrow,
  navigate,
  back
}: {
  ws: Workspace;
  route: Route;
  path: string;
  narrow: boolean;
  navigate: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  const [modal, setModal] = useState<Modal | null>(null);
  const depth = useRef(0);
  const lists = useLists(ws);
  const { huddle } = live.use((s) => ({ huddle: s.huddle }));
  const home = `/client/${ws.key}`;
  const go = useCallback(
    (to: string, options?: { replace?: boolean }) => {
      if (to === path) return;
      if (!options?.replace) depth.current++;
      navigate(to, options);
    },
    [navigate, path]
  );
  const shell = useMemo<Shell>(
    () => ({
      ws,
      path,
      narrow,
      go,
      to: (rest) => go(`${home}${rest}`),
      back: () => {
        if (depth.current > 0) {
          depth.current--;
          back();
        } else navigate(route.thread && route.id ? `${home}/${route.id}` : home, { replace: true });
      },
      open: setModal
    }),
    [ws, path, narrow, go, home, back, navigate, route.thread, route.id]
  );
  // While it is open and nobody looks at a conversation, the place still counts as looked at.
  useEffect(() => {
    live.set((s) => void (s.open ??= { ws: ws.id, channelId: null }));
    lookAround();
    return () => live.set((s) => void (s.open = null));
  }, [ws.id]);
  useEffect(() => {
    if (route.page === 'activity') return () => void editWs(ws.id, (w) => void (w.activityAt = clock.now()));
    if (route.page === 'later') clearNotifications('remind');
  }, [route.page, ws.id]);
  useEffect(() => (modal ? onBack(() => (setModal(null), true)) : undefined), [modal]);

  // A huddle that begins comes to the front on the phone.
  const started = huddle?.messageId;
  const seen = useRef(started);
  useEffect(() => {
    if (narrow && started && started !== seen.current && huddle?.ws === ws.id) go(`${home}/huddle`);
    if (!started && route.page === 'huddle') shell.back();
    seen.current = started;
  }, [started, narrow, huddle?.ws, ws.id, go, home, route.page, shell]);

  const channel = route.page === 'channel' ? channelOf(route.id) : undefined;
  const mark = route.query.get('m') ?? undefined;
  const missing = (
    <Page title='Not found'>
      <Nothing
        title='This is not here'
        text='The link leads to something that does not exist in this workspace.'
      />
    </Page>
  );
  const panel = (): React.JSX.Element => {
    switch (route.page) {
      case 'dms':
        return <Dms lists={lists} />;
      case 'activity':
        return <Activity lists={lists} />;
      case 'files':
        return <AllFiles />;
      case 'more':
        return <More />;
      case 'later':
        return <Later />;
      case 'threads':
        return <Threads lists={lists} />;
      case 'drafts':
        return <Drafts />;
      case 'catchup':
        return <CatchUp lists={lists} />;
      case 'people':
        return <People />;
      case 'channels':
        return <AllChannels />;
      case 'search':
        return <SearchPage key={route.query.get('q')} query={route.query.get('q') ?? ''} />;
      case 'channel':
        return channel ? (
          <Conversation key={channel.id} channel={channel} mark={mark} onThread={!!route.thread} />
        ) : (
          missing
        );
      default:
        return missing;
    }
  };

  const strip = narrow && huddle?.ws === ws.id && route.page !== 'huddle' && route.page !== '' && (
    <HuddleStrip onOpen={() => shell.to('/huddle')} />
  );
  return (
    <ShellContext value={shell}>
      {narrow ? (
        <div className='flex h-full flex-col'>
          {strip}
          <div className='min-h-0 flex-1'>
            {route.page === '' ? (
              <Home lists={lists} />
            ) : route.page === 'huddle' && huddle ? (
              <HuddleView />
            ) : route.page === 'user' ? (
              <ProfileView userId={route.id ?? ''} />
            ) : channel && route.thread ? (
              <ThreadView key={route.thread} channel={channel} rootId={route.thread} />
            ) : (
              panel()
            )}
          </div>
          {TABS.includes(route.page) && <TabBar at={route.page} lists={lists} />}
        </div>
      ) : (
        <div className='flex h-full flex-col bg-[var(--s-top)]'>
          <div className='flex h-11 shrink-0 items-center justify-center px-4'>
            <button
              type='button'
              onClick={() => shell.to('/search')}
              className='flex h-[30px] w-full max-w-2xl items-center gap-2 rounded-lg bg-white/18 px-3 text-[14px] text-white/85 hover:bg-white/25'
            >
              <Search size={15} /> Search {ws.name}
            </button>
          </div>
          <div className='flex min-h-0 flex-1 pr-1.5 pb-1.5'>
            <Rail
              at={route.page === 'channel' ? (channel?.kind === 'channel' ? '' : 'dms') : route.page}
              lists={lists}
            />
            <Sidebar lists={lists} picked={channel?.id} path={route.page} />
            <div
              className={cn(
                'flex min-w-0 flex-1 overflow-hidden rounded-r-lg bg-[var(--s-bg)]',
                styles.scroll
              )}
            >
              {route.page === '' ? (
                <Start lists={lists} />
              ) : route.page === 'user' ? (
                <>
                  <People />
                  <ProfileView userId={route.id ?? ''} />
                </>
              ) : (
                panel()
              )}
              {channel && route.thread && (
                <ThreadView key={route.thread} channel={channel} rootId={route.thread} />
              )}
              {huddle?.ws === ws.id && <HuddleView />}
            </div>
          </div>
        </div>
      )}
      {modal && <Modals key={modal.kind} modal={modal} onClose={() => setModal(null)} />}
    </ShellContext>
  );
}

/** A wide window has room for a conversation from the first moment: the one with the most to read. */
function Start({ lists }: { lists: ReturnType<typeof useLists> }): React.JSX.Element {
  const [id] = useState(
    () => (lists.channels.find((c) => lists.unread.get(c.id)?.any) ?? lists.channels[0])?.id
  );
  const channel = channelOf(id);
  return channel ? (
    <Conversation channel={channel} />
  ) : (
    <Nothing title='No channels yet' text='Create the first one with the plus in the list.' />
  );
}
