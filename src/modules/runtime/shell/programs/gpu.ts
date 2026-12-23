import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { busIds, gpuUuid } from '../host/gpu-id';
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
  cuda: string;
  bus: string[];
  /** nvidia-smi -pm 0 */
  persistence?: boolean;
  /** Clocks fixed with nvidia-smi -lgc, 0 where the card chooses itself. */
  locked?: number[];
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
  const set = p.host.record.kernel ?? {};
  return {
    machine,
    sku,
    name: p.host.gpuName,
    telemetry: {
      ...telemetry,
      gpus: telemetry.gpus.map((g) => {
        const limit = Number(set[`nvidia:pl:${g.index}`]);
        return limit ? { ...g, powerLimitWatts: limit, powerWatts: Math.min(limit, g.powerWatts) } : g;
      })
    },
    locked: telemetry.gpus.map((g) => Number(set[`nvidia:lgc:${g.index}`]) || 0),
    driver: /Driver Version: (\S+)/.exec(text)?.[1] ?? '580.95.05',
    cuda: /CUDA Version: (\S+)/.exec(text)?.[1] ?? '13.0',
    bus: busIds(text),
    persistence: p.host.record.kernel?.['nvidia:persistence'] !== '0'
  };
}
/** A phone held upright has some 50 columns. The usual table has 91 and falls to pieces there. */
function narrow(card: Card): string {
  const rule = `+-----+------+-----------+----------------+------+`;
  const row = (...[gpu, temp, power, memory, load]: string[]): string =>
    `| ${gpu.padStart(3)} | ${temp.padStart(4)} | ${power.padStart(9)} | ${memory.padStart(14)} | ${load.padStart(4)} |`;
  return [
    `NVIDIA-SMI ${card.driver}   CUDA Version: ${card.cuda}`,
    `${card.telemetry.gpus.length}x ${card.name}`,
    rule,
    row('GPU', 'Temp', 'Watt/Cap', 'Memory MiB', 'Util'),
    rule.replace(/-/g, '='),
    ...card.telemetry.gpus.map((g) =>
      g.dead
        ? row(String(g.index), 'ERR!', 'ERR!', 'ERR!', 'ERR!')
        : row(
            String(g.index),
            `${g.temperatureC}C`,
            `${Math.round(g.powerWatts)}/${Math.round(g.powerLimitWatts)}`,
            `${g.memoryUsedMiB}/${g.memoryTotalMiB}`,
            `${g.utilization}%`
          )
    ),
    rule,
    'Turn the phone for the full table.'
  ].join('\n');
}
const uuid = (card: Card, index: number): string => gpuUuid(card.machine, index);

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
const ALIASES: Record<string, string> = {
  gpu_name: 'name',
  gpu_uuid: 'uuid',
  gpu_bus_id: 'pci.bus_id',
  gpu_serial: 'serial',
  'clocks.current.graphics': 'clocks.gr',
  'clocks.current.sm': 'clocks.sm',
  'clocks.current.memory': 'clocks.mem',
  'clocks.current.video': 'clocks.video',
  'clocks.max.graphics': 'clocks.max.gr',
  'clocks.max.memory': 'clocks.max.mem',
  'ecc.mode': 'ecc.mode.current',
  'mig.mode': 'mig.mode.current',
  'compute_mode.current': 'compute_mode',
  'pcie.link.gen.gpucurrent': 'pcie.link.gen.current'
};
const ecc = (c: Card): boolean => !/GeForce/.test(c.name);
const mig = (c: Card): boolean => /A100|A30\b|H[12]00|B[23]00|PRO 6000/.test(c.name);
const busy = (g: Gpu): boolean => g.utilization > 0 || g.memoryUsedMiB > 400;
/** Clocks and slot of a family; the others are what the A100 has. */
const FAMILY: [RegExp, { gr: number; mem: number; gen: number; vbios: string; part: string }][] = [
  [/B[23]00/, { gr: 1965, mem: 3996, gen: 6, vbios: '97.10.34.00.01', part: '692-2G525-0200-000' }],
  [/H[12]00/, { gr: 1980, mem: 2619, gen: 5, vbios: '96.00.A5.00.01', part: '692-2G520-0200-000' }],
  [/L40/, { gr: 2520, mem: 2250, gen: 4, vbios: '95.02.66.00.02', part: '900-2G133-0080-000' }],
  [/5090/, { gr: 3090, mem: 14001, gen: 5, vbios: '98.02.2E.40.3B', part: 'N/A' }],
  [/4090/, { gr: 3105, mem: 10501, gen: 4, vbios: '95.02.3C.00.8C', part: 'N/A' }],
  [/T4/, { gr: 1590, mem: 5001, gen: 3, vbios: '90.04.A7.00.01', part: '900-2G183-0000-001' }],
  [/./, { gr: 1410, mem: 1593, gen: 4, vbios: '92.00.45.00.03', part: '692-2G506-0210-002' }]
];
const family = (card: Card): (typeof FAMILY)[number][1] =>
  (FAMILY.find(([like]) => like.test(card.name)) ?? FAMILY[FAMILY.length - 1])[1];
