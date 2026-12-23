import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { service, tryService } from '@/kernel/services';
import { getActor } from '../actors';
import { agreements } from '../agreements';
import { inHomeTime } from '../brief';
import { areaAddress } from './address';
import { fileOf, homeOf, isApproved } from './files';
import { inWords, machinesOf, nodesOf, setMachines } from './machines';
import { tellDesk, writeTo } from './settle';
import type { CustomerFile, CustomerMachines } from '@/contracts/account-desk';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Machine } from '@/contracts/compute';

/* The day machines are handed over, the months they run, and the day they go back. */

const MONTH = 30 * DAY;
const date = (at: Ms): string => inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' });

export const nodesIn = (clusterId: Id): Machine[] =>
  (tryService('compute')?.machines() ?? []).filter(
    (one) => one.clusterId === clusterId && one.status !== 'terminated'
  );
export const loginOf = ({ ssh }: Machine): string =>
  `ssh ${ssh.user}@${ssh.host}${ssh.port === 22 ? '' : ` -p ${ssh.port}`}`;

/** Whether a contract that was signed pays for the months by itself. */
const paidByContract = (actorId: Id): boolean =>
  Object.values(agreements.get().items).some(
    ({ counterpartyId, status, obligations }) =>
      counterpartyId === actorId &&
      status === 'signed' &&
      obligations.some(({ by, check, everyMs }) => by === 'player' && check?.kind === 'payment' && !!everyMs)
  );

function open(file: CustomerFile, one: CustomerMachines, at: Ms): void {
  const { actorId } = file;
  const actor = getActor(actorId)!;
  const regions = service('compute').regions();
  const region = regions.find(({ id }) => /^us/i.test(id)) ?? regions[0];
  const word = file.holder.toLowerCase().match(/[a-z0-9]+/)?.[0] ?? 'node';
  service('cloud').openCluster({
    clusterId: one.id,
    provider: homeOf(actor) ?? actorId,
    skuId: one.skuId,
    gpuCount: one.gpuCount,
    name: `${word}-${one.id.slice(-3).toLowerCase()}`,
    operator: actor.name,
    region: region.name,
    regionId: region.id,
    until: one.until
  });
  setMachines(actorId, one.id, { status: 'running' });
  const nodes = nodesIn(one.id);
  const place = areaAddress(actor)?.url;
  writeTo(actor, {
    own: true,
    at,
    subject: `Your machines at ${actor.name} are ready`,
    text: [
      `${nodesOf(one.gpuCount)} ${nodesOf(one.gpuCount) === 1 ? 'node' : 'nodes'} with ${inWords(one)} are yours until ${date(one.until)}.`,
      nodes[0]?.authorizedKeys?.length
        ? `Log in to the first one:\n${loginOf(nodes[0])}`
        : `To log in, add your SSH public key in the customer area first.`,
      place ? `All nodes with their addresses: ${place}` : '',
      actor.name
    ]
      .filter(Boolean)
      .join('\n\n')
  });
  schedule(
    'account.machines',
    { actorId, id: one.id, step: 'end' },
    { at: one.until, key: `machines-end:${one.id}` }
  );
  if (at + MONTH < one.until)
    schedule(
      'account.machines',
      { actorId, id: one.id, step: 'month' },
      { at: at + MONTH, key: `machines-month:${one.id}` }
    );
}

/** What the record says is what the machines do, whoever changed it. */
function follow(file: CustomerFile): void {
  const cloud = tryService('cloud');
  if (!cloud) return;
  for (const { id, status } of file.machines ?? []) {
    const nodes = nodesIn(id);
    if (file.status === 'closed' && status !== 'ended') setMachines(file.actorId, id, { status: 'ended' });
    else if (status === 'ended') {
      for (const key of [`machines:${id}`, `machines-end:${id}`, `machines-month:${id}`]) cancelTask(key);
      if (nodes.length) cloud.closeCluster(id, 'The reservation is over');
    } else if (status === 'off' && nodes.some((one) => one.status !== 'stopped'))
      cloud.pauseCluster(id, `Switched off by ${getActor(file.actorId)?.name ?? 'the provider'}`);
    else if (status === 'running' && nodes.some((one) => one.status === 'stopped')) cloud.resumeCluster(id);
  }
}

export const watchMachines = (): Unsubscribe[] => [
  onTask('account.machines', ({ actorId, id, step }, { at }) => {
    const file = fileOf(actorId);
    const one = machinesOf(file).find((m) => m.id === id);
    if (!file || !one) return;
    if (step === 'open') {
      // The papers are not through yet: the machines wait, and the last day stays.
      if (!isApproved(file)) {
        if (at + DAY < one.until)
          schedule('account.machines', { actorId, id, step }, { at: at + DAY, key: `machines:${id}` });
        return;
      }
      open(file, one, Math.min(at, clock.now()));
    } else if (step === 'end') {
      setMachines(actorId, id, { status: 'ended' });
      const actor = getActor(actorId)!;
      writeTo(actor, {
        own: true,
        at,
        subject: `Your machines at ${actor.name} have been returned`,
        text: `The term for ${inWords(one)} is over. The nodes are switched off and their disks are erased.\n\n${actor.name}`
      });
    } else {
      if (at + MONTH < one.until)
        schedule('account.machines', { actorId, id, step }, { at: at + MONTH, key: `machines-month:${id}` });
      if (!paidByContract(actorId))
        tellDesk(
          actorId,
          `Another month of ${inWords(one)} has begun, up to ${date(one.until)}. Send the invoice for it at the agreed price, unless this month is paid already.`,
          undefined,
          true
        );
    }
  }),
  bus.on('customer.changed', ({ file }) => {
    if (file.machines?.length) follow(file);
  })
];
