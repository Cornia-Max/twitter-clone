import { clock, SECOND } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { checkScript, clientOf, Limiter, passedCheck, stand } from '../../../engine/front';
import { hostingFor } from '../../../engine/resolve';
import { requestId } from '../../../engine/routes';
import { web } from '../../../engine/state';
import { countStopped } from '../../../engine/visitors';
import { vercel } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { HostingProject, SimResponse } from '@/contracts/web';
import type { Firewall, RateLimit } from './state';

/** The firewall of a project. Whoever attacks a site learns from the `security` service what stands in front of it. */

const COOKIE = '_vcrcs';
/** What a team member sets when they are told to protect a site. */
const USUAL: RateLimit = { path: '/', requests: 60, windowS: 60 };

const CHECK = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vercel Security Checkpoint</title><style>
html,body{height:100%;margin:0}body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;background:#fff;color:#171717;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
i{width:28px;height:28px;border:2px solid #0002;border-top-color:currentColor;border-radius:50%;animation:s 1s linear infinite}@keyframes s{to{transform:rotate(1turn)}}
p{margin:0}footer{position:absolute;bottom:24px;font-size:13px;color:#7d7d7d}@media(prefers-color-scheme:dark){body{background:#000;color:#ededed}i{border-color:#fff3;border-top-color:currentColor}}
</style></head><body><i></i><p>We're verifying your browser</p><footer>Vercel Security Checkpoint</footer>${checkScript(COOKIE, 3)}</body></html>`;

const mitigated = (how: string, status: number, body: string, type: string, more = {}): SimResponse => ({
  status,
  headers: {
    server: 'Vercel',
    'x-vercel-id': requestId(),
    'x-vercel-mitigated': how,
    'cache-control': 'private, no-store, max-age=0',
    'content-type': `${type}; charset=utf-8`,
    ...more
  },
  body
});

const limiter = new Limiter();

const guard = (): Unsubscribe =>
  stand(async (request, next) => {
    const { hostname, pathname } = new URL(request.url);
    const id = hostingFor(hostname)?.project.id;
    const rules = id ? vercel.get().firewall[id] : undefined;
    if (!id || !rules) return next(request);
    const now = clock.now();
    if ((rules.challengeUntil ?? 0) > now && !passedCheck(request, COOKIE)) {
      countStopped(request, 'denied');
      return mitigated('challenge', 429, CHECK, 'text/html');
    }
    if (rules.limit && request.origin !== 'function' && pathname.startsWith(rules.limit.path)) {
      const { requests, windowS } = rules.limit;
      // People who are only counted come from everywhere; what is limited is one address.
      const wait =
        request.origin === 'visitor'
          ? 0
          : limiter.wait(`${id}:${clientOf(request)}`, requests, windowS * SECOND, now);
      if (wait) {
        countStopped(request, 'denied');
        return mitigated('deny', 429, 'Too Many Requests\n', 'text/plain', { 'retry-after': `${wait}` });
      }
    }
    return next(request);
  });

const hostsOf = ({ defaultHost, domains }: HostingProject): string[] => [
  defaultHost,
  ...domains.filter(({ redirect }) => !redirect).map(({ name }) => name)
];

/** Tells `security` what is on, and takes over what somebody of the team has switched on for the player. */
export function syncFirewall(): void {
  const security = tryService('security');
  if (!security) return;
  for (const project of Object.values(web.get().projects)) {
    const hosts = hostsOf(project);
    const { limit, challengeUntil = 0 } = vercel.get().firewall[project.id] ?? {};
    if (!limit && hosts.some((host) => security.shieldOf(host).rateLimit)) {
      changeFirewall(project.id, { limit: USUAL });
      continue;
    }
    for (const host of hosts) {
      const shield = security.shieldOf(host);
      if (!!shield.rateLimit !== !!limit || (shield.challengeUntil ?? 0) !== challengeUntil)
        security.setShield(host, { rateLimit: !!limit, challengeUntil });
    }
  }
}

export function changeFirewall(projectId: Id, patch: Firewall): void {
  const project = web.get().projects[projectId];
  if (!project) return;
  vercel.set((s) => void Object.assign((s.firewall[projectId] ??= {}), patch));
  // Before the next look, or a rule that was just deleted would come back.
  if ('limit' in patch)
    for (const host of hostsOf(project))
      tryService('security')?.setShield(host, { rateLimit: !!patch.limit });
  syncFirewall();
}

export const challengeFor = (projectId: Id, ms: Ms): void =>
  changeFirewall(projectId, { challengeUntil: ms ? clock.now() + ms : 0 });

export const startFirewall = (): Unsubscribe => guard();
