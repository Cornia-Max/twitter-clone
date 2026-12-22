/**
 * One Python process: CPython (Pyodide) in a module worker. Talks to src/modules/runtime/python/worker-link.ts.
 *
 *   boot  -> an interpreter without a machine (the warm spare)
 *   bind  -> gives it a machine: files, environment, packages
 *   run   -> executes code; `out` messages stream while it runs, `done` ends it
 *
 * Python waits for the page (files, network, shell, input, sleep) either through WebAssembly stack switching (JSPI) or,
 * where the browser lacks it, through synchronous requests that the service worker sw.js answers.
 */
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
const LIB = '/usr/local/lib/python3.14/dist-packages';
const TICK = 63;
const SIGINT = 2;

let py;
let FS;
let kernel;
let useJspi = typeof WebAssembly.Suspending === 'function';
let sid = '';
let running = false;
let interrupted = false;
let lastTick = 0;
let resumedAt = 0;
let seenControl = 0;
let calls = 0;
const waiting = new Map();
const wakers = new Set();

const post = (message, transfer) => self.postMessage(message, transfer ?? []);
const base = new URL('.', self.location.href).href;

/* ------------------------------------------------------- output ------------------------------------------------- */

const decoders = { 1: new TextDecoder(), 2: new TextDecoder() };
let pending = [];
let lastFlush = 0;

function emit(output) {
  const last = pending.at(-1);
  if (last && last.kind === output.kind && (output.kind === 'stdout' || output.kind === 'stderr')) last.text += output.text;
  else pending.push(output);
  const now = performance.now();
  if (now - lastFlush > 25 || (last?.text.length ?? 0) > 65536) flushOutput();
}
function flushOutput() {
  lastFlush = performance.now();
  if (!pending.length) return;
  post({ type: 'out', outputs: pending });
  pending = [];
}
function writeFd(fd, bytes) {
  const text = decoders[fd].decode(bytes, { stream: true });
  if (text) emit({ kind: fd === 1 ? 'stdout' : 'stderr', text });
  return bytes.length;
}

/* -------------------------------------------------- waiting for the page ----------------------------------------- */

/** Python must not get a signal in the instant its stack is put back, so signals pause shortly after every wait. */
const resuming = (work) =>
  (...args) =>
    work(...args).finally(() => {
      resumedAt = performance.now();
    });

/** Resolves with the JSON text of the reply; `{"interrupted":true}` when Ctrl-C arrives first. */
function call(name, payload) {
  flushOutput();
  const id = ++calls;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    post({ type: 'call', id, name, payload });
  });
}

/** The same without stack switching: a synchronous request that sw.js holds until the page has answered. */
function callBlocking(name, payload) {
  flushOutput();
  const id = ++calls;
  let body = JSON.stringify({ name, payload });
  for (let attempt = 0; ; attempt++) {
    const request = new XMLHttpRequest();
    request.open('POST', `${base}bridge/${sid}/${id}`, false);
    try {
      request.send(body);
    } catch {
      if (attempt > 20) return JSON.stringify({ error: 'The page did not answer.' });
      continue;
    }
    if (request.status === 200) {
      const { controls, reply } = JSON.parse(request.responseText);
      for (const control of controls ?? []) receive(control);
      return reply;
    }
    if (request.status !== 202) return JSON.stringify({ error: `The page did not answer (${request.status}).` });
    body = '';
  }
}

function nap(ms) {
  flushOutput();
  return new Promise((resolve) => {
    if (ms <= 0) {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        port1.close();
        resolve(false);
      };
      port2.postMessage(0);
      return;
    }
    const wake = (early) => {
      clearTimeout(timer);
      wakers.delete(wake);
      resolve(early === true);
    };
    const timer = setTimeout(wake, ms);
    wakers.add(wake);
  });
}
/** Is there JavaScript between Python and whoever started it? Only a stack of WebAssembly alone can be put aside. */
function buried() {
  const { stackTraceLimit } = Error;
  Error.stackTraceLimit = Infinity;
  const frames = new Error().stack.split('\n').slice(1).map((line) => line.includes('wasm-function['));
  Error.stackTraceLimit = stackTraceLimit;
  const first = frames.indexOf(true);
  const between = frames.indexOf(false, first);
  return first >= 0 && between >= 0 && frames.includes(true, between);
}
let sleeper;
function napBlocking(ms) {
  flushOutput();
  const end = performance.now() + ms;
  sleeper ??= new Int32Array(new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true }).buffer);
  for (;;) {
    poll();
    const left = end - performance.now();
    if (left <= 0 || interrupted) return interrupted;
    Atomics.wait(sleeper, 0, 0, Math.min(left, 250));
  }
}

