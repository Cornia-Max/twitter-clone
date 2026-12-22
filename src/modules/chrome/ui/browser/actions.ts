import { chaos } from '@/kernel/rng';
import { look, shown } from '@/world/pictures';
import { mimeOf } from '@/ui/mime';
import { pickFile } from '@/ui/file-picker';
import { isInstalled, openApp, os, share, toast } from '@/os/api';
import { copyText } from '@/os/share-sheet';
import { destination, isDownload, NEW_TAB, searchUrl } from '../../engine/address';
import {
  activeTab,
  addBookmark,
  closeTab,
  currentEntry,
  isBookmarked,
  move,
  openTab,
  removeBookmark,
  reopenTab,
  tabs,
  tabTitle,
  visit
} from '../../engine/browser';
import { download } from '../../engine/downloads';
import { appFor } from '../../engine/suggest';
import { reload } from './page-state';
import type { Id } from '@/contracts/common';
import type { Tab } from '../../engine/browser';

export const front = (): Tab | undefined => activeTab(tabs.get());

/** Follows an address in a tab; files are saved instead of shown. */
export function open(tabId: Id, url: string, options: { replace?: boolean; newTab?: boolean } = {}): void {
  if (isDownload(url)) return void save(url);
  if (options.newTab) {
    const tab = tabs.get().tabs.find(({ id }) => id === tabId);
    openTab(url, { openerId: tabId, incognito: tab?.incognito });
  } else visit(tabId, url, options);
}

/** What Enter does in the address bar. */
export function enter(tabId: Id, text: string): void {
  const url = destination(text);
  if (!url) return;
  const tab = tabs.get().tabs.find(({ id }) => id === tabId);
  if (tab && currentEntry(tab).url === url) reload(tabId);
  else open(tabId, url);
}

export async function save(url: string, title?: string): Promise<void> {
  toast('Downloading file...');
  const item = await download({ url, title });
  if (item.status === 'failed') toast(`Download failed: ${item.error}`);
  else toast(`${item.name} downloaded`, { label: 'Open', run: () => openFile(item.path) });
}

/** Pictures and films open in Photos, everything else in Files, which shows it or offers the app that can. */
export function openFile(path: string): void {
  if (/^(image|video)\//.test(mimeOf(path)) && isInstalled('photos'))
    openApp('photos', `/view?path=${encodeURIComponent(path)}`);
  else openApp('files', `/open?volume=phone&path=${encodeURIComponent(path)}`);
}

/** An address turned out to be a file: it is saved, and the tab stays where the link was. */
export function saveInstead(tabId: Id, url: string): void {
  void save(url);
  if (!move(tabId, -1)) visit(tabId, NEW_TAB, { replace: true });
}

/** Keeps a copy of the page on the phone. */
export const savePage = (tab: Tab): Promise<void> => save(currentEntry(tab).url, tabTitle(tab));

export function toggleBookmark(tab: Tab, folder?: string): void {
  const { url } = currentEntry(tab);
  const known = isBookmarked(url);
  if (known) {
    removeBookmark(known.id);
    toast('Bookmark removed', { label: 'Undo', run: () => void addBookmark(known, known.folder) });
  } else {
    const made = addBookmark({ url, title: tabTitle(tab) }, folder);
    toast(`Bookmark saved in ${made.folder}`, { label: 'Undo', run: () => removeBookmark(made.id) });
  }
}

export function closeWithUndo(tab: Tab): void {
  closeTab(tab.id);
  if (!tab.incognito && currentEntry(tab).url !== NEW_TAB)
    toast(`Closed ${tabTitle(tab)}`, { label: 'Undo', run: () => reopenTab(tab.id) });
}

/** The system's Back: a page back, or the tab away when a link opened it. False when there is nothing behind it. */
export function goBack(): boolean {
  const tab = front();
  if (!tab) return false;
  if (move(tab.id, -1)) return true;
  if (tab.openerId && tabs.get().tabs.some(({ id }) => id === tab.openerId)) {
    closeTab(tab.id);
    return true;
  }
  return false;
}

export const sharePage = (tab: Tab): void =>
  void share({ url: currentEntry(tab).url, title: tabTitle(tab), text: tabTitle(tab) });

export async function copyLink(url: string): Promise<void> {
  if (await copyText(url)) toast('Link copied');
}

/** Goes to the same place in the installed app, if there is one. */
export function openInApp(url: string): void {
  const app = appFor(url);
  if (!app) return;
  const { pathname, search } = new URL(url);
  openApp(app.id, pathname + search);
}

export const installedAppFor = (url: string): { id: string; name: string } | undefined => {
  const app = appFor(url);
  return app && app.id !== 'chrome' && app.id !== 'news' && os.get().installed.includes(app.id)
    ? app
    : undefined;
};

/** Google Lens: says what a picture shows and searches for that. */
export async function searchWithPicture(tabId: Id | undefined): Promise<void> {
  const file = await pickFile({ accept: 'image/*' });
  if (!file) return;
  const item = {
    id: `lens${chaos.int(0, 1e9)}`,
    kind: 'image' as const,
    url: file.url,
    provenance: 'player' as const
  };
  toast('Looking at the picture...');
  await look([item], 'live').catch(() => undefined);
  const text = shown(item);
  if (!text) return toast('Lens could not tell what is in the picture');
  const words = text.split(/[.;:]/)[0].split(/\s+/).slice(0, 12).join(' ');
  if (tabId) visit(tabId, searchUrl(words));
  else openTab(searchUrl(words));
}

interface Recognition {
  lang: string;
  start: () => void;
  onresult: (event: { results: { transcript: string }[][] }) => void;
  onerror: (event: { error: string }) => void;
}
const recogniser = (): (new () => Recognition) | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;

export const canListen = (): boolean => !!recogniser();

export function listen(onText: (text: string) => void): void {
  const Recogniser = recogniser();
  if (!Recogniser) return toast('This browser cannot listen');
  const ear = new Recogniser();
  ear.lang = navigator.language;
  ear.onresult = ({ results }) => onText(results[0][0].transcript);
  ear.onerror = ({ error }) =>
    toast(
      error === 'not-allowed' ? 'Allow the microphone to search by voice' : 'Didn’t catch that. Try again.'
    );
  ear.start();
  toast('Listening...');
}
