import { clock } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { isOff, ownPosting } from './pages';
import type { Ms } from '@/contracts/common';

/** A real position on a company's public Greenhouse job board. */
export interface RealJob {
  /** 'gh-anthropic-4461450008' */
  id: string;
  title: string;
  company: string;
  domain: string;
  location: string;
  at: Ms;
  url: string;
}

const BOARDS: Record<string, string> = {
  anthropic: 'anthropic.com',
  scaleai: 'scale.com',
  togetherai: 'together.ai',
  coreweave: 'coreweave.com',
  figma: 'figma.com',
  gleanwork: 'glean.com',
  labelbox: 'labelbox.com',
  discord: 'discord.com',
  gitlab: 'gitlab.com',
  instacart: 'instacart.com'
};
export const BOARD_NAMES = Object.keys(BOARDS);

interface Row {
  id: number;
  title: string;
  company_name?: string;
  absolute_url: string;
  location?: { name?: string };
  first_published?: string;
  updated_at?: string;
}
const address = (board: string, id?: string): string =>
  `https://boards-api.greenhouse.io/v1/boards/${board}/jobs${id ? `/${id}` : ''}`;

export const readBoard = (board: string, body: string): RealJob[] =>
  (JSON.parse(body) as { jobs?: Row[] }).jobs?.map((j) => ({
    id: `gh-${board}-${j.id}`,
    title: j.title.trim(),
    company: j.company_name ?? board,
    domain: BOARDS[board] ?? '',
    location: j.location?.name ?? '',
    at: clock.fromReal(Date.parse(j.first_published ?? j.updated_at ?? '') || 0),
    url: j.absolute_url
  })) ?? [];

const kept = new Map<string, Promise<RealJob[]>>();
export function boardJobs(board: string): Promise<RealJob[]> {
  const known = kept.get(board);
  if (known) return known;
  const asked = mirror.raw(address(board)).then((r) => {
    if (r?.status !== 200) throw new Error(`${board} did not answer`);
    return readBoard(board, r.body);
  });
  kept.set(board, asked);
  asked.catch(() => kept.delete(board));
  return asked;
}

/** The whole advertisement of one position; null when it is gone. */
export async function realJob(
  id: string
): Promise<{ job: RealJob; html: string; text?: string } | null> {
  const own = ownPosting(id);
  if (own) return { job: own, html: '', text: own.text };
  if (isOff(id)) return null;
  const [, board, number] = /^gh-(\w+)-(\d+)$/.exec(id) ?? [];
  if (!board || !BOARDS[board]) return null;
  const answer = await mirror.raw(address(board, number));
  if (!answer) throw new Error('The job board cannot be reached');
  if (answer.status !== 200) return null;
  const row = JSON.parse(answer.body) as Row & { content?: string };
  return { job: readBoard(board, JSON.stringify({ jobs: [row] }))[0], html: row.content ?? '' };
}

/** Every word has to appear somewhere; hits in the title come first. */
export function matching(jobs: RealJob[], words: string): RealJob[] {
  const wanted = words
    .toLowerCase()
    .split(/[^\p{L}\p{N}+#]+/u)
    .filter((w) => w.length > 1);
  if (!wanted.length) return [...jobs].sort((a, b) => b.at - a.at);
  return jobs
    .map((job) => {
      const title = job.title.toLowerCase();
      const rest = `${job.company} ${job.location}`.toLowerCase();
      const hits = wanted.map((w) => (title.includes(w) ? 2 : rest.includes(w) ? 1 : 0));
      return { job, all: hits.every(Boolean), score: hits.reduce<number>((a, b) => a + b, 0) };
    })
    .filter(({ all }) => all)
    .sort((a, b) => b.score - a.score || b.job.at - a.job.at)
    .map(({ job }) => job);
}

const parse = (text: string): Document => new DOMParser().parseFromString(text, 'text/html');

/** The advertisement as Markdown. Greenhouse sends the HTML escaped once. */
export const plainAd = (html: string): string => asMarkdown(parse(html).documentElement.textContent ?? '');

/** Headings, paragraphs, lists. Everything else in the page is dropped. */
export function asMarkdown(html: string): string {
  const page = parse(html);
  const inline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\s+/g, ' ');
    if (!(node instanceof Element) || /^(SCRIPT|STYLE)$/.test(node.tagName)) return '';
    const text = [...node.childNodes].map(inline).join('');
    if (node.tagName === 'BR') return '\n';
    return /^(STRONG|B)$/.test(node.tagName) && text.trim() ? `**${text.trim()}** ` : text;
  };
  const blocks = (root: Element): string[] =>
    [...root.childNodes].flatMap((node) => {
      if (!(node instanceof Element)) return inline(node).trim() || [];
      if (/^H[1-6]$/.test(node.tagName)) return `### ${node.textContent?.replace(/\s+/g, ' ').trim() ?? ''}`;
      if (/^(UL|OL)$/.test(node.tagName))
        return [...node.children].some((li) => li.querySelector('h1,h2,h3,h4,p + p'))
          ? [...node.children].flatMap(blocks)
          : [...node.children].map((li) => `- ${inline(li).replace(/\s+/g, ' ').trim()}`).join('\n');
      if (node.querySelector('p,div,ul,ol,h1,h2,h3,h4')) return blocks(node);
      return inline(node).trim() || [];
    });
  return blocks(page.body).join('\n\n');
}