let lastPoll = 0;
/** Without stack switching messages of the page only arrive between runs, so long runs ask for them. */
function poll() {
  if (useJspi || performance.now() - lastPoll < 400) return;
  lastPoll = performance.now();
  callBlocking('control', null);
}

function stopWaiting() {
  if (wakers.size || waiting.size) interrupted = false;
  for (const wake of [...wakers]) wake(true);
  for (const resolve of waiting.values()) resolve('{"interrupted":true}');
  waiting.clear();
}

/** CPython looks at element 0 of this "buffer" every few thousand bytecodes and raises the signal it finds there. */
const signals = {
  get 0() {
    if (!running) return 0;
    const now = performance.now();
    if (now - resumedAt < 3) return 0;
    if (interrupted) {
      interrupted = false;
      return SIGINT;
    }
    if (now - lastTick < 200) return 0;
    lastTick = now;
    if (pending.length) flushOutput();
    if (useJspi) return TICK;
    poll();
    pushFiles(false);
    return 0;
  },
  set 0(value) {}
};

/* -------------------------------------------------------- files -------------------------------------------------- */

/** Not part of the machine's disks: where the interpreter keeps itself. /opt, /usr/local and /usr/src belong to whoever runs the machine. */
const PRIVATE = /^\/(lib|usr(?!\/(local\/(?!lib\/python)|src(\/|$)))|proc|dev|sys|var\/pyodide|home\/pyodide|home\/web_user)(\/|$)|\/(__pycache__|\.cache\/matplotlib|\.config\/matplotlib|\.ipython)(\/|$)/;
const dirty = new Set();
const remote = new Map();
let applying = 0;
let lastPush = 0;
/** Files bigger than this wait until the program closes them before they are copied to the disk. */
const PATIENCE = 4e6;
/** The page keeps big files as blobs. Beyond this a tab runs out of memory on the way there: the file lives as long as the interpreter. */
const STORABLE = 700e6;

/** Bytes left on the disks of the machine, the innermost mount first. */
let rooms = [];
const roomOf = (path) => rooms.find(({ at }) => at === '/' || path === at || path.startsWith(`${at}/`));
/** The write fails like on a full disk when a file cannot grow to this size. */
function claim(node, size) {
  const more = size - node.usedBytes;
  if (applying || !rooms.length || !(more > 0)) return;
  const path = FS.getPath(node);
  const room = PRIVATE.test(path) ? undefined : roomOf(path);
  if (!room) return;
  if (room.free < more) throw new FS.ErrnoError(51);
  room.free -= more;
}
function release(path, node) {
  const room = FS.isFile(node.mode) && !PRIVATE.test(path) && roomOf(path);
  if (room) room.free += node.blob?.size ?? node.usedBytes;
}

const mark = (node) => {
  if (!applying) dirty.add(FS.getPath(node));
};
const markTree = (node) => {
  mark(node);
  if (FS.isDir(node.mode)) for (const child of Object.values(node.contents)) markTree(child);
};

/** Contents that stay in the browser's storage until somebody opens the file. */
function materialise(node) {
  const { blob } = node;
  if (!blob) return;
  node.blob = undefined;
  node.contents = new Uint8Array(new FileReaderSync().readAsArrayBuffer(blob));
  node.usedBytes = node.contents.length;
}

function watchFiles() {
  const { node_ops: dirOps } = FS.lookupPath('/tmp').node;
  FS.writeFile('/tmp/.probe', '');
  const file = FS.lookupPath('/tmp/.probe').node;
  const { node_ops: fileOps, stream_ops: streamOps } = file;
  FS.unlink('/tmp/.probe');
  const wrap = (ops, name, make) => {
    ops[name] = make(ops[name]);
  };
  wrap(dirOps, 'mknod', (real) => (parent, name, mode, dev) => {
    const node = real(parent, name, mode, dev);
    mark(node);
    return node;
  });
  wrap(dirOps, 'symlink', (real) => (parent, name, target) => {
    const node = real(parent, name, target);
    mark(node);
    return node;
  });
  for (const name of ['unlink', 'rmdir'])
    wrap(dirOps, name, (real) => (parent, child) => {
      if (!applying) {
        const path = `${FS.getPath(parent)}/${child}`.replace('//', '/');
        dirty.add(path);
        if (parent.contents[child]) release(path, parent.contents[child]);
      }
      return real(parent, child);
    });
  wrap(dirOps, 'rename', (real) => (node, dir, name) => {
    markTree(node);
    const result = real(node, dir, name);
    const parent = node.parent;
    node.parent = dir;
    markTree(node);
    node.parent = parent;
    return result;
  });
  wrap(fileOps, 'setattr', (real) => (node, attr) => {
    if (attr.size !== undefined) {
      if (attr.size) materialise(node);
      else node.blob = undefined;
      mark(node);
    }
    return real(node, attr);
  });
  wrap(streamOps, 'read', (real) => (stream, ...rest) => {
    if (stream.node.blob) materialise(stream.node);
    return real(stream, ...rest);
  });
  wrap(streamOps, 'mmap', (real) => (stream, ...rest) => {
    if (stream.node.blob) materialise(stream.node);
    return real(stream, ...rest);
  });
  wrap(streamOps, 'write', (real) => (stream, buffer, offset, length, position, ...rest) => {
    if (stream.node.blob) materialise(stream.node);
    claim(stream.node, position + length);
    mark(stream.node);
    return real(stream, buffer, offset, length, position, ...rest);
  });
}

