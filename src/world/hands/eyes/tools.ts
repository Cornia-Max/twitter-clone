import { z } from 'zod';
import { clock, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { draw } from '@/world/pictures';
import { parseVfsUrl } from '@/ui/media-url';
import { bytes } from '@/ui/format';
import { load } from '@/world/pictures/files';
import { accountsFor, deviceOf } from './device';
import { fileOf } from './paint';
import { findPictures, pictureFile } from './outside';
import { contactSheet, lookAt, seenIn } from './sights';
import { paintTerminal } from './terminal';
import { photograph, readAndSee, readPage } from './window';
import type { MediaItem } from '@/contracts/common';
import type { DeskFile, Tool, ToolResult, Worker } from '@/contracts/hands';
import type { View } from './window';

/* What somebody at a computer sees and shows others. Everything here is a picture of what is really there. */

const PAGE_TEXT = 9000;

/** What was typed into the address bar: an address, or words for a search. */
export function addressOf(text: string): string {
  const typed = text.trim().replace(/^<|>$/g, '');
  const address = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
  if (
    !/\s/.test(typed) &&
    /^(?:https?:\/\/)?[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+(?::\d+)?(?:[/?#]|$)/iu.test(typed)
  )
    try {
      return new URL(address).href;
    } catch {
      // Then it is something to search for.
    }
  return `https://www.google.com/search?q=${encodeURIComponent(typed).replace(/%20/g, '+')}`;
}

function viewOf({ actor }: Worker, url: string, on: 'computer' | 'phone'): View {
  const device = deviceOf(actor);
  const phone = on === 'phone';
  return {
    url,
    phone,
    ...(phone ? device.phone : device.screen),
    dark: phone ? device.phoneDark : device.dark,
    battery: rng(`battery:${actor.id}:${Math.floor(clock.now() / HOUR)}`).int(14, 98),
    accounts: accountsFor(actor),
    place: actor.location ?? ''
  };
}

/** Errors of the hidden window are no `Error` of this one. */
const messageOf = (error: unknown): string =>
  typeof error === 'object' && error && 'message' in error ? String(error.message) : '';
const failure = (error: unknown, what: string): ToolResult => {
  if (typeof error === 'object' && error && 'name' in error && error.name === 'AbortError') throw error;
  console.error('[eyes]', error);
  return { failed: true, text: `${what} ${messageOf(error)}`.trim() };
};

const stamp = (at: number): string => {
  const two = (n: number): string => String(n).padStart(2, '0');
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
};

/** Named the way their system does it, unless they give it a name. */
async function keep(
  { desk }: Worker,
  canvas: HTMLCanvasElement,
  name: string | undefined,
  alt: string
): Promise<DeskFile> {
  const { bytes: data, mime } = await fileOf(canvas);
  const ending = mime.replace('image/', '').replace('jpeg', 'jpg');
  const own = `Screenshot from ${stamp(clock.now())}`;
  const base = (name?.trim() || `Pictures/${own}`).replace(/\.(?:png|jpe?g|webp|gif)$/i, '');
  const file = await desk.save(`${base}.${ending}`, data, mime);
  return { ...file, width: canvas.width, height: canvas.height, alt };
}

/* ---------------------------------------------------- screenshot -------------------------------------------------- */

const SHOT = z.object({
  of: z
    .string()
    .describe(
      'address of a page; "terminal" for your own terminal window; or the path of a picture on your computer'
    ),
  on: z
    .enum(['computer', 'phone'])
    .optional()
    .describe('which of your devices shows the page. Default: computer'),
  part: z
    .enum(['window', 'page', 'part'])
    .optional()
    .describe(
      'window: with the browser around it. page: without it. part: only the block with the words in `at`. Default: page'
    ),
  at: z.string().optional().describe('words or a heading to scroll to, exactly as they stand there'),
  lines: z.number().optional().describe('terminal only: just so many lines, without the window'),
  as: z.string().optional().describe('file name, if it matters')
});

const screenshot: Tool<z.infer<typeof SHOT>> = {
  name: 'screenshot',
  what: 'Takes a screenshot of a web page the way you see it, of your terminal window, or of a picture on your computer. You see it, and it is saved as a file you can attach. Use it to show somebody what is really there.',
  input: SHOT,
  async run({ of, on = 'computer', part = 'page', at, lines, as }, worker, signal) {
    const target = of.trim();
    if (/^(?:my |the )?(?:terminal|console|shell)(?: window)?$/i.test(target))
      return shootTerminal({ at, lines, as }, worker);
    if (await worker.desk.file(target).catch(() => null)) return see(target, worker);
    const url = addressOf(target);
    try {
      const words = at?.trim();
      const { canvas, found } = await photograph(
        viewOf(worker, url, on),
        { part: part === 'part' && !words ? 'page' : part, at: words },
        signal
      );
      const file = await keep(worker, canvas, as, `Screenshot of ${url}`);
      return {
        text: `Saved as ${file.path} (${canvas.width}x${canvas.height}, ${bytes(file.sizeBytes)}). Nobody else has it yet.${found ? '' : ` "${words}" is not on that page, so this is the top of it.`}`,
        sights: seenIn(canvas, `Your screenshot of ${url}`),
        files: [file],
        did: `took a screenshot of ${url} (${file.name})`,
        minutes: 1
      };
    } catch (error) {
      return failure(error, 'No screenshot: the page did not open.');
    }
  }
};

async function shootTerminal(
  { at, lines, as }: { at?: string; lines?: number; as?: string },
  worker: Worker
): Promise<ToolResult> {
  const run = worker.desk.screen();
  // Between two commands the prompt stands there again.
  const prompt = run.match(/^.*?@.*?:.*?[$#](?:\x1b\[[\d;]*m)* /gm)?.at(-1) ?? '';
  const screen = run.endsWith('\n') ? run + prompt : run;
  if (!screen.trim())
    return { failed: true, text: 'Your terminal window is empty: nothing has been run in it yet.' };
  try {
    const { canvas, found } = await paintTerminal(screen, deviceOf(worker.actor), {
      at,
      lines: lines && Math.min(Math.max(Math.round(lines), 1), 200),
      title: titleOf(screen)
    });
    const file = await keep(worker, canvas, as, 'Screenshot of a terminal');
    return {
      text: `Saved as ${file.path} (${canvas.width}x${canvas.height}, ${bytes(file.sizeBytes)}). Nobody else has it yet.${found ? '' : ` "${at}" is not in the terminal, so these are the last lines.`}`,
      sights: seenIn(canvas, 'Your screenshot of the terminal'),
      files: [file],
      did: `took a screenshot of their terminal (${file.name})`,
      minutes: 1
    };
  } catch (error) {
    return failure(error, 'No screenshot of the terminal.');
  }
}

/** 'maya@studio: ~/demo', from the last prompt in the window. */
function titleOf(screen: string): string {
  const plain = screen.replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[A-Za-z]/g, '');
  const prompts = [...plain.matchAll(/^(?:\([^)]*\) )?([\w.-]+@[\w.-]+):([^\n$#%]*)[$#%]/gm)];
  const last = prompts[prompts.length - 1];
  return last ? `${last[1]}: ${last[2].trim() || '~'}` : 'bash';
}

/* ------------------------------------------------- opening a page ------------------------------------------------- */

const OPEN = z.object({
  address: z.string().describe('an address, or words to search the web for'),
  look: z
    .boolean()
    .optional()
    .describe('also see what it looks like (costs more; for layout, pictures and charts)'),
  at: z.string().optional().describe('with look: words to scroll to'),
  from: z.number().optional().describe('to go on reading a long page: the position the last answer named')
});

const openPage: Tool<z.infer<typeof OPEN>> = {
  name: 'open_page',
  what: 'Opens a page in your browser, or searches the web, and gives you what stands there: text, links, pictures. You are signed in as yourself, so you see what you may see.',
  input: OPEN,
  async run({ address, look, at, from = 0 }, worker, signal) {
    const url = addressOf(address);
    try {
      const view = viewOf(worker, url, 'computer');
      const seen = look
        ? await readAndSee(view, at?.trim() || undefined, signal)
        : { reading: await readPage(view, signal) };
      const { title, text, links, pictures } = seen.reading;
      const start = Math.max(0, Math.floor(from));
      const part = text.slice(start, start + PAGE_TEXT);
      const rest = text.length - start - part.length;
      const named = links.filter(({ text: words }, i) => i < 400 && part.includes(words)).slice(0, 40);
      return {
        text: [
          `${title || url}\n${url}`,
          part || 'The page is empty.',
          rest > 0 && `[${rest} more characters: open it again with from: ${start + part.length}]`,
          named.length && `Links:\n${named.map((link) => `- ${link.text}: ${link.url}`).join('\n')}`,
          pictures.length &&
            `Pictures:\n${pictures
              .filter(({ url: source }) => /^https:/.test(source))
              .slice(0, 12)
              .map(
                (one, i) => `${i + 1}. ${one.alt || 'no description'} (${one.width}x${one.height}) ${one.url}`
              )
              .join('\n')}`
        ]
          .filter(Boolean)
          .join('\n\n'),
        ...('canvas' in seen && { sights: seenIn(seen.canvas, `${url} on your screen`) }),
        minutes: 2
      };
    } catch (error) {
      return failure(error, 'The page did not open.');
    }
  }
};

/* ----------------------------------------------------- pictures --------------------------------------------------- */

const LOOK = z.object({ picture: z.string().describe('path on your computer, or address of a picture') });
const lookTool: Tool<z.infer<typeof LOOK>> = {
  name: 'look_at_picture',
  what: 'Shows you a picture: one on your computer, one somebody sent, one in a repository or on the web.',
  input: LOOK,
  run: ({ picture }, worker) => see(picture.trim(), worker)
};

async function see(picture: string, { desk }: Worker): Promise<ToolResult> {
  const file = /^(?:vfs|https?|data):/i.test(picture) ? null : await desk.file(picture).catch(() => null);
  const url = file?.url ?? picture;
  if (!file && !/^(?:https?:|data:image\/)/i.test(url) && !parseVfsUrl(url))
    return { failed: true, text: `${picture}: No such file or directory` };
  if (file && !/^image\//.test(file.mime))
    return { failed: true, text: `${file.path} is ${file.mime}, not a picture.` };
  const seen = await lookAt(url, file?.name ?? 'The picture').catch(() => null);
  return seen
    ? {
        text: `${file?.path ?? url.slice(0, 200)}${file ? ` (${bytes(file.sizeBytes)})` : ''}`,
        sights: seen.sights,
        minutes: 1
      }
    : { failed: true, text: `${url.slice(0, 200)} could not be opened as a picture.` };
}

const FIND = z.object({
  words: z.string().describe('what the picture should show, a few plain words'),
  dataset: z
    .string()
    .optional()
    .describe('only pictures of this dataset, model or Space on Hugging Face: owner/name')
});
const findTool: Tool<z.infer<typeof FIND>> = {
  name: 'find_pictures',
  what: 'Searches real pictures you may use (Wikimedia Commons and other free archives), or lists the pictures of a dataset or model on Hugging Face. You see small versions with numbers and get their addresses, licences and sources; save_picture saves one.',
  input: FIND,
  async run({ words, dataset }) {
    const found = await findPictures(words, dataset?.trim());
    if (typeof found === 'string') return { failed: true, text: found };
    return {
      text: found
        .map(
          ({ title, width, height, credit, sourceUrl, url }, i) =>
            `${i + 1}. ${title}${width ? ` (${width}x${height})` : ''}\n   ${url}\n   ${credit}${sourceUrl === url ? '' : `. Source: ${sourceUrl}`}`
        )
        .join('\n'),
      sights: await contactSheet(found.map(({ thumbUrl }) => thumbUrl)).catch(() => []),
      minutes: 3
    };
  }
};

const SAVE = z.object({
  address: z.string().describe('address of the picture'),
  as: z.string().optional().describe('path or file name on your computer. Default: Downloads')
});
const saveTool: Tool<z.infer<typeof SAVE>> = {
  name: 'save_picture',
  what: 'Downloads a picture from the web to your computer and tells you its source and licence. You see it.',
  input: SAVE,
  async run({ address, as }, { desk }) {
    const file = await pictureFile(address.trim());
    if (typeof file === 'string') return { failed: true, text: file };
    const ending = file.mime.replace('image/', '').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
    const wanted = as?.trim() || `Downloads/${file.name}`;
    const path = /\.\w{2,5}$/.test(wanted) ? wanted : `${wanted}.${ending}`;
    const saved = await desk.save(path, file.bytes, file.mime);
    const seen = await lookAt(saved.url, saved.name).catch(() => null);
    return {
      text: `Saved as ${saved.path} (${bytes(saved.sizeBytes)}).${file.credit ? `\n${file.credit}` : '\nNo licence is stated for it.'}`,
      files: [
        {
          ...saved,
          ...(seen && { width: seen.width, height: seen.height }),
          ...(file.title && { alt: file.title })
        }
      ],
      sights: seen?.sights,
      minutes: 1
    };
  }
};

const DRAW = z.object({
  brief: z
    .string()
    .describe(
      'what it is for and what has to be in it: kind of picture, words, every number and name that may appear. Numbers have to come from a file or page you have read'
    ),
  data: z.string().optional().describe('path of a file with the numbers for a chart (CSV, JSON, log)'),
  from: z
    .array(z.string())
    .optional()
    .describe('paths of pictures on your computer to change or to use in it'),
  size: z.string().optional().describe('width x height in pixels, "1200x400"'),
  as: z.string().describe('file name, "banner.png"')
});
const drawTool: Tool<z.infer<typeof DRAW>> = {
  name: 'make_picture',
  what: 'Makes or changes a picture in a graphics program: a banner for a model card, a thumbnail, a logo, a diagram, a chart of real numbers. You see the result, and it is saved on your computer.',
  input: DRAW,
  async run({ brief, data, from = [], size, as }, worker, signal) {
    const { desk, actor } = worker;
    const missing: string[] = [];
    let numbers = '';
    if (data) {
      const text = await desk.readText(data).catch(() => null);
      if (text === null) return { failed: true, text: `${data}: No such file or directory` };
      numbers = `\n\nThe numbers, from ${data}. Use exactly these:\n${text.length > 6000 ? `${text.slice(0, 4000)}\n…\n${text.slice(-1800)}` : text}`;
    }
    const pictures: { item: Pick<MediaItem, 'kind' | 'url'>; what: string }[] = [];
    for (const path of from.slice(0, 4)) {
      const file = await desk.file(path).catch(() => null);
      if (file && /^image\//.test(file.mime))
        pictures.push({ item: { kind: 'image', url: file.url }, what: file.name });
      else missing.push(path);
    }
    if (missing.length)
      return { failed: true, text: `${missing.join(', ')}: no such picture on your computer.` };
    const [, width, height] = /^\s*(\d{2,4})\s*[x×*]\s*(\d{2,4})/i.exec(size ?? '') ?? [];
    try {
      const made = await draw({
        brief: `${brief}${numbers}`,
        // Real accounts are drawn for in their own look; everybody else has only what they say here.
        ...(actor.real && { by: actor }),
        ...(pictures.length && { from: pictures }),
        ...(width && { width: Math.min(Number(width), 2400), height: Math.min(Number(height), 2400) }),
        care: 'quick',
        task: 'hands.draw',
        signal
      });
      const picture = made && (await load(made, 2400));
      if (!made || !picture) return { failed: true, text: 'Nothing usable came out of it.' };
      const file = await keep(worker, picture.canvas, as, made.alt ?? brief.slice(0, 200));
      return {
        text: `Saved as ${file.path} (${file.width}x${file.height}, ${bytes(file.sizeBytes)}).`,
        files: [file],
        sights: seenIn(picture.canvas, file.name),
        did: `made the picture ${file.name}: ${brief.replace(/\s+/g, ' ').slice(0, 120)}`,
        minutes: 12
      };
    } catch (error) {
      return failure(error, 'The picture did not get done.');
    }
  }
};

export const eyesTools = (): Tool[] => [screenshot, openPage, lookTool, findTool, saveTool, drawTool];
