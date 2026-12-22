import { clock } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { startContactForms } from './contact';
import { resumeBuilds } from './deploy';
import { renewalDue, startDomains } from './domains';
import { webService } from './index';
import { startMailboxes } from './hosted/mailboxes';
import { startHosted } from './hosted/watch';
import { startApi } from './names/api';
import { startAuctions } from './names/auctions';
import { startContact } from './names/contact';
import { startMoves } from './names/moves';
import { startRedirects } from './names/redirects';
import { startSales } from './names/sales';
import { startTalks } from './names/talks';
import { startDrops } from './drops';
import { net } from './net';
import { domainConfig } from './resolve';
import { web } from './state';
import { DeploymentView } from './view';
import { startSiteTalk } from './talk/visitors';
import { describeSites, startVisitors } from './visitors';
import type { Unsubscribe } from '@/contracts/common';

export function startWeb(): Unsubscribe[] {
  provide('web', webService);
  provide('net', net);
  provide('deploymentView', DeploymentView);
  contributeBrief('web', describeSites);
  resumeBuilds();
  return [
    ...startHosted(),
    ...startMailboxes(),
    ...startDomains(),
    ...startDrops(),
    ...startTalks(),
    startMoves(),
    ...startAuctions(),
    ...startSales(),
    startRedirects(),
    startApi(),
    ...startContact(),
    ...startVisitors(),
    ...startSiteTalk(),
    startContactForms()
  ];
}

/** Keeps `verified` on a project's domains in step with DNS and certificates. */
export function refreshDomains(): void {
  for (const project of Object.values(web.get().projects))
    for (const { name, verified } of project.domains) {
      if (renewalDue(name, clock.now())) continue;
      const valid = domainConfig(project, name).status === 'valid';
      if (valid !== verified)
        web.set((s) => {
          const domain = s.projects[project.id]?.domains.find((d) => d.name === name);
          if (domain) domain.verified = valid;
        });
    }
}
