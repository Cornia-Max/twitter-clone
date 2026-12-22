import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft } from 'lucide-react';
import { DAY } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import web from '@/modules/web/module';
import { mail } from '@/world/comms';
import * as engine from '@/modules/web/engine';
import { DeploymentView, useProjects, useResolution, useRuntimeLogs, useTraffic } from '@/modules/web/engine';
import { NEXT_SITE, STATIC_SITE, VITE_SITE } from '@/modules/web/engine/samples';
import { Bench } from '@/os/bench';
import type { ModuleDef } from '@/contracts/module';
import type { HostingProject } from '@/contracts/web';

type Panel = 'build' | 'runtime' | 'visitors';

const time = (at: number): string => new Date(at).toLocaleTimeString('en-GB');
const STATUS = {
  queued: 'text-neutral-500',
  building: 'text-amber-500',
  ready: 'text-emerald-500',
  error: 'text-red-500',
  superseded: 'text-neutral-500'
};

function BuildPanel({ project }: { project: HostingProject }): React.JSX.Element {
  const [deployment] = project.deployments;
  if (!deployment) return <p>No deployments yet</p>;
  return (
    <>
      <p className='pb-3 font-sans text-sm'>
        {project.name} <span className={STATUS[deployment.status]}>{deployment.status}</span>
      </p>
      {deployment.log.map((l, i) => (
        <p key={i} className='flex gap-3 whitespace-pre-wrap'>
          <span className='shrink-0 text-neutral-400 dark:text-neutral-500'>{time(l.at)}</span>
          <span className='min-w-0 wrap-break-word'>{l.line}</span>
        </p>
      ))}
    </>
  );
}

function RuntimePanel({ projectId }: { projectId: string }): React.JSX.Element {
  const logs = useRuntimeLogs(projectId);
  if (!logs.length) return <p>No requests or errors yet</p>;
  return (
    <>
      {logs.map((l) => (
        <p key={l.id} className='flex gap-3 whitespace-pre-wrap'>
          <span className='shrink-0 text-neutral-400 dark:text-neutral-500'>{time(l.at)}</span>
          <span
            className={cn('min-w-0 wrap-break-word', l.level === 'error' && 'text-red-600 dark:text-red-400')}
          >
            {[l.method, l.path, l.status, l.message].filter(Boolean).join(' ')}
          </span>
        </p>
      ))}
    </>
  );
}

