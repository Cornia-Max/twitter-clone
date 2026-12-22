import { useMemo } from 'react';
import { useHub } from '../../data/client';
import { apiOf, time } from '../../data/api';
import { commits } from '../../engine/state';
import { encodePath } from './text';
import type { ApiCommit, TreeEntry } from '../../data/api';
import type { Person } from '../../engine/types';
import type { RepoView } from './view';

export interface Entry {
  name: string;
  path: string;
  dir: boolean;
  size: number;
  lfs: boolean;
  nominal?: boolean;
  commit?: { sha: string; title: string; at: number };
}
export interface Version {
  sha: string;
  title: string;
  body?: string;
  at: number;
  authors: Person[];
  pr?: number;
  signed: boolean;
}

/** Folders first, then files, each with the commit that touched it last. */
export function useEntries(
  repo: RepoView,
  dir: string
): { entries: Entry[]; loading: boolean; failed: boolean; missing: boolean; reload: () => void } {
  const record = repo.record;
  const state = useHub<TreeEntry[]>(
    record ? null : `${apiOf(repo.type, repo.id)}/tree/main${dir ? `/${encodePath(dir)}` : ''}?expand=true`
  );
  const history = commits.use((s) => ({ list: record ? s.byKey[record.key] : undefined })).list;
  return useMemo(() => {
    if (!record) {
      const entries = (state.data ?? []).map(({ type, path, size, lfs, xetHash, lastCommit }) => ({
        name: path.slice(dir ? dir.length + 1 : 0),
        path,
        dir: type === 'directory',
        size: lfs?.size ?? size,
        lfs: !!lfs || !!xetHash,
        commit: lastCommit && { sha: lastCommit.id, title: lastCommit.title, at: time(lastCommit.date) }
      }));
      return {
        entries,
        loading: state.loading,
        failed: state.failed,
        missing: !state.data && !state.loading,
        reload: state.reload
      };
    }
    const prefix = dir ? `${dir}/` : '';
    const bySha = new Map(
      (history ?? []).map((entry) => [entry.sha, { sha: entry.sha, title: entry.title, at: entry.at }])
    );
    const folders = new Map<string, Entry>();
    const files: Entry[] = [];
    for (const { path, size, lfs, sha, nominal } of record.files) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const cut = rest.indexOf('/');
      const change = bySha.get(sha);
      if (cut < 0) files.push({ name: rest, path, dir: false, size, lfs: !!lfs, nominal, commit: change });
      else {
        const name = rest.slice(0, cut);
        const known = folders.get(name) ?? { name, path: prefix + name, dir: true, size: 0, lfs: false };
        if (change && change.at >= (known.commit?.at ?? 0)) known.commit = change;
        folders.set(name, known);
      }
    }
    const entries = [...folders.values(), ...files];
    return {
      entries,
      loading: false,
      failed: false,
      missing: !!dir && !entries.length,
      reload: () => undefined
    };
  }, [record, state, history, dir]);
}

export function useVersions(
  repo: RepoView,
  path?: string
): { versions: Version[]; loading: boolean; failed: boolean; reload: () => void } {
  const record = repo.record;
  const state = useHub<ApiCommit[]>(record ? null : `${apiOf(repo.type, repo.id)}/commits/main?limit=50`);
  const history = commits.use((s) => ({ list: record ? s.byKey[record.key] : undefined })).list;
  return useMemo(() => {
    if (!record)
      return {
        versions: (state.data ?? []).map(({ id, title, message, date, authors }) => ({
          sha: id,
          title,
          body: message,
          at: time(date),
          authors: (authors ?? []).map(({ user = 'unknown', avatar }) => ({
            name: user,
            avatarUrl: avatar,
            provenance: 'mirrored' as const
          })),
          signed: false
        })),
        loading: state.loading,
        failed: state.failed,
        reload: state.reload
      };
    const versions = (history ?? [])
      .filter(
        ({ changes }) =>
          !path ||
          changes.some(
            (change) => change.path === path || change.path.startsWith(`${path}/`) || change.from === path
          )
      )
      .map(({ sha, title, body, at, author, pr }) => ({
        sha,
        title,
        body,
        at,
        authors: [author],
        pr,
        signed: true
      }));
    return { versions, loading: false, failed: false, reload: () => undefined };
  }, [record, state, history, path]);
}
