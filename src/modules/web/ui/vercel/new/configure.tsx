import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { ChevronRight, Folder, GitBranch } from 'lucide-react';
import { service } from '@/kernel/services';
import { needsOf, setAuto, siteOf } from '@/world/connect';
import { detectFramework, SourceTree, useProjects } from '../../../engine';
import { deployNow, launch, linkRepo } from '../engine/git';
import { vercel } from '../engine/state';
import { TEMPLATES } from '../templates';
import { Button, Field, Input, ring, Select, Switch } from '../kit/controls';
import { blankRow, EnvRows, filled, rowsProblem } from '../kit/env-rows';
import { FrameworkIcon, GitHubMark } from '../kit/marks';
import { Modal, Note, Skeleton } from '../kit/surface';
import { useNav } from '../nav';
import { fillIn } from './connect';
import { NewFrame } from './index';
import type { Source } from '../engine/sources';
import type { ReactNode } from 'react';

export const sourceQuery = ({ volume, root, name, repo, from }: Source): string =>
  new URLSearchParams({
    volume,
    root,
    name,
    ...(repo && { repo: repo.fullName, branch: repo.branch }),
    ...(from && { from })
  }).toString();

/** Those the build machine can build. */
export const PRESETS = ['Next.js', 'Vite', 'Create React App', 'Other'];

function Fold({
  title,
  children,
  open
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
}): React.JSX.Element {
  return (
    <details open={open} className='group rounded-lg shadow-[0_0_0_1px_var(--edge)]'>
      <summary
        className={cn(
          ring,
          'flex h-12 cursor-pointer list-none items-center gap-2 rounded-lg px-4 font-medium [&::-webkit-details-marker]:hidden'
        )}
      >
        <ChevronRight size={16} className='text-(--muted) transition-transform group-open:rotate-90' />
        {title}
      </summary>
      <div className='border-t border-(--edge) p-4'>{children}</div>
    </details>
  );
}

