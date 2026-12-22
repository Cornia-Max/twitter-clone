import type { Id } from '@/contracts/common';

/**
 * A page that hangs takes the whole app with it, and would do so again at every start. So before a deployment is opened
 * out of sight that is noted in the one store that keeps it whatever happens next; the note goes when the page is done.
 */
const key = (deploymentId: Id): string => `web.opening:${deploymentId}`;
/** The app can also be closed the hard way in those seconds, so one note alone proves nothing. */
const MAX_ATTEMPTS = 2;

const attempts = (deploymentId: Id): number => Number(localStorage.getItem(key(deploymentId)) ?? 0);

export const isStuck = (deploymentId: Id): boolean => attempts(deploymentId) >= MAX_ATTEMPTS;

export async function noted<T>(deploymentId: Id, open: () => Promise<T>): Promise<T> {
  const before = attempts(deploymentId);
  const leave = (): void => {
    if (before) localStorage.setItem(key(deploymentId), String(before));
    else localStorage.removeItem(key(deploymentId));
  };
  localStorage.setItem(key(deploymentId), String(before + 1));
  window.addEventListener('pagehide', leave);
  try {
    return await open();
  } finally {
    window.removeEventListener('pagehide', leave);
    localStorage.removeItem(key(deploymentId));
  }
}
