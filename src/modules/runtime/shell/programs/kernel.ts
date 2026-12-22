import { clock } from '@/kernel/clock';
import { Fatal, options } from '../host/proc';
import { LOADABLE } from '../host/kernel';
import { parseSettings, sysctlFiles } from '../host/settings';
import { reason } from '../host/errors';
import { stamp, table } from './util';
import type { Proc, Program } from '../host/proc';

export const sysctl: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'anNeqwp::rbfAX',
    {
      all: 'a',
      values: 'n',
      names: 'N',
      ignore: 'e',
      quiet: 'q',
      write: 'w',
      'load?': 'p',
      system: 'system',
      'pattern:': 'r'
    },
    { args: p.args }
  );
  const { tuning } = p.host;
  let status = 0;
  const show = (key: string, value: string): void =>
    p.line(opts.N ? key : opts.n ? value : `${key} = ${value}`);
  const change = (raw: string, value: string, quiet = false): void => {
    const key = raw.includes('/') && !raw.includes('.') ? raw.replace(/\//g, '.') : raw;
    if (!tuning.known(key)) {
      if (!quiet && !opts.e) {
        p.err(`sysctl: cannot stat /proc/sys/${key.replace(/\./g, '/')}: No such file or directory\n`);
        status = 1;
      }
      return;
    }
    if (p.uid) {
      p.err(`sysctl: permission denied on key "${key}"${quiet ? ', ignoring' : ''}\n`);
      if (!quiet) status = 1;
      return;
    }
    // Containers share the kernel of their host.
    if (p.host.kind !== 'owned') {
      p.err(`sysctl: setting key "${key}"${quiet ? ', ignoring' : ''}: Read-only file system\n`);
      if (!quiet) status = 1;
      return;
    }
    try {
      tuning.set(key, value);
      if (!opts.q) show(key, value);
    } catch (error) {
      if ((error as { code?: string }).code === 'EACCES')
        p.err(`sysctl: permission denied on key "${key}"\n`);
      else p.err(`sysctl: setting key "${key}"${quiet ? ', ignoring' : ''}: ${reason(error)}\n`);
      if (!quiet) status = 1;
    }
  };
  const load = async (path: string): Promise<void> => {
    const text = await p.textOf(path).catch(() => null);
    if (text === null) {
      p.err(`sysctl: cannot open "${path}": No such file or directory\n`);
      status = 1;
      return;
    }
    for (const { key, value, quiet } of parseSettings(text)) change(key, value, quiet);
  };
  if (opts.system) {
    for (const path of await sysctlFiles(p.host)) {
      if (!opts.q) p.line(`* Applying ${path} ...`);
      await load(path);
    }
    return status;
  }
  if (opts.p !== undefined) {
    for (const path of [...(typeof opts.p === 'string' ? [opts.p] : []), ...rest]) await load(path);
    if (opts.p === true && !rest.length) await load('/etc/sysctl.conf');
    return status;
  }
  if (opts.a || opts.A || opts.X) {
    for (const key of tuning.settings()) show(key, tuning.setting(key) ?? '');
    return 0;
  }
  if (!rest.length) throw new Fatal("no variables specified\nTry `sysctl --help' for more information.");
  for (const item of rest) {
    const at = item.indexOf('=');
    if (at > 0) change(item.slice(0, at).trim(), item.slice(at + 1).trim());
    else {
      const key = item.includes('/') && !item.includes('.') ? item.replace(/\//g, '.') : item;
      const value = tuning.setting(key);
      const below = value === undefined ? tuning.settings().filter((k) => k.startsWith(`${key}.`)) : [];
      if (value !== undefined) show(key, value);
      else if (below.length) for (const k of below) show(k, tuning.setting(k) ?? '');
      else if (!opts.e) {
        p.err(`sysctl: cannot stat /proc/sys/${key.replace(/\./g, '/')}: No such file or directory\n`);
        status = 1;
      }
    }
  }
  return status;
};

export const modprobe: Program = (p) => {
  const { opts, rest } = options(
    p,
    'arnvqfcRDC:d:S:i',
    {
      all: 'a',
      remove: 'r',
      'dry-run': 'n',
      verbose: 'v',
      quiet: 'q',
      'first-time': 'first',
      'show-depends': 'D'
    },
    { stopAtFirst: false }
  );
  const [raw, ...more] = rest;
  if (!raw) throw new Fatal('ERROR: missing parameters. See -h.', 1);
  const names = opts.a ? rest : [raw];
  void more;
  let status = 0;
  for (const text of names) {
    const name = text.replace(/-/g, '_');
    const loaded = p.host.tuning.modules().some(([n]) => n === name);
    if (!loaded && LOADABLE[name] === undefined) {
      if (!opts.q)
        p.err(`modprobe: FATAL: Module ${text} not found in directory /lib/modules/${p.host.kernel}\n`);
      status = 1;
      continue;
    }
    if (p.host.kind !== 'owned' || p.uid) {
      if (loaded && !opts.r) continue;
      p.err(
        `modprobe: ERROR: could not ${opts.r ? 'remove' : 'insert'} '${name}': Operation not permitted\n`
      );
      status = 1;
      continue;
    }
    if (opts.n) continue;
    if (opts.r) {
      if (!loaded) {
        if (opts.first) status = 1;
        continue;
      }
      const user = p.host.tuning.modules().find(([n]) => n === name)?.[2];
      if (user || !p.host.record.modules?.includes(name)) {
        p.err(`modprobe: FATAL: Module ${name} is in use${user ? ` by: ${user.replace(/,/g, ' ')}` : '.'}\n`);
        status = 1;
        continue;
      }
      p.host.update((r) => void (r.modules = r.modules?.filter((m) => m !== name)));
    } else if (!loaded) {
      p.host.update((r) => void (r.modules = [...(r.modules ?? []), name]));
      if (opts.v) p.line(`insmod /lib/modules/${p.host.kernel}/kernel/${name}.ko.zst `);
    }
  }
  return status;
};
export const rmmod: Program = (p) => {
  const name = (p.args.find((a) => !a.startsWith('-')) ?? '').replace(/-/g, '_');
  const found = p.host.tuning.modules().find(([n]) => n === name);
  if (!found) throw new Fatal(`ERROR: Module ${name} is not currently loaded`);
  if (p.uid || p.host.kind !== 'owned')
    throw new Fatal(
      `ERROR: ../libkmod/libkmod-module.c:856 kmod_module_remove_module() could not remove '${name}': Operation not permitted`
    );
  if (found[2] || !p.host.record.modules?.includes(name))
    throw new Fatal(
      `ERROR: Module ${name} is in use${found[2] ? ` by: ${found[2].replace(/,/g, ' ')}` : ''}`
    );
  p.host.update((r) => void (r.modules = r.modules?.filter((m) => m !== name)));
};
export const lsmod: Program = (p) => {
  p.line('Module                  Size  Used by');
  for (const [name, size, by] of p.host.tuning.modules())
    p.line(
      `${name.padEnd(19)} ${String(size).padStart(8)}  ${by ? by.split(',').length : 0}${by ? ` ${by}` : ''}`
    );
};
export const modinfo: Program = (p) => {
  const { opts, rest } = options(p, 'F:k:0nadlp', { 'field:': 'F' });
  const name = (rest[0] ?? '').replace(/-/g, '_');
  const known = LOADABLE[name] !== undefined || p.host.tuning.modules().some(([n]) => n === name);
  if (!known) throw new Fatal(`ERROR: Module ${rest[0]} not found.`);
  const nvidia = name.startsWith('nvidia');
  const values: Record<string, string> = {
    filename: `/lib/modules/${p.host.kernel}/${nvidia ? 'updates/dkms' : 'kernel'}/${name}.ko.zst`,
    ...(nvidia
      ? { version: '580.95.05', supported: 'external', license: 'Dual MIT/GPL' }
      : { license: 'GPL' }),
    name,
    vermagic: `${p.host.kernel} SMP preempt mod_unload modversions `
  };
  if (typeof opts.F === 'string') return p.line(values[opts.F] ?? '');
  for (const [key, value] of Object.entries(values)) p.line(`${`${key}:`.padEnd(16)}${value}`);
};
export const depmod: Program = (p) => {
  if (p.uid)
    throw new Fatal(
      `ERROR: openat(/lib/modules/${p.host.kernel}, modules.dep, 1101, 644): Permission denied`
    );
};

/* ------------------------------------------------------ cpu placement ---------------------------------------------- */

const parseCpus = (text: string): number[] | null => {
  const out: number[] = [];
  for (const part of text.split(',')) {
    const m = /^(\d+)(?:-(\d+)(?::(\d+))?)?$/.exec(part);
    if (!m) return null;
    for (let i = Number(m[1]); i <= Number(m[2] ?? m[1]); i += Number(m[3] ?? 1)) out.push(i);
  }
  return out;
};
export const taskset: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'acp',
    { 'all-tasks': 'a', 'cpu-list': 'c', pid: 'p' },
    { stopAtFirst: true }
  );
  const last = p.host.vcpus - 1;
  if (opts.p) {
    const pid = rest.at(-1);
    if (!p.host.processList().some((e) => String(e.pid) === pid))
      throw new Fatal(`failed to get pid ${pid}'s affinity: No such process`);
    return p.line(
      rest.length > 1
        ? `pid ${pid}'s new affinity list: ${rest[0]}`
        : `pid ${pid}'s current affinity ${opts.c ? `list: 0-${last}` : `mask: ${((1n << BigInt(last + 1)) - 1n).toString(16)}`}`
    );
  }
  const [mask, ...argv] = rest;
  if (!mask || !argv.length) throw new Fatal("bad usage\nTry 'taskset --help' for more information.");
  if (opts.c) {
    const cpus = parseCpus(mask);
    if (!cpus) throw new Fatal(`failed to parse CPU list: ${mask}`);
    if (!cpus.some((c) => c <= last)) throw new Fatal(`failed to set pid 0's affinity: Invalid argument`);
  } else if (!/^(0x)?[\da-f,]+$/i.test(mask)) throw new Fatal(`failed to parse CPU mask: ${mask}`);
  return p.exec(argv);
};
export const numactl: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'HsN:C:m:i:l',
    {
      hardware: 'H',
      show: 's',
      'cpunodebind:': 'N',
      'physcpubind:': 'C',
      'membind:': 'm',
      'interleave:': 'i',
      localalloc: 'l',
      'preferred:': 'x'
    },
    { stopAtFirst: true }
  );
  const { vcpus, ramGb } = p.host;
  const nodes =
    (await p.fs.list('/sys/devices/system/node').catch(() => [])).filter((f) => /^node\d+$/.test(f.name))
      .length || 1;
  const each = vcpus / nodes;
  const list = (n: number): string => Array.from({ length: each }, (_, i) => n * each + i).join(' ');
  if (opts.H) {
    p.line(`available: ${nodes} nodes (0${nodes > 1 ? `-${nodes - 1}` : ''})`);
    for (let n = 0; n < nodes; n++)
      p.line(
        `node ${n} cpus: ${list(n)}\nnode ${n} size: ${Math.floor((ramGb * 1024) / nodes)} MB\nnode ${n} free: ${Math.floor((ramGb * 1000) / nodes)} MB`
      );
    p.line(
      `node distances:\nnode ${Array.from({ length: nodes }, (_, i) => String(i).padStart(3)).join(' ')} `
    );
    for (let n = 0; n < nodes; n++)
      p.line(
        `  ${n}: ${Array.from({ length: nodes }, (_, i) => String(i === n ? 10 : 21).padStart(3)).join(' ')} `
      );
    return 0;
  }
  if (opts.s || !rest.length)
    return p.line(
      `policy: default\npreferred node: current\nphyscpubind: ${Array.from({ length: vcpus }, (_, i) => i).join(' ')} \ncpubind: ${Array.from({ length: nodes }, (_, i) => i).join(' ')} \nnodebind: ${Array.from({ length: nodes }, (_, i) => i).join(' ')} \nmembind: ${Array.from({ length: nodes }, (_, i) => i).join(' ')} `
    );
  for (const [flag, name] of [
    ['N', 'node'],
    ['m', 'node']
  ] as const)
    if (
      typeof opts[flag] === 'string' &&
      opts[flag] !== 'all' &&
      (parseCpus(String(opts[flag])) ?? [999]).some((n) => n >= nodes)
    )
      throw new Fatal(
        `libnuma: Warning: node argument ${String(opts[flag])} is out of range\n\n<${String(opts[flag])}> is invalid`,
        1,
        false
      );
    else void name;
  return p.exec(rest);
};
/** Priorities do not change how fast anything runs here, so these only check what they are given. */
export const ionice: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'c:n:p:tP:u:',
    { 'class:': 'c', 'classdata:': 'n', 'pid:': 'p', ignore: 't' },
    { stopAtFirst: true }
  );
  if (opts.c && !/^([0-3]|none|realtime|best-effort|idle)$/.test(String(opts.c)))
    throw new Fatal(`unknown scheduling class: '${String(opts.c)}'`);
  if (rest.length) return p.exec(rest);
  if (!opts.c) p.line('none: prio 0');
  return 0;
};
export const renice: Program = (p) => {
  const { opts, rest } = options(
    p,
    'n:pgu',
    { 'priority:': 'n', pid: 'p', pgrp: 'g', user: 'u' },
    { args: p.args.map((a) => (/^-\d+$/.test(a) ? `+${a}` : a)) }
  );
  const priority = opts.n ?? rest.shift()?.replace(/^\+/, '');
  let status = 0;
  for (const id of rest) {
    if (!opts.u && !p.host.processList().some((e) => String(e.pid) === id)) {
      p.err(`renice: failed to get priority for ${id} (process ID): No such process\n`);
      status = 1;
    } else if (p.uid && Number(priority) < 0) {
      p.err(`renice: failed to set priority for ${id} (process ID): Permission denied\n`);
      status = 1;
    } else p.line(`${id} (process ID) old priority 0, new priority ${priority}`);
  }
  return status;
};
export const chrt: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'bfiorRamT:P:D:pv',
    { batch: 'b', fifo: 'f', idle: 'i', other: 'o', rr: 'r', max: 'm', pid: 'p' },
    { stopAtFirst: true }
  );
  if (opts.m)
    return p.line(
      'SCHED_OTHER min/max priority\t: 0/0\nSCHED_FIFO min/max priority\t: 1/99\nSCHED_RR min/max priority\t: 1/99\nSCHED_BATCH min/max priority\t: 0/0\nSCHED_IDLE min/max priority\t: 0/0\nSCHED_DEADLINE min/max priority\t: 0/0'
    );
  if (opts.p)
    return p.line(
      `pid ${rest.at(-1)}'s current scheduling policy: SCHED_OTHER\npid ${rest.at(-1)}'s current scheduling priority: 0`
    );
  if (p.uid && (opts.f || opts.r)) throw new Fatal("failed to set pid 0's policy: Operation not permitted");
  return p.exec(rest.slice(1));
};

