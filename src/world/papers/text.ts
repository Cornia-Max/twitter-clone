import { FROM_WINDOWS } from './print';

/** Gets the words out of a PDF: at once for the ones this world prints, with the library of the viewer for all others. */

const HOME = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.296';

const latin = (bytes: Uint8Array): string => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 32_768)
    text += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  return text;
};

const unescaped = (text: string): string =>
  text
    .replace(/\\(\d{1,3}|[\s\S])/g, (_, code: string) =>
      /^\d/.test(code)
        ? String.fromCharCode(parseInt(code, 8))
        : ({ n: '\n', r: '\r', t: '\t' }[code] ?? code)
    )
    .replace(/[\u0080-\u009f]/g, (char) => FROM_WINDOWS.get(char.charCodeAt(0)) ?? char);

/** One text object is one line; two at the same height are cells of one row. */
function plainText(file: string): string {
  const lines: { y: string; text: string }[] = [];
  for (const [, block] of file.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
    const place = /(-?[\d.]+)\s+(-?[\d.]+)\s+T[dm]\b/.exec(block);
    const text = [...block.matchAll(/\(((?:\\[\s\S]|[^\\()])*)\)\s*Tj/g)]
      .map(([, s]) => unescaped(s))
      .join('');
    if (!text.trim()) continue;
    const y = place?.[2] ?? '';
    const last = lines.at(-1);
    if (last && last.y === y && y) last.text += `  ${text.trim()}`;
    else lines.push({ y, text: text.trim() });
  }
  return lines.map(({ text }) => text).join('\n');
}

interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (options: { data: Uint8Array; isEvalSupported: boolean }) => {
    promise: Promise<{
      numPages: number;
      getPage: (
        n: number
      ) => Promise<{ getTextContent: () => Promise<{ items: { str?: string; hasEOL?: boolean }[] }> }>;
    }>;
    destroy: () => Promise<void>;
  };
}

async function withLibrary(bytes: Uint8Array): Promise<string> {
  const js = (await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ `${HOME}/legacy/build/pdf.min.mjs`
  )) as PdfJs;
  js.GlobalWorkerOptions.workerSrc = `${HOME}/legacy/build/pdf.worker.min.mjs`;
  const task = js.getDocument({ data: bytes.slice(), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    let text = '';
    for (let page = 1; page <= Math.min(pdf.numPages, 12); page++) {
      const { items } = await (await pdf.getPage(page)).getTextContent();
      text += `${items.map(({ str = '', hasEOL }) => str + (hasEOL ? '\n' : ' ')).join('')}\n`;
    }
    return text;
  } finally {
    void task.destroy();
  }
}

export async function pdfText(bytes: Uint8Array): Promise<string> {
  const quick = plainText(latin(bytes));
  if (quick.length > 20) return quick;
  return typeof window === 'undefined' ? quick : withLibrary(bytes).catch(() => quick);
}

/**
 * The words as the people of this world see them: the line that tells the player it is a simulation is for the player
 * alone. They would take the paper for a joke.
 */
export const inWorld = (text: string): string =>
  text
    .split('\n')
    .filter(
      (line) =>
        !/mirrorworld|^\s*simulated( paper)?\s*$|simulated (bank )?document|not a document of the real|made inside a game|worth nothing outside|^\s*(the real )?organisation\.?\s*$|has no legal effect|not an identity document|^\s*(was not )?issued by any authority|^\d+ \/ \d+$/i.test(
          line
        )
    )
    .join('\n')
    .trim();
