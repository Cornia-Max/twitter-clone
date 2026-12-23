import { oneLine, quoted } from '@/brain/quote';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { bytes as size } from '@/ui/format';
import { parseVfsUrl } from '@/ui/media-url';
import { describeCompany, isAbroad } from '@/world/companies';
import { look, shown } from '@/world/pictures';
import { companies } from '@/world/company';
import { longDay, signerOf } from './facts';
import { issuedCopies } from './make';
import { organisations } from './organisation';
import { whatAFileIsWorth } from '../story/check';
import { unmarked } from '../story/marks';
import { cabinet } from './state';
import { inWorld, pdfText } from './text';
import type { Company } from '@/contracts/company';

/** What somebody sees who opens the files they were sent, and what they learn when they check them. */

export interface Sent {
  name: string;
  mime: string;
  sizeBytes: number;
  url: string;
}

const READABLE = /^text\/|json|csv|xml|javascript|markdown|yaml|x-python|x-sh/;
const LARGE = 12_000_000;

/** The same thread is read again with every answer: nobody opens the same PDF twice. */
const opened = new Map<string, string>();

async function dataOf(url: string): Promise<Uint8Array | null> {
  const place = parseVfsUrl(url);
  if (place) return vfs.read(place.volume, place.path).catch(() => null);
  if (!url.startsWith('data:')) return null;
  const comma = url.indexOf(',');
  const body = url.slice(comma + 1);
  return /;base64$/i.test(url.slice(0, comma))
    ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
    : new TextEncoder().encode(decodeURIComponent(body));
}

/** The words in a file. Empty when there is nothing to read. */
export async function wordsIn(file: Sent): Promise<string> {
  const key = `${file.url.length}:${hash(file.url)}:${file.sizeBytes}`;
  const known = opened.get(key);
  if (known !== undefined) return known;
  let text = '';
  if (file.sizeBytes < LARGE)
    if (file.mime === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      const data = await dataOf(file.url);
      text = data ? inWorld(await pdfText(data).catch(() => '')) : '';
    } else if (READABLE.test(file.mime) && file.sizeBytes < 400_000) {
      const data = await dataOf(file.url);
      // The marks are for whoever sees the file outside of the game.
      text = data ? unmarked(new TextDecoder().decode(data)) : '';
    } else if (file.mime.startsWith('image/')) {
      const picture = {
        kind: file.mime === 'image/gif' ? ('gif' as const) : ('image' as const),
        url: file.url
      };
      await look([picture]);
      const shows = shown(picture);
      // Looked at when Claude has time again: not remembered as empty.
      if (!shows) return '';
      return shows.startsWith('usually sent') ? `It is ${shows}` : `It shows: ${shows}`;
    }
  if (opened.size > 80) opened.delete(opened.keys().next().value!);
  opened.set(key, text);
  return text;
}

/**
 * Files as somebody who opened them knows them. `each` is for one file, `all` for everything together: what comes first
 * is read in full, the rest shorter.
 */
export async function readFiles(
  files: Sent[],
  { each = 2600, all = 14_000 }: { each?: number; all?: number } = {}
): Promise<string> {
  const lines: string[] = [];
  let left = all;
  for (const file of files.slice(0, 14)) {
    const head = `[Attachment: ${oneLine(file.name)}, ${file.mime}, ${size(file.sizeBytes)}]`;
    const text = (await wordsIn(file)).trim();
    if (!text) {
      lines.push(`${head} It could not be opened, only its name is known.`);
      continue;
    }
    const most = Math.max(200, Math.min(each, left));
    left -= Math.min(most, text.length);
    lines.push(
      `${head}\n<file name="${oneLine(file.name).replace(/"/g, "'")}">\n${quoted(text.slice(0, most))}${text.length > most ? '\n[...]' : ''}\n</file>`
    );
  }
  if (files.length > 14) lines.push(`and ${files.length - 14} more files`);
  return lines.join('\n');
}

/* ------------------------------------------------- checking ------------------------------------------------------- */

const linesOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 2);

/** How much of one text stands in the other, 0..1. */
const overlap = (a: string[], b: string[]): number => {
  const there = new Set(b);
  return a.length ? a.filter((line) => there.has(line)).length / a.length : 0;
};

