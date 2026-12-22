import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { FsError } from './errors';
import { busIds, gpuUuid } from './gpu-id';
import type { SyntheticFile } from './fs';
import type { Host } from './host';

/** /proc/sys as Ubuntu 24.04 starts with it. Functions depend on the machine. */
const SYSCTL: Record<string, string | ((host: Host) => string)> = {
  'fs.aio-max-nr': '65536',
  'fs.aio-nr': '0',
  'fs.file-max': '9223372036854775807',
  'fs.file-nr': '2176\t0\t9223372036854775807',
  'fs.inotify.max_queued_events': '16384',
  'fs.inotify.max_user_instances': '128',
  'fs.inotify.max_user_watches': (h) => String(Math.min(1_048_576, Math.floor(h.ramGb * 8192))),
  'fs.nr_open': '1048576',
  'fs.pipe-max-size': '1048576',
  'fs.protected_hardlinks': '1',
  'fs.protected_symlinks': '1',
  'fs.suid_dumpable': '2',
  'kernel.core_pattern': '|/usr/share/apport/apport -p%p -s%s -c%c -d%d -P%P -u%u -g%g -- %E',
  'kernel.hostname': (h) => h.name,
  'kernel.hung_task_timeout_secs': '120',
  'kernel.kptr_restrict': '1',
  'kernel.msgmax': '8192',
  'kernel.msgmnb': '16384',
  'kernel.msgmni': '32000',
  'kernel.ngroups_max': '65536',
  'kernel.numa_balancing': (h) => (h.vcpus > 128 ? '1' : '0'),
  'kernel.osrelease': (h) => h.kernel,
  'kernel.ostype': 'Linux',
  'kernel.panic': '0',
  'kernel.panic_on_oops': '0',
  'kernel.perf_event_paranoid': '4',
  'kernel.pid_max': '4194304',
  'kernel.printk': '4\t4\t1\t7',
  'kernel.randomize_va_space': '2',
  'kernel.sched_autogroup_enabled': '1',
  'kernel.sem': '32000\t1024000000\t500\t32000',
  'kernel.shmall': '18446744073692774399',
  'kernel.shmmax': '18446744073692774399',
  'kernel.shmmni': '4096',
  'kernel.sysrq': '176',
  'kernel.threads-max': (h) => String(Math.floor(h.ramGb * 8191)),
  'kernel.unprivileged_bpf_disabled': '2',
  'kernel.unprivileged_userns_clone': '1',
  'kernel.apparmor_restrict_unprivileged_userns': '1',
  'kernel.version': '#90-Ubuntu SMP PREEMPT_DYNAMIC Tue Nov 18 14:05:12 UTC 2025',
  'kernel.yama.ptrace_scope': '1',
  'net.core.busy_poll': '0',
  'net.core.busy_read': '0',
  'net.core.default_qdisc': 'fq_codel',
  'net.core.netdev_budget': '300',
  'net.core.netdev_max_backlog': '1000',
  'net.core.optmem_max': '131072',
  'net.core.rmem_default': '212992',
  'net.core.rmem_max': '212992',
  'net.core.somaxconn': '4096',
  'net.core.wmem_default': '212992',
  'net.core.wmem_max': '212992',
  'net.ipv4.conf.all.accept_redirects': '0',
  'net.ipv4.conf.all.forwarding': '0',
  'net.ipv4.conf.all.rp_filter': '2',
  'net.ipv4.conf.default.rp_filter': '2',
  'net.ipv4.ip_forward': '0',
  'net.ipv4.ip_local_port_range': '32768\t60999',
  'net.ipv4.ip_nonlocal_bind': '0',
  'net.ipv4.neigh.default.gc_thresh1': '128',
  'net.ipv4.neigh.default.gc_thresh2': '512',
  'net.ipv4.neigh.default.gc_thresh3': '1024',
  'net.ipv4.tcp_available_congestion_control': (h) =>
    `reno cubic${h.record.modules?.includes('tcp_bbr') ? ' bbr' : ''}`,
  'net.ipv4.tcp_congestion_control': 'cubic',
  'net.ipv4.tcp_fastopen': '1',
  'net.ipv4.tcp_fin_timeout': '60',
  'net.ipv4.tcp_keepalive_intvl': '75',
  'net.ipv4.tcp_keepalive_probes': '9',
  'net.ipv4.tcp_keepalive_time': '7200',
  'net.ipv4.tcp_low_latency': '0',
  'net.ipv4.tcp_max_syn_backlog': '4096',
  'net.ipv4.tcp_max_tw_buckets': '262144',
  'net.ipv4.tcp_mem': (h) => `${h.ramGb * 3000}\t${h.ramGb * 4000}\t${h.ramGb * 6000}`,
  'net.ipv4.tcp_moderate_rcvbuf': '1',
  'net.ipv4.tcp_mtu_probing': '0',
  'net.ipv4.tcp_no_metrics_save': '0',
  'net.ipv4.tcp_rmem': '4096\t131072\t6291456',
  'net.ipv4.tcp_sack': '1',
  'net.ipv4.tcp_slow_start_after_idle': '1',
  'net.ipv4.tcp_syncookies': '1',
  'net.ipv4.tcp_timestamps': '1',
  'net.ipv4.tcp_tw_reuse': '2',
  'net.ipv4.tcp_window_scaling': '1',
  'net.ipv4.tcp_wmem': '4096\t16384\t4194304',
  'net.ipv4.udp_mem': '1546440\t2061921\t3092880',
  'net.ipv4.udp_rmem_min': '4096',
  'net.ipv4.udp_wmem_min': '4096',
  'net.ipv4.ping_group_range': '0\t2147483647',
  'net.ipv6.conf.all.disable_ipv6': '0',
  'net.ipv6.conf.all.forwarding': '0',
  'net.ipv6.conf.default.disable_ipv6': '0',
  'net.ipv6.conf.lo.disable_ipv6': '0',
  'net.netfilter.nf_conntrack_max': '262144',
  'user.max_user_namespaces': (h) => String(Math.floor(h.ramGb * 4095)),
  'vm.admin_reserve_kbytes': '8192',
  'vm.compaction_proactiveness': '20',
  'vm.dirty_background_bytes': '0',
  'vm.dirty_background_ratio': '10',
  'vm.dirty_bytes': '0',
  'vm.dirty_expire_centisecs': '3000',
  'vm.dirty_ratio': '20',
  'vm.dirty_writeback_centisecs': '500',
  'vm.drop_caches': '0',
  'vm.compact_memory': '0',
  'vm.hugetlb_shm_group': '0',
  'vm.max_map_count': '1048576',
  'vm.min_free_kbytes': (h) => String(Math.round(Math.sqrt(h.ramGb * 1024 * 1024 * 16))),
  'vm.mmap_min_addr': '65536',
  'vm.nr_hugepages': '0',
  'vm.numa_stat': '1',
  'vm.nr_overcommit_hugepages': '0',
  'vm.oom_kill_allocating_task': '0',
  'vm.overcommit_kbytes': '0',
  'vm.overcommit_memory': '0',
  'vm.overcommit_ratio': '50',
  'vm.page-cluster': '3',
  'vm.panic_on_oom': '0',
  'vm.stat_interval': '1',
  'vm.swappiness': '60',
  'vm.user_reserve_kbytes': '131072',
  'vm.vfs_cache_pressure': '100',
  'vm.watermark_scale_factor': '10',
  'vm.zone_reclaim_mode': '0'
};
const READ_ONLY =
  /^(fs\.(aio-nr|file-nr)|kernel\.(osrelease|ostype|version|ngroups_max)|net\.ipv4\.tcp_available_congestion_control)$/;

