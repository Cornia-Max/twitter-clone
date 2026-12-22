import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { workPid } from '../host/host';
import { SIGNALS } from '../host/errors';
import { Fatal, options } from '../host/proc';
import { press, decodeKeys } from '../tty/keys';
import { stamp } from './util';
import type { Proc, Program } from '../host/proc';
import type { GpuSku, Machine, Telemetry } from '@/contracts/compute';

interface Card {
  machine: Machine;
  sku: GpuSku;
  name: string;
  telemetry: Telemetry;
  driver: string;
  bus: string[];
}
type Gpu = Telemetry['gpus'][number];

const NO_DRIVER =
  "NVIDIA-SMI has failed because it couldn't communicate with the NVIDIA driver. Make sure that the latest NVIDIA driver is installed and running.\n";

/** What the driver reports. Version and bus ids come from the same table `nvidia-smi` prints. */
function cards(p: Proc): Card {
  const compute = tryService('compute');
  const { machine, sku } = p.host;
  const telemetry = machine && compute?.telemetry(machine.id);
  if (!compute || !machine || !sku || !telemetry?.gpus.length) throw new Fatal(NO_DRIVER, 9, false);
  const text = compute.nvidiaSmi(machine.id);
  return {
    machine,
    sku,
    name: p.host.gpuName,
    telemetry,
    driver: /Driver Version: (\S+)/.exec(text)?.[1] ?? '580.95.05',
    bus: [...text.matchAll(/([0-9A-F]{8}:[0-9A-F]{2}:[0-9A-F]{2}\.0)/g)].map((m) => m[1])
  };
}
const uuid = (card: Card, index: number): string => {
  let seed = 7;
  for (const ch of `${card.machine.id}:${index}`) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
  const hex = Array.from({ length: 32 }, () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 28).toString(16)
  ).join('');
  return `GPU-${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const QUERIES: Record<string, [heading: string, value: (card: Card, gpu: Gpu) => string]> = {
  index: ['index', (_, g) => String(g.index)],
  name: ['name', (c) => c.name],
  count: ['count', (c) => String(c.telemetry.gpus.length)],
  uuid: ['uuid', (c, g) => uuid(c, g.index)],
  'pci.bus_id': ['pci.bus_id', (c, g) => c.bus[g.index] ?? '[N/A]'],
  driver_version: ['driver_version', (c) => c.driver],
  pstate: ['pstate', (_, g) => (g.utilization > 0 || g.memoryUsedMiB > 400 ? 'P0' : 'P8')],
  timestamp: ['timestamp', () => ''],
  'utilization.gpu': ['utilization.gpu [%]', (_, g) => `${g.utilization} %`],
  'utilization.memory': ['utilization.memory [%]', (_, g) => `${Math.round(g.utilization * 0.62)} %`],
  'memory.total': ['memory.total [MiB]', (_, g) => `${g.memoryTotalMiB} MiB`],
  'memory.used': ['memory.used [MiB]', (_, g) => `${g.memoryUsedMiB} MiB`],
  'memory.free': ['memory.free [MiB]', (_, g) => `${Math.max(0, g.memoryTotalMiB - g.memoryUsedMiB)} MiB`],
  'temperature.gpu': ['temperature.gpu', (_, g) => String(g.temperatureC)],
  'power.draw': ['power.draw [W]', (_, g) => `${g.powerWatts.toFixed(2)} W`],
  'power.limit': ['power.limit [W]', (_, g) => `${g.powerLimitWatts.toFixed(2)} W`],
  'fan.speed': ['fan.speed [%]', (_, g) => (g.fanPercent === undefined ? '[N/A]' : `${g.fanPercent} %`)],
  compute_mode: ['compute_mode', () => 'Default'],
  persistence_mode: ['persistence_mode', (c) => (c.machine.kind === 'notebook' ? 'Disabled' : 'Enabled')]
};
const ALIASES: Record<string, string> = { gpu_name: 'name', gpu_uuid: 'uuid', gpu_bus_id: 'pci.bus_id' };

export const nvidiaSmi: Program = async (p) => {
  const args = p.args.flatMap((a) =>
    a === '-lms'
      ? ['--loop-ms']
      : a.startsWith('--query-compute-apps')
        ? [a.replace('--query-compute-apps', '--compute-apps')]
        : [a]
  );
  const { opts, rest } = options(
    p,
    /^(topo|dmon|pmon)$/.test(args[0] ?? '') ? 'mi:c:d:s:o:f:' : 'l:Li:qd:f:h',
    {
      'loop:': 'l',
      'loop-ms:': 'ms',
      'list-gpus': 'L',
      'id:': 'i',
      query: 'q',
      'query-gpu:': 'gpu',
      'compute-apps:': 'apps',
      'format:': 'format',
      'display:': 'd',
      'filename:': 'f'
    },
    { args, status: 6 }
  );
  const compute = tryService('compute');
  const print = async (first: boolean): Promise<void> => {
    if (rest[0] === 'topo' && opts.m) return p.line(topology(cards(p)));
    if (rest[0] === 'pmon' || rest[0] === 'dmon') return p.out(monitor(cards(p), rest[0], first));
    if (rest[0])
      throw new Fatal(
        `Invalid combination of input arguments. Please run 'nvidia-smi -h' for help.\n`,
        6,
        false
      );
    if (!opts.L && !opts.q && !opts.gpu && !opts.apps && opts.i === undefined) {
      const { machine } = p.host;
      if (!compute || !machine?.gpuCount) throw new Fatal(NO_DRIVER, 9, false);
      return p.line(compute.nvidiaSmi(machine.id).replace(/\n$/, ''));
    }
    const card = cards(p);
    const wanted = opts.i === undefined ? null : String(opts.i).split(',').map(Number);
    const gpus = card.telemetry.gpus.filter((g) => !g.dead && (!wanted || wanted.includes(g.index)));
    if (wanted && !gpus.length) throw new Fatal('No devices were found\n', 6, false);
    if (opts.L)
      return gpus.forEach((g) => p.line(`GPU ${g.index}: ${card.name} (UUID: ${uuid(card, g.index)})`));
    const format = String(opts.format ?? '').split(',');
    if (opts.gpu || opts.apps) {
      if (!format.includes('csv'))
        throw new Fatal('"--format=" switch is missing. Please run \'nvidia-smi -h\' for help.\n', 2, false);
      const plain = (text: string): string =>
        format.includes('nounits') ? text.replace(/ (MiB|%|W)$/, '') : text;
      if (opts.apps) {
        const fields = String(opts.apps)
          .split(',')
          .map((f) => f.trim());
        if (first && !format.includes('noheader'))
          p.line(fields.map((f) => (f.startsWith('used') ? 'used_gpu_memory [MiB]' : f)).join(', '));
        // Containers do not get to see which processes use the card.
        if (card.machine.kind === 'owned')
          for (const g of gpus)
            for (const work of card.machine.load.filter((l) => l.vramGb > 0))
              p.line(
                fields
                  .map((f) =>
                    f === 'pid'
                      ? String(workPid(work.workId) + g.index)
                      : /name/.test(f)
                        ? 'python'
                        : /memory/.test(f)
                          ? plain(`${Math.round((work.vramGb * 1024) / gpus.length)} MiB`)
                          : /uuid/.test(f)
                            ? uuid(card, g.index)
                            : '[N/A]'
                  )
                  .join(', ')
              );
        return;
      }
      const fields = String(opts.gpu)
        .split(',')
        .map((f) => ALIASES[f.trim()] ?? f.trim());
      const unknown = fields.find((f) => !QUERIES[f]);
      if (unknown) throw new Fatal(`Field "${unknown}" is not a valid field to query.\n`, 2, false);
      if (first && !format.includes('noheader')) p.line(fields.map((f) => QUERIES[f][0]).join(', '));
      const at = clock.now();
      for (const g of gpus)
        p.line(
          fields
            .map((f) =>
              f === 'timestamp'
                ? `${stamp(p.host, '%Y/%m/%d %H:%M:%S', at)}.${String(at % 1000).padStart(3, '0')}`
                : plain(QUERIES[f][1](card, g))
            )
            .join(', ')
        );
      return;
    }
    if (!opts.q) return p.line(compute?.nvidiaSmi(card.machine.id));
    p.line(
      `\n==============NVSMI LOG==============\n\nTimestamp                                 : ${stamp(p.host, '%a %b %e %H:%M:%S %Y', clock.now())}\nDriver Version                            : ${card.driver}\n\nAttached GPUs                             : ${card.telemetry.gpus.length}`
    );
    for (const g of gpus) {
      const row = (name: string, value: string, depth = 1): string =>
        `${' '.repeat(depth * 4)}${name.padEnd(42 - depth * 4)}: ${value}`;
      p.line(
        [
          `GPU ${card.bus[g.index] ?? ''}`,
          row('Product Name', card.name),
          row('GPU UUID', uuid(card, g.index)),
          row('Performance State', QUERIES.pstate[1](card, g)),
          '    FB Memory Usage',
          row('Total', `${g.memoryTotalMiB} MiB`, 2),
          row('Used', `${g.memoryUsedMiB} MiB`, 2),
          row('Free', `${g.memoryTotalMiB - g.memoryUsedMiB} MiB`, 2),
          '    Utilization',
          row('Gpu', `${g.utilization} %`, 2),
          '    Temperature',
          row('GPU Current Temp', `${g.temperatureC} C`, 2),
          '    GPU Power Readings',
          row('Power Draw', `${g.powerWatts.toFixed(2)} W`, 2),
          row('Current Power Limit', `${g.powerLimitWatts.toFixed(2)} W`, 2),
          ''
        ].join('\n')
      );
    }
  };
  const every = opts.ms
    ? Number(opts.ms)
    : opts.l
      ? Number(opts.l) * 1000
      : rest[0] === 'dmon' || rest[0] === 'pmon'
        ? Number(opts.d ?? 1) * 1000
        : 0;
  let left = opts.c === undefined ? Infinity : Number(opts.c);
  await print(true);
  while (every > 0 && --left > 0) {
    await p.sleep(Math.max(100, every));
    await print(false);
  }
};

function topology(card: Card): string {
  const n = card.telemetry.gpus.length;
  const names = Array.from({ length: n }, (_, i) => `GPU${i}`);
  const link = card.sku.nvlink ? 'NV18' : 'SYS';
  return `${['', ...names, 'CPU Affinity', 'NUMA Affinity'].join('\t')}\n${names.map((name, i) => [name, ...names.map((_, j) => (i === j ? ' X ' : link)), `0-${card.machine.vcpus - 1}`, '0'].join('\t')).join('\n')}\n\nLegend:\n\n  X    = Self\n  SYS  = Connection traversing PCIe as well as the SMP interconnect between NUMA nodes (e.g., QPI/UPI)\n  NV#  = Connection traversing a bonded set of # NVLinks`;
}
function monitor(card: Card, kind: string, first: boolean): string {
  if (kind === 'pmon')
    return `${first ? '# gpu         pid   type     sm    mem    enc    dec    command\n# Idx           #    C/G      %      %      %      %    name\n' : ''}${card.telemetry.gpus.map((g) => `${String(g.index).padStart(5)}          -     -      -      -      -      -    -              \n`).join('')}`;
  return `${first ? '# gpu    pwr  gtemp  mtemp     sm    mem    enc    dec\n# Idx      W      C      C      %      %      %      %\n' : ''}${card.telemetry.gpus.map((g) => `${[g.index, Math.round(g.powerWatts), g.temperatureC, '-', g.utilization, Math.round(g.utilization * 0.62), 0, 0].map((v, i) => String(v).padStart(i ? 7 : 5)).join('')}\n`).join('')}`;
}