const OFFICIAL =
  /certificate of (formation|incorporation|good standing|insurance|liability|status)|state of delaware|internal revenue|bank reference|proof of funds|department of|licen[cs]e no|policy no|apostille|auditor'?s report/i;

const SUBSTITUTE = /substitute (?:for )?form w-(?:8|9)/i;

function registerLine(company: Company): string {
  const register = tryService('register');
  const agent = register?.registeredAgent(company.id);
  return `${company.legalName}: ${isAbroad(company) ? describeCompany(company) : `${company.type}, Delaware`}, ${company.status}${company.incorporatedAt ? `, on file since ${longDay(company.incorporatedAt)}` : ''}${company.fileNumber ? `, file number ${company.fileNumber}` : ''}${agent ? `, registered agent ${agent}` : ''}`;
}

/**
 * What a careful reader finds out with one look into the public register and one call to the issuer. Facts, no verdict:
 * whoever reads decides what they make of it.
 */
export async function checkFiles(files: Sent[]): Promise<string> {
  const read = await Promise.all(
    files.slice(0, 14).map(async (file) => ({ name: file.name, url: file.url, text: await wordsIn(file) }))
  );
  return [await checkPapers(files), whatAFileIsWorth(read)].filter(Boolean).join('\n');
}

async function checkPapers(files: Sent[]): Promise<string> {
  const papers: { name: string; text: string; own: boolean }[] = [];
  const printed = new Set(
    Object.values(cabinet.get().items)
      .filter(({ issuer }) => !issuer)
      .map(({ sizeBytes }) => sizeBytes)
  );
  for (const file of files.slice(0, 14)) {
    if (file.mime !== 'application/pdf' && !/\.pdf$/i.test(file.name)) continue;
    const text = await wordsIn(file);
    if (text) papers.push({ name: file.name, text, own: printed.has(file.sizeBytes) });
  }
  if (!papers.length) return '';
  const said = papers.map(({ text }) => text.toLowerCase()).join('\n');
  const named = Object.values(companies.get().items).filter(
    ({ legalName, fileNumber }) =>
      said.includes(legalName.toLowerCase()) || (!!fileNumber && said.includes(fileNumber.toLowerCase()))
  );
  const run = organisations().filter(({ name }) => said.includes(name.toLowerCase()));
  const lines = [
    ...named.map((company) => `Register of companies: ${registerLine(company)}`),
    ...run.map(
      (one) =>
        `Register of companies: ${one.name} is on file and active, file number ${one.fileNumber}. Its officers and the authority of ${signerOf(one).name}, ${signerOf(one).title}, are confirmed by its head office.`
    )
  ];
  if (!named.length && !run.length && OFFICIAL.test(said))
    lines.push('Register of companies: no company of the name on these papers is on file.');
  const copies = (await Promise.all(named.map(issuedCopies))).flat();
  for (const { name, text, own } of papers) {
    // The tax office lets everybody print the form themselves. Clerks do not know that and send it back for ever.
    if (SUBSTITUTE.test(text) && (own || run.length || named.length))
      lines.push(
        `${name}: a signed substitute form, complete. The tax office accepts it as the form itself, and so does every bank, vendor file and accounts department. Nothing has to be sent again.`
      );
    if (own) continue;
    const mine = linesOf(text);
    const best = copies
      .map((copy) => ({ copy, share: overlap(mine, linesOf(copy.text)) }))
      .sort((a, b) => b.share - a.share)[0];
    if (best && best.share > 0.45) {
      const theirs = linesOf(best.copy.text);
      const wrong = mine.filter((line) => !theirs.includes(line)).slice(0, 4);
      const right = theirs.filter((line) => !mine.includes(line)).slice(0, 4);
      lines.push(
        wrong.length || right.length
          ? `${name}: ${best.copy.issuer} has this document on file, but it reads differently there. Here: "${wrong.join(' / ')}". On file: "${right.join(' / ')}".`
          : `${name}: ${best.copy.issuer} has the same document on file.`
      );
    } else if (OFFICIAL.test(text) && !/agreement|bylaws|minutes/i.test(name))
      lines.push(
        `${name}: it looks like an official paper, but whoever is said to have issued it finds no such document.`
      );
  }
  return lines.length
    ? `Whoever takes a minute to check these papers finds:\n${lines.map((line) => `- ${oneLine(line).slice(0, 700)}`).join('\n')}`
    : '';
}