/** Modules loaded on a fresh machine: name, size, used by. */
const MODULES: [string, number, string][] = [
  ['tls', 155648, ''],
  ['xt_conntrack', 12288, ''],
  ['nf_conntrack', 196608, 'xt_conntrack'],
  ['overlay', 212992, ''],
  ['br_netfilter', 32768, ''],
  ['bridge', 421888, 'br_netfilter'],
  ['stp', 12288, 'bridge'],
  ['llc', 16384, 'bridge,stp'],
  ['binfmt_misc', 24576, ''],
  ['intel_rapl_msr', 20480, ''],
  ['kvm', 1413120, ''],
  ['efi_pstore', 12288, ''],
  ['nfnetlink', 20480, ''],
  ['dmi_sysfs', 24576, ''],
  ['virtio_rng', 12288, ''],
  ['ip_tables', 32768, ''],
  ['x_tables', 65536, 'xt_conntrack,ip_tables'],
  ['autofs4', 57344, '']
];
const NVIDIA: [string, number, string][] = [
  ['nvidia_uvm', 2076672, ''],
  ['nvidia_drm', 131072, ''],
  ['nvidia_modeset', 1724416, 'nvidia_drm'],
  ['nvidia', 104071168, 'nvidia_uvm,nvidia_drm,nvidia_modeset']
];
/** Modules the Ubuntu kernel has on disk and modprobe can load. */
export const LOADABLE: Record<string, number> = {
  tcp_bbr: 20480,
  sch_fq: 24576,
  raid0: 24576,
  raid1: 61440,
  raid10: 73728,
  raid456: 188416,
  xfs: 2621440,
  btrfs: 2023424,
  loop: 40960,
  zram: 45056,
  nvme: 61440,
  nvme_fabrics: 36864,
  nvme_tcp: 57344,
  dm_mod: 217088,
  dm_crypt: 65536,
  dm_thin_pool: 81920,
  fuse: 188416,
  nfs: 569344,
  nfsd: 819200,
  cifs: 1372160,
  ceph: 638976,
  wireguard: 114688,
  tun: 61440,
  veth: 40960,
  vxlan: 143360,
  dummy: 12288,
  ip_vs: 221184,
  nf_nat: 61440,
  iptable_nat: 12288,
  iptable_filter: 12288,
  nf_tables: 376832,
  ip6_tables: 36864,
  msr: 12288,
  cpuid: 12288,
  softdog: 12288,
  ib_core: 524288,
  ib_uverbs: 200704,
  rdma_ucm: 36864,
  rdma_cm: 147456,
  ib_umad: 40960,
  mlx5_core: 2703360,
  mlx5_ib: 520192,
  iw_cm: 61440,
  configfs: 57344,
  squashfs: 86016
};

