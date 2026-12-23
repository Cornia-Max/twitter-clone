import { useState } from 'react';
import { bytes } from '@/ui/format';
import { vfs } from '@/kernel/vfs';
import { pickFiles } from '@/ui/file-picker';
import { getApi } from '../../data/client';
import { loadCommits, loadTree, personOfApi } from '../../data/source';
import { asPerson } from '../../engine/account';
import { dropRelease, releaseReal } from '../../engine/real';
import { deleteRelease, saveRelease } from '../../engine/repos';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import {
  Blank,
  Button,
  Check,
  Face,
  Field,
  Flash,
  IconButton,
  inputClass,
  Loading,
  Modal,
  Offline,
  OlderUnread,
  Pill,
  When
} from '../kit';
import { NotFound } from '../not-found';
import { useAsync } from '../use';
import { ReleaseTabs } from './branches';
import { Reactions } from './comment';
import { Composer } from './composer';
import { useRepo } from './context';
import { downloadZip, saveToPhone } from './download';
import { RepoMarkdown } from './readme';
import { useRefs } from './ref';
import { reactToRelease, releaseRef } from '../../engine/release-talk';
import type { ApiRelease } from '../../data/api';
import type { Person, Release } from '../../engine/types';

type Shown = Omit<Release, 'target'> & { author: Person; local?: boolean };

function ReleaseCard({
  release,
  latest,
  large
}: {
  release: Shown;
  latest: boolean;
  large?: boolean;
}): React.JSX.Element {
  const { repo, base, writable, reload } = useRepo();
  const { navigate } = usePage();
  const [asking, setAsking] = useState(false);
  const { own } = repo;
  const zip = async (): Promise<void> => {
    const tree = await loadTree(repo, release.tag);
    if (tree.state === 'ok') await downloadZip(repo, release.tag, tree.data.files);
  };
  const asset = async (name: string): Promise<void> => {
    if (own) await saveToPhone(name, await vfs.read(own.volume, `/.git/releases/${release.id}/${name}`));
  };
  return (
    <article className='flex flex-col gap-3 @3xl:flex-row @3xl:gap-6'>
      <div className='flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-(--c-fg2) @3xl:w-44 @3xl:flex-col @3xl:items-end @3xl:pt-5'>
        <span>
          <When at={release.at} />
        </span>
        <span className='flex items-center gap-1.5 text-(--c-fg)'>
          <Face person={release.author} size={16} /> {release.author.login}
        </span>
        <A
          to={`${base}/tree/${encodeURIComponent(release.tag)}`}
          className='flex items-center gap-1 hover:text-(--c-link)'
        >
          <Icon name='tag' /> {release.tag}
        </A>
      </div>
      <div className='min-w-0 flex-1 rounded-md border border-(--c-line)'>
        <div className='p-4'>
          <div className='flex flex-wrap items-center gap-2'>
            <A
              to={`${base}/releases/tag/${release.tag}`}
              className={`min-w-0 font-semibold break-words hover:text-(--c-link) ${large ? 'text-[32px] leading-tight' : 'text-2xl'}`}
            >
              {release.title}
            </A>
            {release.draft ? (
              <Pill className='border-(--c-danger)! text-(--c-danger)!'>Draft</Pill>
            ) : release.prerelease ? (
              <Pill className='border-(--c-attention)! text-(--c-attention)!'>Pre-release</Pill>
            ) : (
              latest && <Pill className='border-(--c-open)! text-(--c-open)!'>Latest</Pill>
            )}
            {writable && (
              <span className='ml-auto flex'>
                <IconButton
                  icon='pencil'
                  label='Edit release'
                  onClick={() => navigate(`${base}/releases/edit/${release.tag}`)}
                />
                <IconButton
                  icon='trash'
                  label='Delete release'
                  className='hover:text-(--c-danger)'
                  onClick={() => setAsking(true)}
                />
              </span>
            )}
          </div>
          <div className='mt-4 text-sm'>
            {release.notes.trim() ? (
              <RepoMarkdown text={release.notes} ref_={release.tag} />
            ) : (
              <p className='text-(--c-fg2)'>No description.</p>
            )}
          </div>
        </div>
        <div className='border-t border-(--c-line) p-4'>
          <h3 className='mb-2 text-sm font-semibold'>Assets</h3>
          <ul className='rounded-md border border-(--c-line) text-sm'>
            {release.assets.map(({ name, size }) => (
              <li key={name} className='flex items-center gap-2 border-b border-(--c-line-soft) px-3 py-2'>
                <Icon name='package' className='text-(--c-fg2)' />
                {own ? (
                  <button
                    type='button'
                    onClick={() => void asset(name)}
                    className='min-w-0 flex-1 cursor-pointer truncate text-left font-semibold text-(--c-link) hover:underline'
                  >
                    {name}
                  </button>
                ) : (
                  <span className='min-w-0 flex-1 truncate font-semibold'>{name}</span>
                )}
                <span className='text-xs text-(--c-fg2)'>{bytes(size)}</span>
              </li>
            ))}
            <li className='flex items-center gap-2 px-3 py-2'>
              <Icon name='file-zip' className='text-(--c-fg2)' />
              <button
                type='button'
                onClick={() => void zip()}
                className='cursor-pointer font-semibold text-(--c-link) hover:underline'
              >
                Source code <span className='font-normal text-(--c-fg2)'>(zip)</span>
              </button>
            </li>
          </ul>
        </div>
        {own && !release.draft && (
          <Reactions
            given={release.reactions}
            onToggle={(emoji, login) => reactToRelease(releaseRef(own.key, release.id), emoji, login, true)}
          />
        )}
      </div>
      <Modal
        open={asking}
        onClose={() => setAsking(false)}
        title='Delete this release?'
        footer={
          <>
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button
              look='danger'
              onClick={() => {
                if (own) void deleteRelease(own.key, release.id).then(reload);
                else dropRelease(repo.fullName, Number(release.id));
                setAsking(false);
                navigate(`${base}/releases`);
              }}
            >
              Delete this release
            </Button>
          </>
        }
      >
        The release and its files are removed. The tag {release.tag} stays.
      </Modal>
    </article>
  );
}

