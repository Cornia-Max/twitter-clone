import { standIn } from './front';
import { openStudio } from './studio';
import type { SiteLook } from '@/contracts/sites';

/** How their website looks, for a page of theirs that is built here (the customer area). */
export async function look(host: string): Promise<SiteLook | null> {
  const studio = await openStudio(`https://${host}/`, { html: standIn(host) ?? undefined }).catch(() => null);
  if (!studio) return null;
  try {
    return studio.error ? null : (await studio.inspect()).look;
  } catch {
    return null;
  } finally {
    studio.close();
  }
}
