import { tryService } from '@/kernel/services';
import { gpuUuid } from '../host/gpu-id';
import { Fatal, options } from '../host/proc';
import { stamp } from './util';
import type { Proc, Program } from '../host/proc';

const gpus = (p: Proc): number => {
  const { machine } = p.host;
  return machine ? (tryService('compute')?.telemetry(machine.id)?.gpus.length ?? 0) : 0;
};
const root = (p: Proc, text: string): void => {
  if (p.uid) throw new Fatal(text, 1, false);
};

export const nvidiaCtk: Program = async (p) => {
  const [group, verb, ...rest] = p.args;
  if (group === '--version' || group === '-v')
    return p.line(
      'NVIDIA Container Toolkit CLI version 1.18.1\ncommit: 4adec5a8c4b5d9f4d4a2e2a2a3e0f7f6a2f0a7d1'
    );
  const get = (name: string): string | undefined => {
    const at = rest.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
    return at < 0
      ? undefined
      : rest[at].includes('=')
        ? rest[at].slice(rest[at].indexOf('=') + 1)
        : rest[at + 1];
  };
  const log = (level: string, text: string): void =>
    p.err(`${level}[0000] ${text}${' '.repeat(Math.max(1, 45 - text.length))}\n`);
  if (group === 'runtime' && verb === 'configure') {
    const runtime = get('runtime') ?? 'docker';
    const file =
      get('config') ??
      {
        docker: '/etc/docker/daemon.json',
        containerd: '/etc/containerd/conf.d/99-nvidia.toml',
        crio: '/etc/crio/conf.d/99-nvidia.toml'
      }[runtime];
    if (!file) throw new Fatal(`ERRO[0000] unrecognized runtime '${runtime}'`, 1, false);
    const before = await p.fs.readText(file).catch(() => null);
    log(
      'INFO',
      before === null ? 'Config file does not exist; using empty config' : `Loading config from ${file}`
    );
    let text: string;
    if (runtime === 'docker') {
      let config: { runtimes?: Record<string, unknown>; 'default-runtime'?: string } = {};
      try {
        config = before?.trim() ? JSON.parse(before) : {};
      } catch (error) {
        throw new Fatal(
          `ERRO[0000] unable to load config for runtime docker: ${(error as Error).message}`,
          1,
          false
        );
      }
      config.runtimes = { ...config.runtimes, nvidia: { args: [], path: 'nvidia-container-runtime' } };
      if (rest.some((a) => /^--(nvidia-)?set-as-default$/.test(a))) config['default-runtime'] = 'nvidia';
      text = `${JSON.stringify(config, null, 4)}\n`;
    } else
      text = `version = 2\n\n[plugins]\n  [plugins."io.containerd.grpc.v1.cri"]\n    [plugins."io.containerd.grpc.v1.cri".containerd]\n      [plugins."io.containerd.grpc.v1.cri".containerd.runtimes]\n        [plugins."io.containerd.grpc.v1.cri".containerd.runtimes.nvidia]\n          runtime_type = "io.containerd.runc.v2"\n          [plugins."io.containerd.grpc.v1.cri".containerd.runtimes.nvidia.options]\n            BinaryName = "/usr/bin/nvidia-container-runtime"\n`;
    if (rest.includes('--dry-run')) return p.out(text);
    root(
      p,
      `ERRO[0000] unable to flush config: unable to open ${file} for writing: open ${file}: permission denied`
    );
    await p.fs.save(file, text);
    log('INFO', `Wrote updated config to ${file}`);
    log('INFO', `It is recommended that ${runtime} daemon be restarted.`);
    return 0;
  }
  const names = Array.from({ length: gpus(p) }, (_, i) => String(i));
  if (group === 'cdi' && verb === 'generate') {
    const file = get('output');
    if (!names.length)
      throw new Fatal(
        'ERRO[0000] failed to generate CDI spec: failed to initialize NVML: ERROR_LIBRARY_NOT_FOUND',
        1,
        false
      );
    const text = `---\ncdiVersion: 0.5.0\nkind: nvidia.com/gpu\ndevices:\n${[...names, 'all'].map((n) => `- name: "${n}"\n  containerEdits:\n    deviceNodes:\n${(n === 'all' ? names : [n]).map((i) => `    - path: /dev/nvidia${i}\n`).join('')}`).join('')}containerEdits:\n  env:\n  - NVIDIA_VISIBLE_DEVICES=void\n  deviceNodes:\n  - path: /dev/nvidia-modeset\n  - path: /dev/nvidia-uvm\n  - path: /dev/nvidia-uvm-tools\n  - path: /dev/nvidiactl\n`;
    for (const n of names) log('INFO', `Selecting /dev/nvidia${n} as /dev/nvidia${n}`);
    if (!file) return p.out(text);
    root(p, `ERRO[0000] failed to save CDI spec: open ${file}: permission denied`);
    await p.fs.save(p.path(file), text);
    log('INFO', 'Generated CDI spec with version 0.5.0');
    return 0;
  }
  if (group === 'cdi' && verb === 'list') {
    const found =
      (await p.fs.exists('/etc/cdi/nvidia.yaml')) || (await p.fs.exists('/var/run/cdi/nvidia.yaml'));
    log('INFO', `Found ${found ? names.length + 1 : 0} CDI devices`);
    if (found) for (const n of [...names, 'all']) p.line(`nvidia.com/gpu=${n}`);
    return 0;
  }
  if (group === 'config')
    return p.out(
      await p.fs
        .readText('/etc/nvidia-container-runtime/config.toml')
        .catch(
          () =>
            '#accept-nvidia-visible-devices-as-volume-mounts = false\n\n[nvidia-container-cli]\nldconfig = "@/sbin/ldconfig.real"\nload-kmods = true\n\n[nvidia-container-runtime]\nlog-level = "info"\nmode = "auto"\nruntimes = ["runc", "crun"]\n'
        )
    );
  if (group === 'system') {
    root(p, `ERRO[0000] ${verb ?? 'system'}: operation not permitted`);
    return 0;
  }
  p.line(
    'NAME:\n   NVIDIA Container Toolkit CLI - Tools to configure the NVIDIA Container Toolkit\n\nUSAGE:\n   nvidia-ctk [global options] command [command options]\n\nCOMMANDS:\n   hook     A collection of hooks that may be injected into an OCI spec\n   runtime  A collection of runtime-related utilities for the NVIDIA Container Toolkit\n   info     Provide information about the system\n   cdi      Provide tools for interacting with Container Device Interface specifications\n   system   A collection of system-related utilities for the NVIDIA Container Toolkit\n   config   Interact with the NVIDIA Container Toolkit configuration'
  );
  return group && group !== '--help' && group !== '-h' ? 1 : 0;
};
export const nvidiaContainerCli: Program = async (p) => {
  if (p.args.some((a) => a === '--version' || a === '-V'))
    return p.line(
      'cli-version: 1.18.1\nlib-version: 1.18.1\nbuild date: 2025-11-24T14:45+00:00\nbuild platform: x86_64'
    );
  const n = gpus(p);
  if (!n)
    throw new Fatal('nvidia-container-cli: initialization error: nvml error: driver not loaded', 1, false);
  const { machine } = p.host;
  const smi = machine ? (tryService('compute')?.nvidiaSmi(machine.id) ?? '') : '';
  p.line(
    `NVRM version:   ${/Driver Version: (\S+)/.exec(smi)?.[1] ?? '580.95.05'}\nCUDA version:   ${/CUDA Version: (\S+)/.exec(smi)?.[1] ?? '13.0'}\n${machine ? Array.from({ length: n }, (_, i) => `\nDevice Index:   ${i}\nDevice Minor:   ${i}\nModel:          ${p.host.gpuName}\nGPU UUID:       ${gpuUuid(machine, i)}`).join('\n') : ''}`
  );
};
export const nvidiaPersistenced: Program = (p) => {
  if (p.args.includes('--version')) return p.line('nvidia-persistenced: version 580.95.05');
  root(p, 'nvidia-persistenced failed to initialize. Check syslog for more details.');
  p.host.update((r) => void (r.kernel = { ...r.kernel, 'nvidia:persistence': '1' }));
};
export const nvidiaModprobe: Program = (p) => {
  if (!gpus(p)) throw new Fatal('', 1, false);
};