const graphics = (card: Card, g: Gpu): number =>
  card.locked?.[g.index] ||
  (busy(g)
    ? Math.round((family(card).gr * (0.93 + ((g.index * 7 + g.temperatureC) % 6) / 100)) / 15) * 15
    : 345);
const persistent = (c: Card): string =>
  c.persistence === false || c.machine.kind === 'notebook' ? 'Disabled' : 'Enabled';
Object.assign(QUERIES, {
  persistence_mode: ['persistence_mode', persistent],
  serial: [
    'serial',
    (c: Card, g: Gpu) =>
      ecc(c) ? String(1650000000000 + (hash(`${uuid(c, g.index)}`) % 90000000) * 100) : '[N/A]'
  ],
  vbios_version: ['vbios_version', (c: Card) => family(c).vbios],
  'inforom.image': ['inforom.image', (c: Card) => (ecc(c) ? 'G525.0200.00.05' : '[N/A]')],
  display_active: ['display_active', () => 'Disabled'],
  display_mode: ['display_mode', () => 'Enabled'],
  'accounting.mode': ['accounting.mode', () => 'Disabled'],
  'driver_model.current': ['driver_model.current', () => '[N/A]'],
  'pci.bus': ['pci.bus', (c: Card, g: Gpu) => `0x${(c.bus[g.index] ?? '').slice(9, 11)}`],
  'pci.domain': ['pci.domain', () => '0x0000'],
  'pci.device': ['pci.device', () => '0x00'],
  'pcie.link.gen.current': [
    'pcie.link.gen.current',
    (c: Card, g: Gpu) => String(ecc(c) || busy(g) ? family(c).gen : 1)
  ],
  'pcie.link.gen.max': ['pcie.link.gen.max', (c: Card) => String(family(c).gen)],
  'pcie.link.gen.gpumax': ['pcie.link.gen.gpumax', (c: Card) => String(family(c).gen)],
  'pcie.link.gen.hostmax': ['pcie.link.gen.hostmax', (c: Card) => String(family(c).gen)],
  'pcie.link.width.current': ['pcie.link.width.current', () => '16'],
  'pcie.link.width.max': ['pcie.link.width.max', () => '16'],
  'memory.reserved': ['memory.reserved [MiB]', () => '623 MiB'],
  'utilization.encoder': ['utilization.encoder [%]', () => '0 %'],
  'utilization.decoder': ['utilization.decoder [%]', () => '0 %'],
  'temperature.memory': [
    'temperature.memory',
    (c: Card, g: Gpu) => (ecc(c) ? String(g.temperatureC + 4) : 'N/A')
  ],
  'temperature.gpu.tlimit': [
    'temperature.gpu.tlimit',
    (_: Card, g: Gpu) => String(Math.max(1, 87 - g.temperatureC))
  ],
  'power.management': ['power.management', () => 'Supported'],
  'power.draw.average': ['power.draw.average [W]', (_: Card, g: Gpu) => `${g.powerWatts.toFixed(2)} W`],
  'power.draw.instant': ['power.draw.instant [W]', (_: Card, g: Gpu) => `${g.powerWatts.toFixed(2)} W`],
  'power.max_limit': ['power.max_limit [W]', (c: Card) => `${c.sku.tdpWatts.toFixed(2)} W`],
  'power.default_limit': ['power.default_limit [W]', (c: Card) => `${c.sku.tdpWatts.toFixed(2)} W`],
  'power.min_limit': ['power.min_limit [W]', () => '200.00 W'],
  'enforced.power.limit': [
    'enforced.power.limit [W]',
    (_: Card, g: Gpu) => `${g.powerLimitWatts.toFixed(2)} W`
  ],
  'clocks.gr': ['clocks.current.graphics [MHz]', (c: Card, g: Gpu) => `${graphics(c, g)} MHz`],
  'clocks.sm': ['clocks.current.sm [MHz]', (c: Card, g: Gpu) => `${graphics(c, g)} MHz`],
  'clocks.mem': ['clocks.current.memory [MHz]', (c: Card) => `${family(c).mem} MHz`],
  'clocks.video': [
    'clocks.current.video [MHz]',
    (c: Card, g: Gpu) => `${Math.round(graphics(c, g) * 0.83)} MHz`
  ],
  'clocks.max.gr': ['clocks.max.graphics [MHz]', (c: Card) => `${family(c).gr} MHz`],
  'clocks.max.sm': ['clocks.max.sm [MHz]', (c: Card) => `${family(c).gr} MHz`],
  'clocks.max.mem': ['clocks.max.memory [MHz]', (c: Card) => `${family(c).mem} MHz`],
  'mig.mode.current': ['mig.mode.current', (c: Card) => (mig(c) ? 'Disabled' : '[N/A]')],
  'mig.mode.pending': ['mig.mode.pending', (c: Card) => (mig(c) ? 'Disabled' : '[N/A]')],
  'ecc.mode.current': ['ecc.mode.current', (c: Card) => (ecc(c) ? 'Enabled' : '[N/A]')],
  'ecc.mode.pending': ['ecc.mode.pending', (c: Card) => (ecc(c) ? 'Enabled' : '[N/A]')],
  'gom.current': ['gom.current', () => '[N/A]'],
  'retired_pages.pending': ['retired_pages.pending', () => '[N/A]'],
  'retired_pages.sbe': ['retired_pages.single_bit_ecc.count', () => '[N/A]'],
  'retired_pages.dbe': ['retired_pages.double_bit.count', () => '[N/A]'],
  'fabric.state': [
    'fabric.state',
    (c: Card) => (c.sku.nvlink && c.machine.gpuCount > 1 ? 'Completed' : 'N/A')
  ],
  'fabric.status': [
    'fabric.status',
    (c: Card) => (c.sku.nvlink && c.machine.gpuCount > 1 ? 'Success' : 'N/A')
  ],
  addressing_mode: ['addressing_mode', () => 'HMM']
});
for (const kind of ['corrected', 'uncorrected'])
  for (const span of ['volatile', 'aggregate'])
    for (const part of [
      'device_memory',
      'dram',
      'sram',
      'register_file',
      'l1_cache',
      'l2_cache',
      'texture_memory',
      'cbu',
      'total'
    ]) {
      const name = `ecc.errors.${kind}.${span}.${part}`;
      QUERIES[name] = [name, (c) => (ecc(c) ? '0' : '[N/A]')];
    }
