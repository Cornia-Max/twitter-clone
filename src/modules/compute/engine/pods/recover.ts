import { MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { hazardRecovered } from '../hazards/engine';
import { machineById, metaOf, recoverNode, setStatus } from '../machines';
import { alert } from '../mail';
import { rateChanged } from '../market/billing';
import { machinePath, providerOf } from '../market/providers';
import { onPlan, simNow } from '../sim';
import { isOwned } from '../state';
import { beginBoot, beginPull, pullTime } from './boot';
import { bootLines, startLines, writeLog } from './logs';
import { planSpotEnd } from './trouble';
import type { Machine } from '@/contracts/compute';

/** The outage came before the machine was up, so what it was doing begins from the top. */
function startAgain(machine: Machine): void {
  const { id, image, startedAt, tier } = machine;
  const seed = `${id}:${simNow()}`;
  if (machine.vm) {
    if (startedAt) setStatus(id, 'starting', 'Starting');
    else setStatus(id, 'provisioning', 'Deploying');
    beginBoot(id, rng(`boot:${seed}`).float(1.6, 5.5) * MINUTE);
    return;
  }
  setStatus(id, 'provisioning', 'Pulling image');
  const from = {
    tier: tier === 'community' ? tier : 'secure',
    provider: machine.provider === 'vast' ? 'vast' : 'runpod'
  } as const;
  beginPull(id, pullTime(image, metaOf(id)?.imageGb ?? 5, from, seed));
}

/** An outage is over: containers come back the way Docker brings them back, without the processes that ran in them. */
onPlan('machine.recover', ({ id, epoch }, at) => {
  const machine = machineById(id);
  const meta = metaOf(id);
  if (!machine || !meta || meta.epoch !== epoch) return;
  const downMs = at - (machine.statusSince ?? at);
  const hazardId = meta.outageHazardId;
  const wasDegraded = machine.status === 'degraded';
  const resume = meta.resume ?? 'running';
  if (isOwned(machine)) {
    if (resume === 'stopped') setStatus(id, 'stopped', 'Powered off');
    else recoverNode(id);
    if (hazardId) hazardRecovered(hazardId, machine, wasDegraded ? 0 : downMs);
    return;
  }
  if (resume === 'starting') {
    startAgain(machine);
    if (hazardId) hazardRecovered(hazardId, machine, downMs);
    return;
  }
  setStatus(
    id,
    resume,
    resume === 'degraded' ? 'Running without a failed GPU' : resume === 'stopped' ? 'Stopped' : undefined
  );
  if (resume === 'running' && machine.kind === 'pod' && !wasDegraded) {
    if (!machine.vm) writeLog(id, 'system', startLines(machine.image));
    writeLog(id, 'container', bootLines(machine));
    planSpotEnd(id);
  }
  rateChanged();
  if (hazardId) hazardRecovered(hazardId, machine, wasDegraded ? 0 : downMs);
  const provider = providerOf(machine);
  if (provider && resume === 'running' && !wasDegraded)
    alert({
      from: provider,
      title: `${machine.name} is back online`,
      body: `The ${machine.vm ? 'machine' : 'container'} was restarted. Processes that ran before have to be started again.`,
      path: machinePath(machine),
      group: `${provider}:hazard:${hazardId ?? id}`
    });
});
