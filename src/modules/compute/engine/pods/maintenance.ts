import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { HOUR, MINUTE } from '@/kernel/clock';
import { onTask, waitedFor } from '@/kernel/scheduler';
import { inHomeTime } from '@/world/brief';
import { mustSku } from '../catalog';
import { machineById, metaOf, patchMachine } from '../machines';
import { mails } from '../mail';
import { POLICY, providerOf } from '../market/providers';
import { regionById } from '../regions';
import { hazardState } from '../state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'compute.maintenance': { id: Id; hazardId: Id };
  }
}

/** What stands there until, or unless, the operators say what they are going to do. */
export const UNSAID = 'The host of this machine is taken out of service for maintenance.';

const Notice = z.object({
  note: z
    .string()
    .describe(
      'what is going to be done and why now, one or two sentences as they stand in the notice to customers'
    )
});
const OPERATORS = `You run the machines of a GPU cloud. A host with paying customers on it has to go down for a planned window, and you write the line of the notice that says what is done to it. You know data centres: racks, power, cooling, firmware, drivers, kernels, network gear, cards that misbehave. You say what is really planned for this one host in its age, place and state, no more than customers need, without marketing and without an apology.`;

const past = (id: Id, before: Id): string[] =>
  Object.values(hazardState.get().items)
    .filter((h) => h.id !== before && h.machineIds.includes(id))
    .sort((a, b) => b.startsAt - a.startsAt)
    .slice(0, 5)
    .map((h) => `${inHomeTime(h.startsAt, { dateStyle: 'medium' })}: ${h.title}. ${h.detail}`);

/** Ends in the mail to the customer: with the operators' own words when Claude can be asked, without a reason otherwise. */
async function announce(id: Id, hazardId: Id, waited: Ms): Promise<void | { retryIn: Ms }> {
  const window = machineById(id)?.maintenance;
  if (!window) return;
  const { startsAt, endsAt } = window;
  const machine = machineById(id);
  const provider = machine && providerOf(machine);
  if (!machine || !provider) return;
  const region = regionById(machine.regionId);
  let note = UNSAID;
  if (brainAvailable('ambient'))
    try {
      const answer = await brain.json({
        task: 'compute.maintenance',
        lane: 'ambient',
        system: OPERATORS,
        schema: Notice,
        prompt: `Cloud: ${POLICY[provider].name}${machine.vm ? `, operator ${machine.vm.operator}, cluster ${machine.vm.cluster}` : ''}
Host: ${machine.gpuCount}x ${mustSku(machine.skuId).name}, ${machine.vcpus} vCPUs, in ${region ? `${region.name} (${region.city})` : machine.regionId}
Reliability of the host so far: ${((metaOf(id)?.reliability ?? 0.99) * 100).toFixed(2)}%
Window: ${inHomeTime(startsAt, { dateStyle: 'full' })}, ${Math.round((endsAt - startsAt) / HOUR)} hours, at night at the site
What happened to this machine before:
${past(id, hazardId).join('\n') || 'nothing'}`
      });
      note = answer.note.trim() || UNSAID;
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      if (waited < 2 * HOUR) return { retryIn: 30 * MINUTE };
    }
  const now = machineById(id);
  if (now?.maintenance?.startsAt !== startsAt || now.status === 'terminated') return;
  patchMachine(id, (m) => void (m.maintenance = { startsAt, endsAt, note }));
  hazardState.set((s) => {
    if (s.items[hazardId]) s.items[hazardId].detail = note;
  });
  mails.maintenanceNotice(provider, now.name, region?.name ?? now.regionId, startsAt, endsAt, note);
}

export const watchMaintenance = (): Unsubscribe =>
  onTask('compute.maintenance', ({ id, hazardId }, task) => announce(id, hazardId, waitedFor(task)));