export function ReleasesPage({ tag }: { tag?: string }): React.JSX.Element {
  const { repo, base, mine, writable } = useRepo();
  const { navigate } = usePage();
  const { own } = repo;
  const { data, loading, reload } = useAsync(
    () => (own ? null : getApi<ApiRelease[]>(`/repos/${repo.fullName}/releases?per_page=10`)),
    [own],
    repo.fullName
  );
  if (!own && loading) return <Loading />;
  if (!own && !data?.data)
    return (
      <div className='p-6'>
        <Offline retry={reload} what='The list of releases' />
      </div>
    );
  const all: Shown[] = own
    ? own.releases
        .filter(({ draft }) => !draft || mine)
        .map((release) => ({ ...release, author: asPersonOf(repo.owner, mine) }))
    : (data?.data ?? []).map((r) => ({
        id: String(r.id),
        tag: r.tag_name,
        title: r.name || r.tag_name,
        notes: r.body ?? '',
        prerelease: r.prerelease,
        draft: false,
        at: Date.parse(r.published_at),
        assets: r.assets,
        author: personOfApi(r.author)
      }));
  const latest = all.find(({ draft, prerelease }) => !draft && !prerelease)?.id;
  const shown = tag ? all.filter((release) => release.tag === tag) : all;
  if (tag && !shown.length) return own ? <TagOnly tag={tag} /> : <NotFound />;
  return (
    <div className='mx-auto w-full max-w-[1120px] px-4 py-6'>
      {!tag && <ReleaseTabs active='releases' />}
      {shown.length ? (
        <div className='grid gap-8'>
          {shown.map((release) => (
            <ReleaseCard key={release.id} release={release} latest={release.id === latest} large={!!tag} />
          ))}
        </div>
      ) : (
        <Blank
          icon='tag'
          title='There aren’t any releases here'
          action={
            writable && (
              <Button look='primary' onClick={() => navigate(`${base}/releases/new`)}>
                Create a new release
              </Button>
            )
          }
        >
          Releases give people a version to download, with notes about what is new.
        </Blank>
      )}
      {data?.partial && <OlderUnread />}
    </div>
  );
}
const asPersonOf = (owner: string, mine: boolean): Person =>
  mine ? asPerson() : { login: owner, provenance: 'fictional' };

