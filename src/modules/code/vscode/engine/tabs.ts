import { newId } from '@/kernel/ids';
import { box } from './ask';
import { revert, save } from './docs';
import { code, EMPTY, layoutOf, live } from './state';
import { views } from './views';
import type { Folder, Group, Layout, Tab } from './types';

/** Without the id, for tabs that are about to be opened. */
export type NewTab = Tab extends infer T ? (T extends { id: string } ? Omit<T, 'id'> : never) : never;

const change = (recipe: (layout: Layout) => void): void =>
  code.set((s) => {
    const key = s.folder?.id ?? '';
    const layout = (s.layouts[key] ??= structuredClone(EMPTY));
    recipe(layout);
  });

const same = (a: Tab, b: NewTab): boolean =>
  a.kind === b.kind &&
  ('path' in a && 'path' in b ? a.path === b.path : true) &&
  (a.kind === 'diff' && b.kind === 'diff' ? a.from === b.from && a.to === b.to : true) &&
  (a.kind === 'extension' && b.kind === 'extension' ? a.extension === b.extension : true);

/** Shows a tab, in the group that has the focus unless another is given. A preview tab makes room for the next one. */
export function openTab(tab: NewTab, options: { group?: number; beside?: boolean } = {}): void {
  change((layout) => {
    if (options.beside && layout.groups.length < 2) layout.groups.push({ tabs: [], active: null });
    const at = options.beside ? (layout.focused === 0 ? 1 : 0) : (options.group ?? layout.focused);
    const group = layout.groups[at] ?? layout.groups[0];
    const known = group.tabs.find((one) => same(one, tab));
    if (known) {
      if (!tab.preview) delete known.preview;
      group.active = known.id;
    } else {
      const next = { ...tab, id: newId('tab') } as Tab;
      const temporary = group.tabs.findIndex((one) => one.preview);
      if (tab.preview && temporary >= 0) group.tabs[temporary] = next;
      else
        group.tabs.splice(
          group.tabs.findIndex(({ id }) => id === group.active) + 1 || group.tabs.length,
          0,
          next
        );
      group.active = next.id;
    }
    layout.focused = layout.groups.indexOf(group);
  });
  live.set((s) => void (s.drawer = false));
  if ('path' in tab && tab.kind === 'file') {
    const key = code.get().folder?.id ?? '';
    code.set((s) => {
      s.recentFiles[key] = [
        tab.path,
        ...(s.recentFiles[key] ?? []).filter((path) => path !== tab.path)
      ].slice(0, 30);
    });
  }
}

/** Opens a file, optionally at a place in it. */
export function openFile(
  path: string,
  options: { preview?: boolean; line?: number; column?: number; endColumn?: number; beside?: boolean } = {}
): void {
  openTab({ kind: 'file', path, preview: options.preview }, { beside: options.beside });
  if (options.line) views.reveal(path, options.line, options.column ?? 1, options.endColumn);
}

export const activeTab = (layout = layoutOf()): Tab | undefined => {
  const group = layout.groups[layout.focused] ?? layout.groups[0];
  return group.tabs.find(({ id }) => id === group.active);
};
/** Path of the file in front, also when its diff or preview is shown. */
export const activePath = (): string | null => {
  const tab = activeTab();
  return tab && 'path' in tab ? tab.path : null;
};

export const activate = (group: number, id: string): void => {
  change((layout) => {
    layout.groups[group].active = id;
    layout.focused = group;
  });
};
export const focusGroup = (group: number): void => {
  if (layoutOf().focused !== group)
    change((layout) => void (layout.focused = Math.min(group, layout.groups.length - 1)));
};
export const keep = (id: string): void =>
  change((layout) => {
    for (const group of layout.groups) {
      const tab = group.tabs.find((one) => one.id === id);
      if (tab) delete tab.preview;
    }
  });

function remove(layout: Layout, ids: Set<string>): void {
  for (const group of layout.groups) {
    const at = group.tabs.findIndex(({ id }) => id === group.active);
    const left = group.tabs.filter(({ id }) => !ids.has(id));
    if (group.active && ids.has(group.active)) {
      const after = group.tabs.slice(at + 1).find(({ id }) => !ids.has(id));
      const before = group.tabs.slice(0, at).findLast(({ id }) => !ids.has(id));
      group.active = (after ?? before)?.id ?? null;
    }
    group.tabs = left;
  }
  // The last group stays, empty; a second one goes with its last tab.
  if (layout.groups.length > 1) {
    const kept = layout.groups.filter(({ tabs }) => tabs.length);
    layout.groups = kept.length ? kept : [{ tabs: [], active: null }];
  }
  layout.focused = Math.min(layout.focused, layout.groups.length - 1);
}