const lookup = (path, follow = false) => {
  try {
    return FS.lookupPath(path, { follow }).node;
  } catch {
    return null;
  }
};
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const makeDirs = (path) => {
  let at = '';
  for (const part of path.split('/').filter(Boolean)) {
    at += `/${part}`;
    if (!lookup(at, true)) FS.mkdir(at);
  }
};
function removeTree(path) {
  const node = lookup(path);
  if (!node) return;
  if (FS.isDir(node.mode)) {
    for (const name of Object.keys(node.contents)) removeTree(`${path}/${name}`);
    if (!FS.isMountpoint(node)) FS.rmdir(path);
  } else FS.unlink(path);
}

/** Puts entries of the machine's disk into the interpreter's file system. */
function applyFiles(entries) {
  applying++;
  try {
    for (const entry of entries) {
      const { path, type, mtime } = entry;
      if (PRIVATE.test(path)) continue;
      if (type === 'gone') {
        removeTree(path);
        remote.delete(path);
        continue;
      }
      makeDirs(type === 'dir' ? path : path.slice(0, path.lastIndexOf('/')));
      if (type === 'link') {
        if (!lookup(path)) FS.symlink(entry.target, path);
        continue;
      }
      if (type === 'dir') continue;
      let node = lookup(path, true);
      if (node && FS.isDir(node.mode)) continue;
      if (!node) {
        FS.writeFile(path, '');
        node = lookup(path, true);
      }
      remote.delete(path);
      node.blob = undefined;
      if (entry.base64 !== undefined) entry.data = fromBase64(entry.base64);
      if (entry.data) {
        node.contents = entry.data;
        node.usedBytes = entry.data.length;
      } else {
        node.contents = new Uint8Array(0);
        node.usedBytes = entry.size;
        if (entry.blob) node.blob = entry.blob;
        else remote.set(path, entry.size);
      }
      if (mtime) node.mtime = node.ctime = mtime;
    }
  } finally {
    applying--;
  }
}

/** Sends what the program changed to the machine's disk. */
function pushFiles(all) {
  if (!dirty.size) return;
  const now = performance.now();
  if (!all && now - lastPush < 1500) return;
  lastPush = now;
  const open = new Set(FS.streams.filter((s) => s && (s.flags & 3) !== 0).map((s) => s.node));
  const entries = [];
  const transfer = [];
  for (const path of [...dirty].sort()) {
    if (PRIVATE.test(path)) {
      dirty.delete(path);
      continue;
    }
    const node = lookup(path);
    if (!node) entries.push({ path, type: 'gone' });
    else if (FS.isDir(node.mode)) entries.push({ path, type: 'dir' });
    else if (FS.isLink(node.mode)) entries.push({ path, type: 'link', target: node.link });
    else if (FS.isFile(node.mode)) {
      if (!all && node.usedBytes > PATIENCE && open.has(node)) continue;
      remote.delete(path);
      if ((node.blob?.size ?? node.usedBytes) > STORABLE) {
        entries.push({ path, type: 'gone' });
        // Caches are fetched again; anything else the program should know about.
        const size = Math.round((node.blob?.size ?? node.usedBytes) / 1e6);
        const text = `[mirrorworld] ${path} (${size} MB) is too large for this browser's storage: it is lost when this interpreter ends.\n`;
        if (!path.includes('/.cache/')) emit({ kind: 'stderr', text });
      } else if (node.blob) entries.push({ path, type: 'file', blob: node.blob });
      else {
        // Compiled code writes signed bytes; everything outside expects unsigned ones.
        const data = new Uint8Array(node.contents.slice(0, node.usedBytes).buffer);
        entries.push({ path, type: 'file', data });
        transfer.push(data.buffer);
      }
    }
    dirty.delete(path);
  }
  if (entries.length) post({ type: 'files', entries }, transfer);
}

