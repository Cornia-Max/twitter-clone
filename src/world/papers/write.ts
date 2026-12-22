import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { DAY, MINUTE } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { clock } from '@/kernel/clock';
import { recall } from '@/world/journal';
import { cabinet } from './state';
import { factsOf, longDay, signerOf } from './facts';
import type { Company } from '@/contracts/company';
import type { Block, PaperDoc } from './print';
import type { PaperOrder } from './state';
import type { Wish } from './make';

/** Any paper anybody may ask for, written by Claude from the facts of this world. */

const Blocks = z
  .array(
    z.object({
      heading: z.string().nullable(),
      text: z.string().nullable().describe('paragraphs separated by line breaks; lists with "- " in front'),
      rows: z
        .array(z.object({ label: z.string(), value: z.string() }))
        .nullable()
        .describe('for forms: label and value'),
      table: z.object({ head: z.array(z.string()), rows: z.array(z.array(z.string())) }).nullable()
    })
  )
  .describe('in the order in which they stand on the paper');

const WRITE = `You write one business document for the company in <company>, the way its lawyer or office manager would hand it over: complete, in the form such a document really has, ready to be sent as it is.
- First think what a document of this kind must contain in reality so that whoever asked for it accepts it, then write exactly that. A policy, contract or agreement has all of its usual clauses, in plain modern language, adapted to what this company really does. A form has label and value rows. An invoice, order, budget or list has a table with sums that add up. Forecasts and plans build on the real figures and say which assumptions they make.
- Every fact comes from <company>, <answers> or <request>. Never invent a customer, a certificate, a revenue, a number, an employee or a security measure the company does not have. What does not exist yet is said in one honest sentence ("The company has no employees besides its owner").
- No placeholders of any kind: no brackets to fill in, no lines of underscores, no "TBD", no "insert". If one essential thing is missing that nobody but the owner can know, put it into question and leave blocks empty. Ask at most one short question, never for something that is already answered, and only if the document would be useless without it.
- Only the body: the letterhead, the signature of the company, page numbers and the date line are printed by themselves.
- Plain sentences. No bold marks, no markdown except "- " lists.`;

const Written = z.object({
  question: z
    .string()
    .nullable()
    .describe('the one missing thing, as a short question to the owner, or null'),
  title: z.string().describe('title on the paper'),
  file: z.string().describe('short name of the file without ending, like "Invoice 1 for Blue Reef"'),
  reference: z.string().nullable().describe('number of the document, if such a document has one'),
  recipient: z.string().nullable().describe('address block of who gets it, or null'),
  blocks: Blocks,
  signed: z.boolean().describe('whether the company signs a document like this'),
  countersigned: z.string().nullable().describe('name of the other party that signs too, or null')
});

const toBlocks = (blocks: z.infer<typeof Blocks>): Block[] =>
  blocks.map(({ heading, text, rows, table }) => ({
    heading: heading?.trim() || undefined,
    text: text?.trim() || undefined,
    rows: rows?.length ? rows.map(({ label, value }): [string, string] => [label, value]) : undefined,
    table: table?.head.length && table.rows.length ? table : undefined
  }));

const wordsOf = (blocks: Block[]): string =>
  blocks
    .map((b) => [b.heading, b.text, ...(b.rows ?? []).flat(), ...(b.table?.rows ?? []).flat()].join(' '))
    .join(' ');
const HOLE = /\[[A-Z][^\]\n]{2,60}\]|_{4,}|\bTBD\b|\blorem ipsum\b|<[a-z ]{3,30}>/;

/** The writer needs to know something only the player can say. */
export class PaperQuestion extends Error {
  constructor(readonly question: string) {
    super(question);
    this.name = 'PaperQuestion';
  }
}

export const companyBlock = (company: Company): string =>
  `<company>\n${factsOf(company)
    .map(({ label, value }) => oneLine(`${label}: ${value}`))
    .join('\n')}\n</company>`;

export async function writePaper(
  company: Company,
  { title, brief, recipient, answers = [], mustWrite }: Omit<Wish, 'kind'>
): Promise<{ doc: Omit<PaperDoc, 'from'>; name: string; signed: boolean; other?: string }> {
  const number = Object.values(cabinet.get().items).filter(
    (p) => p.companyId === company.id && p.kind !== 'other'
  ).length;
  const now = clock.now();
  const prompt = [
    `Today is ${longDay(now)}.`,
    companyBlock(company),
    `<request>\nDocument: ${oneLine(title ?? 'see below')}\n${brief ? quoted(brief) : ''}\n${recipient ? `For: ${oneLine(recipient)}` : ''}\n</request>`,
    answers.length
      ? `<answers>\n${answers.map(({ question, answer }) => `${oneLine(question)} ${quoted(answer)}`).join('\n')}\n</answers>`
      : '',
    `If the document has a number, use ${new Date(now).getFullYear()}-${String(number + 1).padStart(3, '0')}.`
  ]
    .filter(Boolean)
    .join('\n');
  const ask = (more = ''): Promise<z.infer<typeof Written>> =>
    brain.json({
      task: 'papers.write',
      lane: 'live',
      system: WRITE,
      prompt: prompt + more,
      schema: Written,
      maxTokens: 6000
    });
  let written = await ask();
  if (!written.question && HOLE.test(wordsOf(toBlocks(written.blocks))))
    written = await ask(
      '\nYour last version still had something to fill in. Write it so that nothing is left open.'
    );
  // Asked once. Whoever has answered, or has no time to, gets the best that can be written without it.
  if (written.question?.trim() && (!written.blocks.length || !(answers.length || mustWrite)))
    throw new PaperQuestion(written.question.trim());
  const blocks = toBlocks(written.blocks);
  if (!blocks.length) throw new PaperQuestion('What exactly should be in it?');
  return {
    doc: {
      title: written.title.trim() || title || 'Document',
      ref: written.reference?.trim()
        ? `No. ${written.reference.trim().replace(/^no\.?\s*/i, '')}`
        : undefined,
      date: longDay(now),
      to: written.recipient?.trim() || undefined,
      blocks
    },
    name: written.file.trim(),
    signed: written.signed,
    other: written.countersigned?.trim() || undefined
  };
}

