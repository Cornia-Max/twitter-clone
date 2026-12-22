import { dirname } from '@/kernel/vfs';
import { FsError, reason } from '../host/errors';
import { Fatal } from '../host/proc';
import { Toolbox } from './tools';
import type { Proc, Program } from '../host/proc';
import type { Stat } from '../host/fs';
import type { ToolFile } from './tools';

/** The real 7-Zip. It gets the files it is asked about, and what it made goes onto the disk of the machine. */
export const sevenZip: Program = async (p) => {
  const [verb = '', ...words] = p.args;
  const box = new Toolbox(p);
  try {
    if (!/^(a|b|d|e|h|i|l|rn|t|u|x)$/.test(verb)) {
      const { out, status } = await box.run('sevenZip', { args: p.args, cwd: '/', files: [], folders: [] });
      p.out(out);
      return status;
    }
    const ends = words.indexOf('--');
    const flag = (word: string, i: number): boolean =>
      word.startsWith('-') && word !== '-' && (ends < 0 || i < ends);
    const names = words.filter((w, i) => !flag(w, i) && w !== '--');
    const flags = words.filter(flag);
    const packs = /^(a|u|d|rn)$/.test(verb);
    const files: ToolFile[] = [];
    const folders: string[] = [];
    const take = async (stat: Stat): Promise<void> => {
      if (stat.type === 'dir') {
        folders.push(stat.path);
        for (const one of await p.fs.list(stat.path)) await take(one);
        return;
      }
      if (stat.size > stat.stored && stat.size > 2 ** 28)
        throw new Fatal(`ERROR: Can't allocate required memory!`, 2, false);
      files.push({ path: stat.path, bytes: await p.fs.read(stat.path), at: stat.mtime });
    };
    const [archive = '', ...inputs] = names;
    const target = p.path(archive);
    for (const name of [archive, ...(/^(a|u|h)$/.test(verb) ? inputs : [])]) {
      if (!name || /[*?]/.test(name) || name.startsWith('@')) continue;
      const stat = await p.fs.stat(p.path(name));
      if (stat) await take(stat);
    }
    // Parts of a split archive lie side by side: name.7z.001, .002 …
    const part = /^(.*)\.0*1$/.exec(target)?.[1];
    if (part && !packs)
      for (const one of await p.fs.list(dirname(target)))
        if (one.path !== target && one.path.startsWith(`${part}.`) && /\.\d+$/.test(one.path))
          await take(one);
    for (const name of inputs.filter((n) => /[*?]/.test(n) && /^(a|u|h)$/.test(verb)))
      for (const one of await p.fs.list(dirname(p.path(name))))
        if (
          new RegExp(
            `^${name
              .split('/')
              .pop()
              ?.replace(/[.+^${}()|[\]\\]/g, '\\$&')
              .replace(/\*/g, '.*')
              .replace(/\?/g, '.')}$`
          ).test(one.name)
        )
          await take(one);
    const place = (path: string): string => (path.startsWith('/') ? `/m${path}` : path);
    const args = [
      verb,
      ...flags.map((f) => (f.startsWith('-o/') ? `-o/m${f.slice(2)}` : f)),
      ...(flags.includes('-y') ? [] : ['-y']),
      '--',
      ...names.map((n) => (n.startsWith('/') && (n === archive || packs) ? place(n) : n))
    ];
    const { out, status, made } = await box.run('sevenZip', { args, cwd: p.cwd, files, folders });
    const how = flags.find((f) => /^-ao[asut]$/.test(f))?.[3] ?? (flags.includes('-y') ? 'a' : 'ask');
    await store(p, made, packs ? 'a' : how);
    p.out(out);
    return status;
  } catch (error) {
    if (!(error instanceof FsError)) throw error;
    throw new Fatal(`ERROR: ${reason(error)}`, 2, false);
  } finally {
    box.close();
  }
};

async function store(p: Proc, made: ToolFile[], how: string): Promise<void> {
  for (const { path, bytes, at } of made) {
    if (!bytes) {
      await p.fs.mkdir(path, { parents: true });
      continue;
    }
    if (how !== 'a' && (await p.fs.exists(path))) {
      if (how === 's') continue;
      if (how === 'ask') {
        const answer = (
          await p.ask(
            `\nWould you like to replace the existing file:\n  Path:     ${path}\n? (Y)es / (N)o / (A)lways / (S)kip all / A(u)to rename all / (Q)uit? `
          )
        )
          ?.trim()
          .toLowerCase();
        if (!answer || answer === 'q') throw new Fatal('\nBreak signaled', 255, false);
        if (answer === 'n' || answer === 's') {
          if (answer === 's') how = 's';
          continue;
        }
        if (answer === 'a') how = 'a';
      }
    }
    await p.fs.mkdir(dirname(path), { parents: true });
    await p.fs.write(path, bytes);
    if (at) await p.fs.utimes(path, at);
  }
}
