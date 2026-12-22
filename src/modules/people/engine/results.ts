import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { basename, vfs } from '@/kernel/vfs';
import { actorCard } from '@/world/actors';
import { agreements } from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { mail, sendEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { clean, CleaningStep, describeTable, readTable, sayReport, writeTable } from './cleaning';
import { publicFacts, trueNumbers } from './facts';
import { saveFiles } from './papers';
import type { Actor } from '@/contracts/actors';
import type { Email } from '@/contracts/comms';
import type { Employee } from '@/contracts/company';
import type { Ms } from '@/contracts/common';
import type { WorkItem } from '@/contracts/workforce';

interface Job {
  employee: Employee;
  actor: Actor;
  item: WorkItem;
  quality: number;
  at: Ms;
}
interface Delivery {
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
report: what they write to the boss, 2 to 7 sentences in their own voice: what they did, what came out, what the boss has to decide or do next. Not a summary of the files.
files: the work itself, complete and usable, not described. None when there is nothing to hand over but words. At most 3 files and 220 lines in all.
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

const opening = ({ employee, actor, item, quality }: Job): string =>
  [
    worldBrief({ insider: true, news: 1 }),
    `<person>\n${actorCard(actor)}\n${employee.title}, ${employee.department}\n</person>`,
    `<trade>\n${TRADES[item.skill] ?? TRADES.operations}\n</trade>`,
    `<task>\n${oneLine(item.title)}\n${quoted(item.detail)}\n</task>`,
    `<quality>${quality.toFixed(2)}</quality>`
  ].join('\n');

/** What such a person would have in front of them: the file, the contracts, the books. */
async function material(item: WorkItem, file: DataFile | null): Promise<string> {
  const parts = [`<company>\n${publicFacts()}\n</company>`];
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
  return parts.join('\n');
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

/* ------------------------------------------------------ support --------------------------------------------------- */

const SUPPORT = `Somebody from the team answers mail that customers and others wrote to the company. Each answer is finished and ready to send, in the voice of a small company's support: it deals with what was asked, promises nothing the company has not decided, and says honestly when something is not possible or has to be checked by the founder.
skip a mail that only the founder can answer (investors, press, legal, job offers, friends) or that needs no answer; say in the report which ones and why.`;

const waitingMail = (): Email[] => {
  const all = mail.get().items;
  const domain = currentCompany()?.domain;
  return all
    .filter(
      (m) =>
        m.folder === 'inbox' &&
        clock.now() - m.at < 14 * DAY &&
        (m.provenance === 'fictional' ||
          (!!domain && m.to.some(({ email }) => email.endsWith(`@${domain}`)))) &&
        m.category !== 'promotions' &&
        !all.some((o) => o.threadId === m.threadId && o.at > m.at)
    )
    .slice(0, 8);
};

async function answerMail(job: Job): Promise<Delivery | null> {
  const { item, actor } = job;
  if (!/mail|inbox|customer|ticket|answer|repl/i.test(`${item.title} ${item.detail}`)) return null;
  const team = new Set(
    mail
      .get()
      .items.filter((m) => m.from.email === actor.handles.email)
      .map(({ id }) => id)
  );
  const waiting = waitingMail().filter(({ id }) => !team.has(id));
  if (!waiting.length) return null;
  const refs = waiting.map((_, i) => `m${i + 1}`) as [string, ...string[]];
  const { report, answers } = await brain.json({
    task: 'people.support',
    lane: 'react',
    system: SUPPORT,
    prompt: [
      opening(job),
      `<company>\n${publicFacts()}\n</company>`,
      ...waiting.map(
        (m, i) =>
          `<${refs[i]} from="${oneLine(m.from.name)}" subject="${oneLine(m.subject)}">\n${quoted(m.text.slice(0, 1500))}\n</${refs[i]}>`
      )
    ].join('\n'),
    schema: z.object({
      answers: z.array(z.object({ ref: z.enum(refs), text: z.string() })),
      report: z
        .string()
        .describe('to the boss, 2 to 5 sentences: what was in the inbox, what they answered, what is left')
    }),
    maxTokens: 3500
  });
  const signature = `${actor.name}\n${currentCompany()?.name ?? ''}`.trim();
  for (const { ref, text } of answers) {
    const to = waiting[refs.indexOf(ref)];
    if (to && text.trim())
      sendEmail({
        to: [to.from],
        subject: /^re:/i.test(to.subject) ? to.subject : `Re: ${to.subject}`,
        text: `${text.trim()}\n\n${signature}`,
        threadId: to.threadId
      });
  }
  return { report: report.trim(), files: [] };
}
