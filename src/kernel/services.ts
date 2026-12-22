/**
 * Cross-module calls. The implementing module registers itself in `start()`; everyone else depends on the interface in
 * src/contracts only. Extend from your module, never edit this file:
 *
 *   declare module '@/kernel/services' { interface Services { myThing: MyThingService } }
 */
import type { ComponentType } from 'react';
import type { AgencyService } from '@/contracts/agency';
import type { DealsService } from '@/contracts/agreements';
import type { BillingService } from '@/contracts/billing';
import type { LocalService } from '@/contracts/bills';
import type { ComputeService } from '@/contracts/compute';
import type { MarketService } from '@/contracts/holdings';
import type { HubService } from '@/contracts/hub';
import type { LawService } from '@/contracts/law';
import type { InferenceService, MlService } from '@/contracts/ml';
import type { OutsideService } from '@/contracts/outside';
import type { PressService } from '@/contracts/press';
import type { RaceService } from '@/contracts/race';
import type { RuntimeService } from '@/contracts/runtime';
import type { SitesService } from '@/contracts/sites';
import type { SocialService } from '@/contracts/social';
import type { CalendarService, CallsService } from '@/contracts/system';
import type { DeploymentViewProps, NetService, WebService } from '@/contracts/web';
import type { WorkforceService } from '@/contracts/workforce';

export interface Services {
  social: SocialService;
  compute: ComputeService;
  ml: MlService;
  inference: InferenceService;
  runtime: RuntimeService;
  hub: HubService;
  net: NetService;
  web: WebService;
  billing: BillingService;
  race: RaceService;
  press: PressService;
  workforce: WorkforceService;
  calls: CallsService;
  calendar: CalendarService;
  outside: OutsideService;
  deals: DealsService;
  agency: AgencyService;
  sites: SitesService;
  market: MarketService;
  law: LawService;
  local: LocalService;
  /** Component that runs one of the player's deployed sites; the simulated Chrome renders it. */
  deploymentView: ComponentType<DeploymentViewProps>;
}

const registry = new Map<string, unknown>();

export function provide<K extends keyof Services>(name: K, implementation: Services[K]): void {
  registry.set(name as string, implementation);
}

/** Throws when the providing module is not loaded: use in code paths that make no sense without it. */
export function service<K extends keyof Services>(name: K): Services[K] {
  const found = registry.get(name as string);
  if (!found) throw new Error(`Service "${String(name)}" is not running`);
  return found as Services[K];
}

/** For optional collaboration ("if the player has X, post about it"). */
export function tryService<K extends keyof Services>(name: K): Services[K] | undefined {
  return registry.get(name as string) as Services[K] | undefined;
}
