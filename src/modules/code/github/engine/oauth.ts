import { clock, HOUR } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { github } from './state';

/** Products that offer "Continue with GitHub" for the player's repositories, and the only addresses they are led back to. */
export const CLIENTS: Record<string, { name: string; brand: string; site: string; asks: string[] }> = {
  vercel: {
    name: 'Vercel',
    brand: 'vercel',
    site: 'https://vercel.com',
    asks: [
      'Read and write access to code, commit statuses, deployments and pull requests',
      'Read your email address'
    ]
  },
  v0: {
    name: 'v0 by Vercel',
    brand: 'v0',
    site: 'https://v0.app',
    asks: ['Read and write access to code and pull requests', 'Read your email address']
  }
};

/** The address a product opens; `path` is where it wants the player back. */
export const authorizeUrl = (client: string, path: string, inApp: boolean): string =>
  `https://github.com/login/oauth/authorize?${new URLSearchParams({
    client_id: client,
    redirect_uri: `${CLIENTS[client].site}${path}`,
    ...(inApp && { app: '1' })
  }).toString()}`;

export const rememberReturn = (to: string): void => {
  if (/^\/(?![/\\])/.test(to) && github.get().comeBack?.to !== to)
    github.set((s) => void (s.comeBack = { to, until: clock.now() + HOUR }));
};

/** Where the player goes now that they are signed in. */
export function leadBack(done = true): string {
  const { comeBack } = github.get();
  if (done && comeBack) github.set((s) => void (s.comeBack = null));
  return comeBack && comeBack.until > clock.now() ? comeBack.to : '/';
}

export const withReturn = (page: string, next: string): string =>
  next && next !== '/' ? `${page}?return_to=${encodeURIComponent(next)}` : page;

/** Back to the product that asked, in the app or the tab the player came from. */
export function goBack(query: URLSearchParams): void {
  const client = CLIENTS[query.get('client_id') ?? ''];
  const target = query.get('redirect_uri') ?? '';
  if (!client) return;
  const inApp = query.has('app');
  openUrl(target.startsWith(`${client.site}/`) ? target : client.site, { preferApp: inApp, newTab: inApp });
}

export const isGranted = (client: string): boolean => !!github.get().grants[client];
export const grant = (client: string): void => github.set((s) => void (s.grants[client] = clock.now()));