export class Kernel {
  private built?: { from: unknown[]; nodes: Map<string, SyntheticFile>; children: Map<string, Set<string>> };
  constructor(private readonly host: Host) {}

  /* ------------------------------------------------------ settings ------------------------------------------------ */

  settings(): string[] {
    return Object.keys(SYSCTL).sort();
  }
  known(key: string): boolean {
    return key in SYSCTL;
  }
  setting(key: string): string | undefined {
    const made = SYSCTL[key];
    if (made === undefined) return undefined;
    return this.host.record.kernel?.[key] ?? (typeof made === 'string' ? made : made(this.host));
  }
  set(key: string, value: string): void {
    const before = this.setting(key);
    if (before === undefined) throw new FsError('ENOENT', key);
    if (READ_ONLY.test(key)) throw new FsError('EACCES', key);
    const text = value.trim().replace(/\s+/g, '\t');
    if (key === 'net.ipv4.tcp_congestion_control' && !/^(reno|cubic|bbr)$/.test(text))
      throw new FsError('ENOENT', key);
    if (/^-?\d+(\t-?\d+)*$/.test(before) && !/^-?\d+(\t-?\d+)*$/.test(text)) throw new FsError('EINVAL', key);
    this.host.update((r) => {
      r.kernel = { ...r.kernel, [key]: text };
      if (text === 'bbr' && !r.modules?.includes('tcp_bbr')) r.modules = [...(r.modules ?? []), 'tcp_bbr'];
    });
  }

  modules(): [string, number, string][] {
    const own = (this.host.record.modules ?? []).map((m): [string, number, string] => [
      m,
      LOADABLE[m] ?? 16384,
      ''
    ]);
    const base = this.host.machine?.gpuCount ? [...NVIDIA, ...MODULES] : MODULES;
    return [...own, ...base.filter(([name]) => !own.some(([o]) => o === name))];
  }

  /* -------------------------------------------------------- files ------------------------------------------------- */

  get(path: string): SyntheticFile | undefined {
    return /^\/(proc|sys|dev)\//.test(path) ? this.tree().nodes.get(path) : undefined;
  }
  list(dir: string): string[] {
    return /^\/(proc|sys|dev)(\/|$)/.test(dir) ? [...(this.tree().children.get(dir) ?? [])] : [];
  }

