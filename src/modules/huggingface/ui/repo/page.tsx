import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { openUrl } from '@/os/api';
import { SimMark } from '@/ui/sim-mark';
import { levers } from '@/world/levers';
import { useHub } from '../../data/client';
import { apiOf } from '../../data/api';
import { LICENSES, taskOf } from '../../data/facets';
import { holdOn } from '../../engine/held';
import { useMe } from '../../engine/me';
import { toggleLike } from '../../engine/repos';
import { MAIN } from '../../engine/branches';
import { hub, pathOf, threads } from '../../engine/state';
import { A, Copy, Face, Icon, Offline, Tag, useNav, Waiting, wrap } from '../kit';
import { short } from '../format';
import { NotFound } from '../frame';
import { Locked } from '../locked';
import { toggleFollow } from '../profile';
import { DeployMenu, MoreMenu, UseMenu } from './actions';
import { CardPage } from './card';
import { CommitPage, CommitsPage } from './commits';
import { CommunityPage, ThreadPage } from './community';
import { EditFile, UploadFiles } from './edit';
import { BlobPage, FilesPage, RawPage } from './files';
import { useRevision } from './revision';
import { RepoSettings } from './settings';
import { SpacePage } from './space';
import { ViewerPage } from './viewer';
import { useRepoView } from './view';
import type { ReactNode } from 'react';
import type { RepoType } from '@/contracts/hub';
import type { ApiDiscussionPage } from '../../data/api';
import type { IconName } from '../../data/icons';
import type { RepoView } from './view';

export function RepoPage({
  type,
  id,
  rest
}: {
  type: RepoType;
  id: string;
  rest: string[];
}): React.JSX.Element {
  const { repo, loading, failed, movedTo, reload } = useRepoView(type, id);
  const { navigate } = useNav();
  const tail = rest.map((part) => `/${encodeURIComponent(part)}`).join('');
  useEffect(() => {
    if (movedTo) navigate(movedTo + tail, { replace: true });
  }, [movedTo, tail, navigate]);

  levers.use((s) => s.holds);
  if (holdOn(id.split('/')[0])) return <Locked namespace={id.split('/')[0]} what='this repository' />;
  if (!repo) {
    if (loading) return <Waiting rows={8} className={cn(wrap, 'flex-1 pt-10')} />;
    if (failed) return <Offline reload={reload} what='this repository' />;
    return <NotFound />;
  }
  if (repo.record?.disabled)
    return (
      <main className={cn(wrap, 'flex-1 py-20 text-center')}>
        <Icon name='support' className='mx-auto mb-4 text-5xl text-gray-300 dark:text-gray-700' />
        <h1 className='text-2xl font-semibold'>Access to this repository has been disabled</h1>
        <p className='mx-auto mt-2 max-w-lg text-gray-500'>{repo.record.disabled.reason}</p>
        {repo.record.disabled.noticeUrl && (
          <button
            type='button'
            onClick={() => openUrl(repo.record?.disabled?.noticeUrl ?? '')}
            className='mt-2 text-gray-700 underline dark:text-gray-300'
          >
            {repo.record.disabled.cause === 'court' ? 'Read the order' : 'Read the notice'}
          </button>
        )}
        {repo.mine && (
          <p className='mx-auto mt-4 max-w-lg text-gray-500'>
            {repo.record.disabled.cause === 'copyright' ? (
              <>
                If you believe this is a mistake, you can send a{' '}
                <button
                  type='button'
                  onClick={() => openUrl('https://huggingface.co/private-report?form=counter')}
                  className='underline'
                >
                  counter-notice
                </button>
                .
              </>
            ) : (
              'Write to website@huggingface.co if you think this is a mistake or once you have fixed it.'
            )}
          </p>
        )}
      </main>
    );
  return <Contents view={repo} rest={rest} />;
}