/* ------------------------------------------------------------ dcgm ------------------------------------------------- */

const hostengine = (p: Proc): boolean =>
  p.host.record.kernel?.['nvidia:hostengine'] === '1' ||
  p.host.units.state('nvidia-dcgm.service').active === 'active';
export const nvHostengine: Program = (p) => {
  if (p.args.some((a) => /^(-v|--version)$/.test(a))) return p.line('Version : 4.4.2');
  root(p, 'nv-hostengine must be run as root.');
  if (p.args.some((a) => /^(-t|--term)$/.test(a))) {
    if (!hostengine(p)) throw new Fatal('Unable to terminate host engine, it may not be running.', 1, false);
    p.host.update((r) => void (r.kernel = { ...r.kernel, 'nvidia:hostengine': '0' }));
    return p.line('Host engine successfully terminated.');
  }
  if (hostengine(p)) throw new Fatal('Host engine already running with pid 2214', 1, false);
  const pid = p.host.newPid();
  p.host.update((r) => void (r.kernel = { ...r.kernel, 'nvidia:hostengine': '1' }));
  p.line(`Started host engine version 4.4.2 using port number: 5555 pid ${pid}`);
};
export const dcgmi: Program = async (p) => {
  const [verb, ...args] = p.args;
  if (verb === '-v' || verb === '--version')
    return p.line(
      'Version : 4.4.2\nBuild ID : 24\nBuild Date : 2025-11-12\nBuild Type : Release\nCPU Arch : x86_64\nBuild Platform : Linux'
    );
  const { machine } = p.host;
  if (!verb || verb === '-h' || verb === '--help')
    return p.line(
      ' Usage: dcgmi\n   dcgmi subsystem\n   dcgmi -v\n\nFlags:\n  -v    --version       Get DCGMI version information\n        subsystem       The desired subsystem to be accessed.\n                        Subsystems Available:\n                          topo      GPU Topology [dcgmi topo -h for more info]\n                          stats     Process Statistics\n                          diag      System Validation/Diagnostic\n                          policy    Policy Management\n                          health    Health Monitoring\n                          config    Configuration Management\n                          group     GPU Group Management\n                          discovery Discover GPUs on the system\n                          dmon      Stats Monitoring of GPUs\n                          nvlink    Displays NvLink link statuses and error counts'
    );
  if (!hostengine(p))
    throw new Fatal(
      'Error: unable to establish a connection to the specified host: localhost\nError: Unable to connect to host engine. Host engine connection invalid/disconnected.',
      255,
      false
    );
  const n = gpus(p);
  if (!machine || !n) throw new Fatal('Error: Unable to initialize DCGM: NVML is not loaded', 255, false);
  const compute = tryService('compute');
  const list = compute?.telemetry(machine.id)?.gpus ?? [];
  if (verb === 'discovery')
    return p.line(
      `${n} GPU${n > 1 ? 's' : ''} found.\n+--------+----------------------------------------------------------------------+\n| GPU ID | Device Information                                                   |\n+--------+----------------------------------------------------------------------+\n${list.map((g) => `| ${String(g.index).padEnd(6)} | ${`Name: ${p.host.gpuName}`.padEnd(68)} |\n|        | ${`Device UUID: ${gpuUuid(machine, g.index)}`.padEnd(68)} |\n+--------+----------------------------------------------------------------------+`).join('\n')}`
    );
  if (verb === 'health')
    return p.line(
      args.includes('-c') || args.includes('--check')
        ? '+---------------------------+----------------------------------------------------+\n| Health Monitor Report                                                          |\n+===========================+====================================================+\n| Overall Health            | Healthy                                            |\n+---------------------------+----------------------------------------------------+'
        : 'Health monitor systems set successfully.'
    );
  if (verb === 'nvlink')
    return p.line(
      `+----------------------+\n|  NvLink Link Status  |\n+----------------------+\nGPUs:\n${list.map((g) => `    gpuId ${g.index}:\n        ${p.host.sku?.nvlink && n > 1 ? 'U '.repeat(18).trim() : 'Not supported'}`).join('\n')}\n\nKey: Up=U, Down=D, Disabled=X, Not Supported=_`
    );
  if (verb === 'dmon') {
    const { opts } = options(p, 'e:c:d:i:', {}, { args });
    const fields = String(opts.e ?? '155,150,203').split(',');
    const known: Record<string, [string, (g: (typeof list)[number]) => string]> = {
      '100': ['SMCLK', () => '1965'],
      '150': ['TMPTR', (g) => String(g.temperatureC)],
      '155': ['POWER', (g) => g.powerWatts.toFixed(3)],
      '203': ['GPUTL', (g) => String(g.utilization)],
      '252': ['FBUSD', (g) => String(g.memoryUsedMiB)],
      '1002': ['SMACT', (g) => (g.utilization / 100).toFixed(3)],
      '1004': ['TENSO', (g) => (g.utilization / 130).toFixed(3)]
    };
    const bad = fields.find((f) => !known[f]);
    if (bad) throw new Fatal(`Error: Unable to watch field ${bad}: Not supported`, 1, false);
    let left = Number(opts.c ?? Infinity);
    p.line(`#Entity   ${fields.map((f) => known[f][0].padEnd(12)).join('')}\nID`);
    for (;;) {
      for (const g of compute?.telemetry(machine.id)?.gpus ?? [])
        p.line(`GPU ${String(g.index).padEnd(6)}${fields.map((f) => known[f][1](g).padEnd(12)).join('')}`);
      if (--left <= 0) return 0;
      await p.sleep(Number(opts.d ?? 1000));
    }
  }
  if (verb === 'diag') {
    const { opts } = options(p, 'r:jvg:p:', { 'run:': 'r', json: 'j', verbose: 'v' }, { args });
    const level = Number(String(opts.r ?? '1').charAt(0));
    if (!(level >= 1 && level <= 4))
      throw new Fatal(`Error: Test name "${String(opts.r)}" is not recognized.`, 226, false);
    const tests: [string, string[]][] = [
      [
        'Deployment',
        [
          'Denylist',
          'NVML Library',
          'CUDA Main Library',
          'Permissions and OS Blocks',
          'Persistence Mode',
          'Environment Variables',
          'Page Retirement/Row Remap',
          'Graphics Processes',
          'Inforom'
        ]
      ],
      ...(level > 1
        ? ([
            ['Integration', ['PCIe']],
            ['Hardware', ['GPU Memory', ...(level > 2 ? ['Diagnostic'] : [])]],
            [
              'Stress',
              level > 2 ? ['Targeted Stress', 'Targeted Power', 'Memory Bandwidth'] : ['Memory Bandwidth']
            ]
          ] as [string, string[]][])
        : [])
    ];
    await p.sleep([0, 1500, 60_000, 600_000, 2_400_000][level]);
    p.line(
      `Successfully ran diagnostic for group.\n+---------------------------+------------------------------------------------+\n| Diagnostic                | Result                                         |\n+===========================+================================================+\n|-----  Metadata  ----------+------------------------------------------------|\n| DCGM Version              | 4.4.2                                          |\n| Driver Version Detected   | ${(/Driver Version: (\S+)/.exec(compute?.nvidiaSmi(machine.id) ?? '')?.[1] ?? '').padEnd(46)} |`
    );
    for (const [name, rows] of tests)
      p.line(
        `|-----  ${`${name}  ${'-'.repeat(20)}`.slice(0, 19)}+------------------------------------------------|\n${rows.map((r) => `| ${r.padEnd(25)} | Pass                                           |`).join('\n')}`
      );
    p.line('+---------------------------+------------------------------------------------+');
    return 0;
  }
  if (/^(topo|stats|policy|config|group|fieldgroup|modules|settings|profile|introspect|test|mig)$/.test(verb))
    throw new Fatal(
      `Error: The requested operation is not supported for group. Return: Not supported`,
      246,
      false
    );
  throw new Fatal(`dcgmi: unknown subsystem ${verb}`, 1, false);
};

