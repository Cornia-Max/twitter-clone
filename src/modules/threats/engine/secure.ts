import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { newToken } from '@/kernel/ids';
import { containerVolume } from '@/contracts/runtime';
import { getActor } from '@/world/actors';
import { companies } from '@/world/company';
import { issuerOf } from './issuers';
import { hostOf, look } from './look';
import { finish } from './incidents';
import { setShield } from './shield';
import { loot, openingOf, running, threats } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Opening } from '@/contracts/security';

/* Closing what is open, for real: as the player's own people do it, with the access they have. */

type Outcome = { ok: boolean; text: string };
const done = (text: string): Outcome => ({ ok: true, text });
const owner = (text: string): Outcome => ({ ok: false, text });

async function closeSsh(machineId: Id): Promise<Outcome> {
  const machine = tryService('compute')?.machine(machineId);
  if (!machine) return done('The machine is gone.');
  const volume = containerVolume(machineId);
  const file = '/etc/ssh/sshd_config.d/00-keys-only.conf';
  try {
    await vfs.write(volume, file, 'PasswordAuthentication no\nPermitRootLogin prohibit-password\n');
    // The first value counts, so whatever comes later in other files has no say.
    const main = await vfs.readText(volume, '/etc/ssh/sshd_config');
    if (!/^\s*Include\s+\/etc\/ssh\/sshd_config\.d/m.test(main))
      await vfs.write(volume, '/etc/ssh/sshd_config', `Include /etc/ssh/sshd_config.d/*.conf\n${main}`);
  } catch {
    return owner(`${machine.name} could not be reached.`);
  }
  return done(`${machine.name} accepts keys only: ${file}.`);
}

function closeNotebook(machineId: Id): Outcome {
  const machine = tryService('compute')?.machine(machineId);
  const cloud = tryService('cloud');
  if (!machine || !cloud) return done('The machine is gone.');
  const weak = machine.env?.JUPYTER_PASSWORD ?? machine.env?.JUPYTER_TOKEN;
  const open = /(token|password)=(''|""|\s|$)/i.test(machine.startCommand ?? '');
  // A start command without a password is somebody's decision: the port is closed instead of rewriting it.
  const result =
    weak !== undefined && !open
      ? cloud.editPod(machineId, { env: { ...machine.env, JUPYTER_PASSWORD: newToken('', 24) } })
      : cloud.editPod(machineId, {
          ports: (machine.ports ?? [])
            .filter(({ port }) => port !== 8888)
            .map(({ port, protocol }) => `${port}/${protocol}`)
            .join(',')
        });
  if (!result.ok) return owner(result.message ?? 'The provider refused the change.');
  return done(
    weak !== undefined && !open
      ? `Jupyter on ${machine.name} has a long random password now. It is in the environment variables of the pod.`
      : `Port 8888 of ${machine.name} is closed.`
  );
}

async function revoke(opening: Opening): Promise<Outcome> {
  const key = loot.get().keys[opening.id];
  const issuer = key && issuerOf(key.issuerId);
  if (!key || !issuer) return done('The key does not work any more.');
  if (issuer.revoke && (await issuer.revoke(key.secret))) return done(`${opening.what} was revoked.`);
  return owner(`Only the account owner can revoke it, in the settings of ${issuer.name}. ${opening.remedy}`);
}

function endAccess(employeeId: Id): Outcome {
  const person = getActor(companies.get().employees[employeeId]?.actorId ?? '');
  threats.set((s) => void (s.closedAccess[employeeId] = clock.now()));
  return done(
    `All accounts of ${person?.name ?? 'the former employee'} are closed and their sessions ended.`
  );
}

function train(actorId: Id): Outcome {
  threats.set((s) => void (s.trainedAt[actorId] = clock.now()));
  return done(
    `${getActor(actorId)?.name ?? 'They'} knows now to call back before paying, and what a wrong sender looks like.`
  );
}

async function renew(domainId: Id): Promise<Outcome> {
  const web = tryService('web');
  const domain = web?.domains().find(({ id }) => id === domainId);
  if (!web || !domain) return owner('The domain is not in the account any more.');
  if (web.domainStage(domain) !== 'active')
    return owner(`${domain.name} has to be renewed by its owner at ${domain.registrar}.`);
  const { ok, message } = web.updateDomain(domainId, { autoRenew: true });
  return ok ? done(`${domain.name} renews itself from now on.`) : owner(message ?? 'The registrar refused.');
}

export async function secure(openingId: Id): Promise<Outcome> {
  const opening = openingOf(openingId);
  if (!opening) return done('There is nothing open there any more.');
  const outcome = await close(opening);
  if (outcome.ok) await look(true);
  return outcome;
}

async function close(opening: Opening): Promise<Outcome> {
  switch (opening.kind) {
    case 'leaked_key':
      return revoke(opening);
    case 'open_ssh':
      return closeSsh(opening.ref);
    case 'open_notebook':
      return closeNotebook(opening.ref);
    case 'domain_lapsing':
      return renew(opening.ref);
    case 'unlimited_cards':
      threats.set((s) => void (s.cardLimitsAt = clock.now()));
      return done('The checkout accepts five attempts per visitor and hour.');
    case 'unshielded_site': {
      const project = tryService('web')?.project(opening.ref);
      if (!project) return done('The site is gone.');
      setShield(hostOf(project), { rateLimit: true });
      for (const incident of running('flood'))
        if (incident.ref === project.id)
          finish(incident.id, 'Requests are limited per visitor now; the flood runs dry.', clock.now(), true);
      return done(`${hostOf(project)} answers a visitor at most 60 times a minute.`);
    }
    case 'former_access':
      return endAccess(opening.ref);
    case 'careless_staff':
      return train(opening.ref);
    case 'open_data':
      return owner(`The code of the site has to change. ${opening.remedy}`);
    default:
      return owner(opening.remedy);
  }
}

/** What somebody who works on it needs, from the size of the job. */
export const EFFORT: Partial<Record<Opening['kind'], Ms>> = {
  careless_staff: DAY / 2,
  former_access: DAY / 12,
  domain_lapsing: DAY / 24
};
