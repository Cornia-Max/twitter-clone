import { bus } from '@/kernel/bus';
import { os } from '@/os/api';
import { internalPage, isDownload, toUrl } from './address';
import { activeTab, currentEntry, ensureTab, openTab, tabs, visit } from './browser';
import { download } from './downloads';
import type { Unsubscribe } from '@/contracts/common';

/** A link somebody tapped anywhere on the phone. */
function follow(address: string, newTab?: boolean): void {
  const url = toUrl(address);
  if (!url) return;
  if (isDownload(url)) return void download({ url });
  const tab = activeTab(tabs.get());
  const blank = tab && !tab.incognito && internalPage(currentEntry(tab).url) === 'newtab';
  if (blank) visit(tab.id, url);
  // Only a link inside Chrome has a page to go back to; from another app, Back leads to that app.
  else
    openTab(url, { incognito: false, openerId: newTab && os.get().front === 'chrome' ? tab?.id : undefined });
}

export function startChrome(): Unsubscribe[] {
  ensureTab();
  return [bus.on('os.openUrl', ({ url, newTab }) => follow(url, newTab))];
}