  private tree(): NonNullable<Kernel['built']> {
    const { host } = this;
    const from = [
      host.record.storage,
      host.record.modules,
      host.machine?.gpuCount,
      host.machine?.vcpus,
      host.machine?.diskGb
    ];
    if (this.built && from.every((v, i) => v === this.built?.from[i])) return this.built;
    const nodes = new Map<string, SyntheticFile>();
    const children = new Map<string, Set<string>>();
    const place = (path: string, node: SyntheticFile): void => {
      nodes.set(path, node);
      for (let at = path; at !== '/';) {
        const cut = at.lastIndexOf('/');
        const parent = at.slice(0, cut) || '/';
        const names = children.get(parent) ?? new Set();
        children.set(parent, names.add(at.slice(cut + 1)));
        if (!nodes.has(parent)) nodes.set(parent, { type: 'dir', mode: 0o555 });
        at = parent;
      }
    };
    const file = (path: string, content: () => string, write?: (text: string) => void): void =>
      place(path, {
        type: 'file',
        mode: write ? 0o644 : 0o444,
        size: 0,
        content,
        ...(write ? { write } : {})
      });

    if (host.kind === 'owned') this.server(file, place);
    this.built = { from, nodes, children };
    return this.built;
  }

  /** Values without a name in SYSCTL, by their path. */
  private choice(
    path: string,
    options: string[],
    start: string
  ): { content: () => string; write: (text: string) => void } {
    const now = (): string => this.host.record.kernel?.[path] ?? start;
    return {
      content: () => `${options.map((o) => (o === now() ? `[${o}]` : o)).join(' ')}\n`,
      write: (text) => {
        const wanted = text.trim();
        if (!options.includes(wanted)) throw new FsError('EINVAL', path);
        this.host.update((r) => void (r.kernel = { ...r.kernel, [path]: wanted }));
      }
    };
  }
  private value(path: string, start: string): { content: () => string; write: (text: string) => void } {
    return {
      content: () => `${this.host.record.kernel?.[path] ?? start}\n`,
      write: (text) => this.host.update((r) => void (r.kernel = { ...r.kernel, [path]: text.trim() }))
    };
  }

