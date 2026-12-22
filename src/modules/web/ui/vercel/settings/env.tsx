import { useState } from 'react';
import { Eye, EyeOff, KeyRound, MoreHorizontal, Search } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { RelativeTime } from '@/ui/format';
import { launch } from '../engine/git';
import { vercel } from '../engine/state';
import { Button, Dropdown, Field, IconButton, Input, Switch } from '../kit/controls';
import { blankRow, EnvRows, filled, rowsProblem } from '../kit/env-rows';
import { Card, Empty, Modal, Note, Pill } from '../kit/surface';
import { useNav } from '../nav';
import { ProjectConnect } from '../new/connect';
import type { HostingProject } from '@/contracts/web';

function save(project: HostingProject, values: { key: string; value: string }[], sensitive: boolean): void {
  service('web').updateProject(project.id, {
    env: { ...project.env, ...Object.fromEntries(values.map(({ key, value }) => [key, value])) }
  });
  vercel.set((s) => {
    const kept = (s.env[project.id] ??= {});
    for (const { key } of values)
      kept[key] = { sensitive: sensitive || !!kept[key]?.sensitive, at: clock.now() };
  });
}

function forget(project: HostingProject, key: string): void {
  const { [key]: _, ...env } = project.env;
  service('web').updateProject(project.id, { env });
  vercel.set((s) => void delete s.env[project.id]?.[key]);
}

