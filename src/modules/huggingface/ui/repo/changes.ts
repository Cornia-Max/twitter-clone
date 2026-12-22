import { useEffect, useState } from 'react';
import { getHubText } from '../../data/client';
import { countChanges, diffLines, hunksOf } from '../../engine/diff';
import { parsePatch } from '../../engine/patch';
import { oldText } from '../../engine/repos';
import type { ShownDiff } from './diff';
import type { Commit, RepoRecord } from '../../engine/types';

export function textDiff(
  path: string,
  before: string,
  after: string,
  kind: ShownDiff['kind'],
  from?: string
): ShownDiff {
  const lines = diffLines(before, after);
  return { path, from, kind, hunks: hunksOf(lines), ...countChanges(lines) };
}

async function ownChanges(record: RepoRecord, commit: Commit): Promise<ShownDiff[]> {
  return Promise.all(
    commit.changes.map(async ({ path, from, kind, before, after, sizeBefore, sizeAfter }) => {
      const sizes = { sizeBefore, sizeAfter };
      if (kind === 'renamed') return { path, from, kind, hunks: [], added: 0, removed: 0, ...sizes };
      if (before === undefined && after === undefined)
        return { path, kind, hunks: [], added: 0, removed: 0, binary: true, ...sizes };
      const [old, now] = await Promise.all([
        before ? oldText(record, before) : '',
        after ? oldText(record, after) : ''
      ]);
      return { ...textDiff(path, old, now, kind), ...sizes };
    })
  );
}

export interface Changes {
  files: ShownDiff[] | null;
  failed: boolean;
}

/** Changes of a commit of this world, or the patch the real Hub serves at `url`. */
export function useChanges(source: { record: RepoRecord; commit: Commit } | { url: string } | null): Changes {
  const id = !source ? null : 'url' in source ? source.url : source.commit.sha;
  const [state, setState] = useState<Changes & { id: string | null }>({
    id: null,
    files: null,
    failed: false
  });
  useEffect(() => {
    if (!source || !id) return;
    let alive = true;
    const work =
      'url' in source
        ? getHubText(source.url).then(({ text }) => (text === null ? null : parsePatch(text)))
        : ownChanges(source.record, source.commit);
    void work.catch(() => null).then((files) => alive && setState({ id, files, failed: !files }));
    return () => {
      alive = false;
    };
    // The address says everything about the source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return state.id === id ? state : { files: null, failed: false };
}
