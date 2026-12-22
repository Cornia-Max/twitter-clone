import { createContext, useContext } from 'react';
import type { HostingProject } from '@/contracts/web';
import type { Scope } from './engine/state';

export interface Nav {
  scope: Scope;
  go: (to: string, options?: { replace?: boolean }) => void;
  /** Address of a page of the team: 'domains', 'settings/billing', '' for the overview. */
  team: (page?: string) => string;
  /** Address of a page of a project: 'deployments', 'settings/domains', '' for its overview. */
  project: (project: Pick<HostingProject, 'name'>, page?: string) => string;
}

export const NavContext = createContext<Nav | null>(null);

export function useNav(): Nav {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('Outside the dashboard');
  return nav;
}

/** The address people should be given: a working domain of their own first. */
export const publicHost = (project: HostingProject): string =>
  project.domains.find((d) => d.verified && !d.redirect)?.name ?? project.defaultHost;
