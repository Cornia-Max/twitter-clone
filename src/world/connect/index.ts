import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { namesRead } from './names';
import type { Attachment, Connector, Need, Site } from '@/contracts/connect';
import type { Id, Unsubscribe } from '@/contracts/common';

/**
 * Connects a hosted project to the accounts it needs: finds out what its code reads from the environment, which service
 * hands that out, sets it up there and puts the values into the project. Used by v0, by an imported repository on Vercel
 * and by a project's settings. Values are only ever in the project's environment.
 */

export interface Wiring {
  /** Connect by itself whatever the code needs. On until the player turns it off. */
  auto: boolean;
  attached: Record<string, Attachment>;
  /** Services the player took off again. They stay off until the player connects them or turns the switch on. */
  off?: string[];
}

export const wiring = createSlice('connect', () => ({
  byProject: {} as Record<Id, Wiring>,
  /** What new projects start with. */
  auto: true
}));

const offers = new Map<string, Connector>();

export function offerConnection(connector: Connector): Unsubscribe {
  offers.set(connector.id, connector);
  return () => void (offers.get(connector.id) === connector && offers.delete(connector.id));
}
export const connectors = (): Connector[] => [...offers.values()].sort((a, b) => a.order - b.order);
export const connectorOf = (service: string): Connector | undefined => offers.get(service);

const none: Wiring = { auto: true, attached: {} };
export const wiringOf = (projectId: Id): Wiring =>
  wiring.get().byProject[projectId] ?? { ...none, auto: wiring.get().auto };
export const useWiring = (projectId: Id | undefined): Wiring => {
  const found = wiring.use((s) => ({ own: projectId ? s.byProject[projectId] : undefined, auto: s.auto }));
  return found.own ?? { ...none, auto: found.auto };
};

const change = (projectId: Id, recipe: (own: Wiring) => void): void =>
  wiring.set((s) => recipe((s.byProject[projectId] ??= { auto: s.auto, attached: {} })));

export const setAuto = (projectId: Id, auto: boolean): void =>
  change(projectId, (own) => {
    own.auto = auto;
    if (auto) own.off = undefined;
  });
export const forgetWiring = (projectId: Id): void => wiring.set((s) => void delete s.byProject[projectId]);

/** A project as the connectors see it. `files` are its texts by absolute path; `name` is what the company or site is called. */
export function siteOf(projectId: Id, name: string, files: Map<string, string>): Site {
  const project = tryService('web')?.project(projectId);
  const domain = project?.domains.find(({ verified, redirect }) => verified && !redirect)?.name;
  return {
    projectId,
    name,
    address: `https://${domain ?? project?.defaultHost ?? 'localhost'}`,
    env: project?.env ?? {},
    names: namesRead(files),
    file: (path) => files.get(path)
  };
}

/** What the code of a project needs from outside, service by service, database first. */
export function needsOf(site: Site): Need[] {
  const { names } = site;
  const needs: Need[] = [];
  const known = new Set<string>();
  for (const connector of connectors()) {
    for (const name of names) if (connector.reads(name)) known.add(name);
    if (!connector.wanted(site)) continue;
    const keys = connector.keys(site);
    for (const { name } of keys) known.add(name);
    needs.push({
      service: connector.id,
      name: connector.name,
      brand: connector.brand,
      what: connector.what,
      keys,
      met: keys.every(({ name, optional }) => optional || !!site.env[name])
    });
  }
  const rest = names.filter((name) => !known.has(name));
  if (rest.length)
    needs.push({
      service: 'own',
      name: 'Your own values',
      brand: 'vercel',
      what: 'Only you know these',
      keys: rest.map((name) => ({
        name,
        label: name,
        example: 'Value',
        secret: /KEY|SECRET|TOKEN|PASS/.test(name)
      })),
      met: rest.every((name) => !!site.env[name]),
      own: true
    });
  return needs;
}

function setEnv(projectId: Id, values: Record<string, string>, gone: string[] = []): void {
  const web = tryService('web');
  const project = web?.project(projectId);
  if (!web || !project) return;
  const env = { ...project.env, ...values };
  for (const name of gone) delete env[name];
  web.updateProject(projectId, { env });
}

/** The same site with the environment as it is now. */
const fresh = (site: Site): Site => ({
  ...site,
  env: tryService('web')?.project(site.projectId)?.env ?? site.env
});