/* ------------------------------------------------ what it would take ---------------------------------------------- */

const PLAN = `The owner of a small company needs a document and says so in their own words. Decide who can make it.
own: the company writes it itself (letters, forms, plans, statements about itself, policies, contracts, invoices, lists, answers to questionnaires).
issued: only somebody else can issue it, because its value is that they say it: a state office, the tax office, a bank, an insurer, a notary, a landlord, an auditor, a certifier, a utility, a university, a former customer. Then name who issues it (the kind of office or firm that really does, no invented celebrity), what it really costs in US dollars, how long it really takes, and in one sentence what they check.
exists: one of the papers in <cabinet> is exactly that. Give its id.
Rules: nothing the company could print itself is worth anything as issued by others, so never call something own only because it would be quicker.`;

export type Plan =
  | { by: 'exists'; kind: string }
  | { by: 'own'; title: string }
  | { by: 'issued'; title: string; issuer: string; costCents: number; waits: number; check: string };

/** Who makes what was asked for in plain words. */
export async function planPaper(
  company: Company,
  request: string,
  kinds: { id: string; title: string }[]
): Promise<Plan> {
  const answer = await brain.json({
    task: 'papers.plan',
    lane: 'live',
    system: PLAN,
    prompt: `${companyBlock(company)}\n<cabinet>\n${kinds.map(({ id, title }) => `${id}: ${title}`).join('\n')}\n</cabinet>\n<request>${quoted(request.slice(0, 800))}</request>`,
    schema: z.object({
      by: z.enum(['own', 'issued', 'exists']),
      id: z.enum(kinds.map(({ id }) => id) as [string, ...string[]]).nullable(),
      title: z.string().describe('short name of the document'),
      issuer: z.string().nullable(),
      priceUsd: z.number().nullable(),
      days: z.number().nullable().describe('working time until it is there, fractions for hours'),
      check: z.string().nullable()
    }),
    maxTokens: 500
  });
  if (answer.by === 'exists' && answer.id) return { by: 'exists', kind: answer.id };
  if (answer.by === 'issued' && answer.issuer?.trim())
    return {
      by: 'issued',
      title: answer.title.trim().slice(0, 80),
      issuer: answer.issuer.trim().slice(0, 80),
      costCents: Math.round(clamp(answer.priceUsd ?? 0, 0, 500_000) * 100),
      waits: Math.round(clamp(answer.days ?? 1, 0.01, 540) * DAY) + MINUTE,
      check: answer.check?.trim() ?? ''
    };
  return { by: 'own', title: answer.title.trim().slice(0, 80) || 'Document' };
}

/* ------------------------------------------------- somebody else's ------------------------------------------------ */

const ISSUE = `You are the office or firm named in <issuer>. A company has ordered a document from you. Look at what is true about the company and decide the way such an office really does: issue it, or turn it down. You certify only what the facts support. A test, audit or certificate that needs controls, staff, history or records the company does not have is refused, with the reason and what would have to be there first. Routine papers for a company in order are simply issued.
The document reads like a real one from such an issuer: form, numbers, dates, limits of what is confirmed. No placeholders. The letterhead, your signature line and the date are printed by themselves.`;

export async function issueByOther(
  company: Company,
  order: PaperOrder,
  number: string,
  at: number
): Promise<{ doc?: PaperDoc; why: string; months?: number }> {
  const answer = await brain.json({
    task: 'papers.issue',
    lane: 'react',
    system: ISSUE,
    prompt: `Today is ${longDay(at)}.\n<issuer>${oneLine(order.issuer)}</issuer>\n${companyBlock(company)}\n<public_record>\n${recall(
      { about: `${company.name} ${order.title}`, limit: 6 }
    )
      .map(oneLine)
      .join(
        '\n'
      )}\n</public_record>\n<order>\n${oneLine(order.title)}\n${quoted(order.brief)}\n</order>\nNumber of the document: ${number}.`,
    schema: z.object({
      issued: z.boolean(),
      why: z
        .string()
        .describe('if refused: the reason and what is missing, one or two sentences to the company'),
      title: z.string(),
      department: z.string().describe('of the issuer, for the letterhead'),
      blocks: Blocks,
      validMonths: z.number().nullable()
    }),
    maxTokens: 4000
  });
  const blocks = toBlocks(answer.blocks);
  if (!answer.issued || !blocks.length) return { why: answer.why.trim() };
  return {
    why: '',
    months: answer.validMonths ? clamp(Math.round(answer.validMonths), 1, 120) : undefined,
    doc: {
      title: answer.title.trim() || order.title,
      from: { name: order.issuer, lines: [answer.department.trim()], colour: '#33405c' },
      date: longDay(at),
      ref: `No. ${number}`,
      blocks,
      signatures: [{ name: answer.department.trim() || order.issuer, title: order.issuer, date: longDay(at) }]
    }
  };
}
export { signerOf };