const NVCC: Record<string, [built: string, patch: string, build: string]> = {
  '11.8': ['Wed_Sep_21_10:33:58_PDT_2022', '89', '31833905_0'],
  '12.1': ['Mon_Apr__3_17:16:06_PDT_2023', '105', '32688072_0'],
  '12.4': ['Thu_Mar_28_02:18:24_PDT_2024', '131', '34097967_0'],
  '12.6': ['Tue_Oct_29_23:50:19_PDT_2024', '85', '35059454_0'],
  '12.8': ['Fri_Feb_21_20:23:50_PST_2025', '93', '35583870_0']
};

export const nvcc: Program = (p) => {
  if (!p.args.length)
    throw new Fatal(
      'nvcc fatal   : No input files specified; use option --help for more information',
      1,
      false
    );
  if (!p.args.some((a) => a === '--version' || a === '-V'))
    throw new Fatal('nvcc fatal   : Failed to preprocess host compiler properties.', 1, false);
  const cuda = p.host.cudaVersion;
  const about = NVCC[cuda];
  p.line('nvcc: NVIDIA (R) Cuda compiler driver');
  p.line(
    `Copyright (c) 2005-${about ? about[0].slice(-4) : new Date(clock.now()).getUTCFullYear()} NVIDIA Corporation`
  );
  if (about) p.line(`Built on ${about[0]}`);
  p.line(`Cuda compilation tools, release ${cuda}${about ? `, V${cuda}.${about[1]}` : ''}`);
  if (about) p.line(`Build cuda_${cuda}.r${cuda}/compiler.${about[2]}`);
};

