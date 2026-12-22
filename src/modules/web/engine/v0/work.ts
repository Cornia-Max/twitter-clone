import { BrainError, brain, usage } from '@/brain';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { connectMissing, wiring } from '@/world/connect';
import { currentAccount } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { namesRead } from '@/world/connect/names';
import { frame, envExample, parts, tokenLines, withParts } from './kit';
import {
  buildPreview,
  ensureProject,
  lookAt,
  projectOf,
  publish,
  saveVersion,
  siteOfChat,
  textsOf
} from './project';
import { REPAIR, V0_RULES } from './prompt';
import { applyChanges, readReply } from './protocol';
import { chatOf, codeOf, live, patchChat, patchMessage, v0 } from './state';
import type { Sight } from '@/brain';
import type { Id } from '@/contracts/common';
import type { Kit } from './kit';
import type { Piece } from './protocol';
import type { Chat, Message, Step, Trouble } from './state';

/** Asked, written, connected, built, looked at: one answer of v0 from the first word to the finished version. */

const ROUNDS = 3;
const running = new Map<Id, AbortController>();
export const isWorking = (chatId: Id): boolean => running.has(chatId);

export function newChat(title = 'New chat'): Chat | null {
  const account = currentAccount('vercel');
  if (!account) return null;
  const now = clock.now();
  const chat: Chat = {
    id: newId('chat'),
    accountId: account.id,
    title,
    createdAt: now,
    at: now,
    messages: [],
    versions: [],
    kits: [],
    auto: wiring.get().auto
  };
  v0.set((s) => void (s.chats[chat.id] = chat));
  return chat;
}

/* --------------------------------------------------------- steps -------------------------------------------------- */

function step(
  chatId: Id,
  messageId: Id,
  kind: Step['kind'],
  label: string,
  path?: string
): (done?: string | false) => void {
  const id = newId('step');
  patchMessage(chatId, messageId, (m) => void (m.steps ??= []).push({ id, kind, label, path, state: 'run' }));
  return (done) =>
    patchMessage(chatId, messageId, (m) => {
      const mine = m.steps?.find((one) => one.id === id);
      if (!mine) return;
      mine.state = done === false ? 'fail' : 'done';
      if (typeof done === 'string') mine.label = done;
    });
}

/* --------------------------------------------------------- prompt ------------------------------------------------- */

const MOST = 90_000;

/** Files of the ready parts are known to v0 from its rules; they only go along when somebody changed them. */
function codeFor(chat: Chat, files: Map<string, string>, about: string): string {
  const ready = parts(chat.kits, playerEmail()?.email ?? '');
  const own = [...files].filter(
    ([path, text]) => ready[path] !== text && !/^\/(package-lock|tsconfig|postcss)/.test(path)
  );
  const named = (path: string): number => (about.toLowerCase().includes(path.slice(1).toLowerCase()) ? 0 : 1);
  let room = MOST;
  const shown: string[] = [];
  const left: string[] = [];
  for (const [path, text] of own.sort(([a], [b]) => named(a) - named(b) || a.length - b.length))
    if (text.length <= room) {
      room -= text.length;
      shown.push(`<file path="${path.slice(1)}">\n${text}</file>`);
    } else left.push(path.slice(1));
  const known = [...files.keys()].filter((path) => ready[path] === files.get(path)).map((p) => p.slice(1));
  return [
    `The project now:\n${shown.join('\n')}`,
    known.length && `Files of the ready parts, unchanged: ${known.join(', ')}`,
    left.length && `Too long to show: ${left.join(', ')}`
  ]
    .filter(Boolean)
    .join('\n\n');
}

function aboutOwner(): string {
  const company = currentCompany();
  if (!company) return 'The person has no company in this world yet.';
  return [
    `The person's company: ${company.name} (${company.legalName}).`,
    company.sector && `Field: ${company.sector}.`,
    company.description && `What it does: ${company.description}`,
    company.logoUrl &&
      'Its logo is in the project as public/logo.png, shown with <img src="/logo.png" alt="" />.',
    'Use the company when the request is about it or names no other subject.'
  ]
    .filter(Boolean)
    .join('\n');
}