/* ------------------------------------------------------- packages ------------------------------------------------ */

let manifest;
const sources = new Map();
const fetchBytes = async (path) => {
  const response = await fetch(new URL(path, base));
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
};
const packageFiles = (name) => {
  for (const [folder, packages] of Object.entries(manifest)) if (packages[name]) return packages[name].map((file) => ({ url: `${folder}/${file}`, file }));
  return null;
};
const place = (file, bytes) => {
  const path = `${LIB}/${file}`;
  applying++;
  try {
    makeDirs(path.slice(0, path.lastIndexOf('/')));
    FS.writeFile(path, bytes);
  } finally {
    applying--;
  }
};
/** Fetches one of the packages served next to this file. */
function installOwn(name) {
  let loading = sources.get(name);
  if (!loading) {
    const files = packageFiles(name);
    loading = files
      ? Promise.all(files.map(async ({ url, file }) => ({ file, bytes: await fetchBytes(url) }))).then((all) => {
          for (const { file, bytes } of all) place(file, bytes);
          return true;
        })
      : Promise.resolve(false);
    sources.set(name, loading);
    loading.catch(() => sources.delete(name));
  }
  return loading;
}
function installOwnBlocking(name) {
  for (const { url, file } of packageFiles(name) ?? []) place(file, downloadBlocking(new URL(url, base).href));
}
function downloadBlocking(url) {
  const request = new XMLHttpRequest();
  request.open('GET', url, false);
  request.responseType = 'arraybuffer';
  request.send();
  if (request.status !== 200) throw new Error(`${url}: ${request.status}`);
  return new Uint8Array(request.response);
}

const progress = (text) => post({ type: 'progress', text });

/** Loads packages of the Pyodide distribution, with everything they need. */
async function loadPackages(names) {
  progress(`Loading ${names.join(', ')}`);
  applying++;
  try {
    await py.loadPackage(names, { messageCallback() {}, errorCallback() {}, checkIntegrity: false });
  } finally {
    applying--;
    progress('');
  }
}

/* -------------------------------------------------------- setup -------------------------------------------------- */

async function loadKernels() {
  const { _module: M } = py;
  const STACK = 65536;
  const at = M._malloc(STACK + 1024);
  const { memory } = M;
  const imports = {
    env: {
      memory,
      __indirect_function_table: new WebAssembly.Table({ initial: 8, element: 'anyfunc' }),
      __stack_pointer: new WebAssembly.Global({ value: 'i32', mutable: true }, at + STACK),
      __memory_base: new WebAssembly.Global({ value: 'i32', mutable: false }, at + STACK),
      __table_base: new WebAssembly.Global({ value: 'i32', mutable: false }, 0)
    }
  };
  for (const file of ['kernels-fma.wasm', 'kernels.wasm']) {
    try {
      const { instance } = await WebAssembly.instantiate(await fetchBytes(file), imports);
      const { exports } = instance;
      exports.__wasm_apply_data_relocs?.();
      return { exports, scratch: M._malloc(exports.gemm_scratch_bytes()) };
    } catch {
      // The first file needs relaxed SIMD, which not every browser has.
    }
  }
  return null;
}

/** Servers run on UTC. The C library asks JavaScript for the local time, so the answer is changed here. */
function useZone(offsetMinutes) {
  const shifted = (date) => new RealDate(date.getTime() + offsetMinutes * 60_000);
  const proto = Date.prototype;
  for (const part of ['FullYear', 'Month', 'Date', 'Hours', 'Minutes', 'Seconds', 'Day', 'Milliseconds'])
    proto[`get${part}`] = function () {
      return shifted(this)[`getUTC${part}`]();
    };
  proto.getTimezoneOffset = () => -offsetMinutes;
}
const RealDate = Date;

