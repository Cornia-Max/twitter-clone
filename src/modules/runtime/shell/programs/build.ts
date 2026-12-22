import { Fatal } from '../host/proc';
import type { Proc, Program } from '../host/proc';

/**
 * Compilers and what belongs to them. The browser has no processor that could run what they produce, so the drivers
 * check their input like the real ones and then stop where the compiler proper would start: this machine has no cc1.
 */
const GCC = '13.3.0';
const LANGUAGES: Record<string, string> = {
  c: 'cc1',
  i: 'cc1',
  h: 'cc1',
  cc: 'cc1plus',
  cpp: 'cc1plus',
  cxx: 'cc1plus',
  hpp: 'cc1plus',
  s: 'as',
  S: 'cc1'
};

export const gcc: Program = async (p) => {
  const plus = /\+\+/.test(p.name);
  const name = p.name;
  const { args } = p;
  if (args.includes('--version'))
    return p.line(
      `${name} (Ubuntu ${GCC}-6ubuntu2~24.04) ${GCC}\nCopyright (C) 2023 Free Software Foundation, Inc.\nThis is free software; see the source for copying conditions.  There is NO\nwarranty; not even for MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.\n`
    );
  if (args.includes('-dumpversion')) return p.line('13');
  if (args.includes('-dumpfullversion')) return p.line(GCC);
  if (args.includes('-dumpmachine')) return p.line('x86_64-linux-gnu');
  if (args.some((a) => a.startsWith('-print-')))
    return p.line(
      args.includes('-print-search-dirs')
        ? 'install: /usr/lib/gcc/x86_64-linux-gnu/13/\nprograms: =/usr/libexec/gcc/x86_64-linux-gnu/13/'
        : '/usr/lib/gcc/x86_64-linux-gnu/13/libgcc.a'
    );
  if (args.length === 1 && args[0] === '-v') {
    p.err(
      `Using built-in specs.\nCOLLECT_GCC=${name}\nTarget: x86_64-linux-gnu\nThread model: posix\nSupported LTO compression algorithms: zlib zstd\ngcc version ${GCC} (Ubuntu ${GCC}-6ubuntu2~24.04) \n`
    );
    return 0;
  }
  const files = args.filter(
    (a, i) =>
      (!a.startsWith('-') || a === '-') &&
      !/^-(o|I|L|D|U|x|include|isystem|MF|MT|MQ|Xlinker|T|u|z)$/.test(args[i - 1] ?? '')
  );
  if (!files.length)
    throw new Fatal(`${name}: fatal error: no input files\ncompilation terminated.`, 1, false);
  let missing = 0;
  for (const file of files)
    if (file !== '-' && !(await p.fs.exists(p.path(file)))) {
      p.err(`${name}: error: ${file}: No such file or directory\n`);
      missing++;
    }
  if (missing === files.length)
    throw new Fatal(`${name}: fatal error: no input files\ncompilation terminated.`, 1, false);
  if (missing) return 1;
  const ending = /\.(\w+)$/.exec(files[0])?.[1] ?? '';
  const stage = LANGUAGES[ending]
    ? plus && LANGUAGES[ending] === 'cc1'
      ? 'cc1plus'
      : LANGUAGES[ending]
    : files[0] === '-'
      ? plus
        ? 'cc1plus'
        : 'cc1'
      : 'collect2';
  throw new Fatal(
    `${name}: fatal error: cannot execute ‘${stage}’: execvp: No such file or directory\ncompilation terminated.\n[mirrorworld] This machine is a simulation and has no compiler for C, C++ and CUDA. Python, shell, Perl and Node programs run on it.`,
    1,
    false
  );
};

