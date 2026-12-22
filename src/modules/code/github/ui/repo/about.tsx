import { useState } from 'react';
import { plural } from '@/ui/format';
import { compact } from '../count';
import { getApi } from '../../data/client';
import { languageColor, languageShares, sharesOf } from '../../data/languages';
import { withSizes } from '../../data/source';
import { changeRepo } from '../../engine/real';
import { fullNameOf, patchRepo } from '../../engine/state';
import { SimMark } from '@/ui/sim-mark';
import { A } from '../context';
import { Icon } from '../icon';
import { Button, Counter, Face, Field, IconButton, Modal, Pill, When } from '../kit';
import { useAsync } from '../use';
import { useRepo } from './context';
import type { ApiRelease, ApiUser } from '../../data/api';
import type { TreeFile } from '../../data/source';
import type { IconName } from '../icon';

interface Details {
  description?: string;
  homepage?: string;
  topics?: string[];
}

function EditDetails({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { repo, reload } = useRepo();
  const [description, setDescription] = useState(repo.description);
  const [homepage, setHomepage] = useState(repo.homepage);
  const [topics, setTopics] = useState(repo.topics.join(' '));
  const save = (): void => {
    const write = repo.own
      ? (recipe: (r: Details) => void) => patchRepo(repo.own!.key, recipe)
      : (recipe: (r: Details) => void) => void changeRepo(repo.fullName, recipe);
    write((r) => {
        r.description = description.trim().slice(0, 350);
        r.homepage = homepage.trim();
        r.topics = [
          ...new Set(
            topics
              .toLowerCase()
              .split(/[\s,]+/)
              .map((topic) => topic.replace(/[^a-z\d-]/g, '').slice(0, 50))
              .filter(Boolean)
          )
        ].slice(0, 20);
    });
    reload();
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Edit repository details'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button look='primary' onClick={save}>
            Save changes
          </Button>
        </>
      }
    >
      <div className='grid gap-4'>
        <Field
          label='Description'
          value={description}
          placeholder='Short description of this repository'
          onChange={(event) => setDescription(event.target.value)}
        />
        <Field
          label='Website'
          value={homepage}
          placeholder='Enter a valid URL'
          onChange={(event) => setHomepage(event.target.value)}
        />
        <Field
          label='Topics'
          value={topics}
          hint='Separate with spaces. Lower-case letters, numbers and hyphens.'
          onChange={(event) => setTopics(event.target.value)}
        />
      </div>
    </Modal>
  );
}

const Line = ({
  icon,
  to,
  children
}: {
  icon: IconName;
  to?: string;
  children: React.ReactNode;
}): React.JSX.Element => {
  const inner = (
    <>
      <Icon name={icon} /> <span>{children}</span>
    </>
  );
  const className = 'flex items-center gap-2 text-sm text-(--c-fg2)';
  return to ? (
    <A to={to} className={`${className} hover:text-(--c-link)`}>
      {inner}
    </A>
  ) : (
    <p className={className}>{inner}</p>
  );
};

