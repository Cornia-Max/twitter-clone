import { EXTENSIONS } from '../../engine/extensions';
import { FileIcon } from '../file-icon';
import { Icon } from '../icon';
import type { Tab } from '../../engine/types';

export const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export function titleOf(tab: Tab): string {
  switch (tab.kind) {
    case 'file':
      return fileName(tab.path);
    case 'diff':
      return `${fileName(tab.path)} (${tab.label})`;
    case 'web':
    case 'markdown':
      return `Preview ${fileName(tab.path)}`;
    case 'extension':
      return `Extension: ${EXTENSIONS.find(({ id }) => id === tab.extension)?.name ?? tab.extension}`;
    case 'welcome':
      return 'Welcome';
    case 'settings':
      return 'Settings';
    case 'keys':
      return 'Keyboard Shortcuts';
  }
}
export function TabIcon({ tab }: { tab: Tab }): React.JSX.Element {
  if (tab.kind === 'file' || tab.kind === 'diff') return <FileIcon name={fileName(tab.path)} />;
  const icon = {
    web: 'open-preview',
    markdown: 'open-preview',
    extension: 'extensions',
    welcome: 'vscode',
    settings: 'settings-gear',
    keys: 'record-keys'
  } as const;
  return (
    <Icon name={icon[tab.kind]} className={tab.kind === 'welcome' ? 'text-(--v-accent)' : 'text-(--v-dim)'} />
  );
}
