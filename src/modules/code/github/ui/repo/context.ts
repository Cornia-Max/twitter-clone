import { createContext, useContext } from 'react';
import type { RepoView } from '../../data/source';

export interface RepoPage {
  repo: RepoView;
  /** '/owner/name' */
  base: string;
  /** The player owns it, or runs the company that does. */
  mine: boolean;
  /** Owned and neither archived nor taken down: buttons that write are shown. */
  writable: boolean;
  /** Changes whenever a branch moved, for everything read from the repository's files. */
  version: string;
  reload: () => void;
}
const Context = createContext<RepoPage | null>(null);
export const RepoProvider = Context.Provider;
export function useRepo(): RepoPage {
  const page = useContext(Context);
  if (!page) throw new Error('Outside of a repository');
  return page;
}

const encode = (path: string): string => path.split('/').map(encodeURIComponent).join('/');
/** Address of a file ('blob'), directory ('tree') or tool ('edit', 'blame', …) in a branch. */
export const at = (base: string, view: string, ref: string, path = ''): string =>
  `${base}/${view}/${encode(ref)}${path ? `/${encode(path)}` : ''}`;
