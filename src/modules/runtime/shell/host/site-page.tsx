import { createRoot } from 'react-dom/client';
import { findSite } from '@/os/api';
import { SiteSurface } from '@/os/surface';

const LONGEST_MS = 6000;
const QUIET_MS = 400;

/** The HTML of a site that is a part of this world: what its server would send. Null when no such site is here. */
export async function siteHtml(url: string): Promise<string | null> {
  const { hostname, pathname, search } = new URL(url);
  const site = findSite(hostname)?.site;
  if (!site) return null;
  const place = document.createElement('div');
  const root = createRoot(place);
  const nowhere = (): void => undefined;
  root.render(
    <SiteSurface site={site} host={hostname} path={pathname + search} navigate={nowhere} back={nowhere} />
  );
  try {
    // Its code arrives first, then what it shows.
    await new Promise<void>((done) => {
      let quiet: ReturnType<typeof setTimeout> | undefined;
      const watcher = new MutationObserver(() => {
        clearTimeout(quiet);
        if (place.textContent?.trim()) quiet = setTimeout(done, QUIET_MS);
      });
      watcher.observe(place, { subtree: true, childList: true, characterData: true });
      setTimeout(done, LONGEST_MS);
    });
    if (!place.textContent?.trim()) return null;
    const title = document.createElement('title');
    title.textContent = site.title;
    return `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n${title.outerHTML}\n</head>\n<body>\n${place.innerHTML}\n</body>\n</html>\n`;
  } finally {
    root.unmount();
  }
}