async function saveLogo(volume: string): Promise<void> {
  const url = currentCompany()?.logoUrl;
  if (!url?.startsWith('data:') || (await vfs.exists(volume, '/public/logo.png'))) return;
  const response = await fetch(url);
  await vfs.write(volume, '/public/logo.png', new Uint8Array(await response.arrayBuffer()));
}

/* --------------------------------------------------------- writing ------------------------------------------------ */

interface Written {
  /** Paths that were written. */
  paths: string[];
  /** Edits that did not fit the file. */
  missed: string[];
}

/** Puts one finished piece of the answer into the project. */
async function apply(chatId: Id, piece: Piece, out: Written): Promise<void> {
  const volume = codeOf(chatId);
  const chat = chatOf(chatId)!;
  const write = async (path: string, text: string): Promise<void> => {
    await vfs.write(volume, path, text);
    if (!out.paths.includes(path)) out.paths.push(path);
  };
  switch (piece.kind) {
    case 'title':
      if (piece.text) patchChat(chatId, (c) => void (c.title = piece.text.slice(0, 60)));
      break;
    case 'site':
      if (piece.name) patchChat(chatId, (c) => void (c.site = { name: piece.name, tagline: piece.tagline }));
      break;
    case 'use': {
      const kits = withParts([...chat.kits, ...piece.kits]);
      const before = parts(chat.kits, playerEmail()?.email ?? '');
      patchChat(chatId, (c) => void (c.kits = kits));
      for (const [path, text] of Object.entries(parts(kits, playerEmail()?.email ?? ''))) {
        const there = (await vfs.exists(volume, path)) ? await vfs.readText(volume, path) : undefined;
        // What the player or v0 changed since is theirs.
        if (there === undefined || there === before[path]) await vfs.write(volume, path, text);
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
      const path = '/app/globals.css';
      if (await vfs.exists(volume, path)) {
        const css = await vfs.readText(volume, path);
        await write(path, css.replace(/:root\s*\{[^}]*\}/, `:root {\n${tokenLines(look.tokens)}\n}`));
        if (piece.body || piece.display) {
          const { name, tagline } = chat.site ?? { name: chat.title, tagline: '' };
          await write('/app/layout.tsx', frame('', { name, tagline }, look)['/app/layout.tsx']);
        }
      }
      break;
    }
    case 'file':
      await write(piece.path, piece.text.endsWith('\n') ? piece.text : `${piece.text}\n`);
      break;
    case 'edit': {
      if (!(await vfs.exists(volume, piece.path))) {
        out.missed.push(`${piece.path.slice(1)} does not exist`);
        break;
      }
      const result = applyChanges(await vfs.readText(volume, piece.path), piece.changes);
      if ('missing' in result)
        out.missed.push(`${piece.path.slice(1)} has no such lines:\n${result.missing.slice(0, 400)}`);
      else await write(piece.path, result.text);
      break;
    }
    case 'delete':
      if (await vfs.exists(volume, piece.path)) await vfs.rm(volume, piece.path);
  }
}

/** The frame of a new project, as soon as its name and look are known. */
async function lay(chatId: Id): Promise<void> {
  const chat = chatOf(chatId)!;
  const volume = codeOf(chatId);
  if (chat.projectId || (await vfs.exists(volume, '/package.json'))) return;
  const site = chat.site ?? { name: chat.title, tagline: '' };
  const look = chat.look ?? { body: 'Inter', display: 'Inter', tokens: {} };
  const slug =
    site.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'site';
  for (const [path, text] of Object.entries(frame(slug, site, look))) await vfs.write(volume, path, text);
  await saveLogo(volume);
}