function Contents({ view, rest }: { view: RepoView; rest: string[] }): React.JSX.Element {
  const [what, ...more] = rest;
  const { type } = view;
  const files = /^(tree|blob|resolve|raw|commits|edit|new|upload)$/.test(what ?? '');
  // 'refs/pr/3' is also written with its slashes.
  const words = files && more[0] === 'refs' ? 3 : 1;
  const rev = (files && more.slice(0, words).join('/')) || MAIN;
  const file = more.slice(words).join('/');
  const { repo: found, loading } = useRevision(view, rev);
  const repo = found ?? view;
  if (what === 'raw') return <RawPage repo={repo} path={file} />;
  const tab =
    what === undefined
      ? 'card'
      : ({ discussions: 'community', settings: 'settings', viewer: 'viewer' }[what] ?? 'files');
  let content: ReactNode;
  switch (what) {
    case files && !found ? what : null:
      content = loading ? (
        <Waiting rows={8} className={cn(wrap, 'flex-1 pt-10')} />
      ) : (
        <NotFound text={`404: Invalid rev id: ${rev}`} />
      );
      break;
    case undefined:
      content = type === 'space' ? <SpacePage repo={repo} /> : <CardPage repo={repo} />;
      break;
    case 'tree':
      content = <FilesPage repo={repo} dir={file} />;
      break;
    case 'blob':
    case 'resolve':
      content = <BlobPage key={`${rev}/${file}`} repo={repo} path={file} />;
      break;
    case 'commits':
      content = <CommitsPage repo={repo} path={file || undefined} />;
      break;
    case 'commit':
      content = <CommitPage repo={repo} sha={more[0] ?? ''} />;
      break;
    case 'discussions':
      content = more[0] ? (
        <ThreadPage key={more[0]} repo={repo} num={Number(more[0])} />
      ) : (
        <CommunityPage repo={repo} />
      );
      break;
    case 'edit':
      content = <EditFile key={`${rev}/${file}`} repo={repo} path={file} />;
      break;
    case 'new':
      content = <EditFile key='new' repo={repo} path={null} dir={file} />;
      break;
    case 'upload':
      content = <UploadFiles repo={repo} dir={file} />;
      break;
    case 'settings':
      content = repo.mine ? <RepoSettings repo={repo} /> : <NotFound />;
      break;
    case 'viewer':
      content = type === 'dataset' ? <ViewerPage repo={repo} /> : <NotFound />;
      break;
    default:
      content = <NotFound />;
  }
  return (
    <main className='flex flex-1 flex-col'>
      {type === 'space' ? <SpaceHeader repo={repo} tab={tab} /> : <RepoHeader repo={repo} tab={tab} />}
      {content}
    </main>
  );
}

/** How many threads are open, real ones and those of this world. */
function useOpenThreads(repo: RepoView): number {
  const { data } = useHub<ApiDiscussionPage>(repo.record ? null : `${apiOf(repo.type, repo.id)}/discussions`);
  const { byId } = threads.use();
  const ours = Object.values(byId).filter(
    (thread) => thread.key === repo.key && thread.status === 'open'
  ).length;
  return (
    ours + (data ? (data.count ?? data.discussions.filter(({ status }) => status === 'open').length) : 0)
  );
}

const LABEL: Record<RepoType, string> = { model: 'Model card', dataset: 'Dataset card', space: 'App' };

function Tabs({ repo, tab }: { repo: RepoView; tab: string }): React.JSX.Element {
  const open = useOpenThreads(repo);
  const lfs = repo.record
    ? repo.record.files.some((file) => file.lfs)
    : !!repo.info?.siblings?.some(({ rfilename }) => /\.(safetensors|bin|gguf|parquet)$/.test(rfilename));
  const tabs: { id: string; label: string; to: string; icon: IconName; badge?: ReactNode }[] = [
    { id: 'card', label: LABEL[repo.type], to: '', icon: `${repo.type}s` as const },
    ...(repo.type === 'dataset'
      ? [{ id: 'viewer', label: 'Data Studio', to: '/viewer', icon: 'viewer' as const }]
      : []),
    {
      id: 'files',
      label: repo.type === 'space' ? 'Files' : 'Files and versions',
      to: '/tree/main',
      icon: 'files',
      badge: lfs && repo.type !== 'space' && (
        <span className='ml-1.5 flex items-center rounded-md border border-gray-200 px-1 py-0.5 text-xs leading-none font-semibold @max-2xl:hidden dark:border-gray-800'>
          <Icon name='xet' className='mr-1' />
          Xet
        </span>
      )
    },
    ...(repo.discussionsOff
      ? []
      : [
          {
            id: 'community',
            label: 'Community',
            to: '/discussions',
            icon: 'community' as const,
            badge: open > 0 && (
              <span className='ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-sm bg-black px-1 text-xs leading-none font-normal text-white dark:bg-gray-800 dark:text-gray-200'>
                {open}
              </span>
            )
          }
        ]),
    ...(repo.mine ? [{ id: 'settings', label: 'Settings', to: '/settings', icon: 'settings' as const }] : [])
  ];
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = strip.current;
    const current = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && current)
      row.scrollLeft = current.offsetLeft - row.offsetLeft - (row.clientWidth - current.clientWidth) / 2;
  }, [tab]);
  return (
    <div
      ref={strip}
      className='-mb-px flex h-12 items-center overflow-x-auto overflow-y-hidden [scrollbar-width:none]'
    >
      {tabs.map(({ id, label, to, icon, badge }) => (
        <A
          key={id}
          to={repo.path + to}
          aria-current={tab === id ? 'page' : undefined}
          className={cn(
            'flex h-full items-center border-b-2 px-3.5 whitespace-nowrap',
            tab === id
              ? 'border-gray-700 font-semibold text-gray-800 dark:border-gray-300 dark:text-gray-200'
              : 'border-transparent font-medium text-gray-600 hover:border-gray-200 dark:text-gray-400 dark:hover:border-gray-700'
          )}
        >
          <Icon name={icon} className='mr-1.5 text-gray-400' />
          {label}
          {badge}
        </A>
      ))}
    </div>
  );
}