/** Sets a service up for the project, writes the values and tries them with one real request. */
export async function attach(site: Site, service: string): Promise<Attachment> {
  const connector = offers.get(service);
  const account = connector?.account(fresh(site));
  if (!connector || !account) throw new Error(connector?.open.text ?? 'This service is not here.');
  const { env, detail, refs } = await connector.attach(
    fresh(site),
    wiringOf(site.projectId).attached[service]
  );
  setEnv(site.projectId, env);
  const attachment: Attachment = {
    service,
    account: account.name,
    at: clock.now(),
    env: Object.keys(env),
    detail,
    limit: account.limit,
    refs
  };
  // Noted before the test: what exists at the service can be taken back even if the test fails.
  change(site.projectId, (own) => {
    own.attached[service] = attachment;
    own.off = own.off?.filter((one) => one !== service);
  });
  let proof: string;
  try {
    proof = await connector.check(fresh(site));
  } catch (error) {
    const trouble = error instanceof Error ? error.message : 'It did not answer.';
    change(site.projectId, (own) => void (own.attached[service] = { ...attachment, trouble }));
    throw error;
  }
  const tested = { ...attachment, detail: [detail, proof].filter(Boolean).join(', ') };
  change(site.projectId, (own) => void (own.attached[service] = tested));
  return tested;
}

/** Values the player typed. The shape was checked before, here they are tried. */
export async function attachByHand(
  site: Site,
  service: string,
  values: Record<string, string>
): Promise<string> {
  const connector = offers.get(service);
  const before = fresh(site).env;
  setEnv(site.projectId, values);
  if (!connector) return '';
  try {
    const proof = await connector.check(fresh(site));
    change(
      site.projectId,
      (own) =>
        void (own.attached[service] = {
          service,
          account: connector.name,
          at: clock.now(),
          env: [...new Set([...(own.attached[service]?.env ?? []), ...Object.keys(values)])],
          detail: proof,
          refs: {},
          byHand: true
        })
    );
    return proof;
  } catch (error) {
    // A key that opens nothing does not stay behind and break what worked.
    setEnv(
      site.projectId,
      Object.fromEntries(Object.keys(values).flatMap((name) => (before[name] ? [[name, before[name]]] : []))),
      Object.keys(values).filter((name) => !before[name])
    );
    throw error;
  }
}

/** Takes the values out of the project and the key back at the service. */
export async function detach(site: Site, service: string): Promise<void> {
  const attachment = wiringOf(site.projectId).attached[service];
  if (!attachment) return;
  if (!attachment.byHand) await offers.get(service)?.detach(attachment, fresh(site));
  setEnv(site.projectId, {}, attachment.env);
  change(site.projectId, (own) => {
    delete own.attached[service];
    own.off = [...new Set([...(own.off ?? []), service])];
  });
}

/**
 * Whether connecting a service by itself would change something: never what the player typed or took off, and what is
 * there already only when it no longer fits or lost a value. What the account cannot give is not asked for again.
 */
export function due(site: Site, { service, keys }: Need): boolean {
  const connector = offers.get(service);
  const { attached, off } = wiringOf(site.projectId);
  const there = attached[service];
  if (!connector || there?.byHand || off?.includes(service) || !connector.account(site)) return false;
  const missing = keys.filter(({ name, optional }) => !optional && !site.env[name]);
  if (!there) return missing.length > 0;
  return !!connector.stale?.(site, there) || missing.some(({ name }) => there.env.includes(name));
}

/** What a connection in progress is shown as. */
export interface Progress {
  (connector: Connector): (made?: Attachment, error?: string) => void;
}

const running = new Map<Id, Promise<boolean>>();

/**
 * Connects everything the project needs and the player has an account for. The switch counts at every step: turned off
 * half way, nothing further is touched. Resolves with whether something changed. One run per project at a time.
 */
export function connectMissing(site: Site, tell?: Progress): Promise<boolean> {
  const known = running.get(site.projectId);
  if (known) return known;
  const mine = (async () => {
    let changed = false;
    for (const need of needsOf(site)) {
      const { auto, attached } = wiringOf(site.projectId);
      if (!auto) break;
      const { service } = need;
      const now = fresh(site);
      const connector = offers.get(service);
      if (!connector || !(due(now, need) || (attached[service]?.trouble && connector.account(now)))) continue;
      const done = tell?.(connector);
      changed = true;
      try {
        const made = await attach(now, service);
        done?.(made);
      } catch (error) {
        done?.(undefined, error instanceof Error ? error.message : 'did not answer');
      }
    }
    return changed;
  })().finally(() => running.delete(site.projectId));
  running.set(site.projectId, mine);
  return mine;
}