for (const why of 'supported active gpu_idle applications_clocks_setting sw_power_cap hw_slowdown hw_thermal_slowdown hw_power_brake_slowdown sw_thermal_slowdown sync_boost'.split(
  ' '
))
  for (const word of ['clocks_throttle_reasons', 'clocks_event_reasons']) {
    const name = `${word}.${why}`;
    QUERIES[name] = [
      name,
      (_, g) =>
        why === 'supported'
          ? '0x00000000000001FF'
          : why === 'active'
            ? busy(g)
              ? '0x0000000000000004'
              : '0x0000000000000001'
            : (why === 'gpu_idle') === !busy(g) && /gpu_idle|sw_power_cap/.test(why)
              ? 'Active'
              : 'Not Active'
    ];
  }

/** Options of two letters that take one dash. */
const LONGS: Record<string, string> = {
  '-lms': '--loop-ms',
  '-pm': '--persistence-mode',
  '-pl': '--power-limit',
  '-ac': '--applications-clocks',
  '-lgc': '--lock-gpu-clocks',
  '-rgc': '--reset-gpu-clocks',
  '-lmc': '--lock-memory-clocks',
  '-rmc': '--reset-memory-clocks',
  '-rac': '--reset-applications-clocks',
  '-mig': '--multi-instance-gpu',
  '-lgip': '--lgip',
  '-lgi': '--lgi',
  '-lci': '--lci',
  '-cgi': '--cgi',
  '-cci': '--cci',
  '-dgi': '--dgi',
  '-dci': '--dci'
};