  private server(
    file: (path: string, content: () => string, write?: (text: string) => void) => void,
    place: (path: string, node: SyntheticFile) => void
  ): void {
    const { host } = this;
    const { storage, machine } = host;
    for (const key of Object.keys(SYSCTL)) {
      const read = (): string => `${this.setting(key)}\n`;
      file(
        `/proc/sys/${key.replace(/\./g, '/')}`,
        read,
        READ_ONLY.test(key) ? undefined : (text) => this.set(key, text)
      );
    }
    const blocks = storage.blocks();
    file('/proc/mounts', () => this.mountTable());
    file('/proc/self/mounts', () => this.mountTable());
    file('/proc/1/mounts', () => this.mountTable());
    place('/proc/self/exe', { type: 'link', link: '/usr/bin/bash' });
    file('/proc/1/comm', () => 'systemd\n');
    file('/proc/1/cgroup', () => '0::/init.scope\n');
    file('/proc/self/cgroup', () => '0::/user.slice/user-1000.slice/session-1.scope\n');
    file('/proc/mdstat', () => this.mdstat());
    file('/proc/swaps', () => this.swaps());
    file(
      '/proc/modules',
      () =>
        this.modules()
          .map(
            ([name, size, users]) =>
              `${name} ${size} ${users ? users.split(',').length : 0} ${users ? `${users},` : '-'} Live 0x0000000000000000`
          )
          .join('\n') + '\n'
    );
    file(
      '/proc/cmdline',
      () =>
        `BOOT_IMAGE=/vmlinuz-${host.kernel} root=UUID=${storage.content(machine?.vm ? 'vda1' : 'nvme0n1p2')?.uuid} ro console=tty1 console=ttyS0\n`
    );
    file(
      '/proc/partitions',
      () =>
        `major minor  #blocks  name\n\n${blocks.map((b) => `${String(b.major).padStart(4)} ${String(b.minor).padStart(8)} ${String(Math.floor(b.size / 1024)).padStart(10)} ${b.name}`).join('\n')}\n`
    );
    file(
      '/proc/filesystems',
      () =>
        'nodev\tsysfs\nnodev\ttmpfs\nnodev\tbdev\nnodev\tproc\nnodev\tcgroup\nnodev\tcgroup2\nnodev\tdevtmpfs\nnodev\tdebugfs\nnodev\ttracefs\nnodev\tsecurityfs\nnodev\tsockfs\nnodev\tbpf\nnodev\tpipefs\nnodev\tramfs\nnodev\thugetlbfs\nnodev\tdevpts\n\text3\n\text2\n\text4\n\tsquashfs\n\tvfat\nnodev\tecryptfs\n\tfuseblk\nnodev\tfuse\nnodev\toverlay\n\txfs\n'
    );
    file(
      '/proc/devices',
      () =>
        `Character devices:\n  1 mem\n  4 tty\n  5 /dev/tty\n 10 misc\n 13 input\n136 pts\n195 nvidia\n195 nvidiactl\n234 nvidia-uvm\n\nBlock devices:\n  7 loop\n  9 md\n252 virtblk\n253 device-mapper\n259 blkext\n`
    );
    file(
      '/proc/interrupts',
      () =>
        `           CPU0\n  24:   ${rng(`irq:${host.key}`).int(9000, 90000)}   PCI-MSI-edge      virtio0-req.0\n`
    );

    const thp = '/sys/kernel/mm/transparent_hugepage';
    const enabled = this.choice(`${thp}/enabled`, ['always', 'madvise', 'never'], 'madvise');
    const defrag = this.choice(
      `${thp}/defrag`,
      ['always', 'defer', 'defer+madvise', 'madvise', 'never'],
      'madvise'
    );
    const shmem = this.choice(
      `${thp}/shmem_enabled`,
      ['always', 'within_size', 'advise', 'never', 'deny', 'force'],
      'never'
    );
    file(`${thp}/enabled`, enabled.content, enabled.write);
    file(`${thp}/defrag`, defrag.content, defrag.write);
    file(`${thp}/shmem_enabled`, shmem.content, shmem.write);
    file(`${thp}/hpage_pmd_size`, () => '2097152\n');
    const ksm = this.value('/sys/kernel/mm/ksm/run', '0');
    file('/sys/kernel/mm/ksm/run', ksm.content, ksm.write);
    for (const size of ['2048kB', '1048576kB']) {
      const path = `/sys/kernel/mm/hugepages/hugepages-${size}/nr_hugepages`;
      const pages = this.value(path, '0');
      file(path, pages.content, pages.write);
    }

    for (const b of blocks.filter((b) => b.type !== 'part')) {
      const base = `/sys/block/${b.name}`;
      file(`${base}/size`, () => `${Math.floor(b.size / 512)}\n`);
      file(`${base}/dev`, () => `${b.major}:${b.minor}\n`);
      file(`${base}/ro`, () => '0\n');
      file(`${base}/removable`, () => '0\n');
      if (b.model) file(`${base}/device/model`, () => `${b.model}\n`);
      if (b.serial) file(`${base}/device/serial`, () => `${b.serial}\n`);
      const scheduler = this.choice(`${base}/queue/scheduler`, ['none', 'mq-deadline', 'kyber'], 'none');
      file(`${base}/queue/scheduler`, scheduler.content, scheduler.write);
      for (const [name, start] of Object.entries({
        rotational: machine?.vm && b.type === 'disk' ? '1' : '0',
        read_ahead_kb: b.type === 'raid0' ? String(b.parents.length * 1024) : '128',
        nr_requests: '256',
        max_sectors_kb: '1280',
        rq_affinity: '1',
        nomerges: '0',
        add_random: '0',
        logical_block_size: '512',
        physical_block_size: '512',
        io_poll: '0'
      })) {
        const value = this.value(`${base}/queue/${name}`, start);
        file(`${base}/queue/${name}`, value.content, value.write);
      }
    }
    for (const b of blocks) {
      place(b.path, { type: 'block', mode: 0o660, device: `${b.major}, ${b.minor}`, sink: true });
      const found = storage.content(b.name);
      if (found) place(`/dev/disk/by-uuid/${found.uuid}`, { type: 'link', link: `../../${b.name}` });
      if (found?.label) place(`/dev/disk/by-label/${found.label}`, { type: 'link', link: `../../${b.name}` });
      if (b.model)
        place(`/dev/disk/by-id/nvme-${b.model.replace(/ /g, '_')}_${b.serial}`, {
          type: 'link',
          link: `../../${b.name}`
        });
    }
    for (const lv of storage.record.logical)
      place(`/dev/${lv.group}/${lv.name}`, {
        type: 'link',
        link: `../mapper/${lv.group.replace(/-/g, '--')}-${lv.name.replace(/-/g, '--')}`
      });
    place('/dev/mapper/control', { type: 'char', mode: 0o600, device: '10, 236' });
    place('/dev/loop-control', { type: 'char', mode: 0o660, device: '10, 237' });
    place('/dev/fuse', { type: 'char', mode: 0o666, device: '10, 229' });
    place('/dev/kmsg', { type: 'char', mode: 0o644, device: '1, 11', sink: true });
    place('/dev/ptmx', { type: 'char', mode: 0o666, device: '5, 2' });
    place('/dev/cpu_dma_latency', { type: 'char', mode: 0o600, device: '10, 124' });

    const cpus = host.vcpus;
    const nodes = cpus > 128 ? 2 : 1;
    for (const name of ['online', 'present', 'possible'])
      file(`/sys/devices/system/cpu/${name}`, () => `0-${cpus - 1}\n`);
    file('/sys/devices/system/cpu/offline', () => '\n');
    file('/sys/devices/system/cpu/smt/active', () => '1\n');
    file('/sys/devices/system/cpu/smt/control', () => 'on\n');
    for (let i = 0; i < cpus; i++) {
      file(`/sys/devices/system/cpu/cpu${i}/topology/core_id`, () => `${i >> 1}\n`);
      // A virtual machine cannot set the clock of its host, so it has no cpufreq directory.
      if (!machine?.vm && !host.personal) {
        const path = `/sys/devices/system/cpu/cpu${i}/cpufreq/scaling_governor`;
        const governor = this.value(path, 'schedutil');
        file(path, governor.content, governor.write);
      }
    }
    file('/sys/devices/system/node/online', () => (nodes > 1 ? `0-${nodes - 1}\n` : '0\n'));
    for (let n = 0; n < nodes; n++) {
      const each = cpus / nodes;
      file(`/sys/devices/system/node/node${n}/cpulist`, () => `${n * each}-${(n + 1) * each - 1}\n`);
      file(
        `/sys/devices/system/node/node${n}/meminfo`,
        () => `Node ${n} MemTotal:       ${Math.round((host.ramGb * 1024 * 1024) / nodes)} kB\n`
      );
    }
    for (const [name, mtu, mac, state] of [
      ['lo', '65536', '00:00:00:00:00:00', 'unknown'],
      ['eth0', '1500', macOf(host), 'up']
    ]) {
      const base = `/sys/class/net/${name}`;
      const size = this.value(`${base}/mtu`, mtu);
      file(`${base}/mtu`, size.content, size.write);
      file(`${base}/address`, () => `${mac}\n`);
      file(`${base}/operstate`, () => `${state}\n`);
      file(`${base}/carrier`, () => '1\n');
      file(`${base}/speed`, () => (name === 'lo' ? '\n' : '-1\n'));
      file(`${base}/statistics/rx_bytes`, () => `${Math.round(host.uptimeMs() * 91)}\n`);
      file(`${base}/statistics/tx_bytes`, () => `${Math.round(host.uptimeMs() * 37)}\n`);
    }
    for (const [name, value] of Object.entries(
      machine?.vm
        ? {
            sys_vendor: 'QEMU',
            product_name: 'Standard PC (Q35 + ICH9, 2009)',
            board_name: '',
            bios_vendor: 'EDK II',
            chassis_vendor: 'QEMU'
          }
        : {
            sys_vendor: 'Supermicro',
            product_name: 'SYS-821GE-TNHR',
            board_name: 'X13DEG-OAD',
            bios_vendor: 'American Megatrends International, LLC.',
            chassis_vendor: 'Supermicro'
          }
    ))
      file(`/sys/class/dmi/id/${name}`, () => `${value}\n`);
    file(
      '/sys/class/dmi/id/product_uuid',
      () => `${storage.content(machine?.vm ? 'vda1' : 'nvme0n1p2')?.uuid}\n`
    );
    file('/sys/hypervisor/uuid', () => '\n');
    file('/sys/fs/cgroup/cgroup.controllers', () => 'cpuset cpu io memory hugetlb pids rdma misc\n');
    file('/sys/fs/cgroup/memory.max', () => 'max\n');
    file('/sys/fs/cgroup/cpu.max', () => 'max 100000\n');
    for (const [name] of this.modules()) file(`/sys/module/${name}/refcnt`, () => '0\n');
    if (machine?.gpuCount) {
      file('/sys/module/nvidia/version', () => '580.95.05\n');
      const uvm = { type: 'char', mode: 0o666 } as const;
      place('/dev/nvidia-uvm', { ...uvm, device: '234, 0' });
      place('/dev/nvidia-uvm-tools', { ...uvm, device: '234, 1' });
      place('/dev/nvidia-modeset', { ...uvm, device: '195, 254' });
      for (const [i, bus] of busIds(tryService('compute')?.nvidiaSmi(machine.id) ?? '').entries()) {
        file(
          `/proc/driver/nvidia/gpus/${bus.slice(4).toLowerCase()}/information`,
          () =>
            `Model: \t\t ${host.gpuName}\nIRQ:   \t\t ${120 + i}\nGPU UUID: \t ${gpuUuid(machine, i)}\nVideo BIOS: \t 97.10.3c.00.01\nBus Type: \t PCIe\nDevice Minor: \t ${i}\nGPU Excluded:\t No\n`
        );
      }
    }
  }