function TagOnly({ tag }: { tag: string }): React.JSX.Element {
  const { base, writable } = useRepo();
  const { navigate } = usePage();
  const refs = useRefs();
  if (!refs) return <Loading />;
  if (!refs.tags.some(({ name }) => name === tag)) return <NotFound />;
  return (
    <div className='mx-auto w-full max-w-[980px] px-4 py-6'>
      <Blank
        icon='tag'
        title={tag}
        action={
          <>
            <Button onClick={() => navigate(`${base}/tree/${encodeURIComponent(tag)}`)}>Browse files</Button>
            {writable && (
              <Button
                look='primary'
                onClick={() => navigate(`${base}/releases/new?tag=${encodeURIComponent(tag)}`)}
              >
                Create release from tag
              </Button>
            )}
          </>
        }
      >
        This is a tag without a release.
      </Blank>
    </div>
  );
}

export function ReleaseEditPage({ tag, suggested }: { tag: string; suggested: string }): React.JSX.Element {
  const { repo, writable } = useRepo();
  const refs = useRefs();
  const real = useAsync(
    () => (repo.own || !tag ? null : getApi<ApiRelease[]>(`/repos/${repo.fullName}/releases?per_page=10`)),
    [repo.own, tag],
    repo.fullName
  );
  const there = real.data?.data?.find(({ tag_name }) => tag_name === tag);
  const old: Release | undefined = !tag
    ? undefined
    : there
      ? {
          id: String(there.id),
          tag,
          title: there.name ?? tag,
          notes: there.body ?? '',
          prerelease: there.prerelease,
          draft: false,
          target: repo.defaultBranch,
          at: Date.parse(there.published_at),
          assets: []
        }
      : repo.own?.releases.find((release) => release.tag === tag);
  if (real.loading && tag && !repo.own) return <Loading />;
  if (!writable || (tag && !old)) return <NotFound />;
  if (!refs) return <Loading />;
  return (
    <ReleaseForm
      old={old}
      suggested={suggested}
      branches={refs.branches.map(({ name }) => name)}
      tags={refs.tags.map(({ name }) => name)}
    />
  );
}