export function About({
  license,
  onReadme,
  onLicense
}: {
  license?: string;
  onReadme?: () => void;
  onLicense?: () => void;
}): React.JSX.Element {
  const { repo, base, writable } = useRepo();
  const [editing, setEditing] = useState(false);
  const site = repo.homepage && (/^https?:/.test(repo.homepage) ? repo.homepage : `https://${repo.homepage}`);
  return (
    <section>
      <div className='flex items-center justify-between'>
        <h2 className='text-base font-semibold'>About</h2>
        {writable && (
          <IconButton icon='gear' label='Edit repository details' onClick={() => setEditing(true)} />
        )}
      </div>
      {editing && <EditDetails onClose={() => setEditing(false)} />}
      <p className='mt-3 text-base break-words'>
        {repo.description || (
          <i className='text-sm text-(--c-fg2)'>No description, website, or topics provided.</i>
        )}
      </p>
      {site && (
        <A
          to={site}
          className='mt-4 flex min-w-0 items-center gap-2 text-sm font-semibold text-(--c-link) hover:underline'
        >
          <Icon name='link' className='text-(--c-fg)' />{' '}
          <span className='truncate'>{repo.homepage.replace(/^https?:\/\//, '')}</span>
        </A>
      )}
      {repo.topics.length > 0 && (
        <p className='mt-4 flex flex-wrap gap-1'>
          {repo.topics.map((topic) => (
            <A
              key={topic}
              to={`/search?q=${encodeURIComponent(`topic:${topic}`)}`}
              className='rounded-full bg-(--c-chip) px-3 py-1 text-xs font-medium text-(--c-link) hover:bg-(--c-link) hover:text-white'
            >
              {topic}
            </A>
          ))}
        </p>
      )}
      <div className='mt-4 grid gap-3'>
        {onReadme && (
          <button
            type='button'
            onClick={onReadme}
            className='flex cursor-pointer items-center gap-2 text-sm text-(--c-fg2) hover:text-(--c-link)'
          >
            <Icon name='book' /> Readme
          </button>
        )}
        {license && (
          <button
            type='button'
            onClick={onLicense}
            className='flex cursor-pointer items-center gap-2 text-sm text-(--c-fg2) hover:text-(--c-link)'
          >
            <Icon name='law' /> {/licen[cs]e/i.test(license) ? license : `${license} license`}
          </button>
        )}
        <Line icon='pulse' to={`${base}/commits`}>
          Activity
        </Line>
        <div className='flex flex-wrap gap-x-5 gap-y-3 @5xl:grid'>
          <Line icon='star' to={`${base}/stargazers`}>
            <b className='font-semibold'>{compact(repo.stars)}</b> {repo.stars === 1 ? 'star' : 'stars'}
          </Line>
          <Line icon='eye'>
            <b className='font-semibold'>{compact(repo.watchers)}</b> watching
          </Line>
          <Line icon='repo-forked' to={`${base}/forks`}>
            <b className='font-semibold'>{compact(repo.forks)}</b> {repo.forks === 1 ? 'fork' : 'forks'}
          </Line>
        </div>
      </div>
    </section>
  );
}

/** Beside the files on a wide page, below the README on a phone. */
export const AboutMore = ({ files }: { files: TreeFile[] }): React.JSX.Element => (
  <div className='min-w-0'>
    <Releases />
    <Contributors />
    <Languages files={files} />
  </div>
);

const Block = ({
  title,
  count,
  children,
  to
}: {
  title: string;
  count?: number;
  children: React.ReactNode;
  to?: string;
}): React.JSX.Element => (
  <div className='mt-6 border-t border-(--c-line-soft) pt-6'>
    <h2 className='mb-3 text-base font-semibold'>
      {to ? (
        <A to={to} className='hover:text-(--c-link)'>
          {title}
        </A>
      ) : (
        title
      )}
      {!!count && <Counter className='ml-1.5 align-middle'>{count}</Counter>}
    </h2>
    {children}
  </div>
);

function Releases(): React.JSX.Element | null {
  const { repo, base, writable } = useRepo();
  const { own } = repo;
  const live = useAsync(
    () => (own ? null : getApi<ApiRelease[]>(`/repos/${repo.fullName}/releases?per_page=10`)),
    [own],
    repo.fullName
  ).data?.data;
  const list = own
    ? own.releases
        .filter(({ draft }) => !draft)
        .map(({ title, tag, at, prerelease }) => ({ title, tag, at, prerelease }))
    : (live ?? []).map((r) => ({
        title: r.name || r.tag_name,
        tag: r.tag_name,
        at: Date.parse(r.published_at),
        prerelease: r.prerelease
      }));
  if (!list.length && !writable) return null;
  const latest = list.find(({ prerelease }) => !prerelease) ?? list[0];
  return (
    <Block title='Releases' count={list.length} to={`${base}/releases`}>
      {latest ? (
        <A to={`${base}/releases/tag/${latest.tag}`} className='group flex gap-2'>
          <Icon name='tag' className='mt-0.5 text-(--c-open)' />
          <span className='min-w-0'>
            <span className='flex items-center gap-2'>
              <b className='truncate text-sm font-semibold group-hover:text-(--c-link)'>{latest.title}</b>
              <Pill
                className={
                  latest.prerelease
                    ? 'border-(--c-attention)! text-(--c-attention)!'
                    : 'border-(--c-open)! text-(--c-open)!'
                }
              >
                {latest.prerelease ? 'Pre-release' : 'Latest'}
              </Pill>
            </span>
            <span className='text-xs text-(--c-fg2)'>
              <When at={latest.at} />
            </span>
          </span>
        </A>
      ) : (
        <p className='text-sm text-(--c-fg2)'>
          No releases published
          <br />
          <A to={`${base}/releases/new`} className='text-xs text-(--c-link) hover:underline'>
            Create a new release
          </A>
        </p>
      )}
      {list.length > 1 && (
        <A to={`${base}/releases`} className='mt-3 block text-xs text-(--c-link) hover:underline'>
          + {plural(list.length - 1, 'release')}
        </A>
      )}
    </Block>
  );
}

function Contributors(): React.JSX.Element | null {
  const { repo, version } = useRepo();
  const { own } = repo;
  const { data } = useAsync(
    async () => {
      if (own) {
        const { loadCommits } = await import('../../data/source');
        const loaded = await loadCommits(repo, repo.defaultBranch);
        const people = loaded.state === 'ok' ? loaded.data.commits.map(({ author }) => author) : [];
        return [...new Map(people.map((person) => [person.login, person])).values()];
      }
      const { data: users } = await getApi<ApiUser[]>(`/repos/${fullNameOf(repo)}/contributors?per_page=14`);
      return (users ?? []).map(({ login, avatar_url }) => ({
        login,
        avatarUrl: avatar_url,
        provenance: 'mirrored' as const
      }));
    },
    [version],
    repo.fullName
  );
  if (!data || data.length < 2) return null;
  return (
    <Block title='Contributors' count={own ? data.length : undefined}>
      <div className='flex flex-wrap gap-2'>
        {data.map((person) => (
          <A
            key={person.login}
            to={`/${person.login}`}
            title={person.login}
            aria-label={person.login}
            className='relative'
          >
            <Face person={person} size={32} />
            <span className='absolute -right-1 -bottom-1'>
              <SimMark provenance={person.provenance} />
            </span>
          </A>
        ))}
      </div>
    </Block>
  );
}

const SHARE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
function Languages({ files }: { files: TreeFile[] }): React.JSX.Element | null {
  const { repo } = useRepo();
  const { data } = useAsync(
    async () => {
      if (repo.own)
        return languageShares((await withSizes(repo, files)).map(({ path, size = 0 }) => ({ path, size })));
      const { data: sizes } = await getApi<Record<string, number>>(`/repos/${repo.fullName}/languages`);
      return sizes ? sharesOf(sizes) : languageShares(files.map(({ path, size = 0 }) => ({ path, size })));
    },
    [files],
    repo.fullName
  );
  if (!data?.length) return null;
  const main = data.filter(({ share }) => share >= 0.005).slice(0, 7);
  const rest = 1 - main.reduce((sum, { share }) => sum + share, 0);
  const all = rest > 0.0005 ? [...main, { name: 'Other', share: rest }] : main;
  return (
    <Block title='Languages'>
      <div className='flex h-2 gap-0.5 overflow-hidden rounded-full'>
        {all.map(({ name, share }) => (
          <span key={name} style={{ flexGrow: share, background: languageColor(name) }} />
        ))}
      </div>
      <ul className='mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs'>
        {all.map(({ name, share }) => (
          <li key={name} className='flex items-center gap-1.5'>
            <span className='size-2 rounded-full' style={{ background: languageColor(name) }} />
            <b className='font-semibold'>{name}</b>
            <span className='text-(--c-fg2)'>{SHARE.format(share * 100)}%</span>
          </li>
        ))}
      </ul>
    </Block>
  );
}
