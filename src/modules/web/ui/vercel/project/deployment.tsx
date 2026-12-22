import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { ChevronRight, ExternalLink, File, Folder, Search, SquareFunction } from 'lucide-react';
import { vfs } from '@/kernel/vfs';
import { openUrl } from '@/os/api';
import { CodeBlock } from '@/ui/code-block';
import { toLanguage } from '@/ui/code-language';
import { bytes, RelativeTime } from '@/ui/format';
import { SourceTree } from '../../../engine';
import { letAgent } from '../agent';
import { BuildLog } from '../kit/build-log';
import { Button, Input, ring } from '../kit/controls';
import { DeploymentMenu, Origin } from '../kit/deployment-row';
import { Orb } from '../kit/marks';
import { SitePreview } from '../kit/preview';
import { BuildTime, shortId, Status, statusOf } from '../kit/status';
import { Card, CopyIcon, Empty, Note, Pill, Skeleton } from '../kit/surface';
import { useNav } from '../nav';
import type { ReactNode } from 'react';
import type { Deployment, HostingProject } from '@/contracts/web';

export type DeploymentTab = 'deployment' | 'resources' | 'source';

const Fact = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <div className='min-w-0'>
    <dt className='text-[13px] text-(--muted)'>{label}</dt>
    <dd className='mt-1.5 min-w-0'>{children}</dd>
  </div>
);

function Details({
  project,
  deployment
}: {
  project: HostingProject;
  deployment: Deployment;
}): React.JSX.Element {
  const { scope } = useNav();
  const status = statusOf(deployment);
  const isLive = project.productionId === deployment.id;
  const hosts = [
    ...(isLive
      ? [...project.domains.filter((d) => !d.redirect).map(({ name }) => name), project.defaultHost]
      : []),
    ...(deployment.host ? [deployment.host] : [])
  ];
  return (
    <div className='grid gap-5'>
      <Card className='overflow-hidden'>
        <header className='flex items-center gap-2 border-b border-(--edge) py-2.5 pr-2.5 pl-4 @3xl:pl-5'>
          <h2 className='mr-auto font-medium'>Deployment Details</h2>
          {status === 'Ready' && deployment.host && (
            <Button
              size='small'
              icon={<ExternalLink size={14} />}
              onClick={() => openUrl(`https://${deployment.host}`, { newTab: true })}
            >
              Visit
            </Button>
          )}
          <DeploymentMenu project={project} deployment={deployment} />
        </header>
        <div className='grid gap-6 p-4 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] @3xl:p-5'>
          {status === 'Ready' && deployment.host ? (
            <SitePreview
              projectId={project.id}
              host={deployment.host}
              onOpen={() => openUrl(`https://${deployment.host}`, { newTab: true })}
            />
          ) : (
            <div className='grid aspect-[16/10] place-items-center rounded-lg bg-(--hover) px-6 text-center text-(--muted)'>
              {status === 'Error' || status === 'Canceled'
                ? 'This build produced nothing to show.'
                : 'The preview appears when the build is ready.'}
            </div>
          )}
          <dl className='grid content-start gap-5'>
            <div className='grid grid-cols-2 gap-x-4 gap-y-5 @lg:grid-cols-4 @3xl:grid-cols-2 @5xl:grid-cols-4'>
              <Fact label='Created'>
                <span className='flex min-w-0 items-center gap-1.5'>
                  <Orb seed={scope.account.id} src={scope.account.avatarUrl} size={16} />
                  <span className='truncate'>
                    <RelativeTime at={deployment.createdAt} style='long' />
                  </span>
                </span>
              </Fact>
              <Fact label='Status'>
                <Status deployment={deployment} />
              </Fact>
              <Fact label='Duration'>
                <BuildTime deployment={deployment} />
              </Fact>
              <Fact label='Environment'>
                <span className='flex flex-wrap items-center gap-1.5'>
                  {deployment.target === 'preview' ? 'Preview' : 'Production'}
                  {isLive && <Pill tone='blue'>Current</Pill>}
                </span>
              </Fact>
            </div>
            {hosts.length > 0 && (
              <Fact label='Domains'>
                <ul className='space-y-1'>
                  {hosts.map((host) => (
                    <li key={host} className='flex min-w-0 items-center gap-1'>
                      <button
                        type='button'
                        onClick={() => openUrl(`https://${host}`, { newTab: true })}
                        className={cn(ring, 'truncate rounded-sm font-medium hover:underline')}
                      >
                        {host}
                      </button>
                      <CopyIcon text={`https://${host}`} label={`Copy ${host}`} />
                    </li>
                  ))}
                </ul>
              </Fact>
            )}
            <Fact label='Source'>
              <Origin deployment={deployment} />
            </Fact>
          </dl>
        </div>
      </Card>
      {deployment.error && status === 'Error' && (
        <Note
          kind='error'
          action={
            <Button
              size='small'
              onClick={() => letAgent(project.id, 'The build fails. Fix it and put it online.')}
            >
              Fix with v0
            </Button>
          }
        >
          {deployment.error}
        </Note>
      )}
      <BuildLog key={deployment.id} deployment={deployment} open={status !== 'Ready'} />
    </div>
  );
}