function VisitorsPanel({ projectId }: { projectId: string }): React.JSX.Element {
  const { series, totals } = useTraffic(projectId, 7 * DAY, 28);
  const top = Math.max(1, ...series.map(({ visitors }) => visitors));
  const rows = (counts: Record<string, number> = {}): [string, number][] =>
    Object.entries(counts)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 5);
  return (
    <div className='font-sans text-sm'>
      <p>
        <b className='text-2xl font-semibold tabular-nums'>{totals.visitors.toLocaleString('en-US')}</b>{' '}
        visitors in 7 days, {totals.signups} signups
      </p>
      <div className='flex h-24 items-end gap-0.5 py-3'>
        {series.map(({ at, visitors }) => (
          <span
            key={at}
            className='grow bg-blue-600 dark:bg-blue-500'
            style={{ height: `${Math.max(2, (100 * visitors) / top)}%` }}
          />
        ))}
      </div>
      {[totals.referrers, totals.countries, totals.pages].map((counts, i) => (
        <table key={i} className='mt-3 w-full border-t border-neutral-200 dark:border-neutral-800'>
          <tbody>
            {rows(counts).map(([name, count]) => (
              <tr key={name}>
                <td className='pt-1'>{name}</td>
                <td className='pt-1 text-right tabular-nums'>{count.toLocaleString('en-US')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

/** A small browser over the engine: an address, the page, and what happens behind it. */
function Workbench(): React.JSX.Element {
  const projects = useProjects();
  const [history, setHistory] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [panel, setPanel] = useState<Panel | null>(() =>
    new URLSearchParams(location.search).get('panel') === 'none' ? null : 'build'
  );
  const url =
    history.at(-1) ?? (projects[0] ? `https://${projects[0].defaultHost}/` : 'https://example.com/');
  const resolution = useResolution(url);
  const shown = resolution.kind === 'deployment' ? resolution.projectId : '';
  const project = projects.find(({ id }) => id === shown) ?? projects[0];
  const go = (to: string, replace = false): void =>
    setHistory((h) => [
      ...(replace ? h.slice(0, -1) : h.length ? h : [url]),
      new URL(/^\w+:/.test(to) ? to : `https://${to}`).href
    ]);
  return (
    <div className='flex h-full flex-col bg-white text-sm text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100'>
      <form
        className='flex items-center gap-2 border-b border-neutral-200 px-3 py-2 dark:border-neutral-800'
        onSubmit={(event) => {
          event.preventDefault();
          go(String(new FormData(event.currentTarget).get('url')));
        }}
      >
        <button
          type='button'
          aria-label='Back'
          className='grid size-8 shrink-0 place-items-center rounded-full disabled:opacity-30'
          disabled={history.length < 2}
          onClick={() => setHistory((h) => h.slice(0, -1))}
        >
          <ArrowLeft className='size-4' />
        </button>
        <input
          key={url}
          name='url'
          defaultValue={url}
          aria-label='Address'
          className='h-8 min-w-0 grow rounded-full bg-neutral-100 px-4 outline-offset-0 dark:bg-neutral-900'
        />
        <span className='hidden max-w-60 truncate text-neutral-500 sm:block' data-title>
          {title}
        </span>
      </form>
      <div className='flex min-h-0 grow flex-col sm:flex-row'>
        <div className='min-h-0 min-w-0 grow'>
          {resolution.kind === 'deployment' ? (
            <DeploymentView
              projectId={resolution.projectId}
              url={url}
              onNavigate={(to, options) => go(to, options?.replace)}
              onTitle={setTitle}
              onGo={(delta) => setHistory((h) => (delta < 0 ? h.slice(0, delta) : h))}
            />
          ) : (
            <p className='p-6' data-resolution>
              {resolution.kind}
            </p>
          )}
        </div>
        {project && (
          <section
            className={cn(
              'flex shrink-0 flex-col border-neutral-200 max-sm:border-t sm:border-l dark:border-neutral-800',
              panel && 'max-sm:h-56 sm:w-96'
            )}
          >
            <div className='flex gap-4 px-4 py-2'>
              {(['build', 'runtime', 'visitors'] as const).map((name) => (
                <button
                  key={name}
                  type='button'
                  aria-pressed={panel === name}
                  className={cn(
                    'capitalize',
                    panel === name ? 'underline underline-offset-8' : 'text-neutral-500'
                  )}
                  onClick={() => setPanel(panel === name ? null : name)}
                >
                  {name}
                </button>
              ))}
            </div>
            {panel && (
              <div className='min-h-0 grow overflow-auto px-4 py-2 font-mono text-xs leading-5' data-logs>
                {panel === 'build' && <BuildPanel project={project} />}
                {panel === 'runtime' && <RuntimePanel projectId={project.id} />}
                {panel === 'visitors' && <VisitorsPanel projectId={project.id} />}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

const bench: ModuleDef = {
  id: 'web-bench',
  apps: [{ id: 'web-bench', name: 'Web engine', brand: 'vercel', component: Workbench, preinstalled: true }]
};

const SAMPLES: Record<string, Record<string, string>> = {
  static: STATIC_SITE,
  vite: VITE_SITE,
  next: NEXT_SITE
};

async function seed(): Promise<void> {
  Object.assign(window, { __web: engine, __mails: () => mail.get().items });
  const hosting = service('web');
  const wanted = new URLSearchParams(location.search).get('sample') ?? 'static';
  const volume = `site_${wanted}`;
  if (!SAMPLES[wanted] || hosting.projects().some((project) => project.volume === volume)) return;
  for (const [path, text] of Object.entries(SAMPLES[wanted])) await vfs.write(volume, path, text);
  const project = hosting.createProject({ name: `sample ${wanted}`, volume });
  void hosting.deploy(project.id, 'First deployment');
}

const modules = [bench, web];
export default function Page(): React.JSX.Element {
  return <Bench modules={modules} seed={seed} />;
}
