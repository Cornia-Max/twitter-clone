import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { Maximize2, Plus, X } from 'lucide-react';
import { onBack, openUrl } from '@/os/api';
import { currentCompany } from '@/world/company';
import { wiring } from '@/world/connect';
import { useDomains, useProjects, useProject, web } from '../../../engine';
import { domainConfig } from '../../../engine/resolve';
import { chatForProject } from '../../../engine/v0/project';
import { panel, patchChat } from '../../../engine/v0/state';
import { newChat, setDoAll } from '../../../engine/v0/work';
import { AutoChip } from '../../v0/auto-chip';
import { Composer } from '../../v0/composer';
import { sendTo, Talk, useTalking } from '../../v0/talk';
import { useChatOf, useLooseChat } from '../../v0/use';
import { IconButton, ring } from '../kit/controls';
import { V0Mark } from '../kit/marks';
import { useNav } from '../nav';
import type { HostingProject } from '@/contracts/web';
import type { Chat } from '../../../engine/v0/state';
import type { Sent } from '../../v0/composer';

/* v0 inside Vercel: on every page there is a button that opens the conversation about what is on the screen. */

/** Opens the conversation, on request with words to begin with. */
export const openAgent = (start = ''): void =>
  panel.set((s) => {
    s.open = true;
    s.start = start;
  });
/** One tap on what is broken: v0 begins at once. */
export function letAgent(projectId: string, wish: string, where?: string): void {
  const chatId = chatForProject(projectId);
  if (chatId) void sendTo(chatId, { text: wish, pictures: [] }, where);
  openAgent();
}
export const closeAgent = (): void => panel.set((s) => void (s.open = false));

/** What stands out right now, as something one could say. Taken from the real state, so there may be nothing. */
function useIdeas(project: HostingProject | undefined): string[] {
  const projects = useProjects();
  const domains = useDomains();
  web.use((s) => ({ projects: s.projects }));
  const looked = project ? [project] : projects;
  const ideas: string[] = [];
  for (const one of looked) {
    const broken = one.domains.find(({ name }) => {
      const { status, liveAt } = domainConfig(one, name);
      return status === 'invalid' && !liveAt;
    });
    if (broken) ideas.push(`${broken.name} doesn’t work, fix it`);
    if (one.deployments[0]?.status === 'error') ideas.push(`The build of ${one.name} fails, repair it`);
  }
  const used = new Set(projects.flatMap((one) => one.domains.map(({ name }) => name)));
  const free = domains.find(({ name }) => !used.has(name) && !used.has(`www.${name}`));
  const company = currentCompany()?.name;
  if (project && free && !project.domains.length) ideas.push(`Put it on ${free.name}`);
  if (project && !project.domains.length) ideas.push('Get me a good domain under $15 and put it there');
  if (!project) {
    const whose = company ?? 'my company';
    ideas.push(
      `Make a site for ${whose} with sign-up and a $19 plan${free ? `, and put it on ${free.name}` : ''}`
    );
  }
  return [...new Set(ideas)].slice(0, 3);
}