const LIMITS: [string, string, string, string, string][] = [
  ['AS', 'address space limit', 'unlimited', 'unlimited', 'bytes'],
  ['CORE', 'max core file size', '0', 'unlimited', 'bytes'],
  ['CPU', 'CPU time', 'unlimited', 'unlimited', 'seconds'],
  ['DATA', 'max data size', 'unlimited', 'unlimited', 'bytes'],
  ['FSIZE', 'max file size', 'unlimited', 'unlimited', 'bytes'],
  ['MEMLOCK', 'max locked-in-memory address space', '8388608', '8388608', 'bytes'],
  ['NOFILE', 'max number of open files', '1024', '1048576', 'files'],
  ['NPROC', 'max number of processes', '514645', '514645', 'processes'],
  ['STACK', 'max stack size', '8388608', 'unlimited', 'bytes']
];
export const prlimit: Program = async (p) => {
  const given = p.args.filter((a) => a.startsWith('--') && a !== '--');
  const at = p.args.findIndex(
    (a, i) => !a.startsWith('-') && !/^(-p|--pid|-o|--output)$/.test(p.args[i - 1] ?? '')
  );
  const command = at < 0 ? [] : p.args.slice(at);
  const set = given.filter((a) => a.includes('=') && !/^--(pid|output)/.test(a));
  if (command.length) return p.exec(command);
  if (set.length) return 0;
  const wanted = given
    .map((g) => g.slice(2).split('=')[0].toUpperCase())
    .filter((g) => LIMITS.some(([n]) => n === g));
  p.out(
    table(
      [
        ['RESOURCE', 'DESCRIPTION', 'SOFT', 'HARD', 'UNITS'],
        ...LIMITS.filter(([n]) => !wanted.length || wanted.includes(n))
      ],
      [2, 3]
    )
  );
  return 0;
};

