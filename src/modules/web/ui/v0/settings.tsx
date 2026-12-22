import { useState } from 'react';
import { ArrowUpRight, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { openUrl } from '@/os/api';
import { service } from '@/kernel/services';
import { useWiring } from '@/world/connect';
import { AutoConnect, ConnectCard } from './connect-card';
import { Button, IconButton, Input } from '../vercel/kit/controls';
import { publicHost } from '../vercel/nav';
import type { Chat } from '../../engine/v0/state';
import type { Site } from '@/contracts/connect';
import type { HostingProject } from '@/contracts/web';

function Variables({
  project,
  onChanged
}: {
  project: HostingProject;
  onChanged: () => void;
}): React.JSX.Element {
  const [open, setOpen] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const { attached } = useWiring(project.id);
  const byService = new Map(
    Object.values(attached).flatMap(({ env, service: by }) => env.map((one) => [one, by]))
  );
  const save = (env: Record<string, string>): void => {
    service('web').updateProject(project.id, { env });
    onChanged();
  };
  return (
    <section>
      <h3 className='mb-2 font-medium'>Vars</h3>
      <ul className='divide-y divide-(--line) rounded-xl bg-(--card) shadow-[0_0_0_1px_var(--edge)]'>
        {Object.entries(project.env).map(([key, text]) => (
          <li key={key} className='flex items-center gap-1 py-1.5 pr-2 pl-4'>
            <div className='min-w-0 flex-1'>
              <p className='truncate font-[family-name:var(--mono)] text-[13px]'>{key}</p>
              <p className='truncate font-[family-name:var(--mono)] text-xs leading-5 text-(--muted)'>
                {open.includes(key) ? text : '••••••••••••'}
              </p>
            </div>
            <IconButton
              label={open.includes(key) ? `Hide ${key}` : `Show ${key}`}
              className='size-10!'
              onClick={() => setOpen(open.includes(key) ? open.filter((one) => one !== key) : [...open, key])}
            >
              {open.includes(key) ? <EyeOff size={15} /> : <Eye size={15} />}
            </IconButton>
            {!byService.has(key) && (
              <IconButton
                label={`Delete ${key}`}
                className='size-10!'
                onClick={() =>
                  save(Object.fromEntries(Object.entries(project.env).filter(([one]) => one !== key)))
                }
              >
                <Trash2 size={15} />
              </IconButton>
            )}
          </li>
        ))}
        <li className='p-3'>
          <form
            className='flex flex-wrap items-center gap-2'
            onSubmit={(event) => {
              event.preventDefault();
              if (!/^[A-Za-z_]\w*$/.test(name) || !value) return;
              save({ ...project.env, [name]: value });
              setName('');
              setValue('');
            }}
          >
            <Input
              mono
              className='min-w-36 flex-1'
              placeholder='NAME'
              aria-label='Name'
              autoCapitalize='characters'
              value={name}
              onChange={(event) => setName(event.target.value.trim())}
            />
            <Input
              mono
              className='min-w-36 flex-1'
              placeholder='Value'
              aria-label='Value'
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            <Button
              type='submit'
              look='secondary'
              icon={<Plus size={15} />}
              disabled={!/^[A-Za-z_]\w*$/.test(name) || !value}
            >
              Add
            </Button>
          </form>
        </li>
      </ul>
    </section>
  );
}

export function Settings({
  chat,
  project,
  site,
  busy,
  onChanged,
  onAuto
}: {
  chat: Chat;
  project: HostingProject;
  site: Site | null;
  busy: boolean;
  onChanged: () => void;
  onAuto: () => void;
}): React.JSX.Element {
  const live = project.productionId && `https://${publicHost(project)}`;
  return (
    <div className='min-h-0 flex-1 overflow-y-auto p-4 text-sm'>
      <div className='mx-auto grid max-w-2xl gap-6'>
        {site?.names.length ? (
          <ConnectCard site={site} busy={busy} onChanged={onChanged} onAuto={onAuto} />
        ) : (
          <section className='rounded-xl bg-(--card) p-4 shadow-[0_0_0_1px_var(--edge)]'>
            <AutoConnect projectId={project.id} />
          </section>
        )}
        <Variables project={project} onChanged={onChanged} />
        <section>
          <h3 className='mb-2 font-medium'>Project</h3>
          <dl className='divide-y divide-(--line) rounded-xl bg-(--card) shadow-[0_0_0_1px_var(--edge)] [&_dt]:text-(--muted) [&>div]:flex [&>div]:min-h-12 [&>div]:items-center [&>div]:justify-between [&>div]:gap-4 [&>div]:px-4 [&>div]:py-2'>
            <div>
              <dt>Name</dt>
              <dd className='truncate'>{chat.site?.name ?? chat.title}</dd>
            </div>
            <div>
              <dt>Address</dt>
              <dd className='min-w-0'>
                {live ? (
                  <button
                    type='button'
                    className='flex items-center gap-1 truncate text-(--blue-ink)'
                    onClick={() => openUrl(live)}
                  >
                    {publicHost(project)} <ArrowUpRight size={14} />
                  </button>
                ) : (
                  'Not published yet'
                )}
              </dd>
            </div>
            <div>
              <dt>Domains, logs and analytics</dt>
              <dd>
                <button
                  type='button'
                  className='flex items-center gap-1 text-(--blue-ink)'
                  onClick={() =>
                    openUrl(`https://vercel.com/project/${project.id}/settings/domains`, { preferApp: true })
                  }
                >
                  Vercel <ArrowUpRight size={14} />
                </button>
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