/* ----------------------------------------------------- InfiniBand -------------------------------------------------- */

/** Rented machines of this kind hand no adapter through, and the tools say so. */
export const ibv: Program = (p) => {
  if (p.name === 'ibv_devices')
    return p.line('    device          \t   node GUID\n    ------          \t----------------');
  if (p.name === 'rdma' || p.name === 'ibstatus') {
    if (p.name === 'ibstatus')
      throw new Fatal('Fatal error:  No InfiniBand devices found\nin /sys/class/infiniband', 255, false);
    return 0;
  }
  if (p.name === 'ibstat')
    throw new Fatal(
      `ibpanic: [${p.host.newPid()}] main: stat of IB device failed: No such file or directory`,
      255,
      false
    );
  throw new Fatal('No IB devices found', 255, false);
};
export const nvidiaBugReport: Program = async (p) => {
  root(p, 'ERROR: Please run nvidia-bug-report.sh as root.');
  p.line(
    "\nnvidia-bug-report.sh will now collect information about your\nsystem and create the file 'nvidia-bug-report.log.gz' in the current\ndirectory.  It may take several seconds to run.  In some\ncases, it may hang trying to capture data generated dynamically\nby the Linux kernel and/or the NVIDIA kernel module."
  );
  const { machine } = p.host;
  const text = `Start of NVIDIA bug report log file.\n\nDate: ${stamp(p.host, '%a %b %e %H:%M:%S UTC %Y')}\nuname: Linux ${p.host.name} ${p.host.kernel}\n\n${machine ? (tryService('compute')?.nvidiaSmi(machine.id) ?? '') : ''}\n`;
  const packed = new Uint8Array(
    await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
  );
  await p.fs.write(p.path('nvidia-bug-report.log.gz'), packed);
  p.line('\nRunning nvidia-bug-report.sh... complete.\n');
};