/** Without these the frame does not compile. A first answer that forgot one gets a plain one. */
async function complete(chatId: Id): Promise<void> {
  const volume = codeOf(chatId);
  const spare: Record<string, string> = {
    '/components/site-header.tsx': `import Link from 'next/link';\nimport { site } from '@/lib/site';\n\nexport function SiteHeader() {\n  return (\n    <header className="border-b border-border px-5">\n      <div className="mx-auto flex h-16 max-w-6xl items-center">\n        <Link href="/" className="font-display text-lg font-semibold">{site.name}</Link>\n      </div>\n    </header>\n  );\n}\n`,
    '/components/site-footer.tsx': `import { site } from '@/lib/site';\n\nexport function SiteFooter() {\n  return <footer className="border-t border-border px-5 py-8 text-sm text-muted-foreground">© {new Date().getFullYear()} {site.name}</footer>;\n}\n`,
    ...(chatOf(chatId)?.kits.includes('billing') && { '/lib/plans.json': '{ "plans": [] }\n' })
  };
  const layout = (await vfs.exists(volume, '/app/layout.tsx'))
    ? await vfs.readText(volume, '/app/layout.tsx')
    : '';
  for (const [path, text] of Object.entries(spare))
    if ((path.endsWith('.json') || layout.includes(path.slice(1, -4))) && !(await vfs.exists(volume, path)))
      await vfs.write(volume, path, text);
  const files = await textsOf(volume);
  const names = namesRead([...files].filter(([path]) => !path.includes('.env')));
  if (names.length) await vfs.write(volume, '/.env.example', envExample(names));
}

const verb = (piece: Piece): string => {
  if (piece.kind === 'file') return piece.done ? 'Wrote' : 'Writing';
  if (piece.kind === 'edit') return piece.done ? 'Edited' : 'Editing';
  return '';
};