function ReleaseForm({
  old,
  suggested,
  branches,
  tags
}: {
  old?: Release;
  suggested: string;
  branches: string[];
  tags: string[];
}): React.JSX.Element {
  const { repo, base, reload } = useRepo();
  const { navigate } = usePage();
  const [tag, setTag] = useState(old?.tag ?? suggested);
  const [target, setTarget] = useState(old?.target ?? repo.defaultBranch);
  const [title, setTitle] = useState(old?.title ?? '');
  const [notes, setNotes] = useState(old?.notes ?? '');
  const [prerelease, setPrerelease] = useState(old?.prerelease ?? false);
  const [assets, setAssets] = useState<{ name: string; data: Uint8Array }[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const known = tags.includes(tag.trim());

  /** The commits since the last release, as GitHub writes them. */
  const generate = async (): Promise<void> => {
    const last = repo.own?.releases.find(({ draft, id }) => !draft && id !== old?.id);
    const log = await loadCommits(repo, known ? tag.trim() : target);
    if (log.state !== 'ok') return;
    const until = last ? await loadCommits(repo, last.tag) : null;
    const seen = new Set(until?.state === 'ok' ? until.data.commits.map(({ sha }) => sha) : []);
    const fresh = log.data.commits.filter(({ sha, parents }) => !seen.has(sha) && parents.length < 2);
    const list = fresh.map((commit) => `* ${commit.title} by @${commit.author.login}`).join('\n');
    setNotes(
      `${notes ? `${notes}\n\n` : ''}## What's Changed\n${list || '* No changes'}\n${last ? `\n**Full Changelog**: https://github.com${base}/compare/${last.tag}...${tag.trim() || target}` : ''}`
    );
    if (!title) setTitle(tag.trim());
  };
  const attach = async (): Promise<void> => {
    const files = await pickFiles({ multiple: true });
    const read = await Promise.all(
      files.map(async ({ volume, path, name }) => ({ name, data: await vfs.read(volume, path) }))
    );
    setAssets((now) => [...now.filter(({ name }) => !read.some((file) => file.name === name)), ...read]);
  };
  const save = async (draft: boolean): Promise<void> => {
    setBusy(true);
    if (!repo.own) {
      const made = await releaseReal(repo.fullName, { tag, title, notes, prerelease, replaces: old?.tag });
      setBusy(false);
      if (!made.ok) return setError(made.error);
      navigate(`${base}/releases/tag/${made.tag}`, { replace: true });
      return;
    }
    const done = await saveRelease(repo.own.key, {
      id: old?.id,
      tag,
      target,
      title,
      notes,
      prerelease,
      draft,
      assets
    });
    setBusy(false);
    if (!done.ok) return setError(done.error);
    reload();
    navigate(draft ? `${base}/releases` : `${base}/releases/tag/${done.tag}`, { replace: true });
  };
  return (
    <div className='mx-auto grid w-full max-w-[900px] gap-5 px-4 py-6'>
      <h1 className='text-2xl font-semibold'>{old ? 'Edit release' : 'New release'}</h1>
      {!branches.length && (
        <Flash tone='warning' icon='alert'>
          This repository is empty. Push or add a file before you make a release.
        </Flash>
      )}
      {error && (
        <Flash tone='danger' icon='alert'>
          {error}
        </Flash>
      )}
      <div className='grid gap-4 @lg:grid-cols-2'>
        <Field
          label='Tag'
          required
          value={tag}
          list='release-tags'
          placeholder='v1.0.0'
          hint={
            tag.trim()
              ? known
                ? 'Existing tag'
                : 'Excellent! This tag will be created from the target when you publish this release.'
              : 'Choose an existing tag, or create a new tag when you publish.'
          }
          onChange={(e) => setTag(e.target.value)}
        />
        <datalist id='release-tags'>
          {tags.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <Field label='Target'>
          {(id) => (
            <select
              id={id}
              value={target}
              disabled={known}
              onChange={(e) => setTarget(e.target.value)}
              className={inputClass}
            >
              {branches.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field label='Release title' value={title} onChange={(e) => setTitle(e.target.value)} />
      <div>
        <div className='mb-1.5 flex items-center justify-between'>
          <span className='text-sm font-semibold'>Release notes</span>
          <Button size='sm' onClick={() => void generate()}>
            Generate release notes
          </Button>
        </div>
        <Composer
          label='Release notes'
          value={notes}
          onChange={setNotes}
          rows={10}
          placeholder='Describe this release'
        />
      </div>
      <div className='rounded-md border border-dashed border-(--c-line) p-4 text-center text-sm'>
        <button
          type='button'
          onClick={() => void attach()}
          className='cursor-pointer text-(--c-link) hover:underline'
        >
          Attach binaries by selecting them here
        </button>
        {[
          ...(old?.assets ?? []).filter(({ name }) => !assets.some((asset) => asset.name === name)),
          ...assets.map(({ name, data }) => ({ name, size: data.length }))
        ].map(({ name, size }) => (
          <p key={name} className='mt-2 text-xs text-(--c-fg2)'>
            {name} · {bytes(size)}
          </p>
        ))}
      </div>
      <Check
        checked={prerelease}
        onChange={setPrerelease}
        label='Set as a pre-release'
        hint='This release will be labeled as non-production ready'
      />
      <div className='flex gap-2'>
        <Button
          look='primary'
          busy={busy}
          disabled={!tag.trim() || !branches.length}
          onClick={() => void save(false)}
        >
          {old && !old.draft ? 'Update release' : 'Publish release'}
        </Button>
        {repo.own && (!old || old.draft) && (
          <Button disabled={!tag.trim() || busy} onClick={() => void save(true)}>
            Save draft
          </Button>
        )}
      </div>
    </div>
  );
}