export function EnvSettings({ project }: { project: HostingProject }): React.JSX.Element {
  const { go, project: page } = useNav();
  const [rows, setRows] = useState([blankRow()]);
  const [sensitive, setSensitive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const { facts = {} } = vercel.use((s) => ({ facts: s.env[project.id] }));
  const keys = Object.keys(project.env)
    .filter((key) => key.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (facts[b]?.at ?? 0) - (facts[a]?.at ?? 0));
  const live = project.deployments.find(({ id }) => id === project.productionId);

  return (
    <>
      <div>
        <h2 className='text-xl font-semibold tracking-[-0.02em]'>Environment Variables</h2>
        <p className='mt-1 leading-6 text-(--muted)'>
          In order to provide your Deployment with Environment Variables at Build and Runtime, you may enter
          them right here, for the Environment of your choice. Changes only apply to new Deployments.
        </p>
      </div>
      <ProjectConnect project={project} />
      {changed && (
        <Note
          action={
            live && (
              <Button
                size='small'
                onClick={() => {
                  setChanged(false);
                  launch(
                    service('web').deploy(project.id, live.message, {
                      redeployOf: live.id,
                      target: 'production'
                    })
                  );
                  go(page(project, 'deployments'));
                }}
              >
                Redeploy
              </Button>
            )
          }
        >
          A new Deployment is needed for your changes to take effect.
        </Note>
      )}
      <Card className='p-5'>
        <div className='mb-5 flex items-center justify-between gap-4 border-b border-(--edge) pb-5'>
          <div>
            <h3 className='font-medium'>Sensitive</h3>
            <p className='mt-1 leading-5 text-(--muted)'>The value cannot be read again after it is saved.</p>
          </div>
          <span className='flex items-center gap-2 text-(--muted)'>
            {sensitive ? 'Enabled' : 'Disabled'}
            <Switch label='Sensitive' on={sensitive} onChange={setSensitive} />
          </span>
        </div>
        <EnvRows
          rows={rows}
          onChange={(next) => {
            setError(null);
            setRows(next);
          }}
          footer={
            <Button
              onClick={() => {
                const list = filled(rows).map(({ key, value }) => ({ key: key.trim(), value }));
                const problem = list.length
                  ? rowsProblem(rows, Object.keys(project.env))
                  : 'The name of your Environment Variable is required.';
                setError(problem);
                if (problem) return;
                save(project, list, sensitive);
                setRows([blankRow()]);
                setChanged(true);
                toast('Added Environment Variable successfully');
              }}
            >
              Save
            </Button>
          }
        />
        {error && (
          <Note kind='error' className='mt-4'>
            {error}
          </Note>
        )}
      </Card>
      {Object.keys(project.env).length > 3 && (
        <Input
          type='search'
          value={query}
          before={<Search size={15} />}
          placeholder='Search…'
          aria-label='Search variables'
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      {keys.length ? (
        <Card>
          <ul>
            {keys.map((key) => {
              const secret = facts[key]?.sensitive;
              const open = shown.has(key);
              return (
                <li
                  key={key}
                  className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 not-first:border-t not-first:border-(--edge) @3xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_110px_32px]'
                >
                  <span className='min-w-0'>
                    <span className='flex items-center gap-2'>
                      <span className='truncate font-[family-name:var(--mono)] text-[13px] font-medium'>
                        {key}
                      </span>
                      {secret && <Pill>Sensitive</Pill>}
                    </span>
                    <span className='text-[13px] text-(--muted)'>All Environments</span>
                  </span>
                  <span className='order-3 col-span-2 flex min-w-0 items-center gap-1.5 @3xl:order-none @3xl:col-span-1'>
                    {secret ? (
                      <span className='text-[13px] text-(--muted)'>Hidden</span>
                    ) : (
                      <>
                        <IconButton
                          label={open ? `Hide ${key}` : `Show ${key}`}
                          onClick={() => {
                            const next = new Set(shown);
                            if (!next.delete(key)) next.add(key);
                            setShown(next);
                          }}
                        >
                          {open ? <EyeOff size={15} /> : <Eye size={15} />}
                        </IconButton>
                        <span className='min-w-0 font-[family-name:var(--mono)] text-[13px] break-all'>
                          {open ? project.env[key] || '(empty)' : '•••••••••••••••'}
                        </span>
                      </>
                    )}
                  </span>
                  <span className='hidden text-[13px] text-(--muted) @3xl:block'>
                    {facts[key] && (
                      <>
                        Added <RelativeTime at={facts[key].at} />
                      </>
                    )}
                  </span>
                  <Dropdown
                    label={`Actions for ${key}`}
                    trigger={
                      <IconButton label={`Actions for ${key}`}>
                        <MoreHorizontal size={16} />
                      </IconButton>
                    }
                    items={[
                      {
                        label: 'Edit',
                        onSelect: () => setEditing({ key, value: secret ? '' : project.env[key] })
                      },
                      !secret && {
                        label: 'Copy Value',
                        onSelect: () =>
                          void copyText(project.env[key]).then(() => toast('Copied to clipboard'))
                      },
                      { label: 'Remove', danger: true, onSelect: () => setRemoving(key) }
                    ]}
                  />
                </li>
              );
            })}
          </ul>
        </Card>
      ) : (
        <Empty
          icon={<KeyRound size={22} />}
          title={query ? 'No Results Found' : 'No Environment Variables Added'}
        >
          {query
            ? 'No variable has this in its name.'
            : 'Add keys and settings your code reads from process.env.'}
        </Empty>
      )}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title='Edit Environment Variable'
        action='Save'
        onAction={() => {
          if (!editing) return;
          save(project, [editing], false);
          setEditing(null);
          setChanged(true);
        }}
      >
        <Field label={<code className='font-[family-name:var(--mono)]'>{editing?.key}</code>}>
          {({ invalid: _, ...props }) => (
            <Input
              {...props}
              mono
              autoFocus
              autoComplete='off'
              value={editing?.value ?? ''}
              placeholder='New value'
              onChange={(event) => editing && setEditing({ ...editing, value: event.target.value })}
            />
          )}
        </Field>
      </Modal>
      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title='Remove Environment Variable'
        text={`${removing} will be missing in new Deployments. Running ones keep it.`}
        action='Remove'
        look='danger'
        onAction={() => {
          if (removing) forget(project, removing);
          setRemoving(null);
          setChanged(true);
        }}
      />
    </>
  );
}
