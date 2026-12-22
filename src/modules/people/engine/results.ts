import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { tryService } from '@/kernel/services';
import { basename, vfs } from '@/kernel/vfs';
import { actorCard } from '@/world/actors';
import { agreements } from '@/world/agreements';
import { parseVfsUrl } from '@/ui/media-url';
import { worldBrief } from '@/world/brief';
import { clean, CleaningStep, describeTable, readTable, sayReport, writeTable } from './cleaning';
import { publicFacts, trueNumbers } from './facts';
import { saveFiles } from './papers';
import { work } from './state';
import { answerMail } from './support';
import type { Actor } from '@/contracts/actors';
import type { Employee } from '@/contracts/company';
import type { Ms } from '@/contracts/common';
import type { WorkItem } from '@/contracts/workforce';

export interface Job {
  employee: Employee;
  actor: Actor;
  item: WorkItem;
  quality: number;
  at: Ms;
}
export interface Delivery {
  report: string;
  files: { name: string; url: string }[];
}

/** What good work looks like in each trade, and which files it consists of. */
const TRADES: Record<string, string> = {
  'ml-research':
    'A training or evaluation plan with concrete numbers and the reason for each (learning rate, batch size, schedule, rank, data mix, what to measure, when to stop). When it is about training, one file is a config that runs as it is (.yaml or .py). Sources are named only when they exist.',
  data: 'Scripts that run (.py, .sql), a schema, or a written analysis of the data they were given. They never claim to have looked at data that is not in front of them.',
  infra:
    'Scripts and configuration that run (.sh, .yaml, Dockerfile), a runbook, or a cost comparison with the assumptions written down.',
  backend: 'Working code in the language that fits, with the few lines on how to run it.',
  frontend: 'A complete page or component (.html with its styles inside, .tsx) that can be opened as it is.',
  design:
    'Finished SVG artwork (.svg, with a viewBox, no scripts, no external files): a logo as a real mark with clean geometry, or a layout. Two variants when a logo was asked for.',
  sales:
    'A list of the kinds of customers worth writing to and why, a call script, or an email sequence ready to send.',
  marketing:
    'Texts ready to publish: posts, a landing page text, a launch plan with dates. Posts for X go into the field posts, each under 280 characters, no hashtags unless the company uses them.',
  support: 'Answers to customers, help articles (.md), and a list of what customers struggle with.',
  legal:
    'A memo (.md): what the text really says, what it means for the company, what is dangerous, what to ask for instead, with the clause quoted. They say where an outside lawyer is needed.',
  finance:
    'A model or table (.csv) and a short memo with the assumptions. Numbers of the company come only from what is given.',
  people: 'A policy, a job description, an onboarding plan (.md).',
  operations: 'A plan, a checklist, a comparison (.md, .csv).'
};

const RESULT = `Somebody on the team has finished a piece of work for their boss. You do the work as they would and write how they hand it over.
quality (0 to 1) decides how good it is. Above 0.75: thoughtful, complete, one thing better than asked. Around 0.5: solid, with a gap they mention. Below 0.35: careless, thin or partly wrong, handed over as if it were fine. Never talk about the quality number.
report: what they write when they hand it over, one to six sentences in their own voice, the way people write in <place>: what it is, what came out, what they are unsure about, what the boss has to decide. The boss gave them more than one thing to do, so it is clear which one this is. Not a summary of the files.
files: the work itself, complete and usable, not described. A change to something in <own_work_before> is that file again, whole, under the same name. None when there is nothing to hand over but words. At most 3 files and 220 lines in all.
Only facts from the prompt and from general knowledge. No invented measurements, customers, results or links: something they could not have measured is a plan or an estimate and called that.`;

const Result = z.object({
  report: z.string(),
  files: z.array(z.object({ name: z.string(), content: z.string() })),
  posts: z.array(z.string()).describe('posts for X that wait for approval; empty when it is not about posts')
});

export async function deliver(job: Job): Promise<Delivery> {
  const { item } = job;
  if (item.skill === 'support') {
    const answered = await answerMail(job);
    if (answered) return answered;
  }
  const file = item.skill === 'data' || item.skill === 'ml-research' ? await fileMentioned(item) : null;
  if (
    file &&
    /clean|dedup|prepare|filter|fix|normali[sz]e|remove|tidy/i.test(`${item.title} ${item.detail}`)
  ) {
    const cleaned = await cleanFile(job, file);
    if (cleaned) return cleaned;
  }
  const { report, files, posts } = await brain.json({
    task: `people.work.${item.skill}`,
    lane: 'react',
    effort: job.quality > 0.6 ? 'medium' : 'low',
    system: RESULT,
    prompt: `${opening(job)}\n${await material(item, file)}`,
    schema: Result,
    maxTokens: 7000
  });
  const saved = await saveFiles(folderOf(job), files);
  const links = posts
    .map((text) => text.trim())
    .filter((text) => text.length > 0 && text.length <= 280)
    .slice(0, 4)
    .map((text) => `"${text}"\nPost it: https://x.com/compose/post?text=${encodeURIComponent(text)}`);
  return { report: [report.trim(), ...links].join('\n\n'), files: saved };
}

const folderOf = ({ actor, item }: Job): string => `${actor.name}/${item.title.slice(0, 60)}`;

export const opening = ({ employee, actor, item, quality }: Job): string => {
  const room = tryService('teamRoom')?.roomFor(employee.id, item.skill);
  return [
    worldBrief({ insider: true, news: 1 }),
    `<person>\n${actorCard(actor)}\n${employee.title}, ${employee.department}\n</person>`,
    `<trade>\n${TRADES[item.skill] ?? TRADES.operations}\n</trade>`,
    `<task>\n${oneLine(item.title)}\n${quoted(item.detail)}\n</task>`,
    `<place>${room ? `${room} in the chat of the team, where the others read along` : 'a mail to the boss'}</place>`,
    `<quality>${quality.toFixed(2)}</quality>`
  ].join('\n');
};

