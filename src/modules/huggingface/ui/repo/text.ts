import { useEffect, useState } from 'react';
import { getHubText } from '../../data/client';
import { readFile } from '../../engine/repos';
import { changed, changeOf } from '../../engine/changes';
import { findRepo, hub, keyOf, pathOf, repos } from '../../engine/state';
import type { RepoType } from '@/contracts/hub';
import type { RepoView } from './view';

export interface TextState {
  text: string | null;
  loading: boolean;
  /** Nobody could be asked, as opposed to "there is no such file". */
  failed: boolean;
  truncated?: boolean;
  /** Changed in this world by a pull request the owner accepted. */
  overlay?: { num: number };
  reload: () => void;
}

const remembered = new Map<string, { text: string | null; failed: boolean; truncated?: boolean }>();

export const encodePath = (path: string): string => path.split('/').map(encodeURIComponent).join('/');
export const resolveOf = (type: RepoType, id: string, path: string, rev = 'main'): string =>
  `https://huggingface.co${pathOf(type, id)}/resolve/${encodeURIComponent(rev)}/${encodePath(path)}`;

/** A text file of any repo. Null as path reads nothing. */
export function useTextOf(
  type: RepoType,
  id: string,
  path: string | null,
  /** Left out: main as it is now. */
  at?: Pick<RepoView, 'rev' | 'record' | 'past'>
): TextState {
  const change = changed.use(() => ({ now: changeOf(type, id) })).now;
  const key = change?.key ?? keyOf(type, id);
  repos.use();
  const rev = at?.rev ?? 'main';
  const own = at?.record ?? findRepo(type, id);
  const overlay = hub.use((s) => ({
    change: path && rev === 'main' ? s.overlays[key]?.[path] : undefined
  })).change;
  // A new commit changes the hash of the file, and with it what has to be read.
  const version = own
    ? (own.files.find((file) => file.path === path)?.sha ?? 'none')
    : `real ${change?.deletedAt ?? ''}${(path && change?.files?.[path]?.sha) ?? change?.at ?? ''}`;
  const address = path === null ? null : `${key}\n${path}\n${version}\n${rev}`;
  const [turn, setTurn] = useState(0);
  const [state, setState] = useState<{ address: string | null } & Omit<TextState, 'loading' | 'reload'>>({
    address: null,
    text: null,
    failed: false
  });

  useEffect(() => {
    if (!address || path === null || remembered.has(address)) return;
    let alive = true;
    const old = at?.past?.texts[path];
    const work = own
      ? (old === undefined ? readFile(own, path) : Promise.resolve(old)).then(
          (text) => ({ text, failed: false }),
          () => ({ text: null, failed: false })
        )
      : getHubText(`${pathOf(type, id)}/raw/${encodeURIComponent(rev)}/${encodePath(path)}`).then(
          ({ text, status, truncated }) => ({
            text,
            truncated,
            failed: text === null && (status === 0 || status === 429 || status >= 500)
          })
        );
    void work.then((answer) => {
      if (!answer.failed) remembered.set(address, answer);
      if (remembered.size > 200) remembered.delete([...remembered.keys()][0]);
      if (alive) setState({ address, ...answer });
    });
    return () => {
      alive = false;
    };
    // The address says everything about the repo and its state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, turn]);

  const reload = (): void => {
    setState({ address: null, text: null, failed: false });
    setTurn(turn + 1);
  };

  if (!address) return { text: null, loading: false, failed: false, reload };
  if (overlay)
    return { text: overlay.text, loading: false, failed: false, overlay: { num: overlay.num }, reload };
  const known = remembered.get(address) ?? (state.address === address ? state : null);
  return known
    ? { text: known.text, failed: known.failed, truncated: known.truncated, loading: false, reload }
    : { text: null, loading: true, failed: false, reload };
}
