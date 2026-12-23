import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { provide, tryService } from '@/kernel/services';
import { accountsState } from '@/world/accounts-state';
import { handleMailTo } from '@/world/comms';
import { playerName } from '@/world/player';
import { startVishing } from './vishing';
import { startBounty } from './bounty';
import { addCheckout, enter, given } from './deeds';
import { startGrants } from './grants';
import { lossAt } from './incidents';
import { addIssuer } from './issuers';
import { hear, look, spotKeys } from './look';
import { pageAt, servePages, takeDown, whenGiven } from './pages';
import { hurry, startProwl } from './prowl';
import { rouse } from './rouse';
import { secure } from './secure';
import { setShield, shieldOf } from './shield';
import { allIncidents, incidentOf, openings, publicView, threats } from './state';
import { startTurns } from './turn';
import { onPayment, tend, throttleSites } from './upkeep';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { SecurityService } from '@/contracts/security';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'threats.takedown': { host: string };
    'threats.due': { incidentId: Id };
  }
}

const HOST = /(?:https?:\/\/|\b)([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;

/** Reported pages go when somebody at the host has read the mail: hours, seldom a day. */
function report({ about, host, incidentId }: Parameters<SecurityService['report']>[0]): void {
  const named = [host ?? '', ...[...about.matchAll(HOST)].map(([, name]) => name)];
  for (const name of new Set(named.map((n) => n.toLowerCase())))
    if (pageAt(name) && !pageAt(name)?.downAt)
      schedule(
        'threats.takedown',
        { host: name },
        { in: rng(name).float(2, 26) * HOUR, key: `threats.takedown:${name}` }
      );
  const incident = incidentId ? incidentOf(incidentId) : undefined;
  if (incident)
    tryService('law')?.complain({
      about: `${playerName()} reports: ${about.slice(0, 600)}\nOn record: ${incident.target}, since ${new Date(incident.startedAt).toDateString()}, ${incident.trace.map(({ text }) => text).join(' ')}`,
      authority: 'police'
    });
}

export const security: SecurityService = {
  posture: () => look(),
  known: openings,
  incidents: () => {
    const now = clock.now();
    return allIncidents().map((i) => ({ ...publicView(i), lossCents: lossAt(i, now) }));
  },
  secure,
  shieldOf,
  setShield: (host, patch) => {
    setShield(host, patch);
    void refresh();
  },
  report,
  issuer: addIssuer,
  checkout: addCheckout
};

export async function refresh(at: Ms = clock.now()): Promise<void> {
  await tend(at);
  throttleSites();
}

const LOOK_EVERY = HOUR / 2;

/** From time to time, and right away when something new is online. */
async function lookAgain(): Promise<void> {
  const before = new Set(openings().map(({ id }) => id));
  const now = await look(true);
  if (now.some(({ id, kind }) => !before.has(id) && kind !== 'public_address')) hurry();
}
const safely = (work: () => Promise<unknown>) => (): void =>
  void work().catch((error: unknown) => console.warn('[threats]', error));

/** The deadline of a demand passes: they have to show whether they meant it. */
function watchDemands(): void {
  for (const { id, demand, status } of allIncidents())
    if (demand && status !== 'over')
      schedule('threats.due', { incidentId: id }, { at: demand.dueAt, key: `threats.due:${id}` });
}

export function startThreats(): () => void {
  provide('security', security);
  whenGiven((host) => given(host, clock.now()));
  servePages();
  throttleSites();
  const again = safely(lookAgain);
  const stops: Unsubscribe[] = [
    ...startGrants(),
    ...startProwl(),
    ...startTurns(),
    ...startBounty(),
    ...startVishing(),
    onTask('threats.enter', ({ host }, task) => void enter(host, task.at)),
    onTask('threats.takedown', ({ host }, task) => void takeDown(host, task.at)),
    onTask('threats.due', ({ incidentId }, task) => {
      const incident = incidentOf(incidentId);
      if (!incident?.demand || incident.status === 'over' || clock.now() - task.at > 5 * DAY) return;
      const { cents, paidCents } = incident.demand;
      if (paidCents < cents)
        rouse(
          incident.actorId,
          'The time you gave the player is over and the money has not come. Do what you said, or let it go.'
        );
    }),
    bus.on('money.txn', onPayment),
    bus.on('x.posted', (post) => {
      hear(post);
      again();
    }),
    bus.on('github.secret', ({ fullName, path, secret }) => {
      spotKeys([{ secret, where: `${path} in the history of ${fullName} on GitHub` }]);
      again();
    }),
    bus.on('site.deployed', again),
    bus.on('hub.repo', again),
    bus.on('security.incident', ({ incident }) => {
      if (incident.demand) watchDemands();
      if (incident.kind === 'flood') throttleSites();
    }),
    accountsState.subscribe(safely(() => refresh())),
    ...['reportphishing@apwg.org', 'phishing@paypal.com', 'abuse@vercel.com'].map((address) =>
      handleMailTo(address, (email) => report({ about: `${email.subject}\n${email.text}` }))
    )
  ];
  safely(() => refresh())();
  if (clock.now() - threats.get().lookedAt > LOOK_EVERY) again();
  return () => stops.forEach((stop) => stop());
}

export const lookRegularly = safely(lookAgain);
