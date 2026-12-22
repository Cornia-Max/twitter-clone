import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Code2, Database, Eye, MessageSquare, Settings2 } from 'lucide-react';
import { buildPreview } from '../../engine/v0/project';
import { refresh } from '../../engine/v0/work';
import { Code } from './code';
import { Data } from './data';
import { Preview } from './preview';
import { Publish } from './publish';
import { Settings } from './settings';
import { TopBar } from './start';
import { sendTo, Talk, useTalking } from './talk';
import type { Chat } from '../../engine/v0/state';
import type { Go } from './start';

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
  const talking = useTalking(chat);
  const { project, site, working, busy, connect } = talking;
  const built = !!chat.preview;
  // A project that came from somewhere else has no preview before v0 worked on it.
  useEffect(() => {
    if (tab !== 'chat' && project && !built && !working) void buildPreview(chat.id);
  }, [tab, project?.id, built, working, chat.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const say = (text: string): void => {
    setTab('chat');
    void sendTo(chat.id, { text, pictures: [] });
  };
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
          <Talk chat={chat} talking={talking} shown={tab === 'chat'} />
        </section>
        <section
          aria-label={TABS.find(({ id }) => id === beside)?.label}
          className={cn('min-h-0 min-w-0 flex-1 flex-col @4xl:flex', tab === 'chat' ? 'hidden' : 'flex')}
        >
          {beside === 'preview' || !project ? (
            <Preview chat={chat} working={working} onFix={(errors) => say(`Fix this error:\n${errors}`)} />
          ) : beside === 'code' ? (
            <Code chat={chat} working={working} />
          ) : beside === 'data' ? (
            <Data project={project} />
          ) : (
            <Settings
              chat={chat}
              project={project}
              site={site}
              busy={busy}
              onChanged={() => void refresh(chat.id)}
              onAuto={() => void connect()}
            />
          )}
        </section>
      </div>
    </div>
  );
}
