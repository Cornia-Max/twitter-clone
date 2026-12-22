import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { skuById } from './catalog';
import { isUp } from './machines';
import { cudaPid } from './work';
import { telemetryOf } from './telemetry';
import { isOwned } from './state';
import type { Machine } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';

/** Production branch drivers that data centre hosts run. */
const DRIVERS = [
  { version: '580.95.05', cuda: '13.0' },
  { version: '580.126.09', cuda: '13.0' },
  { version: '570.195.03', cuda: '12.8' }
];
export const driverOf = (machine: Machine): { version: string; cuda: string } =>
  machine.kind === 'notebook'
    ? { version: '550.54.15', cuda: '12.4' }
    : DRIVERS[hash(`${machine.id}:driver`) % DRIVERS.length];

const RULE = (left: string, a: string, b: string, c: string): string =>
  `+${left.repeat(41)}${a}${left.repeat(24)}${b}${left.repeat(22)}${c}`;
const wide = (text: string): string => `|${text.padEnd(89)}|`;
const row = (a: string, b: string, c: string): string => `|${a}|${b}|${c}|`;

const stamp = (at: Ms): string => {
  const d = new Date(at);
  const name = (list: string, i: number): string => list.slice(i * 3, i * 3 + 3);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${name('SunMonTueWedThuFriSat', d.getUTCDay())} ${name('JanFebMarAprMayJunJulAugSepOctNovDec', d.getUTCMonth())} ${String(d.getUTCDate()).padStart(2)} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} ${d.getUTCFullYear()}       `;
};

export const busId = (machine: Machine, index: number): string => {
  if (machine.kind === 'notebook') return '00000000:00:04.0';
  const slots = ['01', '18', '2A', '3B', '5D', '86', '9A', 'AB', 'BA', 'DB'];
  return `00000000:${machine.gpuCount === 1 ? slots[hash(`${machine.id}:slot`) % slots.length] : slots[index % slots.length]}:00.0`;
};

export const lostGpuLine = (machine: Machine, index: number): string =>
  `Unable to determine the device handle for GPU${index}: ${busId(machine, index).slice(4)}: Unknown Error`;

/** `nvidia-smi` in the layout every driver since 530 prints. */
export function nvidiaSmiOf(machine: Machine, at: Ms = clock.now()): string {
  const sku = skuById(machine.skuId);
  if (!sku || sku.vendor !== 'NVIDIA') return 'bash: nvidia-smi: command not found';
  if (!isUp(machine.status))
    return "NVIDIA-SMI has failed because it couldn't communicate with the NVIDIA driver. Make sure that the latest NVIDIA driver is installed and running.\n";
  // An own server was rebooted without the dead card; a rented container still sees the hole it left.
  if (machine.deadGpus?.length && !isOwned(machine))
    return `${machine.deadGpus.map((i) => lostGpuLine(machine, i)).join('\n')}${machine.deadGpus.length === machine.gpuCount ? '\nNo devices were found' : ''}`;

  const { version, cuda } = driverOf(machine);
  const state = telemetryOf(machine, at);
  const name = sku.deviceName.length > 27 ? `${sku.deviceName.slice(0, 24)}...` : sku.deviceName;
  const persistence = machine.kind === 'notebook' ? 'Off' : 'On ';
  const lines = [
    stamp(at),
    `+${'-'.repeat(89)}+`,
    wide(` NVIDIA-SMI ${version.padEnd(23)}Driver Version: ${version.padEnd(15)}CUDA Version: ${cuda}`),
    `|${'-'.repeat(41)}+${'-'.repeat(24)}+${'-'.repeat(22)}+`,
    row(' GPU  Name                 Persistence-M ', ' Bus-Id          Disp.A ', ' Volatile Uncorr. ECC '),
    row(' Fan  Temp   Perf          Pwr:Usage/Cap ', '           Memory-Usage ', ' GPU-Util  Compute M. '),
    row(' '.repeat(41), ' '.repeat(24), '               MIG M. '),
    `|${'='.repeat(41)}+${'='.repeat(24)}+${'='.repeat(22)}|`
  ];
  for (const gpu of state.gpus) {
    const perf = gpu.utilization > 0 || gpu.memoryUsedMiB > 400 ? 'P0' : sku.fan ? 'P8' : 'P0';
    lines.push(
      row(
        `${String(gpu.index).padStart(4)}  ${name.padEnd(31)}${persistence} `,
        `   ${busId(machine, gpu.index)} Off `,
        `${(sku.ecc ? '0' : 'Off').padStart(21)} `
      ),
      row(
        ` ${(gpu.fanPercent === undefined ? 'N/A' : `${gpu.fanPercent}%`).padStart(3)}${`${gpu.temperatureC}C`.padStart(6)}${perf.padStart(6)}${`${gpu.powerWatts}W`.padStart(16)} / ${`${gpu.powerLimitWatts}W`.padStart(5)} `,
        `${`${gpu.memoryUsedMiB}MiB`.padStart(11)} / ${`${gpu.memoryTotalMiB}MiB`.padStart(9)} `,
        `${`${gpu.utilization}%`.padStart(8)}${'Default'.padStart(13)} `
      ),
      row(' '.repeat(41), ' '.repeat(24), `${(sku.mig ? 'Disabled' : 'N/A').padStart(21)} `),
      RULE('-', '+', '+', '+')
    );
  }
  lines.push(
    ' '.repeat(89),
    `+${'-'.repeat(89)}+`,
    wide(' Processes:'),
    wide('  GPU   GI   CI              PID   Type   Process name                        GPU Memory'),
    wide('        ID   ID                                                               Usage'),
    `|${'='.repeat(89)}|`
  );
  // Inside a container the driver cannot name processes; on an own server it can.
  const processes = isOwned(machine) ? machine.load.filter((w) => w.vramGb > 0) : [];
  if (!processes.length) lines.push(wide('  No running processes found'));
  else
    for (const gpu of state.gpus)
      for (const work of processes) {
        const used = Math.round((work.vramGb * 1024) / state.gpus.length);
        lines.push(
          wide(
            `${String(gpu.index).padStart(5)}   N/A  N/A${String(cudaPid(work.workId) + gpu.index).padStart(17)}      C   ${(/vast/i.test(work.label) ? 'python3' : 'python').padEnd(34)}${`${used}MiB`.padStart(10)}`
          )
        );
      }
  lines.push(`+${'-'.repeat(89)}+`);
  return lines.join('\n');
}