async function boot({ bridge }) {
  if (bridge === 'service-worker') useJspi = false;
  progress('Starting Python');
  const [{ loadPyodide }, files] = await Promise.all([
    import(`${PYODIDE}pyodide.mjs`),
    fetchBytes('manifest.json').then((bytes) => JSON.parse(new TextDecoder().decode(bytes)))
  ]);
  manifest = files;
  py = await loadPyodide({ indexURL: PYODIDE, packages: ['numpy'], checkIntegrity: false });
  ({ FS } = py);
  py.registerJsModule('_mirror_js', {
    call: resuming(call),
    callBlocking,
    buried,
    nap: resuming(nap),
    napBlocking,
    jspi: useJspi,
    emit: (kind, json) => emit({ kind, ...JSON.parse(json) }),
    flush: flushOutput,
    push: () => pushFiles(true),
    tick: () => pushFiles(false),
    isRemote: (path) => remote.has(path),
    remoteCount: () => remote.size,
    fill(path, base64) {
      const node = lookup(path, true);
      if (!node) return;
      node.contents = fromBase64(base64);
      node.usedBytes = node.contents.length;
      remote.delete(path);
    },
    owns: (name) => !!packageFiles(name),
    installOwn: resuming(installOwn),
    installOwnBlocking,
    downloadBlocking,
    loadPackages: resuming(loadPackages),
    progress,
    lock: JSON.stringify(
      Object.fromEntries(Object.entries(py.lockfile.packages).map(([name, p]) => [name, { version: p.version, imports: p.imports, depends: p.depends, file: p.file_name }]))
    ),
    kernels: await loadKernels()
  });
  py.setStdout({ write: (bytes) => writeFd(1, bytes), isatty: false });
  py.setStderr({ write: (bytes) => writeFd(2, bytes), isatty: false });
  await Promise.all([installOwn('_mirror'), installOwn('torch')]);
  watchFiles();
  py.runPython(`import sys; sys.path.insert(1, ${JSON.stringify(LIB)})`);
  kernel = py.pyimport('_mirror._kernel');
  kernel.boot();
  dirty.clear();
  py.setInterruptBuffer(signals);
  progress('');
  post({ type: 'booted', jspi: useJspi });
}

function bind(config) {
  ({ sid } = config);
  setClock(config.now);
  useZone(config.zone);
  applyFiles(config.files);
  kernel.bind(JSON.stringify(config.host));
  dirty.clear();
  post({ type: 'bound' });
}
function setClock(now) {
  // With fractions, which Python's time.time() keeps.
  const start = now - performance.now();
  Date.now = () => start + performance.now();
}

async function run({ id, request, room }) {
  rooms = room.sort((a, b) => b.at.length - a.at.length);
  if (!useJspi) {
    const names = kernel.wanted(request.code, request.cwd ?? '').toJs();
    if (names.length) {
      await loadPackages(names);
      kernel.loaded(names);
    }
  }
  running = true;
  interrupted = false;
  lastTick = lastPush = performance.now();
  let result;
  try {
    const invoke = useJspi ? kernel.run.callPromising(JSON.stringify(request)) : kernel.run(JSON.stringify(request));
    result = JSON.parse(await invoke);
  } catch (error) {
    // Only a broken interpreter gets here: out of memory, a crashed extension.
    console.error(error);
    const text = String(error?.message ?? error).trim();
    result = { ok: false, error: `Fatal Python error: ${text.split('\n').at(-1)}`, fatal: !!py._api?.fatal_error || error instanceof WebAssembly.RuntimeError || error instanceof RangeError };
    emit({ kind: 'error', text: `${result.error}\n` });
  }
  running = false;
  interrupted = false;
  for (const fd of [1, 2]) decoders[fd].decode();
  flushOutput();
  try {
    pushFiles(true);
  } catch {
    dirty.clear();
  }
  post({ type: 'done', id, result, heap: py._module.HEAPU8.length });
}

let queue = Promise.resolve();
const enqueue = (work) => {
  queue = queue.then(work).catch((error) => post({ type: 'crash', error: String(error?.stack ?? error) }));
};

/** Messages also come through the blocking bridge; `seq` keeps one from being handled twice. */
function receive(message) {
  if (message.seq) {
    if (message.seq <= seenControl) return;
    seenControl = message.seq;
  }
  switch (message.type) {
    case 'boot':
      return enqueue(() => boot(message));
    case 'bind':
      return enqueue(() => bind(message));
    case 'run':
      setClock(message.now);
      return enqueue(() => run(message));
    case 'ask':
      return enqueue(async () => {
        let value;
        try {
          value = useJspi ? await kernel[message.method].callPromising(...message.args) : kernel[message.method](...message.args);
        } catch (error) {
          console.warn(error);
        }
        flushOutput();
        post({ type: 'answer', id: message.id, value });
      });
    case 'reply': {
      const resolve = waiting.get(message.id);
      waiting.delete(message.id);
      resolve?.(message.reply);
      return;
    }
    case 'files':
      return FS && applyFiles(message.entries);
    case 'interrupt':
      if (!running) return;
      interrupted = true;
      stopWaiting();
      return;
  }
}
self.onmessage = ({ data }) => receive(data);