const KINDS = [
  ['All', /./],
  ['HTML', /\.html?$/],
  ['JS', /\.m?js$/],
  ['CSS', /\.css$/],
  ['Media', /\.(png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|mp3|woff2?|ttf|otf)$/i],
  ['Misc', /(?<!\.(html?|m?js|css|png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|mp3|woff2?|ttf|otf))$/i]
] as const;

function useTree(volume: string | undefined): SourceTree | null | undefined {
  const [found, setFound] = useState<{ volume: string; tree: SourceTree | null }>();
  useEffect(() => {
    if (!volume) return;
    let alive = true;
    const done = (tree: SourceTree | null): void => {
      if (alive) setFound({ volume, tree });
    };
    SourceTree.load(volume, '/').then(
      (tree) => done(tree.files.size ? tree : null),
      () => done(null)
    );
    return () => {
      alive = false;
    };
  }, [volume]);
  if (!volume) return null;
  return found?.volume === volume ? found.tree : undefined;
}

function Resources({ deployment }: { deployment: Deployment }): React.JSX.Element {
  const tree = useTree(statusOf(deployment) === 'Ready' ? deployment.volume : undefined);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('All');
  const [most, setMost] = useState(30);
  const wanted = query.trim().toLowerCase();
  const functions = (deployment.output?.functions ?? []).filter((path) =>
    path.toLowerCase().includes(wanted)
  );
  if (tree === undefined) return <Skeleton className='h-72 rounded-xl' />;
  if (!tree)
    return (
      <Empty icon={<File size={24} />} title='No Resources'>
        This deployment has no output.
      </Empty>
    );
  const match = KINDS.find(([name]) => name === kind)![1];
  const files = tree
    .paths()
    .filter(
      (path) => !path.startsWith('/_functions/') && match.test(path) && path.toLowerCase().includes(wanted)
    );
  const visit = (path: string): void =>
    openUrl(`https://${deployment.host}${path.replace(/\/index\.html$/, '/')}`, { newTab: true });
  const row =
    'flex h-10 w-full items-center gap-3 rounded-md px-3 text-left font-[family-name:var(--mono)] text-[13px] odd:bg-(--page) hover:bg-(--hover)';
  return (
    <div className='grid gap-5'>
      <Input
        type='search'
        size='large'
        className='text-sm!'
        value={query}
        before={<Search size={16} />}
        placeholder='Search resources…'
        aria-label='Search resources'
        onChange={(event) => setQuery(event.target.value)}
      />
      <Card className='p-4'>
        <h2 className='px-2 pb-3 font-medium'>
          Functions <span className='text-(--muted)'>{functions.length}</span>
        </h2>
        {functions.map((path) => (
          <button key={path} type='button' className={cn(ring, row)} onClick={() => visit(path)}>
            <SquareFunction size={16} className='shrink-0 text-(--muted)' />
            <span className='min-w-0 flex-1 truncate'>{path}</span>
            <Pill>IAD1</Pill>
            <span className='hidden font-[family-name:var(--font)] text-(--muted) @lg:inline'>Node.js</span>
          </button>
        ))}
        {!functions.length && <p className='px-2 pb-2 text-(--muted)'>This deployment has no functions.</p>}
      </Card>
      <Card className='p-4'>
        <div className='flex flex-wrap items-center justify-between gap-3 px-2 pb-3'>
          <h2 className='font-medium'>
            Static Assets <span className='text-(--muted)'>{files.length}</span>
          </h2>
          <div className='flex max-w-full overflow-x-auto rounded-md p-1 shadow-[0_0_0_1px_var(--edge)]'>
            {KINDS.map(([name]) => (
              <button
                key={name}
                type='button'
                aria-pressed={kind === name}
                onClick={() => setKind(name)}
                className={cn(
                  ring,
                  'h-7 rounded px-2.5 text-[13px]',
                  kind === name ? 'bg-(--fill)' : 'text-(--muted)'
                )}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
        {files.slice(0, most).map((path) => (
          <button key={path} type='button' className={cn(ring, row)} onClick={() => visit(path)}>
            <File size={16} className='shrink-0 text-(--muted)' />
            <span className='min-w-0 flex-1 truncate'>{path}</span>
            <span className='shrink-0 font-[family-name:var(--font)] text-(--muted)'>
              {bytes(tree.size(path))}
            </span>
          </button>
        ))}
        {!files.length && <p className='px-2 pb-2 text-(--muted)'>No files match.</p>}
        {files.length > most && (
          <div className='mt-3 text-center'>
            <Button look='secondary' className='rounded-full!' onClick={() => setMost(most + 60)}>
              Show More
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

const TEXT =
  /\.(m?[jt]sx?|c[jt]s|json|css|scss|html?|mdx?|txt|svg|ya?ml|toml|xml|env.*|gitignore|py|sh|vue|svelte|astro)$/i;

function Source({ deployment }: { deployment: Deployment }): React.JSX.Element {
  const volume = deployment.sourceVolume;
  const tree = useTree(volume);
  const [chosen, setChosen] = useState<string>();
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const paths = useMemo(() => tree?.paths() ?? [], [tree]);
  const path =
    chosen ?? paths.find((p) => /^\/(src\/)?(app\/page|index|pages\/index|main)\./.test(p)) ?? paths[0];
  const [picture, setPicture] = useState<{ path: string; url: string }>();
  const isPicture = !!path && /\.(png|jpe?g|gif|webp|avif|ico)$/i.test(path);

  useEffect(() => {
    if (!volume || !path || !isPicture) return;
    let url = '';
    let alive = true;
    void vfs.read(volume, path).then((data) => {
      if (!alive) return;
      url = URL.createObjectURL(new Blob([data.slice()]));
      setPicture({ path, url });
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [volume, path, isPicture]);

  if (tree === undefined) return <Skeleton className='h-96 rounded-xl' />;
  if (!tree || !path)
    return (
      <Empty icon={<File size={24} />} title='No Source'>
        The source of this deployment is not stored any more.
      </Empty>
    );

  const rows: { path: string; name: string; depth: number; folder: boolean }[] = [];
  const seen = new Set<string>();
  const sorted = [...paths].sort((a, b) => {
    const [x, y] = [a.split('/'), b.split('/')];
    for (let i = 0; i < Math.min(x.length, y.length); i++)
      if (x[i] !== y[i]) {
        const [xf, yf] = [i < x.length - 1, i < y.length - 1];
        return xf === yf ? x[i].localeCompare(y[i]) : xf ? -1 : 1;
      }
    return x.length - y.length;
  });
  for (const file of sorted) {
    const parts = file.split('/').slice(1);
    const parents = parts.slice(0, -1).map((_, i) => `/${parts.slice(0, i + 1).join('/')}`);
    parents.forEach((folder, i) => {
      if (seen.has(folder) || parents.slice(0, i).some((up) => closed.has(up))) return;
      seen.add(folder);
      rows.push({ path: folder, name: parts[i], depth: i, folder: true });
    });
    if (!parents.some((up) => closed.has(up)))
      rows.push({ path: file, name: parts.at(-1)!, depth: parts.length - 1, folder: false });
  }
  const text = TEXT.test(path) ? tree.text(path) : undefined;
  return (
    <Card className='overflow-hidden @3xl:grid @3xl:grid-cols-[260px_minmax(0,1fr)]'>
      <ul className='max-h-60 overflow-auto border-b border-(--edge) p-2 @3xl:max-h-[640px] @3xl:border-r @3xl:border-b-0'>
        {rows.map((row) => (
          <li key={row.path}>
            <button
              type='button'
              aria-expanded={row.folder ? !closed.has(row.path) : undefined}
              aria-current={row.path === path || undefined}
              style={{ paddingLeft: 8 + row.depth * 16 }}
              onClick={() => {
                if (!row.folder) return setChosen(row.path);
                const next = new Set(closed);
                if (!next.delete(row.path)) next.add(row.path);
                setClosed(next);
              }}
              className={cn(
                ring,
                'flex h-8 w-full items-center gap-2 rounded-md pr-2 text-left text-[13px]',
                row.path === path ? 'bg-(--chosen)' : 'hover:bg-(--hover)'
              )}
            >
              {row.folder ? (
                <>
                  <ChevronRight size={14} className={cn('shrink-0', !closed.has(row.path) && 'rotate-90')} />
                  <Folder size={14} className='shrink-0 text-(--muted)' />
                </>
              ) : (
                <File size={14} className='ml-[22px] shrink-0 text-(--muted)' />
              )}
              <span className='truncate'>{row.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className='min-w-0'>
        <p className='flex h-11 items-center gap-2 border-b border-(--edge) px-4 font-[family-name:var(--mono)] text-[13px]'>
          <span className='min-w-0 truncate'>{path.slice(1)}</span>
          <span className='ml-auto shrink-0 text-(--muted)'>{bytes(tree.size(path))}</span>
          {text !== undefined && <CopyIcon text={text} label='Copy file' />}
        </p>
        <div className='max-h-[596px] overflow-auto'>
          {text !== undefined ? (
            <CodeBlock
              code={text}
              language={toLanguage(path.split('.').pop())}
              lineNumbers
              className='bg-transparent! p-4 font-[family-name:var(--mono)] text-[13px] leading-5'
            />
          ) : isPicture ? (
            <div className='grid place-items-center p-8'>
              {picture?.path === path && <img src={picture.url} alt={path} className='max-h-96 max-w-full' />}
            </div>
          ) : (
            <p className='px-4 py-10 text-center text-(--muted)'>This file cannot be shown as text.</p>
          )}
        </div>
      </div>
    </Card>
  );
}

export function DeploymentPage({
  project,
  id,
  tab
}: {
  project: HostingProject;
  id: string;
  tab: DeploymentTab;
}): React.JSX.Element {
  const { go, project: page } = useNav();
  const deployment = project.deployments.find((d) => shortId(d.id) === id || d.id === id);
  if (!deployment)
    return (
      <Empty
        icon={<Search size={24} />}
        title='Deployment Not Found'
        action={
          <Button look='secondary' onClick={() => go(page(project, 'deployments'))}>
            View All Deployments
          </Button>
        }
      >
        It was deleted, or the address is wrong.
      </Empty>
    );
  if (tab === 'resources') return <Resources deployment={deployment} />;
  if (tab === 'source') return <Source deployment={deployment} />;
  return <Details project={project} deployment={deployment} />;
}
