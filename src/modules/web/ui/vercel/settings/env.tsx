import { useState } from 'react';
import { Eye, EyeOff, KeyRound, MoreHorizontal, Search } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { RelativeTime } from '@/ui/format';
import { TARGETS, variablesOf } from '../../../engine/env';
import { launch } from '../engine/git';
import { vercel } from '../engine/state';
import { Button, Checkbox, Dropdown, Field, IconButton, Input, Switch } from '../kit/controls';
import { blankRow, EnvRows, filled, rowsProblem } from '../kit/env-rows';
import { Card, Empty, Modal, Note, Pill } from '../kit/surface';
import { useNav } from '../nav';
import { ProjectConnect } from '../new/connect';
import type { EnvTarget, HostingProject } from '@/contracts/web';
import type { Variable } from '../../../engine/env';

function save(
  { id }: HostingProject,
  values: { key: string; value: string }[],
  targets: EnvTarget[],
  sensitive: boolean
): void {
  for (const { key, value } of values) service('web').setEnv(id, { key, value, targets });
  vercel.set((s) => {
    const kept = (s.env[id] ??= {});
    for (const { key } of values)
      kept[key] = { sensitive: sensitive || !!kept[key]?.sensitive, at: clock.now() };
  });
}

const NAME: Record<EnvTarget, string> = {
  production: 'Production',
  preview: 'Preview',
  development: 'Development'
};
const inWords = (targets: EnvTarget[]): string =>
  targets.length === TARGETS.length ? 'All Environments' : targets.map((target) => NAME[target]).join(', ');

function Environments({
  value,
  onChange
}: {
  value: EnvTarget[];
  onChange: (value: EnvTarget[]) => void;
}): React.JSX.Element {
  return (
    <fieldset className='flex flex-wrap gap-x-5 gap-y-2.5'>
      <legend className='mb-2.5 text-[13px] text-(--soft)'>Environments</legend>
      {TARGETS.map((target) => (
        <Checkbox
          key={target}
          checked={value.includes(target)}
          onChange={(on) => onChange(TARGETS.filter((t) => (t === target ? on : value.includes(t))))}
        >
          {NAME[target]}
        </Checkbox>
      ))}
    </fieldset>
  );
}

export function EnvSettings({ project }: { project: HostingProject }): React.JSX.Element {
  const { go, project: page } = useNav();
  const [rows, setRows] = useState([blankRow()]);
  const [sensitive, setSensitive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [targets, setTargets] = useState(TARGETS);
  /** `was`: the environments the variable had when the dialog opened. */
  const [editing, setEditing] = useState<(Variable & { was: EnvTarget[]; hidden: boolean }) | null>(null);
  const [removing, setRemoving] = useState<Variable | null>(null);
  const { facts = {} } = vercel.use((s) => ({ facts: s.env[project.id] }));
  const all = variablesOf(project);
  const found = all
    .filter(({ key }) => key.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (facts[b.key]?.at ?? 0) - (facts[a.key]?.at ?? 0));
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
        <div className='mb-5'>
          <Environments
            value={targets}
            onChange={(next) => {
              setError(null);
              setTargets(next);
            }}
          />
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
                  ? targets.length
                    ? rowsProblem(
                        rows,
                        all.filter((v) => v.targets.some((t) => targets.includes(t))).map(({ key }) => key),
                        targets
                      )
                    : 'Choose at least one Environment.'
                  : 'The name of your Environment Variable is required.';
                setError(problem);
                if (problem) return;
                save(project, list, targets, sensitive);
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
      {all.length > 3 && (
        <Input
          type='search'
          value={query}
          before={<Search size={15} />}
          placeholder='Search…'
          aria-label='Search variables'
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      {found.length ? (
        <Card>
          <ul>
            {found.map((variable) => {
              const { key, value } = variable;
              const id = `${key}:${variable.targets.join()}`;
              const secret = facts[key]?.sensitive;
              const open = shown.has(id);
              return (
                <li
                  key={id}
                  className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 not-first:border-t not-first:border-(--edge) @3xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_110px_32px]'
                >
                  <span className='min-w-0'>
                    <span className='flex items-center gap-2'>
                      <span className='truncate font-[family-name:var(--mono)] text-[13px] font-medium'>
                        {key}
                      </span>
                      {secret && <Pill>Sensitive</Pill>}
                    </span>
                    <span className='text-[13px] text-(--muted)'>{inWords(variable.targets)}</span>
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
                            if (!next.delete(id)) next.add(id);
                            setShown(next);
                          }}
                        >
                          {open ? <EyeOff size={15} /> : <Eye size={15} />}
                        </IconButton>
                        <span className='min-w-0 font-[family-name:var(--mono)] text-[13px] break-all'>
                          {open ? value || '(empty)' : '•••••••••••••••'}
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
                        onSelect: () =>
                          setEditing({
                            ...variable,
                            was: variable.targets,
                            value: secret ? '' : value,
                            hidden: !!secret
                          })
                      },
                      !secret && {
                        label: 'Copy Value',
                        onSelect: () => void copyText(value).then(() => toast('Copied to clipboard'))
                      },
                      { label: 'Remove', danger: true, onSelect: () => setRemoving(variable) }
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
        disabled={!editing?.targets.length}
        onAction={() => {
          if (!editing) return;
          const { key, value, was, hidden } = editing;
          const kept =
            hidden && !value
              ? (all.find((v) => v.key === key && v.targets[0] === was[0])?.value ?? '')
              : value;
          const left = was.filter((target) => !editing.targets.includes(target));
          if (left.length) service('web').setEnv(project.id, { key, targets: left });
          save(project, [{ key, value: kept }], editing.targets, false);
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
              placeholder={editing?.hidden ? 'Leave empty to keep the value' : 'New value'}
              onChange={(event) => editing && setEditing({ ...editing, value: event.target.value })}
            />
          )}
        </Field>
        {editing && (
          <div className='mt-5'>
            <Environments
              value={editing.targets}
              onChange={(next) => setEditing({ ...editing, targets: next })}
            />
          </div>
        )}
      </Modal>
      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title='Remove Environment Variable'
        text={
          removing &&
          `${removing.key} will be missing in new Deployments (${inWords(removing.targets)}). Running ones keep it.`
        }
        action='Remove'
        look='danger'
        onAction={() => {
          if (removing) {
            const { key, targets: gone } = removing;
            service('web').setEnv(project.id, { key, targets: gone });
            if (!all.some((v) => v.key === key && v.targets.join() !== gone.join()))
              vercel.set((s) => void delete s.env[project.id]?.[key]);
          }
          setRemoving(null);
          setChanged(true);
        }}
      />
    </>
  );
}