export const cpupower: Program = (p) => {
  const [verb, ...rest] = p.args;
  const governor = p.host.record.kernel?.['/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor'];
  if (verb === 'frequency-info') {
    if (p.host.machine)
      return p.line(
        'analyzing CPU 0:\n  no or unknown cpufreq driver is active on this CPU\n  CPUs which run at the same hardware frequency: Not Available\n  CPUs which need to have their frequency coordinated by software: Not Available\n  maximum transition latency:  Cannot determine or is not supported.\nNot Available\n  available cpufreq governors: Not Available\n  Unable to determine current policy\n  current CPU frequency: Unable to call hardware\n  current CPU frequency:  Unable to call to kernel\n  boost state support:\n    Supported: yes\n    Active: yes'
      );
    return p.line(
      `analyzing CPU 0:\n  driver: amd-pstate-epp\n  The governor "${governor ?? 'powersave'}" may decide which speed to use`
    );
  }
  if (verb === 'frequency-set') {
    if (p.uid) throw new Fatal('Subcommand frequency-set needs root privileges', 1, false);
    // The hypervisor decides about the clock of a virtual machine.
    if (p.host.machine) {
      p.line('Setting cpu: 0');
      p.err(
        "Error setting new values. Common errors:\n- Do you have proper administration rights? (super-user?)\n- Is the governor you requested available and modprobed?\n- Trying to set an invalid policy?\n- Trying to set a specific frequency, but userspace governor is not available,\n   for example because of hardware which cannot be set to a specific frequency\n   or because the userspace governor isn't loaded?\n"
      );
      return 237;
    }
    for (let i = 0; i < p.host.vcpus; i++) p.line(`Setting cpu: ${i}`);
    return 0;
  }
  throw new Fatal(
    `Supported commands are:\n\tfrequency-info\n\tfrequency-set\n\tidle-info\n\tidle-set\n\tset\n\tinfo\n\tmonitor\n\thelp${rest.length ? '' : ''}`,
    1,
    false
  );
};

