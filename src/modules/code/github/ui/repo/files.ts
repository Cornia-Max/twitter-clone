import type { TreeFile } from '../../data/source';

export interface Entry {
  name: string;
  path: string;
  dir: boolean;
}
/** Direct children of a directory, folders first. A folder with nothing but one folder in it is shown as "a/b". */
export function entriesIn(files: TreeFile[], dir: string): Entry[] {
  const prefix = dir ? `${dir}/` : '';
  const folders = new Map<string, string[]>();
  const plain: Entry[] = [];
  for (const { path } of files) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    const slash = rest.indexOf('/');
    if (slash < 0) plain.push({ name: rest, path, dir: false });
    else {
      const name = rest.slice(0, slash);
      folders.set(name, [...(folders.get(name) ?? []), rest.slice(slash + 1)]);
    }
  }
  const deep = (name: string, below: string[]): string => {
    const first = below[0].split('/')[0];
    return below[0].includes('/') && below.every((path) => path.startsWith(`${first}/`))
      ? deep(
          `${name}/${first}`,
          below.map((path) => path.slice(first.length + 1))
        )
      : name;
  };
  const by = (a: Entry, b: Entry): number => (a.name < b.name ? -1 : 1);
  return [
    ...[...folders]
      .map(([name, below]) => deep(name, below))
      .map((name) => ({ name, path: prefix + name, dir: true }))
      .sort(by),
    ...plain.sort(by)
  ];
}