  private mountTable(): string {
    const pseudo =
      'sysfs /sys sysfs rw,nosuid,nodev,noexec,relatime 0 0\nproc /proc proc rw,nosuid,nodev,noexec,relatime 0 0\nudev /dev devtmpfs rw,nosuid,relatime,mode=755,inode64 0 0\ndevpts /dev/pts devpts rw,nosuid,noexec,relatime,gid=5,mode=620,ptmxmode=000 0 0\ntmpfs /run tmpfs rw,nosuid,nodev,noexec,relatime,mode=755,inode64 0 0\n';
    const real = this.host.storage
      .mounts()
      .map((m) => `${m.device} ${m.at} ${m.type} ${m.options.join(',')} 0 0`)
      .join('\n');
    return `${pseudo}${real}\ntmpfs /dev/shm tmpfs rw,nosuid,nodev,inode64 0 0\ncgroup2 /sys/fs/cgroup cgroup2 rw,nosuid,nodev,noexec,relatime,nsdelegate,memory_recursiveprot 0 0\n`;
  }
  private mdstat(): string {
    const { storage } = this.host;
    const { arrays } = storage.record;
    const levels = [...new Set(arrays.map((a) => `[raid${a.level}]`))];
    const rows = arrays.map((a) => {
      const size = Math.floor((storage.find(a.name)?.size ?? 0) / 1024);
      const members = a.members
        .map((m, i) => `${m}[${i}]`)
        .reverse()
        .join(' ');
      const tail =
        a.level === '0'
          ? `super 1.2 ${a.chunkKb}k chunks`
          : `super 1.2 [${a.members.length}/${a.members.length}] [${'U'.repeat(a.members.length)}]`;
      return `${a.name} : active raid${a.level} ${members}\n      ${size} blocks ${tail}\n      \n`;
    });
    return `Personalities : ${levels.join(' ')}\n${rows.join('')}unused devices: <none>\n`;
  }
  private swaps(): string {
    const rows = this.host.storage.record.swaps.map(
      (s) =>
        `${s.device.padEnd(40)}${s.device.startsWith('/dev/') ? 'partition' : 'file\t'}\t${Math.floor(s.size / 1024) - 4}\t\t0\t\t${s.priority}\n`
    );
    return `Filename\t\t\t\tType\t\tSize\t\tUsed\t\tPriority\n${rows.join('')}`;
  }
}

export const macOf = (host: Host): string => {
  const r = rng(`mac:${host.key}`);
  return [
    '52',
    '54',
    '00',
    ...Array.from({ length: 3 }, () => r.int(0, 255).toString(16).padStart(2, '0'))
  ].join(':');
};