export const fuser: Program = async (p) => {
  const { opts, rest } = options(p, 'akmMnsuvwil', {
    kill: 'k',
    mount: 'm',
    silent: 's',
    user: 'u',
    verbose: 'v',
    all: 'a',
    interactive: 'i',
    'namespace:': 'n'
  });
  if (!rest.length) throw new Fatal('No process specification given', 1, false);
  let any = false;
  for (const name of rest) {
    const port = /^(\d+)\/(tcp|udp)$/.exec(name);
    let pids: number[] = [];
    if (port) pids = p.host.record.daemons.filter((d) => d.data.port === port[1]).map((d) => d.pid);
    else {
      const path = p.path(name);
      if (!(await p.fs.exists(path)) && !path.startsWith('/dev/')) {
        if (!opts.s) p.err(`Specified filename ${name} does not exist.\n`);
        continue;
      }
      if (path.startsWith('/dev/nvidia'))
        pids = p.host
          .processList()
          .filter((e) => /python|torchrun|vllm/.test(e.command) && !e.system)
          .map((e) => e.pid);
    }
    if (!pids.length) continue;
    any = true;
    if (!opts.s) {
      p.err(`${port ? name : p.path(name)}: `);
      p.out(pids.map((n) => String(n).padStart(6)).join(''));
      p.err('\n');
    }
    if (opts.k) await p.exec(['kill', '-9', ...pids.map(String)]);
  }
  return any ? 0 : 1;
};

