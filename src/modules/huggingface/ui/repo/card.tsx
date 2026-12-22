import { useCallback, useEffect, useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { CodeBlock } from '@/ui/code-block';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { Sparkline } from '@/ui/charts';
import { vfsUrl } from '@/ui/media';
import { getHubText, useHub } from '../../data/client';
import { apiOf } from '../../data/api';
import { PROVIDERS, taskOf } from '../../data/facets';
import { splitCard } from '../../engine/card';
import { childKind, childrenOf } from '../../engine/community';
import { dailySeries } from '../../engine/growth';
import { repos } from '../../engine/state';
import { A, btn, Icon, link, mono, Modal, Notice, Offline, soft, useFollow, Waiting, wrap } from '../kit';
import { paramCount, short } from '../format';
import { filesOf, MoreMenu, UseMenu } from './actions';
import prose from '../prose.module.css';
import { Gate } from './gate';
import { encodePath, resolveOf, useTextOf } from './text';
import { MiniViewer } from './viewer';
import type { ReactNode } from 'react';
import type { ListedModel, RepoExtras } from '../../data/api';
import type { IconName } from '../../data/icons';
import type { Relation } from '../../engine/types';
import type { RepoView } from './view';

export const divider = 'my-5 -ml-6 border-t border-gray-100 dark:border-gray-800/70 @max-3xl:ml-0';

/** The rendered README of a repo; relative links and pictures point into the repo. */
export function Readme({ repo, text }: { repo: RepoView; text: string }): React.JSX.Element {
  const follow = useFollow();
  const { type, id, path, record } = repo;
  const volume = record?.volume;
  const resolveUrl = useCallback(
    (url: string, kind: 'image' | 'link'): string => {
      if (/^(https?:|mailto:|data:|\/\/)/i.test(url)) return url;
      if (url.startsWith('#')) return url;
      if (url.startsWith('/')) return `https://huggingface.co${url}`;
      const file = url.replace(/^\.\//, '');
      if (kind === 'image') return volume ? vfsUrl(volume, `/${file}`) : resolveOf(type, id, file);
      return `https://huggingface.co${path}/blob/main/${encodePath(file)}`;
    },
    [type, id, path, volume]
  );
  return (
    <Markdown
      text={splitCard(text).body}
      resolveUrl={resolveUrl}
      onLink={(url) => (follow(url), true)}
      className={cn(prose.code, prose.prose, '@5xl:pr-24 @7xl:pr-[7.5rem]')}
    />
  );
}

export function CardPage({ repo }: { repo: RepoView }): React.JSX.Element {
  const readme = useTextOf(repo.type, repo.id, 'README.md');
  const body = readme.text ? splitCard(readme.text).body.trim() : '';
  const locked = repo.gated && repo.access !== 'granted';
  const dataset = repo.type === 'dataset';
  return (
    <div className={cn(wrap, 'flex flex-col @3xl:grid @3xl:flex-1 @3xl:grid-cols-12 @3xl:gap-6')}>
      <section
        className={cn(
          'relative min-w-0 pt-6 pb-24 break-words',
          dataset ? '@3xl:col-span-8' : '@3xl:col-span-7 @3xl:pt-[42px]'
        )}
      >
        {repo.gated && <Gate repo={repo} />}
        {dataset && !locked && <MiniViewer repo={repo} />}
        {readme.overlay && (
          <Notice className='mb-6'>
            <SimMark provenance='simulated' className='mr-2' />
            This card contains a change from{' '}
            <A to={`${repo.path}/discussions/${readme.overlay.num}`} className={link}>
              pull request #{readme.overlay.num}
            </A>{' '}
            that was merged in this world. The real repository does not have it.
          </Notice>
        )}
        {repo.mine && body && (
          <A
            to={`${repo.path}/edit/main/README.md`}
            className={cn(btn, 'absolute top-8 right-0 z-1 text-sm')}
          >
            <Icon name='edit' className='mr-1.5' />
            {`Edit ${repo.type} card`}
          </A>
        )}
        {readme.loading ? (
          <Waiting rows={6} />
        ) : readme.failed ? (
          <Offline reload={readme.reload} what='this card' />
        ) : body ? (
          <Readme repo={repo} text={readme.text ?? ''} />
        ) : (
          !locked && <NoCard repo={repo} />
        )}
      </section>
      <section
        className={cn(
          'order-first min-w-0 border-gray-100 pt-8 @3xl:order-none @3xl:border-l @3xl:pb-24 @3xl:pl-6',
          dataset ? '@3xl:col-span-4' : '@3xl:col-span-5',
          soft
        )}
      >
        <Sidebar repo={repo} />
      </section>
    </div>
  );
}

function NoCard({ repo }: { repo: RepoView }): React.JSX.Element {
  return (
    <div className='rounded-xl border border-gray-200 px-6 py-10 text-center dark:border-gray-800'>
      <Icon name='org-card' className='mx-auto mb-3 text-3xl text-gray-300 dark:text-gray-700' />
      <h2 className='text-lg font-semibold'>{`No ${repo.type} card`}</h2>
      {repo.mine ? (
        <>
          <p className='mx-auto mt-1 max-w-md text-gray-500'>
            {`Nobody can tell what this ${repo.type} is for, how it was made or whether they may use it. A card is the first thing people look for.`}
          </p>
          <A to={`${repo.path}/new/main?file=README.md`} className={cn(btn, 'mt-4')}>
            {`Create ${repo.type} card`}
          </A>
        </>
      ) : (
        <p className='mt-1 text-gray-500'>
          <A to={`${repo.path}/discussions`} className={link}>
            Contribute a card
          </A>{' '}
          or ask its author for one.
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------- sidebar --------------------------------------------------- */

const graphs = new Map<string, string[]>();
/** The curve next to the downloads is only drawn on the real page, so it is taken from there. */
function useRealGraph(repo: RepoView): string[] {
  const [paths, setPaths] = useState<string[]>(graphs.get(repo.key) ?? []);
  useEffect(() => {
    if (repo.record || repo.type !== 'model' || graphs.has(repo.key)) return;
    let alive = true;
    void getHubText(repo.path).then(({ text }) => {
      const svg = text?.match(/class="model-graph[\s\S]*?<\/svg>/)?.[0] ?? '';
      const found = [...svg.matchAll(/<path[^>]*?\sd="(M[^"]+)"/g)].map(([, d]) => d);
      graphs.set(repo.key, found);
      if (alive) setPaths(found);
    });
    return () => {
      alive = false;
    };
  }, [repo.key, repo.path, repo.record, repo.type]);
  return paths;
}

function Downloads({ repo }: { repo: RepoView }): React.JSX.Element {
  const real = useRealGraph(repo);
  const record = repo.record;
  if (repo.type === 'dataset')
    return (
      <p className='flex items-center text-[.95rem]'>
        <span className='text-gray-500'>Downloads last month</span>
        <span className='mx-3 flex-1 border-b border-dotted border-gray-200 dark:border-gray-800' />
        <span className='font-semibold'>{repo.downloads.toLocaleString('en-US')}</span>
      </p>
    );
  const series = record ? dailySeries(record.growth, 'downloads', 30, clock.now()) : [];
  return (
    <div className='flex justify-between pb-2'>
      <dl>
        <dt className='-mb-1 text-sm text-gray-500'>Downloads last month</dt>
        <dd className='font-semibold'>{repo.downloads ? repo.downloads.toLocaleString('en-US') : '-'}</dd>
        {repo.downloads === 0 && (
          <dd className='text-xs text-gray-400'>{`Downloads are not tracked for this ${repo.type} yet.`}</dd>
        )}
      </dl>
      <div className='h-10 w-[150px] flex-none @5xl:w-[200px]'>
        {series.some((n) => n > 0) && (
          <Sparkline values={series} color='#8956ff' area strokeWidth={2} className='h-full w-full' />
        )}
        {real.length > 0 && (
          <svg
            viewBox='0 0 100 100'
            width='100%'
            height='100%'
            preserveAspectRatio='none'
            className='overflow-visible'
            aria-hidden
          >
            <linearGradient id='hf-downloads' x1='0' y1='0' x2='0' y2='1'>
              <stop offset='0%' stopColor='#8956ff' stopOpacity='0.3' />
              <stop offset='100%' stopColor='#8956ff' stopOpacity='0.05' />
            </linearGradient>
            {real.map((d, i) =>
              d.startsWith('M 0,100') ? (
                <path key={i} d={d} fill='url(#hf-downloads)' />
              ) : (
                <path
                  key={i}
                  d={d}
                  fill='none'
                  stroke='#8956ff'
                  strokeWidth='3'
                  vectorEffect='non-scaling-stroke'
                />
              )
            )}
          </svg>
        )}
      </div>
    </div>
  );
}

const Pair = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <span className='inline-flex h-6 shrink-0 items-center overflow-hidden rounded-lg border border-gray-200 text-sm dark:border-gray-800'>
    <span className='border-r border-gray-200 px-2 text-gray-500 dark:border-gray-800'>{label}</span>
    <span className='px-1.5'>{children}</span>
  </span>
);

const Heading = ({
  icon,
  children,
  id
}: {
  icon: IconName;
  children: ReactNode;
  id?: string;
}): React.JSX.Element => (
  <h2 className='mb-3 flex items-baseline overflow-hidden text-[.95rem] font-semibold whitespace-nowrap text-gray-800 dark:text-gray-200'>
    <Icon name={icon} className='mr-1 self-center' />
    {children}
    {id && <span className={cn(mono, 'ml-1 truncate text-[0.86rem] font-medium')}>{id}</span>}
  </h2>
);

function Weights({ repo }: { repo: RepoView }): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const files = filesOf(repo);
  const gguf = files.filter((path) => path.endsWith('.gguf'));
  const safetensors = files.some((path) => path.endsWith('.safetensors'));
  if (repo.type !== 'model' || (!safetensors && !gguf.length)) return null;
  const types = Object.keys(repo.dtypes);
  const { architecture, contextLength } = repo.record?.inspection ?? {
    architecture: repo.info?.gguf?.architecture,
    contextLength: repo.info?.gguf?.context_length
  };
  return (
    <>
      <div className='flex flex-wrap gap-x-1.5 gap-y-2'>
        <span className='mr-auto flex items-center gap-1.5 text-[.95rem] font-semibold'>
          <Icon name='safetensors' />
          {safetensors ? 'Safetensors' : 'GGUF'}
        </span>
        <span className='flex flex-wrap gap-x-1.5 gap-y-1'>
          {repo.params !== undefined && <Pair label='Model size'>{`${paramCount(repo.params)} params`}</Pair>}
          {types.length > 0 && <Pair label='Tensor type'>{types.join(' · ')}</Pair>}
          {!safetensors && architecture && <Pair label='Architecture'>{architecture}</Pair>}
          {!safetensors && !!contextLength && (
            <Pair label='Context length'>{contextLength.toLocaleString('en-US')}</Pair>
          )}
          {repo.chatTemplate && (
            <button
              type='button'
              onClick={() => setOpen(true)}
              className='inline-flex h-6 cursor-pointer items-center gap-1 rounded-lg border border-gray-200 px-2 text-sm text-gray-500 hover:shadow-inner dark:border-gray-800'
            >
              <Icon name='template' className='text-xs' />
              Chat template
            </button>
          )}
          <A
            to={`${repo.path}/tree/main`}
            className='inline-flex h-6 items-center gap-1 rounded-lg border border-gray-200 px-2 text-sm text-gray-500 hover:shadow-inner dark:border-gray-800'
          >
            <Icon name='files-info' className='text-xs' />
            Files info
          </A>
        </span>
      </div>
      {gguf.length > 0 && <Quantisations repo={repo} files={gguf} />}
      <hr className={divider} />
      <Modal open={open} onClose={() => setOpen(false)} title='Chat template' wide>
        <CodeBlock code={repo.chatTemplate ?? ''} language='jinja2' copy wrap />
      </Modal>
    </>
  );
}

/** GGUF files, by the number of bits their names tell. */
function Quantisations({ repo, files }: { repo: RepoView; files: string[] }): React.JSX.Element {
  const rows = new Map<string, string[]>();
  for (const file of files) {
    const bits = file.match(/(?:^|[-_.])(?:I?Q(\d+)|(?:B?F)(\d+)|int(\d+))/i);
    const key = bits ? `${bits[1] ?? bits[2] ?? bits[3]}-bit` : 'other';
    rows.set(key, [...(rows.get(key) ?? []), file]);
  }
  return (
    <div className='mt-4 space-y-1.5'>
      {[...rows]
        .sort(([a], [b]) => (Number.parseInt(a) || 99) - (Number.parseInt(b) || 99))
        .map(([bits, list]) => (
          <div key={bits} className='flex items-start gap-3 text-sm'>
            <span className='w-14 pt-0.5 font-semibold'>{bits}</span>
            <span className='flex flex-1 flex-wrap gap-1.5'>
              {list.slice(0, 8).map((file) => (
                <A
                  key={file}
                  to={`${repo.path}/blob/main/${encodePath(file)}`}
                  title={file}
                  className={cn(
                    mono,
                    'rounded-lg border border-gray-200 px-2 py-0.5 text-xs hover:shadow-inner dark:border-gray-800'
                  )}
                >
                  {file.match(/(I?Q\d\w*|B?F\d+)\.gguf$/i)?.[1] ?? file.replace(/\.gguf$/, '').slice(-14)}
                </A>
              ))}
            </span>
          </div>
        ))}
    </div>
  );
}

function Providers({ repo }: { repo: RepoView }): React.JSX.Element | null {
  if (repo.type !== 'model') return null;
  const task = taskOf(repo.task);
  const raw = repo.extras?.inferenceProviderMapping;
  const list = (
    Array.isArray(raw)
      ? raw
      : Object.entries(raw ?? {}).map(([provider, entry]) => ({ provider, ...(entry as object) }))
  ).filter((entry) => !('status' in entry) || (entry as { status?: string }).status !== 'staging');
  return (
    <>
      <div className='mb-2 flex items-center text-lg font-semibold'>
        <Icon name='bolt' className='mr-1 -ml-1 text-gray-500' />
        Inference Providers
        <A
          to='/docs/inference-providers'
          className='ml-1.5 rounded-sm bg-blue-500/10 px-1.5 py-0.5 text-[.6rem] leading-tight font-semibold text-blue-700 dark:bg-blue-500/30 dark:text-blue-200'
        >
          NEW
        </A>
      </div>
      {task && (
        <p className='mb-2 flex items-center text-sm text-gray-500'>
          <Icon name={task.icon} className='mr-1' />
          {task.name}
        </p>
      )}
      {list.length ? (
        <>
          <p className='flex flex-wrap gap-1.5'>
            {list.map(({ provider }) => (
              <A
                key={provider}
                to={`/models?inference_provider=${provider}`}
                className='rounded-lg border border-gray-200 px-2 text-sm hover:shadow-inner dark:border-gray-800'
              >
                {PROVIDERS.find(({ id }) => id === provider)?.name ?? provider}
              </A>
            ))}
          </p>
          <p className='mt-2 text-sm text-gray-400'>
            These companies serve the real model. The mirror reads pages; it cannot send prompts to them.
          </p>
        </>
      ) : (
        <p className='rounded-lg bg-linear-to-r from-gray-50 to-transparent py-2 pl-2 text-sm text-gray-400 dark:from-gray-900'>
          {`This model isn't deployed by any Inference Provider.`}
          {repo.record &&
            ' The widget needs an engine that runs models, and there is none in this world yet: load the files yourself on rented hardware.'}
        </p>
      )}
      <hr className={divider} />
    </>
  );
}

const KINDS: { id: Relation | 'drafter'; label: string; of: string; icon: IconName }[] = [
  { id: 'adapter', label: 'Adapters', of: 'Adapter', icon: 'adapter' },
  { id: 'drafter', label: 'Drafters', of: 'Drafter', icon: 'drafter' },
  { id: 'finetune', label: 'Finetunes', of: 'Finetuned', icon: 'finetune' },
  { id: 'merge', label: 'Merges', of: 'Merge', icon: 'merge' },
  { id: 'quantized', label: 'Quantizations', of: 'Quantized', icon: 'quantization' }
];
const dots =
  'flex-1 translate-y-[2.5px] self-center border-b border-dotted border-gray-200 dark:border-gray-800';

function ModelTree({ repo }: { repo: RepoView }): React.JSX.Element | null {
  repos.use();
  const bases = repo.record
    ? repo.meta.baseModels
    : (repo.extras?.baseModels?.models ?? []).map(({ id }) => id);
  const relation = repo.record
    ? childKind(repo.record)
    : (repo.extras?.baseModels?.relation as Relation | undefined);
  const parent = useHub<RepoExtras>(
    bases[0] ? `${apiOf('model', bases[0])}?expand[]=childrenModelCount` : null
  );
  // Ours that build on this one; private ones and those of nobody interested never show.
  const ours = childrenOf(repo.id);
  const count = (kind: Relation | 'drafter'): number =>
    (repo.extras?.childrenModelCount?.[kind] ?? 0) + ours.filter((child) => childKind(child) === kind).length;
  const rows = KINDS.filter(({ id }) => count(id) > 0);
  if (repo.type !== 'model' || (!bases.length && !rows.length)) return null;
  const siblings = parent.data?.childrenModelCount?.[relation ?? 'finetune'];
  const me = KINDS.find(({ id }) => id === relation);
  return (
    <>
      <Heading icon='tree' id={repo.id}>
        Model tree for
      </Heading>
      <div className='flex flex-col pl-1 text-[.95rem] whitespace-nowrap'>
        <div className='flex h-7 items-center justify-between gap-1.5'>
          <span className='font-semibold'>Base model</span>
          <span className={dots} />
          {bases.length ? (
            <A to={`/${bases[0]}`} className={cn(link, mono, 'truncate text-xs')}>
              {bases[0]}
            </A>
          ) : (
            <span className='rounded-full bg-blue-500/10 px-2 text-blue-600 dark:text-blue-500'>
              this model
            </span>
          )}
        </div>
        {bases.length > 0 && (
          <div className='flex h-7 items-center justify-between gap-1.5'>
            <Curve />
            <span className='mr-auto flex items-center font-semibold'>
              <Icon name={me?.icon ?? 'finetune'} className='mr-1 text-gray-400' />
              {me?.of ?? 'Finetuned'}
              {siblings !== undefined && (
                <span className='ml-1 font-normal text-gray-600 dark:text-gray-400'>
                  (
                  <A to={`/models?other=base_model:${relation ?? 'finetune'}:${bases[0]}`} className={link}>
                    {siblings.toLocaleString('en-US')}
                  </A>
                  )
                </span>
              )}
            </span>
            <span className={dots} />
            <span className='rounded-full bg-blue-500/10 px-2 text-blue-600 dark:text-blue-500'>
              this model
            </span>
          </div>
        )}
        <div className={bases.length ? 'pl-6' : ''}>
          {rows.map(({ id, label }, i) => (
            <div key={id} className='relative flex h-7 items-center justify-between gap-1.5'>
              {i < rows.length - 1 && (
                <span className='absolute inset-y-0 left-0 w-px bg-gray-300 dark:bg-gray-700' />
              )}
              <Curve />
              <span className='font-semibold'>{label}</span>
              <span className={dots} />
              <A
                to={`/models?other=base_model:${id}:${repo.id}`}
                className={cn(link, 'text-gray-700 dark:text-gray-300')}
              >
                {`${count(id).toLocaleString('en-US')} model${count(id) === 1 ? '' : 's'}`}
              </A>
            </div>
          ))}
        </div>
      </div>
      <Children ours={ours} />
      <hr className={divider} />
    </>
  );
}

const Curve = (): React.JSX.Element => (
  <span className='relative h-7 w-[19px] flex-none'>
    <span className='absolute -top-0.5 left-0 h-4 w-3.5 rounded-bl-xl border-b border-l border-gray-300 dark:border-gray-700' />
  </span>
);

const Children = ({ ours }: { ours: ReturnType<typeof childrenOf> }): React.JSX.Element | null =>
  ours.length ? (
    <ul className='mt-2 space-y-1 pl-1 text-sm'>
      {ours.slice(0, 5).map((child) => (
        <li key={child.key} className='flex items-center gap-1.5'>
          <A to={`/${child.id}`} className={cn(link, mono, 'truncate text-xs')}>
            {child.id}
          </A>
          <SimMark provenance={child.by} />
        </li>
      ))}
    </ul>
  ) : null;

/** What evaluations say: of real models from the Hub, of ours only what their authors wrote into the card. */
function Results({ repo }: { repo: RepoView }): React.JSX.Element | null {
  const checked = repo.extras?.evalResults ?? [];
  if (repo.type !== 'model' || (!checked.length && !repo.meta.results.length)) return null;
  return (
    <>
      <Heading icon='eval'>Evaluation results</Heading>
      <table className='w-full text-sm'>
        <tbody>
          {checked.map(({ data, verified }, i) => (
            <tr key={i} className={cn('border-t', soft)}>
              <td className='py-1.5 pr-2'>
                <A to={`/datasets/${data?.dataset?.id ?? ''}`} className={link}>
                  {data?.dataset?.id}
                </A>
                {data?.source?.name && (
                  <span className='block text-xs text-gray-400'>{data.source.name}</span>
                )}
              </td>
              <td className='py-1.5 text-right font-semibold'>
                {data?.value}
                {verified && <Icon name='verified' className='ml-1 inline text-green-600' />}
              </td>
            </tr>
          ))}
          {!checked.length &&
            repo.meta.results.map(({ dataset, metric, value }, i) => (
              <tr key={i} className={cn('border-t', soft)}>
                <td className='py-1.5 pr-2'>
                  {metric} on {dataset}
                </td>
                <td className='py-1.5 text-right font-semibold'>
                  {value} <span className='font-normal text-gray-400'>self-reported</span>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      <hr className={divider} />
    </>
  );
}

function SpacesUsing({ repo }: { repo: RepoView }): React.JSX.Element | null {
  const [all, setAll] = useState(false);
  const list = repo.info?.spaces ?? [];
  if (!list.length) return null;
  return (
    <>
      <Heading icon='spaces-color' id={repo.id}>
        Spaces using
      </Heading>
      <nav className='flex flex-wrap gap-x-2.5 gap-y-2'>
        {list.slice(0, all ? 100 : 6).map((id) => (
          <A
            key={id}
            to={`/spaces/${id}`}
            className={cn(
              'max-w-full truncate rounded-lg border px-2 text-sm leading-relaxed text-gray-500 shadow-sm hover:text-gray-800 hover:underline dark:hover:text-gray-200',
              soft
            )}
          >
            {id}
          </A>
        ))}
        {!all && list.length > 6 && (
          <button
            type='button'
            onClick={() => setAll(true)}
            className='cursor-pointer rounded-lg px-2 text-sm text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800'
          >
            {`+ ${list.length - 6} Spaces`}
          </button>
        )}
      </nav>
      <hr className={divider} />
    </>
  );
}

/** Models that say they were trained on this dataset. */
function TrainedOn({ repo }: { repo: RepoView }): React.JSX.Element | null {
  const { data } = useHub<ListedModel[]>(
    repo.type === 'dataset' && !repo.record
      ? `/api/models?filter=dataset:${repo.id}&limit=6&sort=downloads`
      : null
  );
  if (!data?.length) return null;
  return (
    <>
      <Heading icon='models' id={repo.id}>
        Models trained or fine-tuned on
      </Heading>
      <div className='space-y-2'>
        {data.map((item) => (
          <A
            key={item.id}
            to={`/${item.id}`}
            className='block truncate rounded-lg border border-gray-100 bg-linear-to-r from-gray-50 to-white p-2 hover:from-gray-100 dark:border-gray-900 dark:from-gray-900 dark:to-[#0b0f19]'
          >
            <span className={cn(mono, 'text-[.9rem]')}>{item.id}</span>
            <span className='flex items-center gap-1 text-sm text-gray-400'>
              <Icon name='download' className='w-3' />
              {short(item.downloads ?? 0)}
              <Icon name='heart' className='ml-2 w-3' />
              {short(item.likes ?? 0)}
            </span>
          </A>
        ))}
      </div>
      <A
        to={`/models?other=dataset:${repo.id}`}
        className={cn(link, 'mt-3 inline-block text-sm text-gray-500')}
      >
        Browse all
      </A>
    </>
  );
}

export const Sidebar = ({ repo }: { repo: RepoView }): React.JSX.Element => (
  <>
    {repo.type === 'dataset' && (
      <>
        <div className='flex justify-end gap-2'>
          <UseMenu repo={repo} />
          <MoreMenu repo={repo} />
        </div>
        <hr className={divider} />
      </>
    )}
    <Downloads repo={repo} />
    <hr className={divider} />
    <Weights repo={repo} />
    <Providers repo={repo} />
    <ModelTree repo={repo} />
    <Results repo={repo} />
    <SpacesUsing repo={repo} />
    <TrainedOn repo={repo} />
  </>
);