function RootPicker({
  tree,
  value,
  open,
  onClose,
  onPick
}: {
  tree: SourceTree;
  value: string;
  open: boolean;
  onClose: () => void;
  onPick: (root: string) => void;
}): React.JSX.Element {
  const [chosen, setChosen] = useState(value);
  const folders = useMemo(() => {
    const all = new Set(['/']);
    for (const path of tree.paths()) {
      const parts = path.split('/').slice(1, -1);
      parts.slice(0, 3).forEach((_, i) => all.add(`/${parts.slice(0, i + 1).join('/')}`));
    }
    return [...all].filter((path) => !/\/(\.|node_modules)/.test(path)).sort();
  }, [tree]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title='Root Directory'
      text='Select the directory where your source code is located. To deploy a monorepo, create a separate project for each directory.'
      action='Continue'
      onAction={() => {
        onPick(chosen);
        onClose();
      }}
    >
      <ul className='max-h-72 overflow-y-auto rounded-lg shadow-[0_0_0_1px_var(--edge)]'>
        {folders.map((path) => {
          const depth = path === '/' ? 0 : path.split('/').length - 1;
          return (
            <li key={path} className='not-first:border-t not-first:border-(--edge)'>
              <label
                className='flex h-10 cursor-pointer items-center gap-2.5 px-3'
                style={{ paddingLeft: 12 + depth * 20 }}
              >
                <input
                  type='radio'
                  name='root'
                  checked={chosen === path}
                  onChange={() => setChosen(path)}
                  className='accent-(--ink)'
                />
                <Folder size={16} className='text-(--muted)' />
                {path === '/' ? './' : path.split('/').pop()}
              </label>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

export function Configure({ source, ask }: { source: Source; ask: string | null }): React.JSX.Element {
  const { go, scope } = useNav();
  const projects = useProjects();
  const hints = useMemo(() => TEMPLATES.flatMap(({ env }) => env), []);
  const asked = (ask?.split(',') ?? []).filter(Boolean);
  const [name, setName] = useState(source.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-'));
  const [root, setRoot] = useState(source.root);
  const [preset, setPreset] = useState<string>();
  const [whole, setWhole] = useState<SourceTree | null>();
  const [rows, setRows] = useState(() =>
    asked.length
      ? asked.map((key) => ({ key, value: hints.find((h) => h.key === key)?.fallback ?? '' }))
      : [blankRow()]
  );
  /** Variables its code reads. Known services hand out their own if the player wants. */
  const [fill, setFill] = useState(true);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void SourceTree.load(source.volume, '/').then(
      (tree) => alive && setWhole(tree.files.size ? tree : null),
      () => alive && setWhole(null)
    );
    return () => {
      alive = false;
    };
  }, [source.volume]);
  const tree = useMemo(() => {
    return whole && root !== '/' ? new SourceTree(whole.below(root)) : whole;
  }, [whole, root]);
  const needs = useMemo(() => {
    const files = new Map(tree?.paths().map((path) => [path, tree.text(path) ?? '']));
    return tree ? needsOf(siteOf('', name, files)) : [];
    // The name only labels what is made later.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree]);
  const names = needs.flatMap(({ keys }) => keys.map((key) => key.name));
  const known = needs.filter(({ own }) => !own);
  // The names stand in the form already; only the values are missing.
  const [listed, setListed] = useState<SourceTree | null>();
  if (tree && listed !== tree) {
    setListed(tree);
    const there = new Set(rows.map(({ key }) => key));
    const more = names.filter((key) => !there.has(key));
    if (more.length)
      setRows([...rows.filter(({ key, value }) => key || value), ...more.map((key) => ({ key, value: '' }))]);
  }
  const detected = tree ? detectFramework(tree) : undefined;
  const framework = tree && preset ? detectFramework(tree, preset) : detected;
  const taken = projects.some((p) => p.name === name);
  const same = projects.find((p) => p.volume === source.volume && p.root === root);

  const deploy = async (): Promise<void> => {
    const problem = !name
      ? 'Your project needs a name.'
      : taken
        ? `Project “${name}” already exists, please use a new name.`
        : rowsProblem(rows);
    setError(problem);
    if (problem) return;
    setBusy(true);
    const web = service('web');
    const project = web.createProject({ name, volume: source.volume, root, framework: preset ?? 'auto' });
    const variables = filled(rows).filter(({ value }) => value);
    if (variables.length) {
      web.updateProject(project.id, {
        env: Object.fromEntries(variables.map(({ key, value }) => [key.trim(), value]))
      });
      vercel.set((s) => {
        s.env[project.id] = Object.fromEntries(
          variables.map(({ key }) => [key.trim(), { sensitive: false, at: project.createdAt }])
        );
      });
    }
    if (source.repo) {
      const failed = await linkRepo(project.id, source.repo.fullName);
      if (failed) {
        await web.removeProject(project.id);
        setBusy(false);
        return setError(failed);
      }
    }
    setAuto(project.id, fill);
    if (fill) await fillIn(project);
    launch(
      deployNow(project.id, source.from?.startsWith('Template') ? 'Initial commit' : 'Uploaded from phone')
    );
    go(`/new/success?project=${project.id}`, { replace: true });
  };

  return (
    <NewFrame onBack={() => go('/new')}>
      <div className='mx-auto max-w-[640px]'>
        <h1 className='text-[32px] leading-10 font-semibold tracking-[-0.04em]'>New Project</h1>
        <div className='mt-6 rounded-lg bg-(--hover) px-4 py-3'>
          <p className='text-[13px] text-(--muted)'>
            {source.repo ? 'Importing from GitHub' : source.from ? 'Copied from' : 'Uploaded files'}
          </p>
          <p className='mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-medium'>
            {source.repo ? (
              <>
                <span className='flex items-center gap-2'>
                  <GitHubMark /> {source.repo.fullName}
                </span>
                <span className='flex items-center gap-1 font-normal text-(--soft)'>
                  <GitBranch size={14} /> {source.repo.branch}
                </span>
              </>
            ) : (
              (source.from ?? source.name)
            )}
            {tree && <span className='font-normal text-(--muted)'>{tree.files.size} files</span>}
          </p>
        </div>
        {whole === null ? (
          <Note kind='error' className='mt-6'>
            These files are not there any more. Import them again.
          </Note>
        ) : (
          <form
            className='mt-6 grid gap-5'
            onSubmit={(event) => {
              event.preventDefault();
              void deploy();
            }}
          >
            <div className='grid gap-4 @lg:grid-cols-2'>
              <Field label='Vercel Team'>
                {() => (
                  <span className='flex h-9 items-center rounded-md bg-(--hover) px-3 text-(--soft) shadow-[0_0_0_1px_var(--edge)]'>
                    {scope.name}
                  </span>
                )}
              </Field>
              <Field label='Project Name'>
                {({ invalid: _, ...props }) => (
                  <Input
                    {...props}
                    value={name}
                    maxLength={48}
                    invalid={taken}
                    onChange={(event) => {
                      setError(null);
                      setName(event.target.value.toLowerCase().replace(/[^a-z0-9._-]+/g, '-'));
                    }}
                  />
                )}
              </Field>
            </div>
            <div className='grid gap-2'>
              <span className='text-[13px] text-(--soft)'>Framework Preset</span>
              {framework ? (
                <Select
                  label='Framework preset'
                  size='large'
                  value={PRESETS.includes(framework.name) ? framework.name : 'Other'}
                  onChange={setPreset}
                  options={PRESETS.map((value) => ({
                    value,
                    label: value,
                    icon: <FrameworkIcon name={value} size={18} />
                  }))}
                />
              ) : (
                <Skeleton className='h-10' />
              )}
              {framework && !PRESETS.includes(framework.name) && (
                <Note kind='warning'>
                  This is a {framework.name} project. The build machines here cannot build it yet: the
                  deployment will stop with an error. Projects with Next.js, Vite or plain files work.
                </Note>
              )}
            </div>
            <div className='grid gap-2'>
              <span className='text-[13px] text-(--soft)'>Root Directory</span>
              <div className='flex gap-2'>
                <span className='flex h-9 min-w-0 flex-1 items-center rounded-md bg-(--hover) px-3 font-[family-name:var(--mono)] text-[13px] shadow-[0_0_0_1px_var(--edge)]'>
                  {root === '/' ? './' : root.slice(1)}
                </span>
                <Button look='secondary' disabled={!whole} onClick={() => setPicking(true)}>
                  Edit
                </Button>
              </div>
            </div>
            <Fold title='Build and Output Settings'>
              <dl className='grid gap-3'>
                {[
                  ['Build Command', framework?.build ?? 'None'],
                  ['Output Directory', framework?.output ?? 'public'],
                  ['Install Command', tree?.has('/package.json') ? 'npm install' : 'None']
                ].map(([label, value]) => (
                  <div key={label} className='flex justify-between gap-4'>
                    <dt className='text-(--muted)'>{label}</dt>
                    <dd className='font-[family-name:var(--mono)] text-[13px]'>{value}</dd>
                  </div>
                ))}
              </dl>
              <p className='mt-4 leading-6 text-(--muted)'>
                Change them in <code>package.json</code> or <code>vercel.json</code> of your code.
              </p>
            </Fold>
            <Fold title='Environment Variables' open={asked.length > 0 || names.length > 0}>
              {names.length > 0 && (
                <p className='mb-4 leading-6'>
                  This project needs {names.length} environment{' '}
                  {names.length === 1 ? 'variable' : 'variables'}.
                </p>
              )}
              {known.length > 0 && (
                <div className='mb-4 flex items-center gap-3 rounded-lg bg-(--hover) p-3'>
                  <span className='min-w-0 flex-1 leading-5'>
                    <b className='block font-medium'>Fill them in for me</b>
                    <span className='text-[13px] text-(--muted)'>
                      Connects {known.map((need) => need.name).join(', ')} from your accounts. Empty fields
                      are filled, yours stay.
                    </span>
                  </span>
                  <Switch on={fill} onChange={setFill} label='Fill them in for me' />
                </div>
              )}
              {asked.map((key) => {
                const hint = hints.find((h) => h.key === key);
                return hint ? (
                  <p key={key} className='mb-3 leading-6 text-(--muted)'>
                    <b className='font-[family-name:var(--mono)] text-[13px] font-medium text-(--ink)'>
                      {key}
                    </b>{' '}
                    {hint.hint}
                  </p>
                ) : null;
              })}
              <EnvRows rows={rows} onChange={setRows} />
            </Fold>
            {same && (
              <Note>
                The project “{same.name}” already builds from this code. A second project gets its own address
                and settings.
              </Note>
            )}
            {error && <Note kind='error'>{error}</Note>}
            <Button type='submit' size='large' busy={busy} disabled={!tree || taken}>
              Deploy
            </Button>
          </form>
        )}
      </div>
      {whole && picking && (
        <RootPicker tree={whole} value={root} open onClose={() => setPicking(false)} onPick={setRoot} />
      )}
    </NewFrame>
  );
}