export const updateGrub: Program = async (p) => {
  if (p.uid) throw new Fatal('grub-mkconfig: You must run this as root', 1, false);
  if (p.host.kind !== 'owned')
    throw new Fatal("/usr/sbin/grub-probe: error: failed to get canonical path of `overlay'.", 1, false);
  p.err(
    `Sourcing file \`/etc/default/grub'\nSourcing file \`/etc/default/grub.d/50-cloudimg-settings.cfg'\nGenerating grub configuration file ...\n`
  );
  await p.sleep(900);
  p.err(
    `Found linux image: /boot/vmlinuz-${p.host.kernel}\nFound initrd image: /boot/initrd.img-${p.host.kernel}\nWarning: os-prober will not be executed to detect other bootable partitions.\nSystems on them will not be added to the GRUB boot configuration.\nCheck GRUB_DISABLE_OS_PROBER documentation entry.\nAdding boot menu entry for UEFI Firmware Settings ...\ndone\n`
  );
};
export const hwclock: Program = (p: Proc) => {
  if (p.uid)
    throw new Fatal(
      'Cannot access the Hardware Clock via any known method.\nhwclock: Use the --verbose option to see the details of our search for an access method.'
    );
  p.line(
    stamp(p.host, '%Y-%m-%d %H:%M:%S.%N%z', clock.now()).replace(/\.(\d{6})\d*(\+\d\d)(\d\d)/, '.$1$2:$3')
  );
};
