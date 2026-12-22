import { useState } from 'react';
import { service } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { toast } from '@/os/api';
import { DEFAULT_SECONDS } from '../../../engine';
import { bringBack, takeOffline } from '../engine/offline';
import { isOwnCopy } from '../engine/sources';
import { vercel } from '../engine/state';
import { ProjectDomains } from '../domains/project';
import { Button, Field, Input, Select } from '../kit/controls';
import { FrameworkIcon } from '../kit/marks';
import { CopyIcon, Modal, Pill, Setting } from '../kit/surface';
import { PRESETS } from '../new/configure';
import { useNav } from '../nav';
import { SettingsFrame } from './frame';
import { EnvSettings } from './env';
import { GitSettings } from './git';
import type { HostingProject } from '@/contracts/web';

const cleanName = (text: string): string => text.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');

function General({ project }: { project: HostingProject }): React.JSX.Element {
  const { go, project: page } = useNav();
  const [name, setName] = useState(project.name);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Setting
        title='Project Name'
        text='Used to identify your Project on the Dashboard, Vercel CLI, and in the URL of your Deployments.'
        note={error ? <span className='text-(--red-ink)'>{error}</span> : `Address: ${project.defaultHost}`}
        action={
          <Button
            size='small'
            disabled={!name || name === project.name}
            onClick={() => {
              const web = service('web');
              if (web.projects().some((p) => p.name === name))
                return setError(`A project named “${name}” already exists.`);
              web.updateProject(project.id, { name });
              toast('Project renamed');
              go(page({ name: web.project(project.id)?.name ?? name }, 'settings'), { replace: true });
            }}
          >
            Save
          </Button>
        }
      >
        <Input
          value={name}
          maxLength={48}
          aria-label='Project name'
          className='max-w-80'
          onChange={(event) => {
            setError(null);
            setName(cleanName(event.target.value));
          }}
        />
      </Setting>
      <Setting
        title='Project ID'
        text='Used when interacting with the Vercel API.'
        note='The id never changes.'
      >
        <span className='flex h-9 max-w-96 items-center justify-between rounded-md bg-(--hover) px-3 font-[family-name:var(--mono)] text-[13px]'>
          <span className='truncate'>{project.id}</span>
          <CopyIcon text={project.id} label='Copy project id' />
        </span>
      </Setting>
    </>
  );
}

function Build({ project }: { project: HostingProject }): React.JSX.Element {
  const [framework, setFramework] = useState(project.framework);
  const [root, setRoot] = useState(project.root === '/' ? '' : project.root.slice(1));
  const [error, setError] = useState<string | null>(null);
  const options = [...new Set([...PRESETS, ...(framework === 'auto' ? [] : [framework])])];
  return (
    <>
      <Setting
        title='Framework Settings'
        text='The framework of your project is detected from its files. Build commands come from package.json and vercel.json.'
        note='Takes effect with the next deployment.'
        action={
          <Button
            size='small'
            disabled={framework === project.framework}
            onClick={() => {
              service('web').updateProject(project.id, { framework });
              toast('Framework settings saved');
            }}
          >
            Save
          </Button>
        }
      >
        <Field label='Framework Preset' className='max-w-80'>
          {() => (
            <Select
              label='Framework preset'
              value={framework}
              onChange={setFramework}
              options={[
                { value: 'auto', label: 'Detect automatically' },
                ...options.map((value) => ({
                  value,
                  label: value,
                  icon: <FrameworkIcon name={value} size={16} />
                }))
              ]}
            />
          )}
        </Field>
      </Setting>
      <Setting
        title='Root Directory'
        text='The directory within your project, in which your code is located. Leave this field empty if your code is not located within a subdirectory.'
        note={
          error ? <span className='text-(--red-ink)'>{error}</span> : 'Takes effect with the next deployment.'
        }
        action={
          <Button
            size='small'
            disabled={`/${root}` === project.root}
            onClick={async () => {
              const path = `/${root.replace(/^\/+|\/+$/g, '')}`;
              if (path !== '/' && !(await vfs.exists(project.volume, path)))
                return setError(`There is no directory “${root}” in this project.`);
              service('web').updateProject(project.id, { root: path });
              toast('Root directory saved');
            }}
          >
            Save
          </Button>
        }
      >
        <Input
          mono
          value={root}
          placeholder='./'
          aria-label='Root directory'
          className='max-w-80'
          onChange={(event) => {
            setError(null);
            setRoot(event.target.value);
          }}
        />
      </Setting>
    </>
  );
}

