import { slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';

/**
 * A page that stays open for days outlives the version of the site it came from, and then cannot load the screens of
 * apps that were not opened before. It never restarts by itself: a program may be running in the terminal for hours.
 */
export async function isOutdated(): Promise<boolean> {
  const { buildId } = (window as { __NEXT_DATA__?: { buildId?: string } }).__NEXT_DATA__ ?? {};
  if (!buildId || buildId === 'development' || !navigator.onLine) return false;
  try {
    // What a build leaves behind on the server is gone as soon as a newer one is online.
    const found = await fetch(`/_next/static/${buildId}/_buildManifest.js`, {
      method: 'HEAD',
      cache: 'no-store'
    });
    return found.status === 404;
  } catch {
    return false;
  }
}

export async function reload(): Promise<void> {
  await Promise.all([slices.flushAll(), vfs.flush()]);
  location.reload();
}