/** Nothing was said yet. */
export function AgentStart({
  project,
  where,
  onBegin
}: {
  project?: HostingProject;
  where?: string;
  /** The conversation that began. */
  onBegin?: (chatId: string) => void;
}): React.JSX.Element {
  const { start } = panel.use((s) => ({ start: s.start }));
  const own = wiring.use((s) => ({ auto: project ? s.byProject[project.id]?.auto : undefined, all: s.auto }));
  const ideas = useIdeas(project);
  const begin = (sent: Sent): void => {
    const chatId = project ? chatForProject(project.id) : newChat()?.id;
    if (!chatId) return;
    panel.set((s) => {
      s.start = '';
      if (!project) s.chatId = chatId;
    });
    void sendTo(chatId, sent, where);
    onBegin?.(chatId);
  };
  return (
    <div className='mx-auto grid w-full max-w-2xl gap-4 p-4'>
      <div className='pt-2 text-center'>
        <h2 className='text-2xl leading-8 font-semibold tracking-[-0.04em] text-balance'>
          {project ? `What should change on ${project.name}?` : 'What do you want to create?'}
        </h2>
        <p className='mx-auto mt-2 max-w-md leading-6 text-pretty text-(--muted)'>
          Say it in your own words. v0 writes the code, publishes it, connects your domain, payments and
          accounts, and repairs what is broken.
        </p>
      </div>
      <Composer key={start} tall start={start} placeholder='Ask v0…' onSend={begin}>
        <AutoChip
          on={own.auto ?? own.all}
          onChange={(on) => {
            const chatId = project && chatForProject(project.id);
            if (chatId) setDoAll(chatId, on);
            else wiring.set((s) => void (s.auto = on));
          }}
        />
      </Composer>
      <ul className='grid gap-2'>
        {ideas.map((idea) => (
          <li key={idea}>
            <button
              type='button'
              className={cn(
                ring,
                'min-h-11 w-full rounded-xl px-4 py-2.5 text-left leading-5 text-(--soft) shadow-[0_0_0_1px_var(--edge)] hover:bg-(--hover)'
              )}
              onClick={() => begin({ text: idea, pictures: [] })}
            >
              {idea}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Conversation({ chat, where }: { chat: Chat; where?: string }): React.JSX.Element {
  const { start } = panel.use((s) => ({ start: s.start }));
  return (
    <Talk
      key={chat.id}
      chat={chat}
      talking={useTalking(chat)}
      where={where}
      start={start}
      onSent={() => panel.set((s) => void (s.start = ''))}
    />
  );
}

/** The conversation over the page on a phone, beside it on a wide window. */
export function Agent({
  project,
  where
}: {
  project?: HostingProject;
  where: string;
}): React.JSX.Element | null {
  const { inApp } = useNav();
  const { open, chatId } = panel.use((s) => ({ open: s.open, chatId: s.chatId }));
  const free = useLooseChat(chatId);
  const own = useChatOf(project?.id);
  const chat = project ? own : free;
  const about = useProject(chat?.projectId) ?? project;
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const press = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closeAgent();
    };
    window.addEventListener('keydown', press);
    const giveBack = onBack(() => {
      // Beside the page it covers nothing, so going back means the page.
      const over = !!box.current && getComputedStyle(box.current).position === 'absolute';
      if (over) closeAgent();
      return over;
    });
    return () => {
      window.removeEventListener('keydown', press);
      giveBack();
    };
  }, [open]);

  if (!open) return null;
  return (
    <aside
      ref={box}
      aria-label='v0'
      className='absolute inset-0 z-30 flex flex-col bg-(--page) text-sm @4xl:static @4xl:w-[420px] @4xl:shrink-0 @4xl:border-l @4xl:border-(--edge)'
    >
      <header className='flex h-12 shrink-0 items-center gap-1 border-b border-(--edge) pr-1.5 pl-4'>
        <V0Mark size={26} />
        <span className='min-w-0 flex-1 truncate pl-2 text-(--muted)'>{about?.name}</span>
        {chat && !!chat.messages.length && !project && (
          <IconButton
            label='New chat'
            className='size-11!'
            onClick={() => {
              patchChat(chat.id, (c) => void (c.aside = true));
              panel.set((s) => void (s.chatId = undefined));
            }}
          >
            <Plus size={18} />
          </IconButton>
        )}
        {chat && !!chat.messages.length && (
          <IconButton
            label='Open in v0, with preview and code'
            className='size-11!'
            onClick={() => openUrl(`https://v0.app/chat/${chat.id}`, { preferApp: inApp, newTab: inApp })}
          >
            <Maximize2 size={16} />
          </IconButton>
        )}
        <IconButton label='Close' className='size-11!' onClick={closeAgent}>
          <X size={20} />
        </IconButton>
      </header>
      {chat?.messages.length ? (
        <Conversation chat={chat} where={where} />
      ) : (
        <div className='min-h-0 flex-1 overflow-y-auto'>
          <AgentStart project={project} where={where} />
        </div>
      )}
    </aside>
  );
}

/** Always in reach: at the bottom of the screen on a phone, in the header line of a wide window. */
export function AgentButton({
  place,
  project,
  small
}: {
  place: 'header' | 'corner';
  project?: HostingProject;
  /** Only the mark, while somebody reads down the page. */
  small?: boolean;
}): React.JSX.Element | null {
  const { open, chatId } = panel.use((s) => ({ open: s.open, chatId: s.chatId }));
  const free = useLooseChat(chatId);
  const own = useChatOf(project?.id);
  const working = (project ? own : free)?.messages.at(-1)?.state === 'working';
  if (open) return null;
  const label = working ? 'v0 is working' : 'Ask v0';
  return (
    <button
      type='button'
      aria-label={label}
      onClick={() => openAgent()}
      className={cn(
        ring,
        'items-center bg-(--primary) font-medium text-(--primary-ink) hover:bg-(--primary-hover)',
        place === 'corner'
          ? 'absolute right-4 bottom-4 z-20 flex h-12 rounded-full text-[15px] shadow-[0_6px_24px_rgb(0_0_0/0.28)] transition-[padding] duration-200 @4xl:hidden'
          : 'hidden h-8 shrink-0 rounded-md px-3 @4xl:flex',
        place === 'corner' && (small ? 'px-[11px]' : 'px-5')
      )}
    >
      <V0Mark size={place === 'corner' ? 26 : 22} />
      <span
        className={cn(
          'overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-200',
          small ? 'max-w-0 opacity-0' : 'max-w-40 pl-2'
        )}
      >
        {label}
      </span>
      {working && <span aria-hidden className='ml-2 size-2 animate-pulse rounded-full bg-current' />}
    </button>
  );
}
