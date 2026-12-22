import { useState } from 'react';
import { service } from '@/kernel/services';
import { currentCompany } from '@/world/company';
import { connectMissing, needsOf, siteOf } from '@/world/connect';
import { textsOf } from '../../../engine/v0/project';
import { ConnectCard } from '../../v0/connect-card';
import { useProjectSite } from '../../v0/use';
import { launch } from '../engine/git';
import type { HostingProject } from '@/contracts/web';

const nameOf = (project: HostingProject): string => currentCompany()?.name ?? project.name;

/** Fills in what an imported project reads from its environment, as far as the player's accounts have it. */
export async function fillIn(project: HostingProject): Promise<boolean> {
  return connectMissing(siteOf(project.id, nameOf(project), await textsOf(project.volume, project.root)));
}

/** The accounts a project needs: connected ones to look at and take off, missing ones to fill in. */
export function ProjectConnect({
  project,
  missingOnly
}: {
  project: HostingProject;
  /** Nothing to see here once everything is there. */
  missingOnly?: boolean;
}): React.JSX.Element | null {
  const site = useProjectSite(project, nameOf(project));
  const [busy, setBusy] = useState(false);
  if (!site?.names.length || (missingOnly && needsOf(site).every(({ met }) => met))) return null;
  const again = (): void => {
    const web = service('web');
    const live = web.project(project.id)?.deployments.find(({ id }) => id === project.productionId);
    // Values only reach a site with the next deployment.
    if (live) launch(web.deploy(project.id, live.message, { redeployOf: live.id, target: 'production' }));
  };
  return (
    <ConnectCard
      site={site}
      busy={busy}
      onChanged={again}
      onAuto={() => {
        setBusy(true);
        void fillIn(project)
          .then((changed) => changed && again())
          .finally(() => setBusy(false));
      }}
    />
  );
}