/** One question to Claude. The files are written while the answer is still coming in. */
async function write(
  chatId: Id,
  messageId: Id,
  ask: { prompt: string; history?: { role: 'user' | 'assistant'; content: string }[]; pictures?: Sight[] },
  signal: AbortSignal,
  quiet = false
): Promise<{ words: string; written: Written; said: number }> {
  const written: Written = { paths: [], missed: [] };
  let soFar = '';
  let done = 0;
  let shownAt = 0;
  let work: Promise<void> = Promise.resolve();
  const ticks = new Map<number, (label?: string | false) => void>();
  const thinking = quiet ? undefined : step(chatId, messageId, 'think', 'Thinking');

  const follow = (last: boolean): void => {
    const { words, pieces } = readReply(soFar);
    const open = pieces.at(-1);
    live.set((s) => {
      s.byChat[chatId] = {
        words: quiet ? '' : words,
        ...(open?.kind === 'file' && { path: open.path, code: open.text })
      };
    });
    if (pieces.length) thinking?.('Planned the work');
    for (const [i, piece] of pieces.entries()) {
      if (piece.kind !== 'file' && piece.kind !== 'edit') continue;
      if (!ticks.has(i))
        ticks.set(i, step(chatId, messageId, 'file', `${verb(piece)} ${piece.path.slice(1)}`, piece.path));
      if (piece.done && i >= done) ticks.get(i)!(`${verb(piece)} ${piece.path.slice(1)}`);
    }
    const ready = pieces.filter((piece, i) => i >= done && (!('done' in piece) || piece.done || last));
    done += ready.length;
    if (ready.length)
      work = work.then(async () => {
        for (const piece of ready) {
          if (piece.kind === 'file' || piece.kind === 'edit') await lay(chatId);
          await apply(chatId, piece, written);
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
      maxTokens: 14_000,
      effort: 'low',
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
    thinking?.(false);
    for (const tick of ticks.values()) tick(false);
    throw error;
  } finally {
    live.set((s) => void delete s.byChat[chatId]);
  }
  thinking?.('Thought it through');
  return { words: readReply(soFar).words, written, said: soFar.length };
}

/* -------------------------------------------------------- connecting ---------------------------------------------- */

/** Connects everything the code needs and the player has. Stops the moment the switch is turned off. */
export async function connectAll(chatId: Id, messageId?: Id): Promise<boolean> {
  const site = await siteOfChat(chatId);
  if (!site) return false;
  return connectMissing(site, ({ name }) => {
    const tick = messageId && step(chatId, messageId, 'connect', `Connecting ${name}`);
    return (made, error) => {
      if (tick) tick(made ? `Connected ${name}: ${made.account}` : false);
      if (!error) return;
      patchChat(chatId, (chat) => {
        const message = chat.messages.findLast(({ by }) => by === 'v0');
        if (message) message.text = [message.text, `${name}: ${error}`].filter(Boolean).join('\n\n');
      });
    };
  });
}

/** After an account was connected or a value typed: the preview gets it, and the published site too. */
export async function refresh(chatId: Id): Promise<void> {
  await buildPreview(chatId);
  if (projectOf(chatId)?.productionId) await publish(chatId);
}

/* --------------------------------------------------------- the answer --------------------------------------------- */

const PROBLEMS: Partial<Record<string, { kind: Trouble; text: string }>> = {
  no_key: {
    kind: 'no_key',
    text: 'v0 needs your Claude key to think. Add it in Settings, then send this again.'
  },
  bad_key: {
    kind: 'no_key',
    text: 'Your Claude key was not accepted. Check it in Settings, then try again.'
  },
  no_credit: { kind: 'no_key', text: 'Your Claude account has no credit left. Top it up, then try again.' },
  budget: {
    kind: 'budget',
    text: 'Today’s budget for Claude is used up. Raise it in Settings or go on tomorrow.'
  },
  rate_limited: { kind: 'other', text: 'Too many requests right now. Wait a minute and try again.' },
  network: { kind: 'network', text: 'v0 cannot be reached. Check your connection and try again.' },
  refused: { kind: 'refused', text: 'v0 can’t help with this request. Try asking for something else.' },
  aborted: { kind: 'stopped', text: 'Stopped. What was finished is saved.' },
  bad_output: { kind: 'other', text: 'The answer broke off. Try again.' }
};
const troubleOf = (error: unknown): { kind: Trouble; text: string } =>
  (error instanceof BrainError && PROBLEMS[error.problem]) || {
    kind: 'other',
    text: error instanceof Error ? error.message : 'Something went wrong. Try again.'
  };

const spent = (): number => usage.get().totalUsd;

/** Pages worth a look after a change. */
const pagesOf = (kits: Kit[], first: boolean): string[] => [
  '/',
  ...(first && kits.includes('billing') ? ['/pricing'] : [])
];

export async function ask(
  chatId: Id,
  text: string,
  pictures: { name: string; path: string }[] = []
): Promise<void> {
  const chat = chatOf(chatId);
  if (!chat || running.has(chatId)) return;
  const abort = new AbortController();
  running.set(chatId, abort);
  const { signal } = abort;
  const now = clock.now();
  const started = performance.now();
  const usdBefore = spent();
  const mine: Message = { id: newId('msg'), at: now, by: 'v0', text: '', steps: [], state: 'working' };
  const earlier = chat.messages.filter((m) => m.text).slice(-8);
  const first = !chat.versions.length && !chat.from;
  patchChat(chatId, (c) => {
    c.at = now;
    if (!c.messages.length) c.title = text.slice(0, 60);
    c.messages.push(
      { id: newId('msg'), at: now, by: 'you', text, ...(pictures.length && { pictures }) },
      mine
    );
  });
  const finish = (change: (message: Message) => void): void =>
    patchMessage(chatId, mine.id, (message) => {
      message.ms = performance.now() - started;
      message.usd = Math.max(0, spent() - usdBefore);
      for (const one of message.steps ?? []) if (one.state === 'run') one.state = 'fail';
      change(message);
    });

  try {
    const files = await textsOf(codeOf(chatId));
    const prompt = [first ? aboutOwner() : codeFor(chat, files, text), `The person writes:\n${text}`].join(
      '\n\n'
    );
    const { words, written } = await write(
      chatId,
      mine.id,
      {
        prompt,
        history: earlier.map(({ by, text: said }) => ({
          role: by === 'you' ? 'user' : 'assistant',
          content: said
        })),
        pictures: await sightsOf(chatId, pictures)
      },
      signal
    );
    patchMessage(chatId, mine.id, (m) => void (m.text = words));
    if (
      !written.paths.length &&
      !written.missed.length &&
      !chatOf(chatId)?.kits.some((k) => !chat.kits.includes(k))
    )
      return finish((m) => void (m.state = 'done'));

    ensureProject(chatId);
    await complete(chatId);
    const broken = await settle(chatId, mine.id, signal, written.missed, first);
    const n = await saveVersion(chatId, text.replace(/\s+/g, ' ').slice(0, 80));
    finish((m) => {
      m.version = n;
      m.connect = !!chatOf(chatId)?.kits.length || undefined;
      m.state = broken.length ? 'failed' : 'done';
      if (broken.length)
        m.trouble = { kind: 'broken', text: `I could not repair this by myself: ${broken[0].slice(0, 300)}` };
    });
    if ((await siteOfChat(chatId))?.names.length)
      patchMessage(chatId, mine.id, (m) => void (m.connect = true));
  } catch (error) {
    if (chatOf(chatId)?.projectId || (await vfs.exists(codeOf(chatId), '/app/page.tsx'))) {
      ensureProject(chatId);
      await complete(chatId).catch(() => undefined);
      await buildPreview(chatId).catch(() => null);
    }
    finish((m) => {
      m.state = 'failed';
      m.trouble = troubleOf(error);
    });
  } finally {
    running.delete(chatId);
  }
}

/** Connects, compiles, looks, and repairs what is wrong. Resolves with what is still wrong. */
async function settle(
  chatId: Id,
  messageId: Id,
  signal: AbortSignal,
  missed: string[],
  first: boolean
): Promise<string[]> {
  let wrong = missed.map((one) => `This edit was not applied: ${one}`);
  for (let round = 0; ; round++) {
    if (!wrong.length) {
      await connectAll(chatId, messageId);
      const built = step(chatId, messageId, 'build', 'Building the preview');
      const failed = await buildPreview(chatId);
      built(failed ? false : 'Built the preview');
      wrong = failed ?? [];
      if (!wrong.length) {
        const looked = step(chatId, messageId, 'look', 'Looking at the result');
        wrong = await lookAt(chatId, pagesOf(chatOf(chatId)?.kits ?? [], first));
        looked(wrong.length ? false : 'Checked the pages');
      }
    }
    if (!wrong.length || round >= ROUNDS || signal.aborted) return wrong;
    const mend = step(chatId, messageId, 'repair', 'Repairing');
    const files = await textsOf(codeOf(chatId));
    const { written } = await write(
      chatId,
      messageId,
      {
        prompt: `${codeFor(chatOf(chatId)!, files, wrong.join('\n'))}\n\n${REPAIR}\n\nWhat is wrong:\n${wrong.join('\n').slice(0, 3000)}`
      },
      signal,
      true
    );
    await complete(chatId);
    mend(written.paths.length ? 'Repaired it' : false);
    // Nothing was changed: asking the same again would only cost.
    if (!written.paths.length && !written.missed.length) return wrong;
    wrong = written.missed.map((one) => `This edit was not applied: ${one}`);
  }
}

export const stop = (chatId: Id): void => running.get(chatId)?.abort();

const attachments = (chatId: Id): string => `v0a_${chatId}`;
export async function keepPicture(
  chatId: Id,
  name: string,
  data: Uint8Array
): Promise<{ name: string; path: string }> {
  const path = `/${newId('pic')}`;
  await vfs.write(attachments(chatId), path, data);
  return { name, path };
}
export const readPicture = (chatId: Id, path: string): Promise<Uint8Array> =>
  vfs.read(attachments(chatId), path);

async function sightsOf(chatId: Id, pictures: { name: string; path: string }[]): Promise<Sight[]> {
  if (!pictures.length) return [];
  const { shrink } = await import('./sight');
  return Promise.all(
    pictures
      .slice(0, 4)
      .map(async ({ name, path }) => ({ label: name, ...(await shrink(await readPicture(chatId, path))) }))
  );
}

/** Work that a closed page interrupted. It says where it stopped, and one tap goes on. */
export function settleInterrupted(): void {
  for (const chat of Object.values(v0.get().chats))
    for (const message of chat.messages)
      if (message.state === 'working' && !running.has(chat.id)) {
        const last = message.steps?.findLast(({ state }) => state === 'done')?.label;
        patchMessage(chat.id, message.id, (m) => {
          m.state = 'failed';
          m.trouble = {
            kind: 'reload',
            text: `The page was closed while I was working.${last ? ` Last finished: ${last}.` : ''}`
          };
          for (const one of m.steps ?? []) if (one.state === 'run') one.state = 'fail';
        });
      }
}
