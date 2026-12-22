import { clock, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { accountsState } from '@/world/accounts-state';
import { getActor, noteAbout } from '@/world/actors';
import { methodOnFile } from '@/world/methods';
import { charge, usd } from '@/world/money';
import { tellCrew } from './aftermath';
import { finish, lose, notice, trace } from './incidents';
import { hostOf } from './look';
import { guarded } from './shield';
import { allIncidents, changeIncident, threats } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Txn } from '@/contracts/money';
import type { StoredIncident } from './state';

/* Whether an attack is still possible is read off the real state of things, never remembered. */

/** Why it is over, and whether the player did that. Null while it goes on. */
async function ended(incident: StoredIncident, at: Ms): Promise<{ end: string; byPlayer: boolean } | null> {
  const { kind, hold, ref, until, target } = incident;
  const compute = tryService('compute');
  if (kind === 'miner') {
    const machine = compute?.machine(ref);
    if (!machine || ['terminated', 'stopped'].includes(machine.status))
      return { end: `${target} was switched off.`, byPlayer: true };
    if (!machine.load.some(({ workId }) => workId === hold.workId))
      return { end: `The process on ${target} was stopped.`, byPlayer: true };
  }
  if (kind === 'key_misuse') {
    const machine = compute?.machine(ref);
    if (!machine || machine.status === 'terminated')
      return (tryService('cloud')?.balanceCents('spheron') ?? 1) <= 0
        ? { end: `${target} was shut off: the credits are used up.`, byPlayer: false }
        : { end: `${target} was deleted.`, byPlayer: true };
  }
  if (kind === 'flood') {
    if (guarded(target))
      return { end: 'The proxy in front of the site turns the requests away.', byPlayer: true };
    const project = tryService('web')?.project(ref);
    if (!project?.productionId) return { end: `${target} is offline.`, byPlayer: true };
  }
  if (kind === 'takeover') {
    const account = accountsState.get().accounts[ref];
    if (!account || account.twoFactor || account.passwordHash !== hold.lock)
      return { end: `The password of ${target} was changed; they are signed out.`, byPlayer: true };
  }
  if (kind === 'defacement') {
    if (hold.deploymentId) {
      const project = tryService('web')?.project(ref);
      if (project?.productionId !== hold.deploymentId)
        return { end: `${target} shows its own page again.`, byPlayer: true };
    } else if (hold.volume && hold.path) {
      const now = await vfs.readText(hold.volume, hold.path).catch(() => '');
      if (now === hold.text) return { end: `${target} has its old text back.`, byPlayer: true };
    }
  }
  return at >= until ? { end: 'They lost interest.', byPlayer: false } : null;
}

/** What an attacker leaves behind when they go: nothing that goes on costing. */
function cleanUp({ kind, hold, ref, target, id, startedAt, capCents }: StoredIncident, at: Ms): void {
  const compute = tryService('compute');
  if (kind === 'miner' && hold.workId) compute?.detach(ref, hold.workId);
  if (kind === 'key_misuse' && compute?.machine(ref) && compute.machine(ref)?.status !== 'terminated')
    void compute.terminate(ref);
  if (kind === 'flood') billFlood(id, target, startedAt, at, capCents);
}

/** Hosting is paid by the request, whoever makes it. Only where a card is on file. */
function billFlood(id: Id, host: string, from: Ms, to: Ms, capCents: number): void {
  const source = methodOnFile('vercel');
  const cents = Math.min(capCents, Math.round(((to - from) / HOUR) * 450));
  if (!source || cents < 100) return;
  const paid = charge({
    source,
    amountCents: cents,
    merchant: 'Vercel',
    memo: 'On-demand usage',
    category: 'hosting',
    ref: `usage:${host}`,
    at: to
  });
  if (!paid.ok) return;
  lose(id, cents);
  trace(id, `${usd(cents)} of additional usage were charged by the host.`, to);
}