export const gpustat: Program = async (p) => {
  const { opts } = options(
    p,
    'i:cpu',
    { 'watch:': 'i', 'interval:': 'i', color: 'color', 'no-color': 'plain' },
    {
      args: p.args.flatMap((a) =>
        a === '-i' && !/^\d/.test(p.args[p.args.indexOf(a) + 1] ?? '') ? ['-i', '1'] : [a]
      )
    }
  );
  const paint = (code: string, text: string): string =>
    p.isTty && !opts.plain ? `\x1b[${code}m${text}\x1b[0m` : text;
  for (let first = true; first || opts.i; first = false) {
    if (!first) await p.sleep(Number(opts.i) * 1000);
    const card = cards(p);
    if (opts.i) p.out('\x1b[H\x1b[2J');
    p.line(
      `${paint('1;37', p.host.name)}  ${stamp(p.host, '%a %b %e %H:%M:%S %Y', clock.now())}  ${paint('1;30', card.driver)}`
    );
    for (const g of card.telemetry.gpus)
      p.line(
        `${paint('36', `[${g.index}]`)} ${paint('34', card.name)} | ${paint('31', `${g.temperatureC}°C`)}, ${paint('32', `${String(g.utilization).padStart(3)} %`)} | ${paint('33', `${String(g.memoryUsedMiB).padStart(5)}`)} / ${paint('33', String(g.memoryTotalMiB))} MB |${card.machine.kind === 'owned' ? card.machine.load.map((l) => ` ${paint('1;30', p.host.user)}(${Math.round((l.vramGb * 1024) / card.telemetry.gpus.length)}M)`).join('') : ''}`
      );
  }
};