export const cmake: Program = async (p) => {
  const { args } = p;
  if (args.includes('--version'))
    return p.line(
      'cmake version 3.28.3\n\nCMake suite maintained and supported by Kitware (kitware.com/cmake).'
    );
  if (args[0] === '--build') {
    const dir = args[1] ?? '.';
    if (!(await p.fs.exists(p.path(`${dir}/CMakeCache.txt`))))
      throw new Fatal('Error: could not load cache', 1, false);
    return p.exec(['make', '-C', dir]);
  }
  if (args[0] === '-E') {
    const [, what, ...rest] = args;
    const run = {
      echo: ['echo', ...rest],
      make_directory: ['mkdir', '-p', ...rest],
      copy: ['cp', ...rest],
      remove: ['rm', '-f', ...rest],
      remove_directory: ['rm', '-rf', ...rest],
      touch: ['touch', ...rest]
    }[what];
    if (!run)
      throw new Fatal(
        `CMake Error: cmake version 3.28.3\nUsage: cmake -E <command> [arguments...]`,
        1,
        false
      );
    return p.exec(run);
  }
  const at = args.indexOf('-S');
  const source =
    at >= 0
      ? args[at + 1]
      : args.find((a, i) => !a.startsWith('-') && !/^-[SBGDCAT]$/.test(args[i - 1] ?? ''));
  if (!source && !args.includes('-B')) {
    p.line(
      'Usage\n\n  cmake [options] <path-to-source>\n  cmake [options] <path-to-existing-build>\n  cmake [options] -S <path-to-source> -B <path-to-build>\n\nSpecify a source directory to (re-)generate a build system for it in the\ncurrent working directory.'
    );
    return 0;
  }
  const dir = p.path(source ?? '.');
  if (!(await p.fs.isDir(dir)))
    throw new Fatal(
      `CMake Error: The source directory "${dir}" does not exist.\nSpecify --help for usage, or press the help button on the CMake GUI.`,
      1,
      false
    );
  if (!(await p.fs.exists(`${dir}/CMakeLists.txt`)))
    throw new Fatal(
      `CMake Error: The source directory "${dir}" does not appear to contain CMakeLists.txt.\nSpecify --help for usage, or press the help button on the CMake GUI.`,
      1,
      false
    );
  p.line(
    '-- The C compiler identification is unknown\n-- Detecting C compiler ABI info\n-- Detecting C compiler ABI info - failed\n-- Check for working C compiler: /usr/bin/cc\n-- Check for working C compiler: /usr/bin/cc - broken'
  );
  throw new Fatal(
    `CMake Error at /usr/share/cmake-3.28/Modules/CMakeTestCCompiler.cmake:67 (message):\n  The C compiler\n\n    "/usr/bin/cc"\n\n  is not able to compile a simple test program.\n\n  It fails with the following output:\n\n    cc: fatal error: cannot execute ‘cc1’: execvp: No such file or directory\n    compilation terminated.\n\nCall Stack (most recent call first):\n  CMakeLists.txt (project)\n\n\n-- Configuring incomplete, errors occurred!\n[mirrorworld] This machine is a simulation and has no compiler for C, C++ and CUDA.`,
    1,
    false
  );
};
export const ninja: Program = async (p) => {
  if (p.args.includes('--version')) return p.line('1.11.1');
  const at = p.args.indexOf('-C');
  const dir = at >= 0 ? p.args[at + 1] : '.';
  if (at >= 0) p.line(`ninja: Entering directory \`${dir}'`);
  if (!(await p.fs.exists(p.path(`${dir}/build.ninja`))))
    throw new Fatal("ninja: error: loading 'build.ninja': No such file or directory", 1, false);
  throw new Fatal('ninja: error: posix_spawn: No such file or directory', 1, false);
};

const LIBRARIES: Record<string, [dev: string, version: string, libs: string]> = {
  openssl: ['libssl-dev', '3.0.13', '-lssl -lcrypto'],
  libssl: ['libssl-dev', '3.0.13', '-lssl'],
  libcrypto: ['libssl-dev', '3.0.13', '-lcrypto'],
  zlib: ['zlib1g-dev', '1.3', '-lz'],
  libcurl: ['libcurl4-openssl-dev', '8.5.0', '-lcurl'],
  libffi: ['libffi-dev', '3.4.6', '-lffi'],
  sqlite3: ['libsqlite3-dev', '3.45.1', '-lsqlite3'],
  liblzma: ['liblzma-dev', '5.4.5', '-llzma'],
  libzstd: ['libzstd-dev', '1.5.5', '-lzstd'],
  ncurses: ['libncurses-dev', '6.4.20240113', '-lncurses -ltinfo'],
  readline: ['libreadline-dev', '8.2', '-lreadline'],
  'libxml-2.0': ['libxml2-dev', '2.9.14', '-lxml2'],
  hwloc: ['libhwloc-dev', '2.10.0', '-lhwloc'],
  numa: ['libnuma-dev', '2.0.18', '-lnuma'],
  jemalloc: ['libjemalloc-dev', '5.3.0', '-ljemalloc'],
  sndfile: ['libsndfile1-dev', '1.2.2', '-lsndfile']
};
export const pkgConfig: Program = (p) => {
  const flags = p.args.filter((a) => a.startsWith('--'));
  const names = p.args.filter((a) => /^[a-z]/i.test(a));
  if (flags.includes('--version')) return p.line('1.8.1');
  const have = (n: string): (typeof LIBRARIES)[string] | null =>
    LIBRARIES[n] && p.host.hasPackage(LIBRARIES[n][0]) ? LIBRARIES[n] : null;
  if (flags.includes('--list-all')) {
    for (const n of Object.keys(LIBRARIES)) if (have(n)) p.line(`${n.padEnd(30)} ${n} - ${n}`);
    return 0;
  }
  for (const n of names) {
    const lib = have(n);
    if (!lib) {
      if (!flags.includes('--exists') || flags.includes('--print-errors'))
        p.err(
          `Package ${n} was not found in the pkg-config search path.\nPerhaps you should add the directory containing \`${n}.pc'\nto the PKG_CONFIG_PATH environment variable\nPackage '${n}', required by 'virtual:world', not found\n`
        );
      return 1;
    }
    if (flags.includes('--modversion')) p.line(lib[1]);
    if (flags.includes('--libs')) p.line(`${lib[2]} `);
    if (flags.includes('--cflags') && !flags.includes('--libs')) p.line();
  }
  return 0;
};

