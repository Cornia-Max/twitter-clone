/* Real programs compiled to WebAssembly for the command line of a machine: 7-Zip 24.09 (LGPL), Zstandard (BSD) and
   SQLite (public domain). They run here so that a big archive does not hold up the page, and so that ctrl-c ends them.
   One worker lives as long as the command that started it. */

const CDN = 'https://cdn.jsdelivr.net/npm';

/** 7-Zip works on files of its own. They stand under this directory with the paths they have on the machine. */
const ROOT = '/m';

async function sevenZip({ args, cwd, files, folders }) {
  const base = `${CDN}/7z-wasm@1.2.0`;
  const { default: load } = await import(`${base}/7zz.es6.js`);
  let out = '';
  let status = 0;
  const zip = await load({
    locateFile: (name) => `${base}/${name}`,
    print: (line) => (out += `${line}\n`),
    printErr: (line) => (out += `${line}\n`),
    quit: (code) => (status = code)
  });
  const { FS } = zip;
  // It takes the rights of a directory from an archive too literally: 000, and then cannot go into it.
  const chmod = FS.chmod;
  FS.chmod = (path, mode, dontFollow) => void (mode && chmod(path, mode, dontFollow));
  FS.mkdirTree(`${ROOT}${cwd}`);
  for (const path of folders) FS.mkdirTree(`${ROOT}${path}`);
  const given = new Map();
  for (const { path, bytes, at } of files) {
    FS.mkdirTree(`${ROOT}${path}`.replace(/\/[^/]*$/, ''));
    FS.writeFile(`${ROOT}${path}`, bytes);
    if (at) FS.utime(`${ROOT}${path}`, at, at);
    given.set(path, bytes);
  }
  FS.chdir(`${ROOT}${cwd}`);
  try {
    zip.callMain(args);
  } catch (error) {
    if (typeof error?.status === 'number') status = error.status;
    // An exception inside 7-Zip: this build of it cannot carry on to the line that names the reason.
    else if (typeof error === 'number') {
      status = 2;
      if (!/^(ERROR|Error)/m.test(out))
        out += '\n[mirrorworld] 7-Zip stopped here: the archive is damaged, or the password is wrong.\n';
    }
    else throw error;
  }
  const made = [];
  const walk = (dir) => {
    for (const name of FS.readdir(`${ROOT}${dir}`)) {
      if (name === '.' || name === '..') continue;
      const path = `${dir}/${name}`;
      const stat = FS.stat(`${ROOT}${path}`);
      if (FS.isDir(stat.mode)) {
        if (!folders.includes(path) && !`${cwd}/`.startsWith(`${path}/`)) made.push({ path, at: +stat.mtime });
        walk(path);
        continue;
      }
      const bytes = FS.readFile(`${ROOT}${path}`);
      const before = given.get(path);
      if (before?.length === bytes.length && before.every((byte, i) => byte === bytes[i])) continue;
      made.push({ path, bytes, at: +stat.mtime });
    }
  };
  walk('');
  return { out: out.replaceAll(`${ROOT}/`, '/'), status, made };
}

let zstd;
async function squeeze({ bytes, level }) {
  const base = `${CDN}/@bokuweb/zstd-wasm@0.0.27/dist/web`;
  zstd ??= import(`${base}/index.web.js/+esm`).then(async (module) => {
    await module.init(`${base}/zstd.wasm`);
    return module;
  });
  return { bytes: (await zstd).compress(bytes, level) };
}

let database;
async function sqlite({ open, statements = [], bail, save }) {
  const base = `${CDN}/sql.js@1.13.0/dist`;
  if (open !== undefined) {
    const { default: load } = await import(`${base}/sql-wasm.js/+esm`);
    const { Database } = await load({ locateFile: (name) => `${base}/${name}` });
    database = new Database(open ?? undefined);
    // The file is read now, so that one that is no database is found out at once.
    database.exec('SELECT count(*) FROM sqlite_master');
  }
  const ran = [];
  for (const sql of statements) {
    let stepping = false;
    try {
      const statement = database.prepare(sql);
      stepping = true;
      const values = [];
      while (statement.step()) values.push(statement.get(null, { useBigInt: true }));
      const columns = statement.getColumnNames();
      statement.free();
      ran.push({ rows: columns.length ? { columns, values } : undefined, changed: database.getRowsModified() });
    } catch (error) {
      ran.push({ problem: String(error?.message ?? error), stepping });
      if (bail) break;
    }
  }
  return { ran, bytes: save ? database.export() : undefined };
}

const TOOLS = { sevenZip, squeeze, sqlite };
self.onmessage = async ({ data: { id, tool, job } }) => {
  try {
    self.postMessage({ id, answer: await TOOLS[tool](job) });
  } catch (error) {
    self.postMessage({ id, problem: String(error?.message ?? error) });
  }
};
