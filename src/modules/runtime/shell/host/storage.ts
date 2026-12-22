import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import type { Host } from './host';
import type { DiskContent, MountEntry, StorageRecord } from './state';

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

/** Something under /dev that holds bytes. */
export interface Block {
  /** 'vda1', 'md0', 'loop3', 'data-models' (LVM) */
  name: string;
  path: string;
  type: string;
  size: number;
  /** What it is made of. */
  parents: string[];
  major: number;
  minor: number;
  model?: string;
  serial?: string;
  /** Partitions. */
  number?: number;
  start?: number;
  partName?: string;
  removable?: boolean;
}

const emptyStorage = (): StorageRecord => ({
  content: {},
  partitions: [],
  tables: {},
  arrays: [],
  loops: [],
  groups: [],
  logical: [],
  mounts: [],
  swaps: []
});

export const uuidOf = (seed: string): string => {
  const r = rng(`uuid:${seed}`);
  const hex = (n: number): string =>
    Array.from({ length: n }, () => '0123456789abcdef'[r.int(0, 15)]).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[r.int(0, 3)]}${hex(3)}-${hex(12)}`;
};

/** The disks of a server: what the machine came with, and what mdadm, parted, LVM, mkfs and mount made of them. */
export class Storage {
  constructor(private readonly host: Host) {}

  get record(): StorageRecord {
    return this.host.record.storage ?? emptyStorage();
  }
  edit(change: (record: StorageRecord) => void): void {
    this.host.update((r) => change((r.storage ??= emptyStorage())));
  }

  /** Disks and partitions the machine was delivered with. */
  private builtIn(): { blocks: Block[]; content: Record<string, DiskContent>; mounts: MountEntry[] } {
    const { host } = this;
    const { machine } = host;
    if (host.kind !== 'owned') return { blocks: [], content: {}, mounts: [] };
    const virtual = !!machine?.vm;
    const disk = virtual ? 'vda' : 'nvme0n1';
    const size = (machine?.diskGb ?? 960) * GIB;
    const part = (n: number): string => (virtual ? `vda${n}` : `nvme0n1p${n}`);
    const [major, base] = virtual ? [252, 0] : [259, 0];
    const boot = virtual && host.ubuntu >= '24';
    const parts: [number, number, number, string, string, string?][] = virtual
      ? [
          [
            1,
            boot ? 1024 * MIB : 113 * MIB,
            size - (boot ? 1025 : 114) * MIB,
            'ext4',
            '/',
            'cloudimg-rootfs'
          ],
          [14, MIB, 4 * MIB, '', ''],
          [15, 5 * MIB, 106 * MIB, 'vfat', '/boot/efi', 'UEFI'],
          ...(boot
            ? ([[16, 111 * MIB, 913 * MIB, 'ext4', '/boot', 'BOOT']] as [
                number,
                number,
                number,
                string,
                string,
                string
              ][])
            : [])
        ]
      : [
          [1, MIB, 1075 * MIB, 'vfat', '/boot/efi'],
          [2, 1076 * MIB, size - 1077 * MIB, 'ext4', '/']
        ];
    const blocks: Block[] = [
      {
        name: disk,
        path: `/dev/${disk}`,
        type: 'disk',
        size,
        parents: [],
        major,
        minor: base,
        model: virtual ? undefined : 'SAMSUNG MZQL2960HCJR-00A07',
        serial: virtual ? undefined : `S64FNE0T${rng(`disk:${host.key}`).int(100_000, 999_999)}`
      },
      ...parts.map(([number, start, bytes]): Block => ({
        name: part(number),
        path: `/dev/${part(number)}`,
        type: 'part',
        size: bytes,
        parents: [disk],
        major,
        minor: number,
        number,
        start
      }))
    ];
    const content: Record<string, DiskContent> = {};
    const mounts: MountEntry[] = [];
    for (const [number, , , type, at, label] of parts) {
      if (!type) continue;
      const uuid = uuidOf(`${host.key}:${number}`);
      content[part(number)] = {
        type,
        uuid:
          type === 'vfat'
            ? uuid
                .slice(0, 9)
                .replace(/^(.{4})(.{4})-/, '$1-$2')
                .toUpperCase()
            : uuid,
        ...(label ? { label } : {})
      };
      mounts.push({
        device: `/dev/${part(number)}`,
        at,
        type,
        options:
          type === 'vfat'
            ? ['rw', 'relatime', 'fmask=0077', 'dmask=0077', 'codepage=437', 'iocharset=iso8859-1']
            : ['rw', 'relatime', ...(at === '/' && virtual ? ['discard', 'errors=remount-ro'] : [])],
        volume: ''
      });
    }
    const extra = machine?.networkVolumeId ? { size: machine.diskGb * GIB } : null;
    if (extra) {
      blocks.push({ name: 'vdb', path: '/dev/vdb', type: 'disk', parents: [], major, minor: 16, ...extra });
      content.vdb = { type: 'ext4', uuid: uuidOf(`${host.key}:volume`) };
      mounts.push({
        device: '/dev/vdb',
        at: '/workspace',
        type: 'ext4',
        options: ['rw', 'relatime'],
        volume: ''
      });
    }
    return { blocks, content, mounts };
  }

  blocks(): Block[] {
    const { record } = this;
    const out = this.builtIn().blocks;
    const sizeOf = (name: string): number => out.find((b) => b.name === name)?.size ?? 0;
    for (const { number, size } of record.loops)
      out.push({
        name: `loop${number}`,
        path: `/dev/loop${number}`,
        type: 'loop',
        size,
        parents: [],
        major: 7,
        minor: number
      });
    const arrays = (): void => {
      for (const array of record.arrays) {
        const smallest = Math.min(...array.members.map(sizeOf));
        const count = array.members.length;
        // The superblock takes some room on every member.
        const each = Math.max(0, smallest - 132 * MIB * Math.min(1, smallest / (64 * GIB)) - MIB);
        const data = { 0: count, 1: 1, 10: count / 2, 5: count - 1, 6: count - 2 }[array.level] ?? count;
        out.push({
          name: array.name,
          path: `/dev/${array.name}`,
          type: `raid${array.level}`,
          size: Math.floor((each * data) / 65536) * 65536,
          parents: array.members,
          major: 9,
          minor: Number(/\d+$/.exec(array.name)?.[0] ?? 127)
        });
      }
    };
    const partitions = (wanted: (disk: string) => boolean): void => {
      for (const p of record.partitions)
        if (wanted(p.disk) && out.some((b) => b.name === p.disk))
          out.push({
            name: `${p.disk}${/\d$/.test(p.disk) ? 'p' : ''}${p.number}`,
            path: `/dev/${p.disk}${/\d$/.test(p.disk) ? 'p' : ''}${p.number}`,
            type: 'part',
            size: p.size,
            parents: [p.disk],
            major: 259,
            minor: p.number,
            number: p.number,
            start: p.start,
            partName: p.name
          });
    };
    partitions((disk) => !disk.startsWith('md'));
    arrays();
    partitions((disk) => disk.startsWith('md'));
    record.logical.forEach((lv, i) => {
      const group = record.groups.find((g) => g.name === lv.group);
      const name = `${lv.group.replace(/-/g, '--')}-${lv.name.replace(/-/g, '--')}`;
      out.push({
        name,
        path: `/dev/mapper/${name}`,
        type: 'lvm',
        size: lv.size,
        parents: group?.devices ?? [],
        major: 253,
        minor: i
      });
    });
    return out;
  }

  /** Finds a device by any of its names: /dev/x, UUID=…, LABEL=…, /dev/disk/by-uuid/…, /dev/group/volume. */
  find(spec: string): Block | undefined {
    const blocks = this.blocks();
    const named = /^(UUID|LABEL|PARTUUID|PARTLABEL)=["']?([^"']*)["']?$/.exec(spec);
    const by = /^\/dev\/disk\/by-(uuid|label)\/(.*)$/.exec(spec);
    if (named || by) {
      const [, key, value] = (named ?? by) as RegExpExecArray;
      return blocks.find((b) => {
        const found = this.content(b.name);
        return /uuid/i.test(key) ? found?.uuid === value : found?.label === value;
      });
    }
    const lv = /^\/dev\/([^/]+)\/([^/]+)$/.exec(spec);
    if (lv && lv[1] !== 'mapper') {
      const name = `${lv[1].replace(/-/g, '--')}-${lv[2].replace(/-/g, '--')}`;
      const raid = lv[1] === 'md' ? `md${lv[2]}` : '';
      return blocks.find((b) => (b.type === 'lvm' && b.name === name) || (!!raid && b.name === raid));
    }
    return blocks.find((b) => b.path === spec || b.name === spec);
  }

  content(name: string): DiskContent | undefined {
    return this.record.content[name] ?? this.builtIn().content[name];
  }

  /** Everything mounted, the machine's own disks first. */
  mounts(): MountEntry[] {
    return [...this.builtIn().mounts, ...this.record.mounts];
  }

  /** Why a device cannot be written to right now. */
  user(name: string): { kind: 'mounted' | 'raid' | 'lvm' | 'swap' | 'partitions'; where: string } | null {
    const block = this.blocks().find((b) => b.name === name);
    if (!block) return null;
    const mounted = this.mounts().find((m) => m.device === block.path);
    if (mounted) return { kind: 'mounted', where: mounted.at };
    if (this.record.swaps.some((s) => s.device === block.path)) return { kind: 'swap', where: '[SWAP]' };
    const array = this.record.arrays.find((a) => a.members.includes(name));
    if (array) return { kind: 'raid', where: array.name };
    const group = this.record.groups.find((g) => g.devices.includes(name));
    if (group && this.record.logical.some((l) => l.group === group.name))
      return { kind: 'lvm', where: group.name };
    const part = this.blocks().find((b) => b.type === 'part' && b.parents[0] === name && this.user(b.name));
    return part ? { kind: 'partitions', where: part.path } : null;
  }

  /** Puts something new on a device; what was there is lost. */
  async format(
    name: string,
    type: string,
    options: { label?: string; uuid?: string } = {}
  ): Promise<DiskContent> {
    const old = this.record.content[name]?.volume;
    if (old) await vfs.removeVolume(old);
    const uuid = options.uuid ?? crypto.randomUUID();
    const files = /^(ext[234]|xfs|btrfs|vfat|f2fs)$/.test(type);
    const content: DiskContent = {
      type,
      uuid,
      ...(options.label ? { label: options.label } : {}),
      ...(files ? { volume: `${this.host.containerVolume}.${uuid.slice(0, 8)}` } : {})
    };
    this.edit((s) => {
      s.content[name] = content;
      if (files || type === 'swap') {
        delete s.tables[name];
        s.partitions = s.partitions.filter((p) => p.disk !== name);
      }
    });
    if (content.volume && type.startsWith('ext')) await vfs.mkdir(content.volume, '/lost+found');
    return content;
  }

  async wipe(name: string): Promise<void> {
    const old = this.record.content[name]?.volume;
    if (old) await vfs.removeVolume(old);
    this.edit((s) => {
      delete s.content[name];
      delete s.tables[name];
      s.partitions = s.partitions.filter((p) => p.disk !== name);
    });
  }

  mount(entry: MountEntry): void {
    this.edit((s) => void s.mounts.push(entry));
    this.show();
  }
  async unmount(at: string): Promise<void> {
    const gone = this.record.mounts.findLast((m) => m.at === at);
    this.edit((s) => {
      const i = s.mounts.findLastIndex((m) => m.at === at);
      if (i >= 0) s.mounts.splice(i, 1);
    });
    this.show();
    // Memory is empty again once nobody looks at it.
    if (gone?.type === 'tmpfs') await vfs.removeVolume(gone.volume);
  }
  /** Makes the directory tree follow the mounts. */
  show(): void {
    this.host.fs.setMounts(
      this.record.mounts
        .filter((m) => m.volume)
        .map((m) => ({ at: m.at, volume: m.volume, root: m.root, readOnly: m.options.includes('ro') }))
    );
  }

  /** What stays of the mounts after a restart is what /etc/fstab asks for. */
  async reboot(): Promise<void> {
    for (const mount of this.record.mounts) if (mount.type === 'tmpfs') await vfs.removeVolume(mount.volume);
    this.edit((s) => {
      s.mounts = [];
      s.swaps = [];
      s.loops = [];
    });
    this.show();
    for (const line of await this.fstab()) {
      if (line.options.includes('noauto')) continue;
      if (line.type === 'swap') {
        const block = this.find(line.device);
        const file = block ? undefined : await this.host.fs.stat(line.device);
        const size = block?.size ?? file?.size;
        if (size) this.edit((s) => void s.swaps.push({ device: line.device, size, priority: -2 }));
      } else if (!this.mounts().some((m) => m.at === line.at)) await this.attach(line).catch(() => undefined);
    }
  }

  async fstab(): Promise<{ device: string; at: string; type: string; options: string[] }[]> {
    const text = await this.host.fs.readText('/etc/fstab').catch(() => '');
    return text
      .split('\n')
      .map((line) => line.replace(/#.*/, '').trim().split(/\s+/))
      .filter((f) => f.length >= 3)
      .map(([device, at, type, options = 'defaults']) => ({
        device,
        at: at === '/' ? at : at.replace(/\/$/, ''),
        type,
        options: options.split(',')
      }));
  }

  /** mount(2) for a device, tmpfs or a directory. Throws the text mount prints after the mount point. */
  async attach(line: { device: string; at: string; type: string; options: string[] }): Promise<MountEntry> {
    const { fs } = this.host;
    const flags = line.options.filter(
      (o) => !/^(defaults|nofail|auto|noauto|user|users|_netdev|x-.*|bind|rbind|loop|size=.*|pri=.*)$/.test(o)
    );
    const mode = flags.includes('ro') ? 'ro' : 'rw';
    const time = flags.find((o) => /atime$/.test(o)) ?? 'relatime';
    const others = flags.filter((o) => o !== 'ro' && o !== 'rw' && !/atime$/.test(o));
    if (line.options.includes('bind') || line.options.includes('rbind')) {
      const from = fs.locate(fs.real(line.device));
      const under = this.mounts().findLast((m) => m.at === from.mount.at);
      const entry: MountEntry = {
        device: under?.device ?? '/dev/root',
        at: line.at,
        type: under?.type ?? 'ext4',
        options: [mode, time, ...others],
        volume: from.volume,
        ...(from.path === '/' ? {} : { root: from.path })
      };
      this.mount(entry);
      return entry;
    }
    if (line.type === 'tmpfs' || line.type === 'ramfs') {
      const size = this.memorySize(line.options.find((o) => o.startsWith('size='))?.slice(5));
      const entry: MountEntry = {
        device: line.device,
        at: line.at,
        type: line.type,
        options: [
          mode,
          time,
          ...(line.options.some((o) => o.startsWith('size=')) ? [`size=${size / 1024}k`] : []),
          ...others
        ],
        volume: `${this.host.containerVolume}.tmp${clock.now().toString(36)}${this.record.mounts.length}`,
        size
      };
      this.mount(entry);
      return entry;
    }
    const block = this.find(line.device);
    if (!block) throw new Error(`special device ${line.device} does not exist.`);
    const content = this.content(block.name);
    const usable = content && /^(ext[234]|xfs|btrfs|vfat|f2fs)$/.test(content.type);
    if (!content)
      throw new Error(
        `wrong fs type, bad option, bad superblock on ${block.path}, missing codepage or helper program, or other error.`
      );
    if (!usable) throw new Error(`unknown filesystem type '${content.type}'.`);
    if (line.type && line.type !== 'auto' && line.type !== content.type)
      throw new Error(
        `wrong fs type, bad option, bad superblock on ${block.path}, missing codepage or helper program, or other error.`
      );
    const extra = content.type === 'xfs' ? ['attr2', 'inode64', 'logbufs=8', 'logbsize=32k', 'noquota'] : [];
    const entry: MountEntry = {
      device: block.path,
      at: line.at,
      type: content.type,
      options: [mode, time, ...others, ...extra],
      volume: content.volume ?? ''
    };
    this.mount(entry);
    return entry;
  }

  memorySize(text: string | undefined): number {
    const all = this.host.ramGb * GIB;
    if (!text) return all / 2;
    if (text.endsWith('%')) return Math.floor((all * Number(text.slice(0, -1))) / 100);
    const m = /^(\d+)([kKmMgGtT]?)/.exec(text);
    return m ? Number(m[1]) * 1024 ** ' kmgt'.indexOf(m[2].toLowerCase() || ' ') : all / 2;
  }

  /** Room a file system offers on a device of this size, and what it uses for itself. */
  capacity(mount: MountEntry): { size: number; own: number; reserved: number } {
    if (mount.size) return { size: mount.size, own: 0, reserved: 0 };
    const size = this.find(mount.device)?.size ?? 0;
    if (mount.type === 'xfs')
      return { size: Math.floor(size * 0.9995), own: Math.floor(size * 0.0071), reserved: 0 };
    if (mount.type.startsWith('ext'))
      return { size: Math.floor(size * 0.9835), own: 28 * 1024, reserved: Math.floor(size * 0.05) };
    return { size, own: 0, reserved: 0 };
  }
}