/** Closes tabs, after asking about files whose only open tab has unsaved changes. False when the player stopped it. */
export async function closeTabs(folder: Folder | null, ids: string[]): Promise<boolean> {
  const doomed = new Set(ids);
  const all = layoutOf().groups.flatMap(({ tabs }) => tabs);
  const { drafts } = code.get();
  const unsaved = [
    ...new Set(
      all.flatMap((tab) =>
        folder &&
        doomed.has(tab.id) &&
        tab.kind === 'file' &&
        `${folder.volume}:${tab.path}` in drafts &&
        !all.some((other) => !doomed.has(other.id) && other.kind === 'file' && other.path === tab.path)
          ? [tab.path]
          : []
      )
    )
  ];
  if (folder && unsaved.length) {
    const name = unsaved[0].slice(unsaved[0].lastIndexOf('/') + 1);
    const many = unsaved.length > 1;
    const button = await box(
      many
        ? `Do you want to save the changes to the following ${unsaved.length} files?`
        : `Do you want to save the changes you made to ${name}?`,
      {
        detail: many
          ? unsaved.map((path) => path.slice(path.lastIndexOf('/') + 1)).join('\n')
          : 'Your changes will be lost if you don’t save them.',
        buttons: [many ? 'Save All' : 'Save', 'Don’t Save']
      }
    );
    if (!button) return false;
    for (const path of unsaved)
      if (button === 'Don’t Save') revert(folder.volume, path);
      else if (!(await save(folder, path))) return false;
  }
  change((layout) => remove(layout, doomed));
  return true;
}

export function split(): void {
  const tab = activeTab();
  if (!tab || layoutOf().groups.length > 1) return;
  const { id: _, preview: __, ...rest } = tab;
  openTab(rest as NewTab, { beside: true });
}
export const joinGroups = (): void =>
  change((layout) => {
    const [first, ...others] = layout.groups;
    for (const { tabs } of others)
      first.tabs.push(...tabs.filter((tab) => !first.tabs.some((one) => same(one, tab))));
    layout.groups = [first];
    layout.focused = 0;
    first.active ??= first.tabs[0]?.id ?? null;
  });

/** Drag and drop: before the tab at `index`, in this or the other group. */
export const moveTab = (id: string, group: number, index: number): void =>
  change((layout) => {
    const from = layout.groups.find(({ tabs }) => tabs.some((tab) => tab.id === id));
    const to = layout.groups[group];
    const tab = from?.tabs.find((one) => one.id === id);
    if (!from || !to || !tab) return;
    const before = from.tabs.indexOf(tab);
    from.tabs.splice(before, 1);
    if (from !== to && from.active === id)
      from.active = from.tabs[Math.min(before, from.tabs.length - 1)]?.id ?? null;
    to.tabs.splice(from === to && before < index ? index - 1 : index, 0, tab);
    to.active = id;
    layout.focused = group;
    remove(layout, new Set());
  });

export function step(by: 1 | -1): void {
  const layout = layoutOf();
  const group: Group = layout.groups[layout.focused];
  const at = group.tabs.findIndex(({ id }) => id === group.active);
  const next = group.tabs[(at + by + group.tabs.length) % group.tabs.length];
  if (next) activate(layout.focused, next.id);
}

/** After a rename or a deletion: tabs, unsaved changes and unfolded directories follow. */
export function relocate(volume: string, from: string, to: string | null): void {
  const moved = (path: string): string | null | undefined =>
    path === from || path.startsWith(`${from}/`)
      ? to === null
        ? null
        : to + path.slice(from.length)
      : undefined;
  code.set((s) => {
    for (const key of Object.keys(s.drafts)) {
      const next = key.startsWith(`${volume}:`) ? moved(key.slice(volume.length + 1)) : undefined;
      if (next === undefined) continue;
      if (next) s.drafts[`${volume}:${next}`] = s.drafts[key];
      delete s.drafts[key];
    }
    const layout = s.layouts[s.folder?.id ?? ''];
    if (!layout) return;
    const gone = new Set<string>();
    for (const { tabs } of layout.groups)
      for (const tab of tabs) {
        const next = 'path' in tab ? moved(tab.path) : undefined;
        if (next === null) gone.add(tab.id);
        else if (next && 'path' in tab) tab.path = next;
      }
    remove(layout, gone);
    layout.open = layout.open.flatMap((path) => {
      const next = moved(path);
      return next === undefined ? [path] : next ? [next] : [];
    });
  });
}

export const setOpen = (path: string, open: boolean): void =>
  change((layout) => {
    layout.open = open ? [...new Set([...layout.open, path])] : layout.open.filter((one) => one !== path);
  });
export const collapseAll = (): void => change((layout) => void (layout.open = []));
