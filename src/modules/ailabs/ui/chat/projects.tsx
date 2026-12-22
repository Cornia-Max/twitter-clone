import { useState } from 'react';
import cn from 'clsx';
import { Ellipsis, Folder, FolderOpen, MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { timeAgo } from '@/ui/format';
import { planOf } from '../../engine/chat/plans';
import { editDesk, listed } from '../../engine/chat/store';
import { useApp } from './app';
import { ChatMenu } from './chat-menu';
import { FileChip } from './draft';
import { chooseFiles } from './files';
import { AppDialog, AppMenu, FIELD, IconButton, Main, Outline } from './kit';
import type { ReactNode } from 'react';
import type { Id } from '@/contracts/common';
import type { Chat, Project } from '../../engine/chat/store';

export const Page = ({
  title,
  action,
  children
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => {
  const { product } = useApp();
  return (
    <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 @3xl/app:px-8'>
      <div className='mx-auto max-w-[800px] pt-18 pb-14 @3xl/app:pt-10'>
        <header className='mb-6 flex min-h-9 flex-wrap items-center justify-between gap-3'>
          <h1
            className={
              product.id === 'claude'
                ? 'font-(family-name:--serif) text-[28px] leading-9'
                : 'text-2xl leading-8 font-medium'
            }
          >
            {title}
          </h1>
          {action}
        </header>
        {children}
      </div>
    </div>
  );
};

export const Empty = ({
  title,
  text,
  children
}: {
  title: string;
  text: string;
  children?: ReactNode;
}): React.JSX.Element => (
  <div className='grid justify-items-center gap-1 py-20 text-center'>
    <p className='text-[16px] font-medium'>{title}</p>
    <p className='max-w-sm leading-6 text-(--soft)'>{text}</p>
    {children && <div className='mt-4'>{children}</div>}
  </div>
);

export const ChatRows = ({ chats }: { chats: Chat[] }): React.JSX.Element => {
  const { go } = useApp();
  return (
    <ul className='divide-y divide-(--line)'>
      {chats.map((chat) => (
        <li key={chat.id} className='flex items-center gap-2'>
          <button
            type='button'
            onClick={() => go('chat', chat.id)}
            className='flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg py-3.5 text-left hover:opacity-75'
          >
            <MessageSquare size={18} strokeWidth={1.6} className='shrink-0 text-(--soft)' />
            <span className='min-w-0 flex-1 truncate text-[15px]'>{chat.title}</span>
            <span className='shrink-0 text-[13px] text-(--soft)'>
              {timeAgo(chat.updatedAt, { style: 'long' })}
            </span>
          </button>
          <ChatMenu chat={chat} />
        </li>
      ))}
    </ul>
  );
};

type Form = Pick<Project, 'name' | 'description' | 'instructions'>;
function ProjectDialog({ project, onClose }: { project?: Project; onClose: () => void }): React.JSX.Element {
  const { desk, go, product } = useApp();
  const [form, setForm] = useState<Form>({
    name: project?.name ?? '',
    description: project?.description ?? '',
    instructions: project?.instructions ?? ''
  });
  const set = (patch: Partial<Form>): void => setForm((now) => ({ ...now, ...patch }));
  const save = (): void => {
    const id = project?.id ?? newId('prj');
    const clean = {
      name: form.name.trim().slice(0, 80),
      description: form.description.trim().slice(0, 400),
      instructions: form.instructions.trim().slice(0, 8000)
    };
    editDesk(desk.key, ({ projects }) => {
      projects[id] = { ...(projects[id] ?? { files: [], createdAt: clock.now() }), ...clean, id };
    });
    onClose();
    if (!project) go('project', id);
  };
  const title = project ? 'Project settings' : 'Create a project';
  return (
    <AppDialog open onClose={onClose} label={title} title={title} className='max-w-lg!'>
      <form
        className='grid gap-4'
        onSubmit={(event) => {
          event.preventDefault();
          if (form.name.trim()) save();
        }}
      >
        <label className='grid gap-1.5 font-medium'>
          Name
          <input
            autoFocus
            value={form.name}
            maxLength={80}
            placeholder='Name your project'
            onChange={(event) => set({ name: event.target.value })}
            className={cn(FIELD, 'font-normal')}
          />
        </label>
        <label className='grid gap-1.5 font-medium'>
          What is it about?
          <input
            value={form.description}
            maxLength={400}
            onChange={(event) => set({ description: event.target.value })}
            className={cn(FIELD, 'font-normal')}
          />
        </label>
        <label className='grid gap-1.5 font-medium'>
          Instructions
          <textarea
            rows={5}
            value={form.instructions}
            maxLength={8000}
            placeholder={`What ${product.name} should know and keep to in every chat of this project`}
            onChange={(event) => set({ instructions: event.target.value })}
            className={cn(FIELD, 'resize-y font-normal')}
          />
        </label>
        <div className='flex justify-end gap-2'>
          <Outline onClick={onClose}>Cancel</Outline>
          <Main type='submit' disabled={!form.name.trim()}>
            {project ? 'Save' : 'Create project'}
          </Main>
        </div>
      </form>
    </AppDialog>
  );
}

const FREE_PROJECTS = 5;
export function Projects(): React.JSX.Element {
  const { desk, go, skin, product, account } = useApp();
  const [creating, setCreating] = useState(false);
  const projects = Object.values(desk.projects).sort((a, b) => b.createdAt - a.createdAt);
  const full =
    product.id === 'claude' &&
    planOf('claude', account).monthlyCents === 0 &&
    projects.length >= FREE_PROJECTS;
  const create = full ? (
    <Outline onClick={() => go('upgrade')}>Upgrade for more projects</Outline>
  ) : (
    <Main onClick={() => (account ? setCreating(true) : go('login'))}>
      <Plus size={16} /> {skin.words.newProject}
    </Main>
  );
  return (
    <Page title='Projects' action={projects.length > 0 && create}>
      {projects.length ? (
        <ul className='grid gap-3 @2xl/app:grid-cols-2'>
          {projects.map((project) => {
            const count = listed(desk, project.id).length;
            return (
              <li key={project.id}>
                <button
                  type='button'
                  onClick={() => go('project', project.id)}
                  className='flex h-36 w-full cursor-pointer flex-col rounded-2xl border border-(--line) bg-(--box) p-4 text-left hover:border-(--soft)'
                >
                  <span className='flex w-full items-center gap-2 text-[15px] font-medium'>
                    <Folder size={18} strokeWidth={1.6} className='shrink-0' />{' '}
                    <span className='truncate'>{project.name}</span>
                  </span>
                  <span className='mt-1.5 line-clamp-2 leading-5 text-(--soft)'>{project.description}</span>
                  <span className='mt-auto text-xs text-(--faint)'>
                    {count === 1 ? '1 chat' : `${count} chats`} ·{' '}
                    {timeAgo(project.createdAt, { style: 'long' })}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty
          title='No projects yet'
          text='A project keeps chats, files and instructions about one thing together.'
        >
          {create}
        </Empty>
      )}
      {creating && <ProjectDialog onClose={() => setCreating(false)} />}
    </Page>
  );
}

const MAX_SOURCES = 20;
export function ProjectPage({ id }: { id: Id }): React.JSX.Element {
  const { desk, go, skin } = useApp();
  const project = desk.projects[id];
  const [tab, setTab] = useState<'chats' | 'sources'>('chats');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  if (!project)
    return (
      <Page title='Projects'>
        <Empty title='This project does not exist' text='It was deleted, or it belongs to another account.'>
          <Outline onClick={() => go('projects')}>All projects</Outline>
        </Empty>
      </Page>
    );
  const chats = listed(desk, id);
  const change = (patch: Partial<Project>): void =>
    editDesk(desk.key, ({ projects }) => void Object.assign(projects[id], patch));
  return (
    <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 @3xl/app:px-8'>
      <div className={cn('mx-auto pt-18 pb-14 @3xl/app:pt-10', skin.column)}>
        <header className='mb-5 flex items-start gap-3'>
          <FolderOpen size={26} strokeWidth={1.5} className='mt-0.5 shrink-0' />
          <div className='min-w-0 flex-1'>
            <h1 className='text-2xl leading-8 font-medium wrap-anywhere'>{project.name}</h1>
            {project.description && <p className='mt-1 leading-5 text-(--soft)'>{project.description}</p>}
          </div>
          <AppMenu
            label='Project options'
            trigger={
              <IconButton label='Project options' className='rounded-full! border border-(--line)'>
                <Ellipsis size={17} />
              </IconButton>
            }
            items={[
              { label: 'Project settings', icon: <Pencil size={16} />, onSelect: () => setEditing(true) },
              {
                label: 'Delete project',
                icon: <Trash2 size={16} />,
                danger: true,
                onSelect: () => setDeleting(true)
              }
            ]}
          />
        </header>
        <skin.Composer key={id} projectId={id} placeholder={`New chat in ${project.name}`} autoFocus />
        <div role='tablist' className='mt-5 mb-2 flex gap-1'>
          {(['chats', 'sources'] as const).map((name) => (
            <button
              key={name}
              type='button'
              role='tab'
              aria-selected={tab === name}
              onClick={() => setTab(name)}
              className={cn(
                'h-8 cursor-pointer rounded-full px-3.5 text-[14px] capitalize',
                tab === name ? 'bg-(--select) font-medium' : 'text-(--soft) hover:bg-(--hover)'
              )}
            >
              {name}
            </button>
          ))}
        </div>
        {tab === 'chats' ? (
          chats.length ? (
            <ChatRows chats={chats} />
          ) : (
            <Empty title='No chats yet' text={`Chats in ${project.name} will live here`} />
          )
        ) : (
          <div className='pt-3'>
            {project.instructions && (
              <button
                type='button'
                onClick={() => setEditing(true)}
                className='mb-4 w-full cursor-pointer rounded-xl bg-(--card) p-4 text-left'
              >
                <span className='block font-medium'>Instructions</span>
                <span className='mt-1 line-clamp-3 leading-5 whitespace-pre-wrap text-(--soft)'>
                  {project.instructions}
                </span>
              </button>
            )}
            {project.files.length ? (
              <div className='flex flex-wrap gap-2'>
                {project.files.map((file) => (
                  <FileChip
                    key={file.id}
                    file={file}
                    onRemove={() => change({ files: project.files.filter((entry) => entry.id !== file.id) })}
                  />
                ))}
              </div>
            ) : (
              <Empty title='No files yet' text='Every chat in this project can read what you add here.' />
            )}
            <div className='mt-4 flex justify-center'>
              <Outline
                disabled={project.files.length >= MAX_SOURCES}
                onClick={() =>
                  void chooseFiles(MAX_SOURCES - project.files.length).then(
                    (more) => more.length && change({ files: [...project.files, ...more] })
                  )
                }
              >
                <Plus size={16} /> Add files
              </Outline>
            </div>
          </div>
        )}
      </div>
      {editing && <ProjectDialog project={project} onClose={() => setEditing(false)} />}
      <AppDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        label='Delete project'
        title={`Delete ${project.name}?`}
      >
        <p className='leading-6 text-(--soft)'>
          Its files and instructions are deleted. The chats stay in your history.
        </p>
        <div className='mt-5 flex justify-end gap-2'>
          <Outline onClick={() => setDeleting(false)}>Cancel</Outline>
          <Main
            className='bg-(--danger)! text-white!'
            onClick={() => {
              go('projects', '', { replace: true });
              editDesk(desk.key, (state) => {
                for (const chat of Object.values(state.chats))
                  if (chat.projectId === id) delete chat.projectId;
                delete state.projects[id];
              });
            }}
          >
            Delete
          </Main>
        </div>
      </AppDialog>
    </div>
  );
}