function LikeButton({ repo }: { repo: RepoView }): React.JSX.Element {
  const me = useMe();
  const { navigate } = useNav();
  const liked = !!hub.use((s) => ({ at: s.likes[repo.key] })).at;
  return (
    <span className='mr-2 inline-flex shrink-0 items-center overflow-hidden rounded-md border border-gray-200 bg-white text-sm leading-none text-gray-500 dark:border-gray-800 dark:bg-[#0b0f19]'>
      <button
        type='button'
        aria-pressed={liked}
        onClick={() => (me ? toggleLike(repo.key) : navigate(`/login?next=${repo.path}`))}
        className='flex cursor-pointer items-center bg-linear-to-t from-red-500/10 to-transparent px-1.5 py-1 font-medium hover:from-red-500/20 dark:from-red-500/15'
      >
        <Icon name={liked ? 'heart-red' : 'heart'} className='mr-1 text-red-500' />
        {liked ? 'Liked' : 'Like'}
      </button>
      <span className='border-l border-gray-200 px-1.5 py-1 dark:border-gray-800'>{short(repo.likes)}</span>
    </span>
  );
}

function FollowOwner({ repo }: { repo: RepoView }): React.JSX.Element | null {
  const me = useMe();
  const { navigate } = useNav();
  const on = !!hub.use((s) => ({ at: s.follows[repo.owner.toLowerCase()] })).at;
  if (repo.mine) return null;
  return (
    <span className='mr-2 inline-flex h-6 items-center overflow-hidden rounded-md border border-gray-200 text-sm whitespace-nowrap text-gray-500 dark:border-gray-800'>
      <button
        type='button'
        aria-pressed={on}
        onClick={() => (me ? toggleFollow(repo.owner) : navigate(`/login?next=${repo.path}`))}
        className='flex h-full max-w-56 cursor-pointer items-center gap-1.5 px-1.5 hover:bg-gray-50 dark:hover:bg-gray-900'
      >
        {on ? 'Following' : 'Follow'}
        <Face src={repo.avatarUrl} name={repo.owner} org={repo.org} size={12} />
        <span className='truncate'>{repo.owner}</span>
      </button>
      {repo.followers !== undefined && (
        <span className='flex h-full items-center border-l border-gray-200 px-1.5 text-gray-400 dark:border-gray-800'>
          {short(repo.followers + (on ? 1 : 0))}
        </span>
      )}
    </span>
  );
}

const Badge = ({ children, title }: { children: ReactNode; title?: string }): React.JSX.Element => (
  <span
    title={title}
    className='mr-2 rounded-md border border-gray-200 px-1.5 text-sm leading-6 font-normal text-gray-500 dark:border-gray-800'
  >
    {children}
  </span>
);

/** Says that it is not the real one any more, and shows the way to it. */
function Original({ repo }: { repo: RepoView }): React.JSX.Element {
  return (
    <span className='mr-2 text-xs font-normal text-gray-500'>
      A real {repo.type === 'space' ? 'Space' : repo.type} that was changed in this world ·{' '}
      <button
        type='button'
        className='cursor-pointer underline'
        onClick={() =>
          window.open(
            `https://huggingface.co${pathOf(repo.type, repo.original!)}`,
            '_blank',
            'noopener,noreferrer'
          )
        }
      >
        View original on Hugging Face
      </button>
    </span>
  );
}

