import { useEffect, useState } from 'react';
import { MAIN, onBranch, resolveRevision } from '../../engine/branches';
import { revisionOf } from '../../engine/service';
import { useHub } from '../../data/client';
import { apiOf } from '../../data/api';
import { encodePath } from './text';
import type { RepoRecord } from '../../engine/types';
import type { RepoView } from './view';

/** The address of something in the repo, at the branch, tag or commit that is shown. */
export const linkTo = (
  repo: Pick<RepoView, 'path' | 'rev'>,
  what: 'tree' | 'blob' | 'raw' | 'commits' | 'edit' | 'new' | 'upload',
  path = ''
): string => `${repo.path}/${what}/${encodeURIComponent(repo.rev)}${path ? `/${encodePath(path)}` : ''}`;

/** The repo as it was at a commit, with the commit that touched each file last. */
async function past(record: RepoRecord, revision: string): Promise<Pick<RepoView, 'record' | 'past'> | null> {
  const found = resolveRevision(record, revision);
  const then = found && (await revisionOf(record, revision));
  const line = found && onBranch(record, found.branch);
  if (!found || !then || !line) return null;
  const { touched, sizes, texts, sha } = then;
  return {
    past: { branch: found.branch, sha, texts },
    record: {
      ...line,
      base: record.volume,
      head: sha,
      files: sizes.map(({ path, size, lfs, lost }) => ({
        path,
        size,
        lfs,
        sha: touched.get(path) ?? sha,
        ...((lost || line.files.find((file) => file.path === path)?.nominal) && { nominal: true })
      }))
    }
  };
}

/** The repo at the revision of the address. Null: there is no such revision. */
export function useRevision(repo: RepoView, rev: string): { repo: RepoView | null; loading: boolean } {
  const { record } = repo;
  const branch = record && onBranch(record, rev);
  const [state, setState] = useState<{ id: string; then: Pick<RepoView, 'record' | 'past'> | null }>();
  const id = record && !branch ? `${repo.key}@${rev}@${record.head}` : null;
  useEffect(() => {
    if (!id || !record) return;
    let alive = true;
    void past(record, rev)
      .catch(() => null)
      .then((then) => alive && setState({ id, then }));
    return () => {
      alive = false;
    };
    // The address says which commit; the record only has to be there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (rev === MAIN) return { repo, loading: false };
  if (!record) return { repo: { ...repo, rev }, loading: false };
  if (branch) return { repo: { ...repo, rev, record: branch, updatedAt: branch.updatedAt }, loading: false };
  if (state?.id !== id) return { repo: null, loading: true };
  return { repo: state?.then ? { ...repo, rev, writable: false, ...state.then } : null, loading: false };
}

interface ApiRefs {
  branches?: { name: string; targetCommit: string }[];
  tags?: { name: string; targetCommit: string }[];
}

/** Every branch and tag there is. */
export function useRefs(repo: RepoView): { branches: string[]; tags: string[] } {
  const { record } = repo;
  const { data } = useHub<ApiRefs>(record ? null : `${apiOf(repo.type, repo.id)}/refs`);
  const names = record
    ? Object.keys(record.branches ?? {}).filter((name) => !name.startsWith('refs/'))
    : (data?.branches ?? []).map(({ name }) => name).filter((name) => name !== MAIN);
  return {
    branches: [MAIN, ...names],
    tags: record ? Object.keys(record.tags ?? {}).reverse() : (data?.tags ?? []).map(({ name }) => name)
  };
}
