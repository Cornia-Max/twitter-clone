import type { Deployment, HostingProject } from '@/contracts/web';

/** Previews of v0 have addresses of their own while a project is being written. The network asks here first. */
type Finder = (host: string) => { project: HostingProject; deployment?: Deployment } | null;

let finder: Finder | undefined;
export const servePreviews = (find: Finder): (() => void) => {
  finder = find;
  return () => void (finder === find && (finder = undefined));
};
export const PREVIEW_HOSTS = '.vusercontent.net';
export const previewAt = (host: string): ReturnType<Finder> =>
  host.endsWith(PREVIEW_HOSTS) ? (finder?.(host) ?? null) : null;
