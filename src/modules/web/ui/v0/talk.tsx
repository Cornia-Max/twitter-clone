import { useEffect, useRef, useState } from 'react';
import { needsOf, useWiring } from '@/world/connect';
import { useProject } from '../../engine';
import { restoreVersion } from '../../engine/v0/project';
import { ask, connectAll, keepPicture, refresh, setDoAll, stop } from '../../engine/v0/work';
import { AutoChip } from './auto-chip';
import { Composer } from './composer';
import { ConnectCard } from './connect-card';
import { Messages } from './messages';
import { useSite } from './use';
import type { Site } from '@/contracts/connect';
import type { HostingProject } from '@/contracts/web';
import type { Id } from '@/contracts/common';
import type { Chat } from '../../engine/v0/state';
import type { Sent } from './composer';

/** Sends what was typed, with its pictures, to a conversation. */
export async function sendTo(chatId: Id, { text, pictures }: Sent, where?: string): Promise<void> {
  const kept = await Promise.all(pictures.map(({ name, data }) => keepPicture(chatId, name, data)));
  void ask(chatId, text, kept, { where });
}

export interface Talking {
  project: HostingProject | undefined;
  site: Site | null;
  working: boolean;
  busy: boolean;
  /** Connects what is missing, after the person tapped for it. */
  connect: () => Promise<void>;
}

/** What the pages around a conversation share. */
export function useTalking(chat: Chat): Talking {
  const [connecting, setConnecting] = useState(false);
  const project = useProject(chat.projectId);
  const site = useSite(chat);
  const working = chat.messages.at(-1)?.state === 'working';
  return {
    project,
    site,
    working,
    busy: working || connecting,
    connect: async () => {
      if (working || connecting) return;
      setConnecting(true);
      try {
        if ((await connectAll(chat.id)).length) await refresh(chat.id);
      } finally {
        setConnecting(false);
      }
    }
  };
}

/** The conversation itself: what was said and done, and the box to write in. */
export function Talk({
  chat,
  talking: { project, site, working, busy, connect },
  where,
  start = '',
  onSent,
  shown = true
}: {
  chat: Chat;
  talking: Talking;
  /** The page of Vercel it is open over. */
  where?: string;
  /** Stands in the box already. */
  start?: string;
  onSent?: () => void;
  /** Another tab may cover it. */
  shown?: boolean;
}): React.JSX.Element {
  const { auto } = useWiring(project?.id);
  const newest = chat.messages.at(-1);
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
  }, [steps, chat.messages.length, shown]);

  const send = (sent: Sent): void => {
    end.current = true;
    void sendTo(chat.id, sent, where);
    onSent?.();
  };
  // What is connected already stands in the answer; this is for what only the person can give.
  const missing =
    site &&
    !working &&
    chat.messages.some(({ connect: asked }) => asked) &&
    needsOf(site).some(({ met }) => !met);

  return (
    <>
      <div
        ref={list}
        className='min-h-0 flex-1 overflow-y-auto'
        onScroll={({ currentTarget: box }) => {
          end.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
        }}
      >
        <Messages
          chat={chat}
          onAsk={(text) => send({ text, pictures: [] })}
          onRestore={(n) => void restoreVersion(chat.id, n)}
          card={
            missing && (
              <ConnectCard
                site={site}
                busy={busy}
                onChanged={() => void refresh(chat.id)}
                onAuto={() => void connect()}
              />
            )
          }
        />
      </div>
      <div className='shrink-0 p-3 pt-0'>
        <Composer
          key={start}
          start={start}
          placeholder='Ask v0…'
          working={working}
          onStop={() => stop(chat.id)}
          onSend={send}
        >
          <AutoChip on={project ? auto : (chat.auto ?? true)} onChange={(on) => setDoAll(chat.id, on)} />
        </Composer>
      </div>
    </>
  );
}
