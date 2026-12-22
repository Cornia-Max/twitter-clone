import { useAsync } from '../use';
import { loadBranches, loadTags } from '../../data/source';
import { useRepo } from './context';

export interface Refs {
  branches: { name: string; sha: string }[];
  tags: { name: string; sha: string }[];
}
export function useRefs(): Refs | undefined {
  const { repo, version } = useRepo();
  return useAsync(
    async () => {
      const [branches, tags] = await Promise.all([loadBranches(repo), loadTags(repo)]);
      return { branches, tags };
    },
    [version, repo.own?.releases.length],
    repo.fullName
  ).data;
}

/** Branch names may contain slashes: the longest name that fits is the branch, the rest is the path. */
export function splitRef(rest: string[], known: string[], fallback: string): { ref: string; path: string } {
  if (!rest.length) return { ref: fallback, path: '' };
  const full = rest.join('/');
  const ref = known
    .filter((name) => full === name || full.startsWith(`${name}/`))
    .sort((a, b) => b.length - a.length)[0];
  return ref ? { ref, path: full.slice(ref.length + 1) } : { ref: rest[0], path: rest.slice(1).join('/') };
}
/** Undefined until the branches are known. */
export function useGitRef(
  rest: string[]
): { ref: string; path: string; isBranch: boolean; refs: Refs } | undefined {
  const { repo } = useRepo();
  const refs = useRefs();
  if (!refs) return undefined;
  const branches = refs.branches.map(({ name }) => name);
  const names = [...branches, ...refs.tags.map(({ name }) => name), repo.defaultBranch];
  const { ref, path } = splitRef(rest, names, repo.defaultBranch);
  return {
    ref,
    path,
    refs,
    isBranch: branches.includes(ref) || (!branches.length && ref === repo.defaultBranch)
  };
}