/** What such a person would have in front of them: the file, the contracts, the books. */
async function material(item: WorkItem, file: DataFile | null): Promise<string> {
  const parts = [`<company>\n${publicFacts()}\n</company>`, await handedInBefore(item)];
  const chat = tryService('teamRoom')?.lately(14);
  if (chat) parts.push(`<chat>\n${quoted(chat)}\n</chat>`);
  if (['finance', 'operations', 'sales', 'marketing', 'people', 'legal'].includes(item.skill))
    parts.push(`<books>\n${trueNumbers()}\n</books>`);
  if (file) {
    const content = await vfs.readText(file.volume, file.path).catch(() => '');
    let view = content.slice(0, 5000);
    try {
      view = describeTable(readTable(file.path, content));
    } catch {
      // Not a table after all: they read the beginning of it.
    }
    parts.push(`<file name="${basename(file.path)}">\n${quoted(view)}\n</file>`);
  }
  if (item.skill === 'legal') {
    const waiting = Object.values(agreements.get().items)
      .filter(({ status }) => status === 'offered' || status === 'signed')
      .sort((a, b) => b.offeredAt - a.offeredAt);
    const words = `${item.title} ${item.detail}`.toLowerCase();
    const meant =
      waiting.find(
        (a) => words.includes(a.counterpartyName.toLowerCase()) || words.includes(a.title.toLowerCase())
      ) ?? waiting.find(({ status }) => status === 'offered');
    if (meant)
      parts.push(
        `<contract with="${oneLine(meant.counterpartyName)}" status="${meant.status}">\n${quoted(meant.text.slice(0, 14_000))}\n</contract>`
      );
  }
  return parts.filter(Boolean).join('\n');
}

/** Their own work of the last weeks lies there: what is asked for now may be a change to it. */
async function handedInBefore({ id, employeeId }: WorkItem): Promise<string> {
  const before = work
    .get()
    .items.filter((w) => w.employeeId === employeeId && w.id !== id && w.status === 'done')
    .sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
    .slice(0, 3);
  let room = 9000;
  const parts: string[] = [];
  for (const { title, result, files } of before) {
    parts.push(`"${oneLine(title)}": ${oneLine(result ?? '').slice(0, 300)}`);
    for (const { name, url } of files ?? []) {
      const at = parseVfsUrl(url);
      if (!at || !/\.(?:md|txt|csv|html|svg|py|sql|ya?ml|json|sh|tsx?)$/i.test(name)) continue;
      const text = await vfs.readText(at.volume, at.path).catch(() => '');
      if (!text || text.length > room) continue;
      room -= text.length;
      parts.push(`<file name="${name}">\n${quoted(text)}\n</file>`);
    }
  }
  return parts.length ? `<own_work_before>\n${parts.join('\n')}\n</own_work_before>` : '';
}

/* ------------------------------------------------------- data ----------------------------------------------------- */

interface DataFile {
  volume: string;
  path: string;
}

/** A file the task talks about: a path, or a name that exists in the player's Drive or on the phone. */
async function fileMentioned({ title, detail }: WorkItem): Promise<DataFile | null> {
  const names = [
    ...`${title}\n${detail}`.matchAll(/[\w./ -]*?([\w.-]+\.(?:jsonl|ndjson|json|csv|tsv|txt))\b/gi)
  ].map((match) => match[1].toLowerCase());
  if (!names.length) return null;
  for (const volume of ['drive', 'phone'])
    for (const { path, type } of await vfs.tree(volume, '/').catch(() => []))
      if (type === 'file' && names.includes(basename(path).toLowerCase())) return { volume, path };
  return null;
}

const CLEANING = `A data engineer cleans a file. They look at what is in it and decide on the steps; a program carries them out in order, exactly as given, and counts. Choose only steps the data calls for. Regular expressions are JavaScript. A careless person (quality below 0.4) forgets an obvious problem or removes too much; a good one also thinks of private data (email addresses, phone numbers) and near-empty rows.`;

async function cleanFile(job: Job, file: DataFile): Promise<Delivery | null> {
  const content = await vfs.readText(file.volume, file.path);
  let table;
  try {
    table = readTable(file.path, content);
  } catch {
    return null;
  }
  const { steps } = await brain.json({
    task: 'people.cleaning',
    lane: 'react',
    system: CLEANING,
    prompt: `${opening(job)}\n<file name="${basename(file.path)}">\n${quoted(describeTable(table))}\n</file>`,
    schema: z.object({ steps: z.array(CleaningStep).describe('1 to 8, in order') }),
    maxTokens: 1200
  });
  const { table: result, report } = clean(table, steps);
  const name = basename(file.path).replace(/(\.\w+)$/, '.clean$1');
  const saved = await saveFiles(folderOf(job), [{ name, content: writeTable(result) }]);
  const text = await brain.text({
    task: 'people.cleaning.report',
    lane: 'react',
    system: `A data engineer tells the boss what they did with a file, 2 to 5 sentences in their own voice, with the real counts given to them and nothing invented. They mention what somebody should look at before using it.`,
    prompt: `<person>\n${actorCard(job.actor)}\n</person>\n<file>${basename(file.path)}, saved as ${name}</file>\n<what_happened>\n${sayReport(report)}${table.broken ? `\n${table.broken} lines could not be read and were left out` : ''}\n</what_happened>`,
    maxTokens: 400
  });
  return { report: text.trim(), files: saved };
}
