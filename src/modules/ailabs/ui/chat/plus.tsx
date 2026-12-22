import { Brush, FolderPlus, Globe, Lightbulb, Paperclip } from 'lucide-react';
import { STYLES } from '../../engine/chat/persona';
import { has } from '../../engine/chat/rules';
import { setPrefs } from '../../engine/chat/store';
import { PATHS } from './app';
import type { MenuEntry } from '@/ui/menu';
import type { App } from './app';
import type { Draft } from './draft';

const size = { size: 18, strokeWidth: 1.6 };

/** What the plus button offers in every one of the four. */
export const addFiles = (draft: Draft, label: string): MenuEntry =>
  draft.takesFiles && {
    label,
    icon: <Paperclip {...size} />,
    onSelect: () => void draft.addFiles()
  };
export const webSearch = ({ desk, product }: App, label = 'Web search'): MenuEntry =>
  has(product.id, 'search') && {
    label,
    icon: <Globe {...size} />,
    hint: desk.prefs.webSearch ? 'On' : 'Off',
    onSelect: () => setPrefs(desk.key, { webSearch: !desk.prefs.webSearch })
  };
export const think = ({ desk, product }: App, label: string): MenuEntry =>
  has(product.id, 'thinking') && {
    label,
    icon: <Lightbulb {...size} />,
    hint: desk.prefs.thinking === 'high' ? 'On' : 'Off',
    onSelect: () => setPrefs(desk.key, { thinking: desk.prefs.thinking === 'high' ? 'medium' : 'high' })
  };
export const picture = ({ go, product }: App, label = 'Create image'): MenuEntry =>
  product.drawsPictures && {
    label,
    icon: <Brush {...size} />,
    onSelect: () => go('images')
  };
export const toProjects = ({ go, product }: App): MenuEntry =>
  PATHS[product.id].projects && {
    label: 'Projects',
    icon: <FolderPlus {...size} />,
    onSelect: () => go('projects')
  };
/** Styles as a list with a mark at the one in use. */
export const styles = ({ desk }: App): MenuEntry[] =>
  Object.entries(STYLES).map(([id, { name }]) => ({
    label: name,
    checked: desk.prefs.style === id,
    onSelect: () => setPrefs(desk.key, { style: id })
  }));