function Functions({ project }: { project: HostingProject }): React.JSX.Element {
  const live = project.deployments.find(({ id }) => id === project.productionId);
  const list = live?.output?.functions ?? [];
  return (
    <>
      <Setting
        title='Functions'
        text='The server-side routes of your production deployment. They run when somebody calls them.'
      >
        {list.length ? (
          <ul className='rounded-lg shadow-[0_0_0_1px_var(--edge)]'>
            {list.map((path) => (
              <li
                key={path}
                className='flex h-10 items-center justify-between gap-3 px-3 font-[family-name:var(--mono)] text-[13px] not-first:border-t not-first:border-(--edge)'
              >
                <span className='truncate'>{path}</span>
                <Pill>Node.js</Pill>
              </li>
            ))}
          </ul>
        ) : (
          <p className='rounded-lg bg-(--hover) px-4 py-6 text-center text-(--muted)'>
            This project has no functions. Add a file in <code>api/</code> or an{' '}
            <code>app/api/…/route.ts</code>.
          </p>
        )}
      </Setting>
      <Setting
        title='Function Max Duration'
        text='How long a function may run before Vercel stops it with a 504. Set maxDuration in the function or in vercel.json to change it.'
      >
        <p className='flex h-9 max-w-80 items-center justify-between rounded-md bg-(--hover) px-3'>
          Default Max Duration <Pill>{DEFAULT_SECONDS} seconds</Pill>
        </p>
      </Setting>
      <Setting
        title='Function Region'
        text='The region on Vercel’s network that your Vercel Functions will execute in.'
      >
        <p className='flex h-9 max-w-80 items-center justify-between rounded-md bg-(--hover) px-3'>
          Washington, D.C., USA (East) <Pill>iad1</Pill>
        </p>
      </Setting>
    </>
  );
}

function Danger({ project }: { project: HostingProject }): React.JSX.Element {
  const { go, team } = useNav();
  const [asking, setAsking] = useState<'pause' | 'delete' | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const { offline } = vercel.use((s) => ({ offline: s.offline[project.id] }));
  const remove = async (): Promise<void> => {
    setBusy(true);
    const { volume } = project;
    await service('web').removeProject(project.id);
    vercel.set((s) => {
      delete s.repos[project.id];
      delete s.env[project.id];
      delete s.offline[project.id];
    });
    if (
      isOwnCopy(volume) &&
      !service('web')
        .projects()
        .some((p) => p.volume === volume)
    )
      await vfs.removeVolume(volume);
    toast(`${project.name} was deleted`);
    go(team(), { replace: true });
  };
  return (
    <>
      <Setting
        title={offline?.cause === 'paused' ? 'Resume Project' : 'Pause Project'}
        text='While a project is paused, visitors of its production domains get the error 503: DEPLOYMENT_PAUSED.'
        note={
          offline && offline.cause !== 'paused' ? 'The project is offline for another reason.' : undefined
        }
        action={
          offline?.cause === 'paused' ? (
            <Button
              size='small'
              onClick={() => {
                bringBack(project.id);
                toast(`${project.name} is online again`);
              }}
            >
              Resume
            </Button>
          ) : (
            <Button
              size='small'
              look='secondary'
              disabled={!project.productionId || !!offline}
              onClick={() => setAsking('pause')}
            >
              Pause
            </Button>
          )
        }
      />
      <Setting
        danger
        title='Delete Project'
        text='The project will be permanently deleted, including its deployments and domains. This action is irreversible and can not be undone.'
        note='Domains you own stay yours.'
        action={
          <Button size='small' look='danger' onClick={() => setAsking('delete')}>
            Delete Project
          </Button>
        }
      />
      <Modal
        open={asking === 'pause'}
        onClose={() => setAsking(null)}
        title='Pause Project'
        text={`${project.name} stops answering visitors at once. You can resume it at any time.`}
        action='Pause'
        look='warning'
        onAction={() => {
          takeOffline(project.id, { cause: 'paused' });
          setAsking(null);
          toast(`${project.name} is paused`);
        }}
      />
      <Modal
        open={asking === 'delete'}
        onClose={() => setAsking(null)}
        title='Delete Project'
        text='This deletes all deployments, logs, analytics and settings of the project.'
        action='Delete'
        look='danger'
        busy={busy}
        disabled={typed !== project.name}
        onAction={() => void remove()}
      >
        <Field
          label={
            <>
              Enter the project name <b className='font-medium text-(--ink)'>{project.name}</b> to continue:
            </>
          }
        >
          {({ invalid: _, ...props }) => (
            <Input
              {...props}
              value={typed}
              autoFocus
              autoComplete='off'
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
        </Field>
      </Modal>
    </>
  );
}

const PAGES = [
  ['general', 'General'],
  ['build', 'Build and Deployment'],
  ['domains', 'Domains'],
  ['environment-variables', 'Environment Variables'],
  ['git', 'Git'],
  ['functions', 'Functions'],
  ['advanced', 'Advanced']
] as const;

export function ProjectSettings({
  project,
  tab = 'general'
}: {
  project: HostingProject;
  tab?: string;
}): React.JSX.Element {
  const { project: page } = useNav();
  const active = PAGES.some(([id]) => id === tab) ? tab : 'general';
  return (
    <SettingsFrame
      title='Project Settings'
      active={active}
      items={PAGES.map(([id, label]) => ({
        id,
        label,
        to: page(project, id === 'general' ? 'settings' : `settings/${id}`)
      }))}
    >
      {active === 'general' && <General key={project.id} project={project} />}
      {active === 'build' && <Build key={project.id} project={project} />}
      {active === 'domains' && <ProjectDomains project={project} />}
      {active === 'environment-variables' && <EnvSettings project={project} />}
      {active === 'git' && <GitSettings project={project} />}
      {active === 'functions' && <Functions project={project} />}
      {active === 'advanced' && <Danger project={project} />}
    </SettingsFrame>
  );
}
