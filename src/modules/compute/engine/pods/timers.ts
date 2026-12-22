import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { isDown, isUp, machineById, patchMachine } from '../machines';
import { mails } from '../mail';
import { onPlan, plan, simNow, sync, unplan } from '../sim';
import { core } from '../state';
import { rateChanged } from '../market/billing';
import { onVmRunning } from './boot';
import { dispose } from './end';
import { canTerminate, stop } from './pods';
import type { VmTimerInput, VmTimers } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

type Which = keyof VmTimers;
declare module '../sim' {
  interface Plans {
    'vm.timer': { id: Id; which: Which };
    'vm.timerWarn': { id: Id; which: Which };
  }
}

type Checked = { ok: boolean; message?: string; field?: string };
const WARN = 10 * MINUTE;

export function checkTimers(input: VmTimerInput, canStop: boolean, now: Ms): Checked {
  const { stopAfterHours, terminateAt } = input;
  if (typeof stopAfterHours === 'number') {
    if (!(stopAfterHours >= 0.5 && stopAfterHours <= 720))
      return { ok: false, field: 'stopAfterHours', message: 'Choose between 0.5 and 720 hours.' };
    if (!canStop && !input.terminateIfCannotStop)
      return {
        ok: false,
        field: 'terminateIfCannotStop',
        message: 'This instance cannot be stopped. Allow the timer to terminate it instead.'
      };
  }
  if (typeof terminateAt === 'number') {
    if (!Number.isFinite(terminateAt) || terminateAt < now + 15 * MINUTE)
      return { ok: false, field: 'terminateAt', message: 'Choose a time at least 15 minutes from now.' };
    if (terminateAt > now + 90 * DAY)
      return { ok: false, field: 'terminateAt', message: 'Choose a time at most 90 days from now.' };
  }
  return { ok: true };
}

function arm(id: Id, which: Which, at: Ms | undefined): void {
  unplan(`timer:${id}:${which}`);
  unplan(`timerWarn:${id}:${which}`);
  if (at === undefined) return;
  plan('vm.timer', { id, which }, at, `timer:${id}:${which}`);
  if (at - WARN > simNow()) plan('vm.timerWarn', { id, which }, at - WARN, `timerWarn:${id}:${which}`);
}

/** Call after `checkTimers` said yes. */
export function applyTimers(id: Id, input: VmTimerInput): void {
  const machine = machineById(id);
  if (!machine?.vm) return;
  const now = simNow();
  const { stopAfterHours: hours, terminateAt } = input;
  const canStop = machine.vm.canStop;
  patchMachine(id, ({ vm, status }) => {
    if (!vm) return;
    const timers: VmTimers = { ...vm.timers };
    if (hours === null) delete timers.stopAfter;
    else if (hours !== undefined)
      timers.stopAfter = {
        hours,
        action: canStop ? 'stop' : 'terminate',
        fireAt: isUp(status) ? now + hours * HOUR : undefined,
        setAt: now
      };
    if (terminateAt === null) delete timers.terminateAt;
    else if (terminateAt !== undefined) timers.terminateAt = { fireAt: terminateAt, setAt: now };
    vm.timers = timers;
  });
  const timers = machineById(id)?.vm?.timers;
  arm(id, 'stopAfter', timers?.stopAfter?.fireAt);
  arm(id, 'terminateAt', timers?.terminateAt?.fireAt);
}

export function setTimers(id: Id, input: VmTimerInput): Checked {
  sync();
  const machine = machineById(id);
  if (!machine?.vm || machine.status === 'terminated') return { ok: false, message: 'Instance not found.' };
  const checked = checkTimers(input, machine.vm.canStop, simNow());
  if (checked.ok) applyTimers(id, input);
  return checked;
}

/** The hours count from the moment the machine runs. */
onVmRunning((id, at) => {
  const timer = machineById(id)?.vm?.timers?.stopAfter;
  if (!timer || timer.fireAt) return;
  patchMachine(id, ({ vm }) => {
    if (vm?.timers?.stopAfter) vm.timers.stopAfter.fireAt = at + timer.hours * HOUR;
  });
  arm(id, 'stopAfter', at + timer.hours * HOUR);
});

onPlan('vm.timer', ({ id, which }, at) => {
  const machine = machineById(id);
  const timer = machine?.vm?.timers?.[which];
  if (!machine || !timer || machine.status === 'terminated') return;
  const again = (when: Ms): void => plan('vm.timer', { id, which }, when, `timer:${id}:${which}`);
  // Another action is in flight: wait for it, as the real one does.
  if (machine.status === 'provisioning' || machine.status === 'starting' || isDown(machine.status))
    return again(at + MINUTE);
  if (which === 'stopAfter' && 'action' in timer && timer.action === 'stop') {
    if (isUp(machine.status)) stop(id, 'Stopped by its run-time timer');
    return;
  }
  const rule = canTerminate(id);
  if (!rule.now && rule.at !== undefined) return again(rule.at);
  if (!rule.now) return core.set((s) => void (s.meta[id].endWhenAllowed = true));
  dispose(id, which === 'terminateAt' ? 'Terminated by its timer' : 'Terminated by its run-time timer');
  rateChanged();
});

onPlan('vm.timerWarn', ({ id, which }, at) => {
  const machine = machineById(id);
  const timer = machine?.vm?.timers?.[which];
  if (!machine || !timer || machine.status === 'terminated' || machine.status === 'provisioning') return;
  const stops = which === 'stopAfter' && 'action' in timer && timer.action === 'stop';
  if (stops && machine.status === 'stopped') return;
  mails.timerWarning(machine, stops ? 'stop' : 'terminate', at + WARN);
});