export const nvidiaSmi: Program = async (p) => {
  const args = p.args.flatMap((a) =>
    LONGS[a]
      ? [LONGS[a]]
      : /^-(pm|pl|ac|lgc|lmc|mig)[=]?\w/.test(a)
        ? [a.replace(/^-(pm|pl|ac|lgc|lmc|mig)=?/, (_, name: string) => `${LONGS[`-${name}`]}=`)]
        : a.startsWith('--query-compute-apps')
          ? [a.replace('--query-compute-apps', '--compute-apps')]
          : [a]
  );
  const sub =
    /^(topo|dmon|pmon|nvlink|mig|drain|compute-policy|vgpu|power-hint|clocks|boost-slider|daemon|replay|conf-compute|c2c|platform|rusd|power-smoothing|power-profiles)$/.test(
      args[0] ?? ''
    )
      ? args[0]
      : '';
  if (sub && !/^(topo|dmon|pmon|nvlink|mig)$/.test(sub))
    throw new Fatal(`Option "${sub}" is not supported on this device.\n`, 3, false);
  const { opts, rest } = options(
    p,
    { topo: 'mpi:n:', dmon: 'i:c:d:s:o:f:', pmon: 'i:c:d:s:o:f:', nvlink: 'sceRi:l:p', mig: 'i:lgpicdC' }[
      sub as 'topo'
    ] ?? 'l:Li:qxd:f:hBe:p:c:rac:',
    {
      ...(sub === 'topo' ? { matrix: 'm', topology_all: 'm' } : {}),
      ...(sub === 'nvlink' ? { status: 's', capabilities: 'c', errorcounters: 'e' } : {}),
      ...(sub === 'mig'
        ? {
            'list-gpu-instance-profiles': 'lgip',
            'list-gpu-instances': 'lgi',
            'create-gpu-instance:': 'cgi',
            'destroy-gpu-instance': 'dgi',
            lgip: 'lgip',
            lgi: 'lgi',
            lci: 'lci',
            'cgi:': 'cgi',
            'cci:': 'cci',
            dgi: 'dgi',
            dci: 'dci'
          }
        : {}),
      'persistence-mode:': 'pm',
      'power-limit:': 'pl',
      'applications-clocks:': 'ac',
      'lock-gpu-clocks:': 'lgc',
      'reset-gpu-clocks': 'rgc',
      'lock-memory-clocks:': 'lmc',
      'reset-memory-clocks': 'rmc',
      'reset-applications-clocks': 'rac',
      'multi-instance-gpu:': 'mig',
      'gpu-reset': 'reset',
      'gpu-reset-ecc:': 'p',
      'reset-ecc-errors:': 'p',
      'ecc-config:': 'e',
      'compute-mode:': 'c',
      'list-excluded-gpus': 'B',
      'xml-format': 'x',
      version: 'version',
      help: 'h',
      'query-supported-clocks:': 'clocks',
      'query-remapped-rows:': 'rows',
      'query-accounted-apps:': 'accounted',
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
    if (sub) rest.splice(0, rest.length, sub);
    if (rest[0] === 'topo' && opts.m) return p.line(topology(cards(p)));
    if (rest[0] === 'pmon' || rest[0] === 'dmon') return p.out(monitor(cards(p), rest[0], first));
    if (sub === 'nvlink') return p.out(links(cards(p), !!opts.c, !!opts.e, opts.i));
    if (sub === 'mig')
      throw new Fatal(
        mig(cards(p)) ? 'No MIG-enabled devices found.\n' : 'No MIG-supported devices found.\n',
        6,
        false
      );
    if (sub === 'topo')
      throw new Fatal(
        "Invalid combination of input arguments. Please run 'nvidia-smi topo -h' for help.\n",
        2,
        false
      );
    if (opts.version) {
      const card = cards(p);
      return p.line(
        `NVIDIA-SMI version  : ${card.driver}\nNVML version        : ${card.driver.split('.').slice(0, 2).join('.')}\nDRIVER version      : ${card.driver}\nCUDA Version        : ${card.cuda}`
      );
    }
    if (opts.h)
      return p.line(
        `NVIDIA System Management Interface -- v${cards(p).driver}\n\nNVSMI provides monitoring information for Tesla and select Quadro devices.\nThe data is presented in either a plain text or an XML format, via stdout or a file.\nNVSMI also provides several management operations for changing the device state.\n\nnvidia-smi [OPTION1 [ARG1]] [OPTION2 [ARG2]] ...`
      );
    if (opts.clocks || opts.rows || opts.accounted) {
      const card = cards(p);
      const [fields, noheader] = [
        String(opts.clocks || opts.rows || opts.accounted)
          .split(',')
          .map((f) => f.trim()),
        String(opts.format ?? '').includes('noheader')
      ];
      if (!noheader)
        p.line(fields.map((f) => (/^(gr|mem|graphics|memory)$/.test(f) ? `${f} [MHz]` : f)).join(', '));
      if (opts.rows)
        for (const g of card.telemetry.gpus)
          p.line(
            fields
              .map((f) =>
                /bus_id/.test(f)
                  ? card.bus[g.index]
                  : /uuid/.test(f)
                    ? uuid(card, g.index)
                    : /remapped/.test(f)
                      ? '0'
                      : card.name
              )
              .join(', ')
          );
      if (opts.clocks)
        for (let at = family(card).gr; at >= 210; at -= 15)
          p.line(
            fields
              .map((f) =>
                /^gr/.test(f) ? `${at} MHz` : /^mem/.test(f) ? `${family(card).mem} MHz` : card.name
              )
              .join(', ')
          );
      return;
    }
    const change = (
      ['pm', 'pl', 'ac', 'lgc', 'lmc', 'rgc', 'rmc', 'rac', 'mig', 'reset', 'p', 'e', 'c'] as const
    ).find((k) => opts[k] !== undefined);
    if (change) return void configure(p, cards(p), change, String(opts[change]), opts.i);
    if (rest[0])
      throw new Fatal(
        `Invalid combination of input arguments. Please run 'nvidia-smi -h' for help.\n`,
        6,
        false
      );
    if (!opts.L && !opts.q && !opts.gpu && !opts.apps && opts.i === undefined) {
      const { machine } = p.host;
      if (!compute || !machine?.gpuCount) throw new Fatal(NO_DRIVER, 9, false);
      const table = compute.nvidiaSmi(machine.id).replace(/\n$/, '');
      return p.line(p.isTty && p.cols < 91 && table.includes('| GPU  Name') ? narrow(cards(p)) : table);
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
    const section = typeof opts.d === 'string' ? opts.d.toUpperCase().split(',') : null;
    const text = [
      `\n==============NVSMI LOG==============\n\nTimestamp                                 : ${stamp(p.host, '%a %b %e %H:%M:%S %Y', clock.now())}\nDriver Version                            : ${card.driver}\nCUDA Version                              : ${card.cuda}\n\nAttached GPUs                             : ${card.telemetry.gpus.length}`
    ];
    for (const g of gpus) {
      const row = (name: string, value: string, depth = 1): string =>
        `${' '.repeat(depth * 4)}${name.padEnd(42 - depth * 4)}: ${value}`;
      const ask = (name: string): string => QUERIES[name][1](card, g);
      const part = (name: string, lines: string[]): string[] =>
        !section || section.includes(name) ? lines : [];
      text.push(
        [
          `GPU ${card.bus[g.index] ?? ''}`,
          ...(section
            ? []
            : [
                row('Product Name', card.name),
                row(
                  'Product Architecture',
                  /B[23]00|5090/.test(card.name)
                    ? 'Blackwell'
                    : /H[12]00/.test(card.name)
                      ? 'Hopper'
                      : /L40|4090/.test(card.name)
                        ? 'Ada Lovelace'
                        : 'Ampere'
                ),
                row('Persistence Mode', persistent(card)),
                row('Addressing Mode', 'HMM'),
                '    MIG Mode',
                row('Current', mig(card) ? 'Disabled' : 'N/A', 2),
                row('Pending', mig(card) ? 'Disabled' : 'N/A', 2),
                row('Serial Number', ask('serial')),
                row('GPU UUID', uuid(card, g.index)),
                row('Minor Number', String(g.index)),
                row('VBIOS Version', family(card).vbios),
                row('GPU Part Number', family(card).part),
                '    GPU Virtualization Mode',
                row('Virtualization Mode', card.machine.vm ? 'Pass-Through' : 'None', 2),
                '    PCI',
                row('Bus Id', card.bus[g.index] ?? '', 2),
                '        GPU Link Info',
                '            PCIe Generation',
                row('Max', String(family(card).gen), 4),
                row('Current', ask('pcie.link.gen.current'), 4),
                '            Link Width',
                row('Max', '16x', 4),
                row('Current', '16x', 4),
                row('Fan Speed', ask('fan.speed').replace('[N/A]', 'N/A'))
              ]),
          ...part('PERFORMANCE', [
            row('Performance State', ask('pstate')),
            '    Clocks Event Reasons',
            row('Idle', busy(g) ? 'Not Active' : 'Active', 2),
            row('SW Power Cap', busy(g) ? 'Active' : 'Not Active', 2),
            row('HW Slowdown', 'Not Active', 2),
            row('SW Thermal Slowdown', 'Not Active', 2)
          ]),
          ...part('MEMORY', [
            '    FB Memory Usage',
            row('Total', `${g.memoryTotalMiB} MiB`, 2),
            row('Reserved', '623 MiB', 2),
            row('Used', `${g.memoryUsedMiB} MiB`, 2),
            row('Free', `${Math.max(0, g.memoryTotalMiB - g.memoryUsedMiB)} MiB`, 2)
          ]),
          ...part('COMPUTE', [row('Compute Mode', 'Default')]),
          ...part('UTILIZATION', [
            '    Utilization',
            row('GPU', `${g.utilization} %`, 2),
            row('Memory', ask('utilization.memory'), 2),
            row('Encoder', '0 %', 2),
            row('Decoder', '0 %', 2)
          ]),
          ...part('ECC', [
            '    ECC Mode',
            row('Current', ecc(card) ? 'Enabled' : 'N/A', 2),
            row('Pending', ecc(card) ? 'Enabled' : 'N/A', 2),
            '    ECC Errors',
            '        Volatile',
            ...[
              'SRAM Correctable',
              'SRAM Uncorrectable Parity',
              'SRAM Uncorrectable SEC-DED',
              'DRAM Correctable',
              'DRAM Uncorrectable'
            ].map((n) => row(n, ecc(card) ? '0' : 'N/A', 3)),
            '        Aggregate',
            ...[
              'SRAM Correctable',
              'SRAM Uncorrectable Parity',
              'SRAM Uncorrectable SEC-DED',
              'DRAM Correctable',
              'DRAM Uncorrectable'
            ].map((n) => row(n, ecc(card) ? '0' : 'N/A', 3))
          ]),
          ...part('ROW_REMAPPER', [
            '    Remapped Rows',
            row('Correctable Error', '0', 2),
            row('Uncorrectable Error', '0', 2),
            row('Pending', 'No', 2),
            row('Remapping Failure Occurred', 'No', 2)
          ]),
          ...part('TEMPERATURE', [
            '    Temperature',
            row('GPU Current Temp', `${g.temperatureC} C`, 2),
            row('Memory Current Temp', ecc(card) ? `${g.temperatureC + 4} C` : 'N/A', 2)
          ]),
          ...part('POWER', [
            '    GPU Power Readings',
            row('Average Power Draw', `${g.powerWatts.toFixed(2)} W`, 2),
            row('Current Power Limit', `${g.powerLimitWatts.toFixed(2)} W`, 2),
            row('Default Power Limit', `${card.sku.tdpWatts.toFixed(2)} W`, 2),
            row('Min Power Limit', '200.00 W', 2),
            row('Max Power Limit', `${card.sku.tdpWatts.toFixed(2)} W`, 2)
          ]),
          ...part('CLOCK', [
            '    Clocks',
            ...(['Graphics', 'SM', 'Memory', 'Video'] as const).map((n) =>
              row(n, ask(`clocks.${{ Graphics: 'gr', SM: 'sm', Memory: 'mem', Video: 'video' }[n]}`), 2)
            ),
            '    Max Clocks',
            row('Graphics', `${family(card).gr} MHz`, 2),
            row('SM', `${family(card).gr} MHz`, 2),
            row('Memory', `${family(card).mem} MHz`, 2)
          ]),
          ...(section || !card.sku.nvlink
            ? []
            : ['    Fabric', row('State', 'Completed', 2), row('Status', 'Success', 2)]),
          ...part('PIDS', [
            row(
              'Processes',
              card.machine.kind === 'owned' && card.machine.load.some((l) => l.vramGb > 0)
                ? card.machine.load
                    .filter((l) => l.vramGb > 0)
                    .map(
                      (l) =>
                        `\n        Process ID                        : ${workPid(l.workId) + g.index}\n            Type                          : C\n            Name                          : python\n            Used GPU Memory               : ${Math.round((l.vramGb * 1024) / gpus.length)} MiB`
                    )
                    .join('')
                : 'None'
            )
          ]),
          ''
        ].join('\n')
      );
    }
    if (typeof opts.f === 'string') return p.fs.save(p.path(opts.f), `${text.join('\n')}\n`);
    p.line(text.join('\n'));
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

/** Settings of the card. A container has no rights over the host's driver, like the real ones. */
function configure(p: Proc, card: Card, what: string, value: string, only: string | true | undefined): void {
  const gpus = card.telemetry.gpus.filter(
    (g) => typeof only !== 'string' || only.split(',').map(Number).includes(g.index)
  );
  if (p.uid || card.machine.kind !== 'owned') {
    if (p.uid || !p.host.machine?.vm)
      throw new Fatal(
        {
          pm: `Unable to set persistence mode for GPU ${card.bus[gpus[0]?.index ?? 0]}: Insufficient Permissions\nTerminating early due to previous errors.\n`,
          pl: `Changing power management limit is not permitted for GPU ${card.bus[gpus[0]?.index ?? 0]}: Insufficient Permissions\nTerminating early due to previous errors.\n`
        }[what] ??
          `The current user does not have permission to change this setting for GPU ${card.bus[gpus[0]?.index ?? 0]}.\nTerminating early due to previous errors.\n`,
        4,
        false
      );
  }
  const setting: Record<string, string> = {};
  for (const g of gpus) {
    const bus = card.bus[g.index];
    if (what === 'pm') {
      const on = /^(1|enabled)$/i.test(value);
      p.line(
        on === (card.persistence !== false)
          ? `Persistence mode is already ${on ? 'Enabled' : 'Disabled'} for GPU ${bus}.`
          : `${on ? 'Enabled' : 'Disabled'} persistence mode for GPU ${bus}.`
      );
    } else if (what === 'pl') {
      const watts = Number(value);
      if (!(watts >= 200 && watts <= card.sku.tdpWatts))
        throw new Fatal(
          `Provided power limit ${watts.toFixed(2)} W is not a valid power limit which should be between 200.00 W and ${card.sku.tdpWatts.toFixed(2)} W for GPU ${bus}\nTerminating early due to previous errors.\n`,
          2,
          false
        );
      if (watts === g.powerLimitWatts) {
        p.line(
          `Power limit for GPU ${bus} was not changed because the requested power limit matches the current power limit.`
        );
        continue;
      }
      setting[`nvidia:pl:${g.index}`] = String(watts);
      p.line(
        `Power limit for GPU ${bus} was set to ${watts.toFixed(2)} W from ${g.powerLimitWatts.toFixed(2)} W.`
      );
    } else if (what === 'p') p.line(`Reset volatile ECC errors to zero for GPU ${bus}.`);
    else if (what === 'reset') throw new Fatal(`GPU ${bus}: Not Supported\n`, 3, false);
    else if (what === 'c') p.line(`Compute mode is already set to DEFAULT for GPU ${bus}.`);
    else if (what === 'lgc') {
      const [low, high = low] = value.split(',').map(Number);
      if (!low || low > high) throw new Fatal(`Invalid clock value: ${value}\n`, 2, false);
      setting[`nvidia:lgc:${g.index}`] = String(Math.min(high, family(card).gr));
      p.line(`GPU clocks set to "(gpuClkMin ${low}, gpuClkMax ${high})" for GPU ${bus}`);
    } else if (what === 'rgc') {
      setting[`nvidia:lgc:${g.index}`] = '';
      p.line(`All done resetting GPU clocks for GPU ${bus}`);
    } else
      throw new Fatal(
        `Setting ${{ ac: 'applications clocks', lmc: 'locked memory clocks', mig: 'MIG mode', e: 'ECC mode' }[what] ?? 'clocks'} is not supported for GPU ${bus}.\nTreating as warning and moving on.\n`,
        0,
        false
      );
  }
  if (what === 'pm') setting['nvidia:persistence'] = /^(1|enabled)$/i.test(value) ? '1' : '0';
  if (Object.keys(setting).length) p.host.update((r) => void (r.kernel = { ...r.kernel, ...setting }));
  p.line('All done.');
}

function links(card: Card, caps: boolean, errors: boolean, only: string | true | undefined): string {
  if (!card.sku.nvlink || card.telemetry.gpus.length < 2) return '';
  const speed = /B[23]00/.test(card.name) ? '53.125' : '26.562';
  const count = /H[12]00|B[23]00/.test(card.name) ? 18 : 12;
  return card.telemetry.gpus
    .filter((g) => typeof only !== 'string' || only.split(',').map(Number).includes(g.index))
    .map(
      (g) =>
        `GPU ${g.index}: ${card.name} (UUID: ${uuid(card, g.index)})\n${Array.from(
          { length: count },
          (_, i) =>
            caps
              ? `\t Link ${i}, P2P is supported: true\n\t Link ${i}, Access to system memory supported: true\n\t Link ${i}, P2P atomics supported: true\n\t Link ${i}, System memory atomics supported: true\n\t Link ${i}, SLI is supported: true\n\t Link ${i}, Link is supported: true\n`
              : errors
                ? `\t Link ${i}: Replay Errors: 0\n\t Link ${i}: Recovery Errors: 0\n\t Link ${i}: CRC Errors: 0\n`
                : `\t Link ${i}: ${speed} GB/s\n`
        ).join('')}`
    )
    .join('');
}

function topology(card: Card): string {
  const n = card.telemetry.gpus.length;
  const names = Array.from({ length: n }, (_, i) => `GPU${i}`);
  const link = card.sku.nvlink ? (/H[12]00|B[23]00/.test(card.name) ? 'NV18' : 'NV12') : 'SYS';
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
  '12.8': ['Fri_Feb_21_20:23:50_PST_2025', '93', '35583870_0'],
  '13.0': ['Wed_Aug_20_01:58:59_PM_PDT_2025', '88', '36424714_0']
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