export async function tend(at: Ms = clock.now()): Promise<void> {
  for (const incident of allIncidents()) {
    if (incident.status === 'over') continue;
    // After an absence it ended when it ended, not when somebody looked.
    const over = await ended(incident, at);
    if (!over) continue;
    const when = Math.min(at, over.byPlayer ? at : Math.max(incident.until, incident.startedAt));
    if (!over.byPlayer) cleanUp(incident, when);
    else if (incident.kind === 'flood')
      billFlood(incident.id, incident.target, incident.startedAt, when, incident.capCents);
    if (over.byPlayer) notice(incident.id);
    finish(incident.id, over.end, when, over.byPlayer);
    // What was copied stays copied: `held` ends when they have given up on it.
    if (incident.taken && at >= incident.until) changeIncident(incident.id, (i) => void (i.status = 'over'));
  }
}

/* ------------------------------------------------------ the flood -------------------------------------------------- */

const throttled = new Map<Id, Unsubscribe>();

/** While a site is flooded most requests get no answer in time. Everything else is answered by the real deployment. */
export function throttleSites(): void {
  const net = tryService('net');
  const web = tryService('web');
  const active = new Map(
    allIncidents()
      .filter((i) => i.kind === 'flood' && i.status === 'active')
      .map((i) => [i.id, i])
  );
  for (const [id, stop] of throttled)
    if (!active.has(id)) {
      stop();
      throttled.delete(id);
    }
  if (!net || !web) return;
  for (const [id, { ref, target, until }] of active) {
    const project = web.project(ref);
    if (throttled.has(id) || !project || hostOf(project) !== target) continue;
    let asked = 0;
    throttled.set(
      id,
      net.handle(target, async (req) => {
        const live = web.project(ref)?.deployments.find((d) => d.id === web.project(ref)?.productionId);
        const busy = clock.now() < until && !guarded(target) && asked++ % 5 < 3;
        if (busy || !live?.host)
          return {
            status: 503,
            headers: { 'content-type': 'text/html; charset=utf-8', 'retry-after': '30' },
            body: '<!doctype html><title>503: FUNCTION_THROTTLED</title><body style="font:15px system-ui;display:grid;place-content:center;min-height:95vh;margin:0"><p><b>503</b>: This Serverless Function has been rate limited.<br><code>FUNCTION_THROTTLED</code></p></body>'
          };
        const url = new URL(req.url);
        url.host = live.host;
        return net.fetch({ ...req, url: url.href });
      })
    );
  }
}

/* ------------------------------------------------------- money ---------------------------------------------------- */

/** Somebody was paid. Whoever gets money for nothing knows where there is more. */
export function onPayment(txn: Txn): void {
  if (txn.amountCents >= 0 || txn.status === 'declined') return;
  const text = `${txn.merchant} ${txn.memo ?? ''}`.toLowerCase();
  for (const { actorId, role } of Object.values(threats.get().crews)) {
    const actor = getActor(actorId);
    const address = actor?.handles.email?.toLowerCase();
    if (!actor || role === 'finder' || role === 'beggar') continue;
    if (
      !(address && text.includes(address)) &&
      !(actor.name.length > 3 && text.includes(actor.name.toLowerCase()))
    )
      continue;
    if (allIncidents().some(({ id }) => id === txn.ref)) continue;
    const cents = -txn.amountCents;
    threats.set((s) => {
      s.crews[actorId].earnedCents += cents;
      s.crews[actorId].lastAt = txn.at;
    });
    noteAbout(actorId, `The player paid me ${usd(cents)}. They pay when pressed.`, 0, 10);
    const open = allIncidents().find((i) => i.actorId === actorId && i.status !== 'over' && i.demand);
    if (!open?.demand) {
      tellCrew(actorId, `${usd(cents)} from the player arrived.`);
      return;
    }
    changeIncident(open.id, (i) => {
      i.demand!.paidCents += cents;
      i.lossCents += cents;
    });
    const enough = open.demand.paidCents + cents >= open.demand.cents;
    if (enough) {
      if (open.status === 'active') cleanUp(open, txn.at);
      finish(open.id, `${usd(open.demand.cents)} was paid.`, txn.at);
      if (open.taken) changeIncident(open.id, (i) => void (i.status = 'over'));
    }
    tellCrew(actorId, `The player paid ${usd(cents)} of the ${usd(open.demand.cents)} you asked for.`);
    return;
  }
}
