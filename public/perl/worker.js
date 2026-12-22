/* Runs Perl 5 (github.com/6over3/zeroperl, Apache-2.0) for one command. The page compiled the program and hands it
   over; this file is the operating system under it: files, standard streams, clock.

   Perl asks for a file and wants it at once, but the files of a machine can only be read by waiting for them. So the
   run is given up when it needs something that is not here yet, the page brings it, and the run starts again from
   the beginning. What it printed or slept already is not repeated, and what it wrote is handed over at the end. */

const E = {
  BADF: 8,
  EXIST: 20,
  INVAL: 28,
  ISDIR: 31,
  NOENT: 44,
  NOTDIR: 54,
  NOTEMPTY: 55,
  SPIPE: 70
};
const TYPE = { file: 4, dir: 3, link: 7 };
/** What belongs to Perl here and not to the machine. */
const OWN = '/dev/.perl/';
const ADDED = `${OWN}POSIX.pm`;
/** A module that perl loads before anything else: a program under WASI has no working directory and starts no others. */
const START = `${OWN}Mirrorworld/Start.pm`;
const ASK = `${OWN}ask`;
const ANSWER = `${OWN}answer`;
const START_CODE = `package Mirrorworld::Start;
push(@INC, shift @INC);
$^O = 'linux';
delete $INC{'Mirrorworld/Start.pm'};
chdir delete $ENV{MIRRORWORLD_CWD};
sub ask {
  for my $out (*STDOUT, *STDERR) { my $before = select($out); my $each = $|; $| = 1; $| = $each; select($before); }
  open(my $file, '>', '${ASK}') or return;
  print $file join("\\0", @_);
  close($file);
  open($file, '<', '${ANSWER}') or return;
  local $/;
  my ($status, $text) = split(/\\n/, <$file>, 2);
  close($file);
  $? = $status;
  return $text;
}
*CORE::GLOBAL::system = sub { ask(0, @_); $? };
*CORE::GLOBAL::exec = sub { ask(0, @_); exit($? >> 8) };
*CORE::GLOBAL::readpipe = sub { my $text = ask(1, @_); wantarray ? split(/(?<=\\n)/, $text) : $text };
1;
`;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

class Needs extends Error {
  constructor(what) {
    super('needs');
    this.what = what;
  }
}
class Exit extends Error {
  constructor(code) {
    super('exit');
    this.code = code;
  }
}

/**
 * What the page said about the machine: path -> null, or { type, at, bytes?, names?, target? }. A new map begins with
 * every command the script started, because that may have changed anything.
 */
const hosts = [new Map()];
/** How those commands ended: { status, out }. */
const ran = [];
let input = { bytes: new Uint8Array(0), ended: false };
/** Output of earlier attempts that is on the screen already. */
const shown = { 1: 0, 2: 0 };
let sleptBefore = 0;

const normal = (path) => {
  const out = [];
  for (const part of path.split('/'))
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  return `/${out.join('/')}`;
};
const parentOf = (path) => normal(`${path}/..`);
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);