function Title({ repo, small }: { repo: RepoView; small?: boolean }): React.JSX.Element {
  return (
    <>
      <Face src={repo.avatarUrl} name={repo.owner} org={repo.org} className='mr-1' />
      <A to={`/${repo.owner}`} className='text-gray-400 hover:text-blue-600'>
        {repo.owner}
      </A>
      <span className='mx-0.5 text-gray-300 dark:text-gray-600'>/</span>
      <A
        to={repo.path}
        className={cn('font-plex-mono font-semibold break-all hover:text-blue-600', small && 'text-base')}
      >
        {repo.name}
      </A>
      <Copy text={repo.id} label='Copy name' className='mr-4 ml-1.5 text-sm' />
      {repo.private && <Badge>private</Badge>}
      {repo.gated && <Badge title='Conditions must be accepted before the files can be used'>gated</Badge>}
      <SimMark provenance={repo.provenance} className='mr-2' />
      {repo.original && <Original repo={repo} />}
    </>
  );
}

function RepoHeader({ repo, tab }: { repo: RepoView; tab: string }): React.JSX.Element {
  return (
    <header
      data-page-title={
        tab === 'card'
          ? `${repo.id} · ${repo.type === 'dataset' ? 'Datasets at ' : ''}Hugging Face`
          : undefined
      }
      className='border-b border-gray-100 bg-linear-to-t from-gray-50 to-white pt-6 @2xl:pt-9 dark:border-gray-800/70 dark:from-gray-900/50 dark:to-[#0b0f19]'
    >
      <div className={wrap}>
        <h1 className='mb-3 flex flex-wrap items-center gap-y-1.5 text-lg @3xl:text-xl'>
          {repo.type === 'dataset' && (
            <A to='/datasets' className='mr-3 flex items-center font-semibold hover:text-red-700'>
              <Icon name='datasets' className='mr-1.5 text-gray-400' />
              Datasets:
            </A>
          )}
          <Title repo={repo} />
          <LikeButton repo={repo} />
          <FollowOwner repo={repo} />
        </h1>
        <TagRow repo={repo} />
        <div className='flex flex-col-reverse @5xl:flex-row @5xl:items-center @5xl:justify-between'>
          <Tabs repo={repo} tab={tab} />
          {(repo.type === 'model' || tab !== 'card') && (
            <div className='relative mb-1.5 flex flex-wrap gap-1.5 @5xl:mb-0'>
              <MoreMenu repo={repo} />
              {repo.type === 'model' && <DeployMenu repo={repo} />}
              <UseMenu repo={repo} />
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function SpaceHeader({ repo, tab }: { repo: RepoView; tab: string }): React.JSX.Element {
  return (
    <header className='border-b border-gray-100 bg-white dark:border-gray-800/70 dark:bg-[#0b0f19]'>
      <div className='flex flex-col justify-between px-4 @7xl:h-12 @7xl:flex-row @7xl:items-center'>
        <h1 className='flex flex-wrap items-center gap-y-1 py-2 text-base @7xl:py-0'>
          <A
            to='/spaces'
            className='mr-3 flex items-center font-semibold hover:text-blue-700 @max-2xl:hidden'
          >
            <Icon name='spaces' className='mr-1.5 text-gray-400' />
            Spaces:
          </A>
          <Title repo={repo} small />
          <LikeButton repo={repo} />
        </h1>
        <div className='flex items-center'>
          <Tabs repo={repo} tab={tab} />
          <span className='ml-2'>
            <MoreMenu repo={repo} />
          </span>
        </div>
      </div>
    </header>
  );
}

/** `10B<n<100B` reads `10B - 100B`; the open ends keep their sign. */
const sizeLabel = (value: string): string =>
  value.replace(/<n<|<n$/, (m) => (m === '<n' ? ' +' : ' - ')).replace(/^n([<>])/, '$1 ');
const HIDDEN =
  /^(region:|license:|arxiv:|doi:|dataset:|base_model:|endpoints_compatible|autotrain_compatible|deploy:|size_categories:|modality:|format:|library:|task_categories:|language:|source_datasets:|task_ids:|annotations_creators:|language_creators:|multilinguality:|pretty_name:|benchmark:)/;
const NAMES: Record<string, string> = {
  transformers: 'Transformers',
  safetensors: 'Safetensors',
  pytorch: 'PyTorch',
  tf: 'TensorFlow',
  jax: 'JAX',
  onnx: 'ONNX',
  gguf: 'GGUF',
  mlx: 'MLX',
  peft: 'PEFT',
  diffusers: 'Diffusers',
  'eval-results': 'Eval Results',
  'sentence-transformers': 'sentence-transformers'
};
const LANG = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
const languageName = (code: string): string => {
  try {
    return LANG.of(code) ?? code;
  } catch {
    return code;
  }
};

function TagRow({ repo }: { repo: RepoView }): React.JSX.Element {
  const list = `/${repo.type}s`;
  const task = taskOf(repo.task);
  const of = (prefix: string): string[] =>
    repo.tags.filter((tag) => tag.startsWith(`${prefix}:`)).map((tag) => tag.slice(prefix.length + 1));
  const licence = repo.meta.license ?? of('license')[0];
  const licenceName = licence === 'other' ? (repo.meta.licenseName ?? 'other') : licence;
  if (repo.type === 'dataset') {
    const facets: [string, string, string[]][] = [
      ['Tasks', 'task_categories', of('task_categories')],
      ['Modalities', 'modality', of('modality')],
      ['Formats', 'format', of('format')],
      ['Languages', 'language', repo.meta.languages.length ? repo.meta.languages : of('language')],
      ['Size', 'size_categories', of('size_categories')],
      ['ArXiv', 'arxiv', of('arxiv')],
      ['Libraries', 'library', of('library')]
    ];
    return (
      <div className='mb-3 flex flex-wrap gap-x-4 gap-y-2 @3xl:mb-4'>
        {facets.map(
          ([label, param, values]) =>
            values.length > 0 && (
              <div key={param} className='flex flex-wrap items-center gap-1.5'>
                <span className='text-sm text-gray-500'>{label}:</span>
                {values.slice(0, 5).map((value) => (
                  <Tag
                    key={value}
                    icon={param === 'task_categories' ? taskOf(value)?.icon : undefined}
                    colour={param === 'task_categories' ? taskOf(value)?.colour : undefined}
                    to={
                      param === 'arxiv'
                        ? `/papers/${value}`
                        : param === 'size_categories'
                          ? `${list}?size_categories=or:(size_categories:${encodeURIComponent(value)})`
                          : `${list}?${param}=${param}:${encodeURIComponent(value)}`
                    }
                  >
                    {param === 'task_categories'
                      ? (taskOf(value)?.name ?? value)
                      : param === 'language'
                        ? languageName(value)
                        : param === 'size_categories'
                          ? sizeLabel(value)
                          : value}
                  </Tag>
                ))}
                {values.length > 5 && <span className='text-sm text-gray-400'>+ {values.length - 5}</span>}
              </div>
            )
        )}
        <Licence licence={licence} name={licenceName} list={list} />
      </div>
    );
  }
  const library = repo.library;
  const shown = [...new Set([...(library ? [library] : []), ...repo.tags])].filter(
    (tag) =>
      tag !== repo.task &&
      !HIDDEN.test(tag) &&
      !repo.meta.languages.includes(tag) &&
      !(tag.length === 2 && languageName(tag) !== tag)
  );
  const languages = repo.meta.languages.length
    ? repo.meta.languages
    : repo.tags.filter((tag) => /^[a-z]{2}$/.test(tag) && languageName(tag) !== tag);
  return (
    <div className='mb-3 flex flex-wrap gap-1.5 @3xl:mb-[22px]'>
      {task && (
        <Tag icon={task.icon} colour={task.colour} to={`/models?pipeline_tag=${task.id}`}>
          {task.name}
        </Tag>
      )}
      {shown.slice(0, 12).map((tag) => (
        <Tag
          key={tag}
          icon={
            tag === 'transformers' || tag === 'safetensors'
              ? tag
              : tag === 'eval-results'
                ? 'eval'
                : tag === 'text-generation-inference'
                  ? 'tgi'
                  : undefined
          }
          to={`/models?${tag === library ? 'library' : 'other'}=${encodeURIComponent(tag)}`}
        >
          {NAMES[tag] ?? tag}
        </Tag>
      ))}
      {languages.length > 0 &&
        (languages.length > 3 ? (
          <Tag icon='language'>{`${languages.length} languages`}</Tag>
        ) : (
          languages.map((code) => (
            <Tag key={code} to={`/models?language=${code}`}>
              {languageName(code)}
            </Tag>
          ))
        ))}
      {of('arxiv')
        .slice(0, 5)
        .map((paper) => (
          <Tag key={paper} corner icon='papers' prefix='arxiv:' to={`/papers/${paper}`}>
            {paper}
          </Tag>
        ))}
      <Licence licence={licence} name={licenceName} list={list} />
    </div>
  );
}

const Licence = ({
  licence,
  name,
  list
}: {
  licence?: string;
  name?: string;
  list: string;
}): React.JSX.Element | null =>
  licence ? (
    <Tag
      corner
      icon='license'
      prefix='License:'
      to={LICENSES.some(({ id }) => id === licence) ? `${list}?license=license:${licence}` : undefined}
    >
      {name}
    </Tag>
  ) : null;