/** Full-screen monitor. Graphs come from the machine's recorded series, so they show what happened before it started. */
export const nvtop: Program = async (p) => {
  const { tty } = p;
  if (!tty || !p.isTty) throw new Fatal('Error opening terminal: unknown.', 1, false);
  const compute = tryService('compute');
  const input = tty.raw(p.job);
  let stop = false;
  const off = [
    tty.onResize(() => input.poke()),
    p.job.trap(SIGNALS.INT, () => {
      stop = true;
      input.poke();
    })
  ];
  p.out('\x1b[?1049h\x1b[?25l\x1b[2J');
  try {
    while (!stop) {
      const card = cards(p);
      const { cols, rows } = p;
      const lines: string[] = [];
      const bar = (label: string, fraction: number, text: string, width: number, color: number): string => {
        const inner = Math.max(8, width - label.length - 2);
        const filled = Math.round(Math.min(1, fraction) * inner);
        const body = `${'|'.repeat(filled)}${' '.repeat(inner - filled)}`;
        const shown = `${body.slice(0, Math.max(0, inner - text.length))}${text}`.slice(-inner);
        return `\x1b[36m${label}\x1b[0m[\x1b[${color}m${shown.slice(0, filled)}\x1b[0m${shown.slice(filled)}]`;
      };
      const most = Math.max(1, Math.min(card.telemetry.gpus.length, Math.floor((rows - 9) / 3)));
      for (const g of card.telemetry.gpus.slice(0, most)) {
        lines.push(
          ` \x1b[36mDevice ${g.index}\x1b[0m [\x1b[32m${card.name}\x1b[0m] \x1b[36mPCIe\x1b[0m GEN 4@16x`
        );
        lines.push(
          ` \x1b[36mTEMP\x1b[0m ${String(g.temperatureC).padStart(3)}°C \x1b[36mFAN\x1b[0m ${g.fanPercent === undefined ? ' N/A' : `${String(g.fanPercent).padStart(3)}%`} \x1b[36mPOW\x1b[0m ${String(Math.round(g.powerWatts)).padStart(3)} / ${Math.round(g.powerLimitWatts)} W`
        );
        const half = Math.floor((cols - 3) / 2);
        lines.push(
          ` ${bar('GPU', g.utilization / 100, `${g.utilization}%`, half, 32)} ${bar('MEM', g.memoryUsedMiB / g.memoryTotalMiB, `${(g.memoryUsedMiB / 1024).toFixed(1)}Gi/${(g.memoryTotalMiB / 1024).toFixed(1)}Gi`, half, 33)}`
        );
      }
      const work = card.machine.load;
      const listRows = Math.min(work.length || 1, 6) + 2;
      const height = rows - lines.length - listRows - 1;
      if (height >= 5) {
        const width = cols - 7;
        const now = clock.now();
        const values =
          compute
            ?.series(card.machine.id, 'gpu', { from: now - width * 1000, to: now, points: width })
            .map((s) => s.y) ?? [];
        const scale = Math.max(...values, 0) <= 1 ? 100 : 1;
        for (let y = height - 1; y >= 0; y--) {
          const label =
            y === height - 1 ? '100' : y === 0 ? '0' : y === Math.floor((height - 1) / 2) ? '50' : '';
          const line = values
            .map((v) => (Math.round(((v * scale) / 100) * (height - 1)) === y ? '─' : ' '))
            .join('');
          lines.push(`${label.padStart(4)} \x1b[2m│\x1b[0m\x1b[36m${line}\x1b[0m`);
        }
      }
      lines.push(
        `\x1b[7m${'    PID USER     DEV    TYPE  GPU        GPU MEM    CPU  HOST MEM Command'.padEnd(cols).slice(0, cols)}\x1b[0m`
      );
      if (card.machine.kind === 'owned')
        for (const l of work.slice(0, 6))
          lines.push(
            `${String(workPid(l.workId)).padStart(7)} ${p.host.user.padEnd(8)} ${'0'.padStart(3)} Compute ${`${Math.round(l.gpuUtil * 100)}%`.padStart(4)} ${`${Math.round(l.vramGb * 1024)}MiB`.padStart(11)} ${`${Math.round((l.vramGb / (card.sku.vramGb * card.machine.gpuCount)) * 100)}%`.padStart(4)}                  python3 ${l.label}`.slice(
              0,
              cols
            )
          );
      while (lines.length < rows - 1) lines.push('');
      p.out(
        `\x1b[H${lines
          .slice(0, rows - 1)
          .map((l) => `${l}\x1b[K`)
          .join(
            '\n'
          )}\n\x1b[30;46mF2\x1b[0mSetup   \x1b[30;46mF6\x1b[0mSort    \x1b[30;46mF9\x1b[0mKill    \x1b[30;46mF10\x1b[0mQuit\x1b[K`
      );
      const data = await input.read(1000);
      if (data === null) continue;
      if (decodeKeys(data).some((k) => ['q', '^c', 'f10', 'escape'].includes(press(k)))) stop = true;
    }
  } finally {
    input.close();
    off.forEach((f) => f());
    tty.write('\x1b[?25h\x1b[?1049l');
  }
};