function attempt({ module, args, env, cwd, ttys, clock, seed }) {
  let epoch = 0;
  /** The working directory is known. Before that perl opens its script. */
  let started = false;
  // The same numbers in every attempt, or the names of temporary files would never be the ones that were looked up.
  let dice = seed;
  /** What this run changed. A missing entry means: as on the machine. */
  const changed = new Map();
  let memory;
  let instance;
  const view = () => new DataView(memory.buffer);
  const bytesAt = (at, length) => new Uint8Array(memory.buffer, at, length);
  const textAt = (at, length) => decoder.decode(bytesAt(at, length).slice());

  const start = { type: 'file', at: 0, bytes: encoder.encode(START_CODE) };
  const lookup = (path) => {
    if (path === START) return start;
    if (START.startsWith(`${path}/`) && path !== '/' && path !== '/dev')
      return { type: 'dir', at: 0, names: [] };
    if (changed.has(path)) return changed.get(path);
    if (path.startsWith(OWN) && path !== ADDED) return null;
    const host = hosts[epoch];
    if (host.has(path)) return host.get(path);
    // Nothing is inside of what does not exist, and a listing says what is not there.
    for (let up = parentOf(path), name = nameOf(path); path !== ADDED; up = parentOf(up)) {
      const folder = host.get(up);
      if (folder === null || (folder?.names && !folder.names.includes(name))) return null;
      if (up === '/') break;
      name = nameOf(up);
    }
    throw new Needs({ path });
  };
  /** Follows links, up to and including the last part when asked. */
  const resolve = (path, last = true, depth = 0) => {
    let at = '';
    const parts = normal(path).split('/').slice(1).filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      at += `/${parts[i]}`;
      if (i === parts.length - 1 && !last) break;
      const node = lookup(at);
      if (node?.type === 'link' && depth < 40) {
        const target = node.target.startsWith('/') ? node.target : `${parentOf(at)}/${node.target}`;
        return resolve([target, ...parts.slice(i + 1)].join('/'), last, depth + 1);
      }
    }
    return at || '/';
  };
  /** The bytes of a file, brought here when they are not yet. */
  const contentOf = (path, node) => {
    if (!node.bytes) throw new Needs({ path, bytes: true });
    return node.bytes;
  };
  const namesIn = (path) => {
    const node = lookup(path);
    if (!node.names) throw new Needs({ path, names: true });
    const names = new Set(node.names);
    for (const [other, entry] of changed)
      if (other !== '/' && parentOf(other) === path)
        if (entry) names.add(nameOf(other));
        else names.delete(nameOf(other));
    return [...names];
  };
  const now = () => Date.now() + clock;
  const own = (path, node) => {
    const mine = { ...node, touched: true };
    changed.set(path, mine);
    return mine;
  };

  const out = { 1: 0, 2: 0 };
  const print = (fd, data) => {
    const skip = Math.max(0, Math.min(data.length, shown[fd] - out[fd]));
    out[fd] += data.length;
    if (skip < data.length) {
      shown[fd] = out[fd];
      const part = data.slice(skip);
      postMessage({ kind: 'out', fd, data: part }, [part.buffer]);
    }
  };
  let read = 0;

  const fds = new Map([
    [0, { std: 0 }],
    [1, { std: 1 }],
    [2, { std: 2 }],
    [3, { path: '/', dir: true, root: true }]
  ]);
  const newFd = () => {
    let fd = 4;
    while (fds.has(fd)) fd++;
    return fd;
  };
  const pathFrom = (fd, at, length) => {
    const path = normal(`${fds.get(fd)?.path ?? '/'}/${textAt(at, length)}`);
    const here = !started && args.some((arg) => arg && !arg.startsWith('/') && normal(arg) === path);
    return here ? normal(`${cwd}${path}`) : path;
  };

  const writeStat = (at, node, path) => {
    const v = view();
    bytesAt(at, 64).fill(0);
    let id = 5381n;
    for (const c of path) id = (id * 33n + BigInt(c.codePointAt(0))) & 0xffffffffn;
    v.setBigUint64(at, 1n, true);
    v.setBigUint64(at + 8, id, true);
    v.setUint8(at + 16, TYPE[node.type]);
    v.setBigUint64(at + 24, 1n, true);
    v.setBigUint64(at + 32, BigInt(node.bytes?.length ?? node.size ?? 0), true);
    for (const o of [40, 48, 56]) v.setBigUint64(at + o, BigInt(Math.round(node.at)) * 1_000_000n, true);
  };

  /** Errors that a call answers with, instead of ending the program. */
  class Refused extends Error {
    constructor(code) {
      super('refused');
      this.code = code;
    }
  }
  const refuse = (code) => {
    throw new Refused(code);
  };
  const existing = (path) => lookup(path) ?? refuse(E.NOENT);
  const inFolder = (path) => {
    const folder = lookup(parentOf(path));
    if (!folder) refuse(E.NOENT);
    if (folder.type !== 'dir') refuse(E.NOTDIR);
  };
  const file = (fd) => {
    const open = fds.get(fd) ?? refuse(E.BADF);
    if (open.dir) refuse(E.ISDIR);
    return open;
  };
  const buffers = (at, count) => {
    const v = view();
    return Array.from({ length: count }, (_, i) => [
      v.getUint32(at + i * 8, true),
      v.getUint32(at + i * 8 + 4, true)
    ]);
  };
  const strings = (list) => list.map((text) => encoder.encode(`${text}\0`));
  const sizes = (list, countAt, sizeAt) => {
    view().setUint32(countAt, list.length, true);
    view().setUint32(
      sizeAt,
      strings(list).reduce((sum, s) => sum + s.length, 0),
      true
    );
  };
  const put = (list, pointers, at) => {
    for (const [i, text] of strings(list).entries()) {
      view().setUint32(pointers + i * 4, at, true);
      bytesAt(at, text.length).set(text);
      at += text.length;
    }
  };
  const environment = Object.entries({ ...env, MIRRORWORLD_CWD: cwd }).map(([k, v]) => `${k}=${v}`);

  const calls = {
    environ_sizes_get: (count, size) => sizes(environment, count, size),
    environ_get: (pointers, at) => put(environment, pointers, at),
    clock_time_get: (id, _, at) =>
      view().setBigUint64(at, BigInt(Math.round((id === 0 ? now() : performance.now()) * 1e6)), true),
    random_get: (at, length) => {
      const bytes = bytesAt(at, length);
      for (let i = 0; i < length; i++) {
        dice = (Math.imul(dice, 1664525) + 1013904223) >>> 0;
        bytes[i] = dice >>> 24;
      }
    },
    proc_exit: (code) => {
      throw new Exit(code);
    },
    fd_prestat_get: (fd, at) => {
      if (!fds.get(fd)?.root) refuse(E.BADF);
      view().setUint32(at, 0, true);
      view().setUint32(at + 4, 1, true);
    },
    fd_prestat_dir_name: (_, at) => bytesAt(at, 1).set([47]),
    fd_fdstat_get: (fd, at) => {
      const open = fds.get(fd) ?? refuse(E.BADF);
      bytesAt(at, 24).fill(0);
      view().setUint8(at, open.std !== undefined ? (ttys[open.std] ? 2 : 6) : open.dir ? 3 : 4);
      view().setUint16(at + 2, open.append ? 1 : 0, true);
      view().setBigUint64(at + 8, 0x1fffffffn, true);
      view().setBigUint64(at + 16, 0x1fffffffn, true);
    },
    fd_fdstat_set_flags: (fd, flags) => void ((fds.get(fd) ?? refuse(E.BADF)).append = !!(flags & 1)),
    fd_filestat_get: (fd, at) => {
      const open = fds.get(fd) ?? refuse(E.BADF);
      if (open.std === undefined) return writeStat(at, open.node ?? existing(open.path), open.path ?? '');
      writeStat(at, { type: 'file', at: 0 }, `/dev/std${open.std}`);
      view().setUint8(at + 16, ttys[open.std] ? 2 : 6);
    },
    fd_filestat_set_size: (fd, size) => {
      const { node } = file(fd);
      if (!node) refuse(E.INVAL);
      const bytes = new Uint8Array(Number(size));
      bytes.set(node.bytes.subarray(0, bytes.length));
      Object.assign(node, { bytes, length: bytes.length, touched: true, at: now() });
    },
    fd_filestat_set_times: (fd, _, modified, flags) => {
      const { node } = file(fd);
      if (node) node.at = flags & 8 ? now() : flags & 4 ? Number(modified / 1_000_000n) : node.at;
    },
    path_filestat_set_times: (fd, _, at, length, __, modified, flags) => {
      const path = resolve(pathFrom(fd, at, length));
      const node = existing(path);
      if (node.type === 'file') contentOf(path, node);
      own(path, node).at = flags & 8 ? now() : flags & 4 ? Number(modified / 1_000_000n) : node.at;
    },
    fd_close: (fd) => (fds.delete(fd) ? 0 : E.BADF),
    fd_sync: () => 0,
    fd_renumber: (from, to) => {
      fds.set(to, fds.get(from) ?? refuse(E.BADF));
      fds.delete(from);
    },
    fd_tell: (fd, at) => view().setBigUint64(at, BigInt(file(fd).at ?? refuse(E.SPIPE)), true),
    fd_seek: (fd, offset, whence, at) => {
      const open = file(fd);
      if (!open.node) refuse(E.SPIPE);
      const to = Number(offset) + (whence === 0 ? 0 : whence === 1 ? open.at : open.node.bytes.length);
      if (to < 0) refuse(E.INVAL);
      open.at = to;
      view().setBigUint64(at, BigInt(to), true);
    },
    fd_read: (fd, list, count, doneAt) => {
      const open = file(fd);
      const source = open.std === undefined ? open.node.bytes : input.bytes;
      let at = open.std === undefined ? open.at : read;
      if (open.std !== undefined && at >= source.length && !input.ended) {
        // Whoever has to answer sees the question first.
        instance.exports.zeroperl_flush();
        throw new Needs({ input: true });
      }
      let done = 0;
      for (const [to, length] of buffers(list, count)) {
        const part = source.subarray(at, at + length);
        bytesAt(to, part.length).set(part);
        at += part.length;
        done += part.length;
        if (part.length < length) break;
      }
      if (open.std === undefined) open.at = at;
      else read = at;
      view().setUint32(doneAt, done, true);
    },
    fd_write: (fd, list, count, doneAt) => {
      const open = file(fd);
      let done = 0;
      for (const [from, length] of buffers(list, count)) {
        const part = bytesAt(from, length);
        if (open.std !== undefined) print(open.std === 2 ? 2 : 1, part);
        else {
          const { node } = open;
          const at = open.append ? node.bytes.length : open.at;
          const end = at + length;
          if (end > node.bytes.length) {
            // Room to grow, so that a file written line by line is not copied for every line.
            const room = node.bytes.buffer.byteLength;
            const next =
              end <= room && node.grown
                ? new Uint8Array(node.bytes.buffer, 0, end)
                : new Uint8Array(new ArrayBuffer(Math.max(end, 1024, node.bytes.length * 2)), 0, end);
            if (next.buffer !== node.bytes.buffer) next.set(node.bytes);
            node.bytes = next;
            node.grown = true;
          }
          node.bytes.set(part, at);
          if (open.path && !changed.has(open.path) && !open.path.startsWith('/dev/'))
            changed.set(open.path, node);
          open.at = end;
          Object.assign(node, { touched: true, at: now() });
        }
        done += length;
      }
      view().setUint32(doneAt, done, true);
    },
    fd_readdir: (fd, at, length, cookie, usedAt) => {
      const open = fds.get(fd);
      if (!open?.dir) refuse(E.NOTDIR);
      const names = ['.', '..', ...namesIn(open.path)];
      const page = new Uint8Array(length);
      let used = 0;
      for (let i = Number(cookie); i < names.length && used < length; i++) {
        const name = encoder.encode(names[i]);
        const entry = new Uint8Array(24 + name.length);
        const v = new DataView(entry.buffer);
        v.setBigUint64(0, BigInt(i + 1), true);
        v.setBigUint64(8, BigInt(i + 1), true);
        v.setUint32(16, name.length, true);
        entry.set(name, 24);
        page.set(entry.subarray(0, length - used), used);
        used = Math.min(length, used + entry.length);
      }
      bytesAt(at, used).set(page.subarray(0, used));
      view().setUint32(usedAt, used, true);
    },
    path_open: (fd, follow, at, length, flags, rights, _, modes, fdAt) => {
      const path = resolve(pathFrom(fd, at, length), !!(follow & 1));
      const std = /^\/dev\/(?:std(in|out|err)|fd\/([012]))$/.exec(path);
      if (std) {
        const opened = newFd();
        fds.set(opened, { std: std[2] ? Number(std[2]) : ['in', 'out', 'err'].indexOf(std[1]) });
        return view().setUint32(fdAt, opened, true);
      }
      if (path === START) started = true;
      if (path === ANSWER) {
        const [keep, ...command] = decoder.decode(changed.get(ASK).bytes).split('\0');
        changed.delete(ASK);
        const end = ran[epoch];
        if (!end) throw new Needs({ run: command, keep: keep === '1', ...result() });
        changed.clear();
        epoch++;
        const opened = newFd();
        fds.set(opened, {
          path,
          at: 0,
          node: { type: 'file', at: 0, bytes: encoder.encode(`${end.status}\n${end.out}`) }
        });
        return view().setUint32(fdAt, opened, true);
      }
      let node = path === '/dev/null' ? { type: 'file', at: 0, bytes: new Uint8Array(0) } : lookup(path);
      if (node && flags & 1 && flags & 4) refuse(E.EXIST);
      if (!node) {
        if (!(flags & 1)) refuse(E.NOENT);
        inFolder(path);
        node = own(path, { type: 'file', at: now(), bytes: new Uint8Array(0) });
      }
      if (node.type !== 'dir' && flags & 2) refuse(E.NOTDIR);
      const open = newFd();
      if (node.type === 'dir') {
        if (rights & 64n && !(flags & 2)) refuse(E.ISDIR);
        fds.set(open, { path, dir: true });
      } else {
        if (flags & 8 && path !== '/dev/null')
          node = own(path, { ...node, at: now(), bytes: new Uint8Array(0), grown: false });
        else {
          const bytes = contentOf(path, node);
          // Written to: from now on the file of this run, not the one of the machine.
          if (rights & 64n && !changed.has(path) && path !== '/dev/null') {
            node = { ...node, bytes: bytes.slice() };
            changed.set(path, node);
          }
        }
        fds.set(open, { path, node, at: 0, append: !!(modes & 1) });
      }
      view().setUint32(fdAt, open, true);
    },
    path_filestat_get: (fd, follow, at, length, to) => {
      const path = resolve(pathFrom(fd, at, length), !!(follow & 1));
      writeStat(to, existing(path), path);
    },
    path_create_directory: (fd, at, length) => {
      const path = resolve(pathFrom(fd, at, length), false);
      if (lookup(path)) refuse(E.EXIST);
      inFolder(path);
      own(path, { type: 'dir', at: now(), names: [] });
    },
    path_unlink_file: (fd, at, length) => {
      const path = resolve(pathFrom(fd, at, length), false);
      if (existing(path).type === 'dir') refuse(E.ISDIR);
      changed.set(path, null);
    },
    path_remove_directory: (fd, at, length) => {
      const path = resolve(pathFrom(fd, at, length), false);
      if (existing(path).type !== 'dir') refuse(E.NOTDIR);
      if (namesIn(path).length) refuse(E.NOTEMPTY);
      changed.set(path, null);
    },
    path_rename: (fd, at, length, fd2, at2, length2) => {
      const from = resolve(pathFrom(fd, at, length), false);
      const to = resolve(pathFrom(fd2, at2, length2), false);
      const node = existing(from);
      inFolder(to);
      if (from === to) return;
      const move = (a, b, entry) => {
        if (entry.type === 'file') contentOf(a, entry);
        if (entry.type === 'dir')
          for (const name of namesIn(a)) move(`${a}/${name}`, `${b}/${name}`, existing(`${a}/${name}`));
        // Whoever still has the replaced file open keeps it, without a name.
        for (const open of fds.values()) if (open.path === b) open.path = null;
        const mine = own(b, entry.type === 'dir' ? { ...entry, names: [] } : entry);
        // A file that is still open goes on writing under its new name.
        for (const open of fds.values())
          if (open.path === a)
            Object.assign(open, { path: b, node: open.node && Object.assign(open.node, mine) });
        const still = [...fds.values()].find((open) => open.path === b && open.node);
        if (still) changed.set(b, still.node);
        changed.set(a, null);
      };
      move(from, to, node);
    },
    path_link: (fd, _, at, length, fd2, at2, length2) => {
      const from = resolve(pathFrom(fd, at, length));
      const to = resolve(pathFrom(fd2, at2, length2), false);
      if (lookup(to)) refuse(E.EXIST);
      const node = existing(from);
      own(to, { ...node, bytes: contentOf(from, node).slice() });
    },
    path_symlink: (at, length, fd, at2, length2) => {
      const to = resolve(pathFrom(fd, at2, length2), false);
      if (lookup(to)) refuse(E.EXIST);
      own(to, { type: 'link', at: now(), target: textAt(at, length) });
    },
    path_readlink: (fd, at, length, to, room, usedAt) => {
      const node = existing(resolve(pathFrom(fd, at, length), false));
      if (node.type !== 'link') refuse(E.INVAL);
      const text = encoder.encode(node.target).subarray(0, room);
      bytesAt(to, text.length).set(text);
      view().setUint32(usedAt, text.length, true);
    },
    poll_oneoff: (list, events, count, doneAt) => {
      const v = view();
      for (let i = 0; i < count; i++) {
        const clock = v.getUint8(list + i * 48 + 8) === 0;
        if (clock) {
          const wanted = Number(v.getBigUint64(list + i * 48 + 24, true)) / 1e6;
          const until = performance.now() + Math.max(0, wanted - sleptBefore);
          sleptBefore = Math.max(0, sleptBefore - wanted);
          instance.exports.zeroperl_flush();
          sleep(until);
          slept += wanted;
        }
        bytesAt(events + i * 32, 32).fill(0);
        v.setBigUint64(events + i * 32, v.getBigUint64(list + i * 48, true), true);
        v.setUint8(events + i * 32 + 10, v.getUint8(list + i * 48 + 8));
      }
      v.setUint32(doneAt, count, true);
    }
  };
  let slept = 0;

  const system = Object.fromEntries(
    Object.entries(calls).map(([name, call]) => [
      name,
      (...given) => {
        try {
          return call(...given) ?? 0;
        } catch (error) {
          if (error instanceof Refused) return error.code;
          throw error;
        }
      }
    ])
  );
  const result = () => ({
    changes: [...changed]
      .filter(([, node]) => !node || node.touched)
      .map(([path, node]) => ({
        path,
        node: node && {
          type: node.type,
          at: node.at,
          target: node.target,
          mode: node.mode,
          bytes: node.bytes?.slice()
        }
      }))
  });

  instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: system,
    env: { call_host_function: () => 0 }
  });
  ({ memory } = instance.exports);
  try {
    instance.exports._initialize();
    const argv = ['perl', '-I/dev/.perl', '-MMirrorworld::Start', ...args];
    const texts = strings(argv);
    const list = instance.exports.malloc((argv.length + 1) * 4);
    const pointers = texts.map((text) => {
      const at = instance.exports.malloc(text.length);
      bytesAt(at, text.length).set(text);
      return at;
    });
    pointers.forEach((at, i) => view().setUint32(list + i * 4, at, true));
    view().setUint32(list + argv.length * 4, 0, true);
    const status = instance.exports.zeroperl_init_with_args(argv.length, list);
    // Only ending it writes out what is still in its buffers.
    instance.exports.zeroperl_flush();
    instance.exports.zeroperl_free_interpreter();
    return { kind: 'done', status: status & 255, ...result() };
  } catch (error) {
    if (error instanceof Exit) return { kind: 'done', status: error.code & 255, ...result() };
    if (error instanceof Needs) {
      sleptBefore = slept;
      return { kind: 'needs', ...error.what };
    }
    throw error;
  }
}

/** A worker may wait. Where shared memory is not allowed it has to count the time. */
function sleep(until) {
  if (typeof SharedArrayBuffer === 'function') {
    const cell = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(cell, 0, 0, Math.max(0, until - performance.now()));
  } else while (performance.now() < until);
}

let job;
onmessage = ({ data }) => {
  if (data.job) ({ job } = data);
  if (data.ran) {
    ran.push(data.ran);
    hosts.push(new Map());
  }
  for (const [path, node] of data.files ?? []) hosts.at(-1).set(path, node);
  if (data.input) ({ input } = data);
  try {
    postMessage(attempt(job));
  } catch (error) {
    postMessage({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
};
