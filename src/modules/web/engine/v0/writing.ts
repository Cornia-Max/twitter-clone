import { brain } from '@/brain';
import { vfs } from '@/kernel/vfs';
import { playerEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { namesRead } from '@/world/connect/names';
import { envExample, frame, parts, tokenLines, withParts } from './kit';
import { fileAt, filesOf, projectOf, touch } from './project';
import { V0_RULES } from './prompt';
import { applyChanges, readReply } from './protocol';
import { chatOf, live, patchChat } from './state';
import { step } from './steps';
import type { Sight } from '@/brain';
import type { Id } from '@/contracts/common';
import type { End, Piece } from './protocol';
import type { Chat } from './state';
import type { Run, Tick } from './steps';

/** One question to Claude, and its files on their way into the project while the answer is still coming in. */

export type Turn = { role: 'user' | 'assistant'; content: string };
export type Doing = Extract<Piece, { kind: 'do' }>;

export interface Written {
  words: string;
  /** The answer as it came, for the next question. */
  raw: string;
  /** Paths that were written or removed. */
  paths: string[];
  /** Edits that did not fit the file. */
  missed: string[];
  /** Ready parts or colours were added. */
  more: boolean;
  /** What it wants to do besides writing, in this order. */
  todo: Doing[];
  /** It says that this is the last answer, and why. */
  end?: End;
  /** Sentences on the pages that this answer took away or put there. */
  texts: { gone: string[]; added: string[] };
}

const owner = (): string => playerEmail()?.email ?? '';

const read = async (chatId: Id, path: string): Promise<string | undefined> => {
  const file = fileAt(chatId, path);
  return (await vfs.exists(file.volume, file.path)) ? vfs.readText(file.volume, file.path) : undefined;
};
async function put(chatId: Id, path: string, text: string | Uint8Array): Promise<void> {
  const file = fileAt(chatId, path);
  await vfs.write(file.volume, file.path, text);
  touch(chatId, path);
}

/** Files with words that visitors read. */
const shows = (path: string): boolean =>
  /\.(tsx|jsx|html?|mdx?|json)$/.test(path) && !/^\/(package|tsconfig|vercel)\b|\/api\//.test(path);

/** What a visitor can read in a file: whole sentences, not class names and not code. */
export function sentences(text: string): string[] {
  const found = [
    ...[...text.matchAll(/>([^<>{}=;]{12,})(?=[<{])/g)].map(([, one]) => one),
    ...[...text.matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.){16,}?)\1/g)].map(([, , one]) => one)
  ];
  return [
    ...new Set(
      found
        .map((one) =>
          one
            .replace(/\\(['"])/g, '$1')
            .replace(/\s+/g, ' ')
            .trim()
        )
        // Class names and paths have no capital letter, no full stop and many hyphens.
        .filter(
          (one) =>
            one.split(' ').length > 2 &&
            /[A-Z]|[.!?]$/.test(one) &&
            !/(^| )[\w[\]./:]+-[\w[\]./:-]+ [\w[\]./:]+-/.test(one)
        )
    )
  ];
}

/** `\u2019` is an apostrophe in a string. Between two tags, visitors would read it as it stands. */
export const readable = (path: string, text: string): string =>
  /\.(tsx|jsx)$/.test(path)
    ? text.replace(/>[^<>{}]*\\u[\da-f]{4}[^<>{}]*(?=[<{])/gi, (words) =>
        // Not a plain quote or bracket: that could end a string.
        words.replace(/\\u(?!00[0-7])([\da-f]{4})/gi, (_, code: string) =>
          String.fromCharCode(parseInt(code, 16))
        )
      )
    : text;

/** Puts one finished piece of the answer into the project. */
async function apply(chatId: Id, piece: Piece, out: Written): Promise<void> {
  const chat = chatOf(chatId)!;
  const write = async (path: string, written: string): Promise<void> => {
    const text = readable(path, written);
    if (shows(path)) {
      const [before, after] = [sentences((await read(chatId, path)) ?? ''), sentences(text)];
      out.texts.gone.push(...before.filter((one) => !after.includes(one)));
      out.texts.added.push(...after.filter((one) => !before.includes(one)));
    }
    await put(chatId, path, text);
    if (!out.paths.includes(path)) out.paths.push(path);
  };
  switch (piece.kind) {
    case 'title':
      if (piece.text) patchChat(chatId, (c) => void (c.title = piece.text.slice(0, 60)));
      break;
    case 'site':
      if (piece.name && !chat.foreign)
        patchChat(chatId, (c) => void (c.site = { name: piece.name, tagline: piece.tagline }));
      break;
    case 'use': {
      const kits = withParts([...chat.kits, ...piece.kits]);
      if (kits.length === chat.kits.length) break;
      const before = parts(chat.kits, owner());
      patchChat(chatId, (c) => void (c.kits = kits));
      out.more = true;
      const { name, tagline } = chatOf(chatId)!.site ?? { name: chat.title, tagline: '' };
      const all = {
        // The parts read the name of the site from here. A project of another kind does not have it yet.
        ...(projectOf(chatId) && {
          '/lib/site.ts': `export const site = ${JSON.stringify({ name, tagline }, null, 2)};\n`
        }),
        ...parts(kits, owner())
      };
      for (const [path, text] of Object.entries(all)) {
        const there = await read(chatId, path);
        // What the player or v0 changed since is theirs.
        if (there === undefined || (there !== text && there === before[path])) await put(chatId, path, text);
      }
      break;
    }
    case 'look': {
      const look = {
        body: piece.body ?? chat.look?.body ?? 'Inter',
        display: piece.display ?? chat.look?.display ?? piece.body ?? 'Inter',
        tokens: { ...chat.look?.tokens, ...piece.tokens }
      };
      patchChat(chatId, (c) => void (c.look = look));
      const css = await read(chatId, '/app/globals.css');
      if (css === undefined || chat.foreign) break;
      await write(
        '/app/globals.css',
        css.replace(/:root\s*\{[^}]*\}/, `:root {\n${tokenLines(look.tokens)}\n}`)
      );
      if (piece.body || piece.display) {
        const { name, tagline } = chat.site ?? { name: chat.title, tagline: '' };
        await write('/app/layout.tsx', frame('', { name, tagline }, look)['/app/layout.tsx']);
      }
      break;
    }
    case 'file':
      await write(piece.path, piece.text.endsWith('\n') ? piece.text : `${piece.text}\n`);
      break;
    case 'edit': {
      const text = await read(chatId, piece.path);
      if (text === undefined) {
        out.missed.push(`${piece.path.slice(1)} does not exist`);
        break;
      }
      const result = applyChanges(text, piece.changes);
      if ('missing' in result)
        out.missed.push(`${piece.path.slice(1)} has no such lines:\n${result.missing.slice(0, 400)}`);
      else await write(piece.path, result.text);
      break;
    }
    case 'delete': {
      const file = fileAt(chatId, piece.path);
      if (!(await vfs.exists(file.volume, file.path))) break;
      await vfs.rm(file.volume, file.path);
      touch(chatId, piece.path);
      out.paths.push(piece.path);
    }
  }
}

async function saveLogo(chatId: Id): Promise<void> {
  const url = currentCompany()?.logoUrl;
  if (!url?.startsWith('data:') || (await read(chatId, '/public/logo.png')) !== undefined) return;
  const response = await fetch(url);
  await put(chatId, '/public/logo.png', new Uint8Array(await response.arrayBuffer()));
}

/** Whether the code is one v0 began itself, with its frame and its names. */
export const isOurs = (chat: Chat): boolean => !chat.foreign;

/** The frame of a new project, as soon as its name and look are known. */
async function lay(chatId: Id): Promise<void> {
  const chat = chatOf(chatId)!;
  if (!isOurs(chat) || chat.projectId || (await read(chatId, '/package.json')) !== undefined) return;
  const site = chat.site ?? { name: chat.title, tagline: '' };
  const look = chat.look ?? { body: 'Inter', display: 'Inter', tokens: {} };
  const slug =
    site.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'site';
  for (const [path, text] of Object.entries(frame(slug, site, look))) await put(chatId, path, text);
  await saveLogo(chatId);
}

/** Without these the frame does not compile. A first answer that forgot one gets a plain one. */
export async function complete(chatId: Id): Promise<void> {
  const chat = chatOf(chatId);
  if (!chat || !isOurs(chat)) return;
  const spare: Record<string, string> = {
    '/components/site-header.tsx': `import Link from 'next/link';\nimport { site } from '@/lib/site';\n\nexport function SiteHeader() {\n  return (\n    <header className="border-b border-border px-5">\n      <div className="mx-auto flex h-16 max-w-6xl items-center">\n        <Link href="/" className="font-display text-lg font-semibold">{site.name}</Link>\n      </div>\n    </header>\n  );\n}\n`,
    '/components/site-footer.tsx': `import { site } from '@/lib/site';\n\nexport function SiteFooter() {\n  return <footer className="border-t border-border px-5 py-8 text-sm text-muted-foreground">© {new Date().getFullYear()} {site.name}</footer>;\n}\n`,
    ...(chat.kits.includes('billing') && { '/lib/plans.json': '{ "plans": [] }\n' })
  };
  const layout = (await read(chatId, '/app/layout.tsx')) ?? '';
  for (const [path, text] of Object.entries(spare))
    if (
      (path.endsWith('.json') || layout.includes(path.slice(1, -4))) &&
      (await read(chatId, path)) === undefined
    )
      await put(chatId, path, text);
  const names = namesRead(new Map([...(await filesOf(chatId))].filter(([path]) => !path.includes('.env'))));
  if (names.length) await put(chatId, '/.env.example', envExample(names));
}

const verb = (piece: Piece): string => {
  if (piece.kind === 'file') return piece.done ? 'Wrote' : 'Writing';
  if (piece.kind === 'edit') return piece.done ? 'Edited' : 'Editing';
  return '';
};

export async function write(
  run: Run,
  ask: { prompt: string; history: Turn[]; pictures?: Sight[] },
  thinking: string
): Promise<Written> {
  const { chatId, signal } = run;
  const out: Written = {
    words: '',
    raw: '',
    paths: [],
    missed: [],
    more: false,
    todo: [],
    texts: { gone: [], added: [] }
  };
  let soFar = '';
  let done = 0;
  let shownAt = 0;
  let work: Promise<void> = Promise.resolve();
  const ticks = new Map<number, Tick>();
  let thought: Tick | undefined = step(run, 'think', thinking);
  const planned = (): void => {
    thought?.drop();
    thought = undefined;
  };

  const follow = (last: boolean): void => {
    const { words, pieces } = readReply(soFar);
    const open = pieces.at(-1);
    live.set((s) => {
      s.byChat[chatId] = {
        words,
        ...(open?.kind === 'file' && { path: open.path, code: open.text })
      };
    });
    for (const [i, piece] of pieces.entries()) {
      if (piece.kind !== 'file' && piece.kind !== 'edit') continue;
      planned();
      const label = `${verb(piece)} ${piece.path.slice(1)}`;
      if (!ticks.has(i)) ticks.set(i, step(run, 'file', label, piece.path));
      if (piece.done && i >= done) ticks.get(i)!.done(label);
    }
    const ready = pieces.filter((piece, i) => i >= done && (!('done' in piece) || piece.done || last));
    done += ready.length;
    if (ready.length)
      work = work.then(async () => {
        for (const piece of ready) {
          if (piece.kind === 'do') {
            out.todo.push(piece);
            continue;
          }
          if (piece.kind === 'end') {
            out.end = piece.why;
            continue;
          }
          if (piece.kind === 'file' || piece.kind === 'edit') await lay(chatId);
          await apply(chatId, piece, out);
        }
      });
  };

  try {
    soFar = await brain.text({
      task: 'v0.build',
      lane: 'live',
      system: '',
      bareSystem: V0_RULES,
      ...ask,
      maxTokens: 18_000,
      // The first design is worth a thought. Small changes and repairs are quicker without.
      effort: chatOf(chatId)?.versions.length || chatOf(chatId)?.foreign ? 'low' : 'medium',
      signal,
      onDelta(delta) {
        soFar += delta;
        if (performance.now() - shownAt < 120) return;
        shownAt = performance.now();
        follow(false);
      }
    });
    follow(true);
    await work;
  } catch (error) {
    await work.catch(() => undefined);
    planned();
    throw error;
  } finally {
    live.set((s) => void delete s.byChat[chatId]);
  }
  planned();
  out.words = readReply(soFar).words;
  out.raw = soFar;
  return out;
}
