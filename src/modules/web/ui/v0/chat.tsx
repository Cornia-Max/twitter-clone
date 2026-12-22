import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Code2, Database, Eye, MessageSquare, Settings2 } from 'lucide-react';
import { setAuto, useWiring } from '@/world/connect';
import { useProject } from '../../engine';
import { patchChat } from '../../engine/v0/state';
import { restoreVersion } from '../../engine/v0/project';
import { ask, connectAll, keepPicture, refresh, stop } from '../../engine/v0/work';
import { AutoChip } from './auto-chip';
import { Code } from './code';
import { Composer } from './composer';
import { ConnectCard } from './connect-card';
import { Data } from './data';
import { Messages } from './messages';
import { Preview } from './preview';
import { Publish } from './publish';
import { Settings } from './settings';
import { TopBar } from './start';
import { useSite } from './use';
import type { Chat } from '../../engine/v0/state';
import type { Go } from './start';
import type { Sent } from './composer';

type Tab = 'chat' | 'preview' | 'code' | 'data' | 'settings';
const TABS: { id: Tab; label: string; icon: typeof Eye }[] = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'preview', label: 'Preview', icon: Eye },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'data', label: 'Database', icon: Database },
  { id: 'settings', label: 'Settings', icon: Settings2 }
];

/** One project: the talk on the left, what comes of it on the right. A phone shows one of them at a time. */
export function ChatPage({ chat, go }: { chat: Chat; go: Go }): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('chat');
  const [connecting, setConnecting] = useState(false);
  const project = useProject(chat.projectId);
  const site = useSite(chat);
  const { auto } = useWiring(project?.id);
  const newest = chat.messages.at(-1);
  const working = newest?.state === 'working';
  const list = useRef<HTMLDivElement>(null);
  const end = useRef(true);
  const steps = newest?.steps?.length ?? 0;

  // Stays at the newest line unless the reader scrolled up.
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const watch = new ResizeObserver(() => {
      if (end.current) box.scrollTop = box.scrollHeight;
    });
    watch.observe(box.firstElementChild!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (end.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [steps, chat.messages.length, tab]);

  const send = async ({ text, pictures }: Sent): Promise<void> => {
    end.current = true;
    const kept = await Promise.all(pictures.map(({ name, data }) => keepPicture(chat.id, name, data)));
    void ask(chat.id, text, kept);
  };
  const say = (text: string): void => {
    setTab('chat');
    void send({ text, pictures: [] });
  };
  const connect = async (): Promise<void> => {
    if (working || connecting) return;
    setConnecting(true);
    try {
      if (await connectAll(chat.id)) await refresh(chat.id);
    } finally {
      setConnecting(false);
    }
  };
  const card = site &&
    (newest?.connect || chat.messages.some(({ connect: asked }) => asked)) &&
    !!site.names.length && (
      <ConnectCard
        site={site}
        busy={working || connecting}
        onChanged={() => void refresh(chat.id)}
        onAuto={() => void connect()}
      />
    );
  // On a wide window the talk is always there, and the first thing next to it is the preview.
  const beside = tab === 'chat' ? 'preview' : tab;

  return (
    <div className='flex h-full flex-col'>
      <TopBar go={go}>
        <h1 className='min-w-0 flex-1 truncate text-sm font-medium'>{chat.title}</h1>
        <Publish chat={chat} project={project} site={site} disabled={working} />
      </TopBar>
      <div
        role='tablist'
        aria-label='View'
        className='flex shrink-0 gap-1 overflow-x-auto border-b border-(--line) p-1.5'
      >
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={tab === id}
            aria-label={label}
            className={cn(
              'flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm text-(--muted) aria-selected:bg-(--fill) aria-selected:text-(--ink)',
              id === 'chat' && '@4xl:hidden',
              id === beside && tab === 'chat' && '@4xl:bg-(--fill) @4xl:text-(--ink)'
            )}
            onClick={() => setTab(id)}
          >
            <Icon size={16} />
            <span className={cn('@lg:inline', tab !== id && 'hidden')}>{label}</span>
          </button>
        ))}
      </div>
      <div className='flex min-h-0 flex-1'>
        <section
          aria-label='Chat'
          className={cn(
            'min-h-0 w-full min-w-0 flex-col @4xl:flex @4xl:w-[420px] @4xl:shrink-0 @4xl:border-r @4xl:border-(--line)',
            tab === 'chat' ? 'flex' : 'hidden'
          )}
        >
          <div
            ref={list}
            className='min-h-0 flex-1 overflow-y-auto'
            onScroll={({ currentTarget: box }) => {
              end.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
            }}
          >
            <Messages
              chat={chat}
              onAsk={say}
              onRestore={(n) => void restoreVersion(chat.id, n)}
              card={card}
            />
          </div>
          <div className='shrink-0 p-3 pt-0'>
            <Composer
              placeholder='Ask a follow-up…'
              working={working}
              onStop={() => stop(chat.id)}
              onSend={(sent) => void send(sent)}
            >
              <AutoChip
                on={project ? auto : (chat.auto ?? true)}
                onChange={(on) => {
                  if (!project) return patchChat(chat.id, (c) => void (c.auto = on));
                  setAuto(project.id, on);
                  if (on) void connect();
                }}
              />
            </Composer>
          </div>
        </section>
        <section
          aria-label={TABS.find(({ id }) => id === beside)?.label}
          className={cn('min-h-0 min-w-0 flex-1 flex-col @4xl:flex', tab === 'chat' ? 'hidden' : 'flex')}
        >
          {beside === 'preview' || !project ? (
            <Preview chat={chat} working={working} onFix={(errors) => say(`Fix this error:\n${errors}`)} />
          ) : beside === 'code' ? (
            <Code chat={chat} project={project} working={working} />
          ) : beside === 'data' ? (
            <Data project={project} />
          ) : (
            <Settings
              chat={chat}
              project={project}
              site={site}
              busy={working || connecting}
              onChanged={() => void refresh(chat.id)}
              onAuto={() => void connect()}
            />
          )}
        </section>
      </div>
    </div>
  );
}