/** What a file is, as far as the tools for object files care. */
async function objectFile(p: Proc, name: string): Promise<'missing' | 'elf' | 'other'> {
  const stat = await p.fs.stat(p.path(name)).catch(() => null);
  if (!stat) return 'missing';
  if (p.host.isBinary(stat.path)) return 'elf';
  const head = await p.fs.read(p.path(name)).catch(() => new Uint8Array());
  return head[0] === 0x7f && head[1] === 0x45 ? 'elf' : 'other';
}
export const binutils: Program = async (p) => {
  const tool = p.name;
  if (p.args.includes('--version'))
    return p.line(
      `GNU ${tool === 'ld' ? 'ld' : tool} (GNU Binutils for Ubuntu) 2.42\nCopyright (C) 2024 Free Software Foundation, Inc.\nThis program is free software; you may redistribute it under the terms of\nthe GNU General Public License version 3 or (at your option) a later version.\nThis program has absolutely no warranty.`
    );
  const files = p.args.filter((a) => !a.startsWith('-') && (tool !== 'ar' || !/^[a-zA-Z]{1,5}$/.test(a)));
  if (!files.length)
    throw new Fatal(tool === 'ld' ? 'ld: no input files' : `Usage: ${tool} <option(s)> <file(s)>`, 1, false);
  let status = 0;
  for (const file of files) {
    const kind = await objectFile(p, file);
    if (kind === 'missing')
      p.err(
        tool === 'ld'
          ? `ld: cannot find ${file}: No such file or directory\n`
          : `${tool}: '${file}': No such file\n`
      );
    else if (kind === 'other')
      p.err(
        tool === 'readelf'
          ? `readelf: Error: Not an ELF file - it has the wrong magic bytes at the start\n`
          : `${tool}:${tool === 'strip' ? '' : ' '}${file}: file format not recognized\n`
      );
    else p.err(tool === 'nm' ? `nm: ${file}: no symbols\n` : `${tool}: ${file}: file truncated\n`);
    status = 1;
  }
  return status;
};
export const ldd: Program = async (p) => {
  if (p.args.includes('--version'))
    return p.line(
      'ldd (Ubuntu GLIBC 2.39-0ubuntu8.6) 2.39\nCopyright (C) 2024 Free Software Foundation, Inc.\nThis is free software; see the source for copying conditions.  There is NO\nwarranty; not even for MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.\nWritten by Roland McGrath and Ulrich Drepper.'
    );
  const files = p.args.filter((a) => !a.startsWith('-'));
  if (!files.length)
    throw new Fatal("ldd: missing file arguments\nTry `ldd --help' for more information.", 1, false);
  let status = 0;
  for (const file of files) {
    const kind = await objectFile(p, file);
    if (files.length > 1) p.line(`${file}:`);
    if (kind === 'missing')
      p.err(`ldd: ${file.includes('/') ? '' : './'}${file}: No such file or directory\n`);
    else if (kind === 'other') p.line('\tnot a dynamic executable');
    else
      p.line(
        '\tlinux-vdso.so.1 (0x00007ffd5b9f2000)\n\tlibc.so.6 => /lib/x86_64-linux-gnu/libc.so.6 (0x00007f2c1a000000)\n\t/lib64/ld-linux-x86-64.so.2 (0x00007f2c1a3f1000)'
      );
    if (kind !== 'elf') status = 1;
  }
  return status;
};
export const ldconfig: Program = (p) => {
  if (p.args.includes('-p') || p.args.includes('--print-cache')) {
    const gpu = p.host.machine?.gpuCount
      ? ['libnvidia-ml.so.1', 'libnvidia-ptxjitcompiler.so.1', 'libcuda.so.1', 'libcudadebugger.so.1']
      : [];
    const libs = [
      'libzstd.so.1',
      'libz.so.1',
      'libstdc++.so.6',
      'libssl.so.3',
      'libpthread.so.0',
      'libm.so.6',
      'libgcc_s.so.1',
      'libcrypto.so.3',
      'libc.so.6',
      ...gpu,
      ...Object.values(LIBRARIES)
        .filter(([dev]) => p.host.hasPackage(dev))
        .map(([, , l]) => `${l.split(' ')[0].replace('-l', 'lib')}.so`)
    ];
    return p.line(
      `${libs.length} libs found in cache \`/etc/ld.so.cache'\n${[...new Set(libs)].map((l) => `\t${l} (libc6,x86-64) => /lib/x86_64-linux-gnu/${l}`).join('\n')}\nCache generated by: ldconfig (Ubuntu GLIBC 2.39-0ubuntu8.6) stable release version 2.39`
    );
  }
  if (p.uid)
    throw new Fatal(
      "/sbin/ldconfig.real: Can't create temporary cache file /etc/ld.so.cache~: Permission denied",
      1,
      false
    );
};
