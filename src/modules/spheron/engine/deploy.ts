import { service, tryService } from '@/kernel/services';
import { restrictionOf } from '@/world/accounts';
import { usd } from '@/world/money';
import { SERVICE } from './account';
import { excerpt, keepStartup, parseStartup, STARTUP_LIMIT } from './startup';
import type { VmTimerInput } from '@/contracts/compute';
import type { Machine } from '@/contracts/compute';
import type { Id } from '@/contracts/common';
import type { VmOffer } from './catalog';

export interface DeployInput {
  offer: VmOffer;
  name?: string;
  os: string;
  sshKeyId?: Id;
  startup?: string;
  volumeId?: Id;
  timers?: VmTimerInput;
  maxHourlyCents?: number;
}
export type DeployCode =
  'validation_error' | 'insufficient_credits' | 'offer_unavailable' | 'account_restricted';
export type Deployed =
  | { ok: true; machine: Machine }
  | {
      ok: false;
      code: DeployCode;
      message: string;
      field?: string;
      requiredCents?: number;
      balanceCents?: number;
    };

/** 'RTX4090_PCIE-1x-7f3k2a', what an instance is called when nobody gives it a name. */
export const defaultName = ({ vm, gpuCount }: VmOffer): string =>
  `${vm.gpuType}-${gpuCount}x-${Math.random().toString(36).slice(2, 8)}`;

export const minimumCents = (offer: VmOffer): number =>
  Math.ceil(
    ((tryService('cloud')?.priceOf(offer) ?? offer.hourlyCents) * Math.max(offer.vm.minimumMinutes, 20)) / 60
  );

/** What is wrong with a startup script at this operator; null when it can run. */
export function startupProblem(text: string, { vm }: VmOffer): string | null {
  if (!text.trim()) return null;
  if (!vm.startupScripts) return `${vm.operatorName} does not run startup scripts on this machine.`;
  if (text.length > STARTUP_LIMIT)
    return `This script has ${text.length.toLocaleString('en-US')} characters. The limit is ${STARTUP_LIMIT.toLocaleString('en-US')}.`;
  const { packages, runcmd } = parseStartup(text);
  if (!packages.length && !runcmd.length) return 'There is no command in this script.';
  return null;
}

/** One way to rent for the form and for the API. */
export async function deploy(input: DeployInput): Promise<Deployed> {
  const { offer } = input;
  const restriction = restrictionOf(SERVICE);
  if (restriction)
    return {
      ok: false,
      code: 'account_restricted',
      message: `Your account is restricted: ${restriction.reason}`
    };
  const cloud = service('cloud');
  if (!input.sshKeyId || !cloud.sshKeys(SERVICE).some((key) => key.id === input.sshKeyId))
    return {
      ok: false,
      code: 'validation_error',
      field: 'sshKeyId',
      message: 'Select an SSH key to deploy.'
    };
  const problem = startupProblem(input.startup ?? '', offer);
  if (problem) return { ok: false, code: 'validation_error', field: 'cloudInit', message: problem };
  if (input.maxHourlyCents !== undefined && input.maxHourlyCents < offer.hourlyCents)
    return {
      ok: false,
      code: 'validation_error',
      field: 'maxHourlyRate',
      message: `The max price must be at least the current price of ${usd(Math.round(offer.hourlyCents))}/hr.`
    };
  const requiredCents = minimumCents(offer);
  const balanceCents = cloud.balanceCents(SERVICE);
  if (balanceCents < requiredCents)
    return {
      ok: false,
      code: 'insufficient_credits',
      requiredCents,
      balanceCents,
      message: `Insufficient credits. You have ${usd(Math.floor(balanceCents))} real-time balance but need at least ${usd(requiredCents)} for ${offer.vm.minimumMinutes} minutes minimum runtime. Please add credits to continue.`
    };
  const script = input.startup?.trim() ?? '';
  const result = await service('compute').rent(offer.id, {
    name: input.name?.trim() || defaultName(offer),
    image: input.os,
    os: input.os,
    diskGb: offer.vm.storageGb,
    sshKeyIds: [input.sshKeyId],
    startCommand: excerpt(script) || undefined,
    vmVolumeId: input.volumeId,
    timers: input.timers,
    maxHourlyCents: input.maxHourlyCents
  });
  if (result.ok) {
    await keepStartup(result.machine.id, script);
    return result;
  }
  return {
    ok: false,
    code: /no longer|sold out/i.test(result.message)
      ? 'offer_unavailable'
      : /insufficient balance/i.test(result.message)
        ? 'insufficient_credits'
        : 'validation_error',
    message: result.message
  };
}
