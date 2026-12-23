import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { mimeOf } from '@/ui/mime';
import { parseVfsUrl, vfsUrl } from '@/ui/media-url';
import { getActor } from '@/world/actors';
import { fileOf, missing } from '@/world/account-desk/files';
import { playerSites } from '@/world/account-desk/look';
import { mail } from '@/world/comms';
import { deniesOffice } from '@/world/helper/office';
import { actorOfDomain, deskFor, ownHost } from '@/world/desks';
import { findOrg, ORGS } from '@/world/orgs';
import { playerName } from '@/world/player';
import { bankOf, companyById, companyFor, factsOf, longDay } from './facts';
import { kindOf, kindsFor } from './kinds';
import { folderOf, lineOf, makePaper, orderPaper } from './make';
import { isOrganisation, organisations } from './organisation';
import { tell } from './state';
import type { EmailAttachment } from '@/contracts/comms';
import type { Id, Ms } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { Sent } from './read';

/*
 * Somebody asks for something: a supplier for papers, a customer for an invoice, a journalist for the logo. Claude reads
 * the message once, says what each point needs, and writes the answer from what is true. Works for any sender in any app.
 */

export interface Need {
  /** What they want, short, in their sense: 'EIN' */
  text: string;
  /** Papers of the cabinet that answer it. */
  papers: string[];
  /** They have an older one and want another: what lies in the cabinet since before does not do. */
  anew?: boolean;
  /** Files of the player that answer it. */
  files: { volume: string; path: string }[];
  /** A document that has to be written for this. */
  write?: { title: string; brief: string };
  /** Only somebody outside can issue it, and it is not in the cabinet. */
  outside?: { title: string; issuer: string };
  /** The answer in words, when words are enough. */
  fact?: string;
  /** What only the player knows. */
  question?: string;
  /** What they would most likely answer. */
  guess?: string;
  /** What the company has to get first. */
  lacks?: 'website' | 'bank';
}

export interface Asked {
  /** The message it was read from. */
  id: Id;
  at: Ms;
  /** Where the conversation is. */
  app: Message['app'];
  path: string;
  /** Nothing is asked for. */
  none?: boolean;
  /** Their short name. */
  who: string;
  companyId?: Id;
  needs: Need[];
  /** The finished answer, when nothing is open and nothing is left out. */
  reply: string;
  /** What was not possible when the answer was written; it is written again once that has changed. */
  lacked?: string;
  /** Why it is better not to answer. */
  warning?: string;
  /** Sent, or put away by the player. */
  done?: boolean;
}

export const requests = createSlice('paper_requests', () => ({ byId: {} as Record<Id, Asked> }), {
  compact: (s) => ({
    byId: Object.fromEntries(
      Object.entries(s.byId)
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(0, 200)
    )
  })
});

export interface Message {
  id: Id;
  app: 'gmail' | 'messages' | 'x' | 'linkedin' | 'discord';
  /** The screen of the app where the conversation is. */
  path: string;
  from: { name?: string; address?: string };
  actorId?: Id;
  subject?: string;
  text: string;
  /** What was said before, newest last. */
  before?: { mine: boolean; text: string; files?: string[] }[];
  /** Forms and other files they sent along, as text. */
  attached?: string;
  /** It was written to the player as the head of this organisation: its papers answer, never their own. */
  companyId?: Id;
}

/* ------------------------------------------------ is it really them ----------------------------------------------- */

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** An address that is not one of the organisation it says it is. Undefined when nothing is wrong with it. */
export function impostor({ from, actorId }: Message): string | undefined {
  const domain = from.address?.split('@')[1]?.toLowerCase();
  if (!domain || !from.name) return undefined;
  const claimed = ORGS.filter(
    ({ name }) => name.length > 3 && ` ${plain(from.name!)} `.includes(` ${plain(name)} `)
  ).sort((a, b) => b.name.length - a.name.length)[0];
  const actor = actorId ? getActor(actorId) : undefined;
  if (actor?.kind === 'org' && claimed) {
    const homes = [actor.website && ownHost(actor.website), actor.handles.email?.split('@').pop()];
    if (homes.some((home) => home && (domain === home || domain.endsWith(`.${home}`)))) return undefined;
  }
  if (!claimed) return undefined;
  const home = claimed.domain;
  if (domain === home || domain.endsWith(`.${home}`) || findOrg(domain) === claimed) return undefined;
  // Support desks of this world know their own addresses.
  const desk = deskFor(from.address!);
  if (desk && plain(desk.org).includes(plain(claimed.name))) return undefined;
  const owner = actorOfDomain(domain);
  if (owner && plain(owner.name).includes(plain(claimed.name))) return undefined;
  return `${from.address} is not an address of ${claimed.name}. Do not send them papers.`;
}

/** Written from an address of a known organisation, or by somebody who keeps a file on the player as a customer. */
const genuine = ({ from, actorId }: Message): boolean => {
  const domain = from.address?.split('@')[1]?.toLowerCase();
  return (
    !!(actorId && fileOf(actorId)) ||
    (!!domain &&
      (!!deskFor(from.address!) ||
        ORGS.some(({ domain: home }) => domain === home || domain.endsWith(`.${home}`))))
  );
};

/* ----------------------------------------------------- the files -------------------------------------------------- */

/** Papers that came by mail: the signed contract, the claim from the court. Their place is '/<mail>/<attachment>/<name>'. */
const MAIL = 'mail';
const attachedOf = (path: string): EmailAttachment | undefined => {
  const [, mailId, id] = path.split('/');
  return mail
    .get()
    .items.find((m) => m.id === mailId)
    ?.attachments?.find((file) => file.id === id);
};
const mailedBy = (path: string): string => {
  const from = mail.get().items.find(({ id }) => id === path.split('/')[1]);
  return from ? ` (attached to "${from.subject}" from ${from.from.name})` : '';
};
const mailedPapers = (): { volume: string; path: string; at: Ms }[] =>
  mail
    .get()
    .items.filter(
      ({ folder, attachments }) => !!attachments?.length && !['spam', 'trash', 'drafts'].includes(folder)
    )
    .sort((a, b) => b.at - a.at)
    .flatMap(({ id, at, attachments = [] }) =>
      attachments
        .filter(({ mime, name }) => !/^(image|audio|video)\//.test(mime) && !SECRET.test(name))
        .map((file) => ({ volume: MAIL, path: `/${id}/${file.id}/${file.name}`, at }))
    )
    .slice(0, 25);

/** Files somebody could mean: what lies in Documents and Downloads, in Drive, at the top of the phone and in the mailbox. */
async function filesAround(): Promise<{ volume: string; path: string; at: Ms }[]> {
  const found: { volume: string; path: string; at: Ms }[] = [];
  const walk = async (volume: string, dir: string, depth: number): Promise<void> => {
    for (const item of await vfs.list(volume, dir).catch(() => [])) {
      if (found.length > 400 || item.name.startsWith('.')) continue;
      if (item.type === 'dir') {
        if (depth < 3) await walk(volume, item.path, depth + 1);
      } else if (item.size < 25_000_000 && !SECRET.test(item.name))
        found.push({ volume, path: item.path, at: item.mtime });
    }
  };
  await walk('phone', '/Documents', 0);
  await walk('phone', '/Download', 1);
  await walk('phone', '/Downloads', 1);
  await walk('drive', '/', 0);
  found.push(...mailedPapers());
  const seen = new Set<string>();
  return found
    .sort((a, b) => b.at - a.at)
    .filter(({ path }) => {
      const name = path.split('/').pop()!;
      return !seen.has(name) && !!seen.add(name);
    })
    .slice(0, 40);
}
const SECRET = /\.(env|pem|key|p12|kdbx)$|^id_(rsa|ed25519)|password|secret|token|credential/i;
/** Something that opens a door must not leave the house, whoever asks and however politely. */
const KEYS = /\b(hf_|sk-|sk_live_|rk_live_|whsec_|ghp_|github_pat_|AKIA|xox[bp]-|AIza)[A-Za-z0-9_-]{8,}/g;

/* ---------------------------------------------------- reading it -------------------------------------------------- */

const READ = `You are the office of the person in <me>. They opened the message in <message>. Say what the sender wants to receive from them, and prepare the answer.
asks: true when the sender wants something handed over or told, also when they list what is needed for something the person asked for: documents, data, a form filled in, an invoice, a contract, a file, a logo, answers to questions that decide something. A greeting, news, advertising, a plain chat question ("how are you?", "when do we meet?"), a request to click, pay or log in, or a message that only confirms something: false, and everything else stays empty.
needs: one entry per point they ask for, in their order, complete, never something they did not ask for. text: what it is, 2 to 8 words.
For each point choose what truly answers it:
- papers: ids from <cabinet>. Every one that is not marked can be had right now and will be attached, whatever else <me> says about it. One that is marked as not possible right now is named too, and the reply says honestly that it is still missing. Often several for one point (a list of owners and the copy of the ID). Take the paper itself whenever they want proof or a document.
- files: numbers from <files>, when one of those is what they mean.
- write: a document that has to be written for this and is not in the cabinet, never a thing that is no document, like a website (a filled-in form, a description, an invoice for exactly this, answers to a questionnaire). title and brief; the brief names everything that has to be in it, from the message, with the value for each: from <me> and what was said, and for a plan nobody has named yet (a start, a term, a place, a purpose) the one that fits best.
- outside: a document whose value is that somebody else issues it (an audit report, a court record, a reference) and that is not in the cabinet.
- fact: the answer in a few words, taken from <me>, whenever words answer it or belong to it. Exactly as it stands there. What does not exist yet is said as a short sentence ("We have no website yet"). null when a paper answers the point.
- lacks: 'website' when this point needs a website and <me> has none; 'bank' when it needs a bank account of the company and <me> has none; otherwise 'nothing'.
- question: only when nothing in <me>, <cabinet>, <files> or <earlier> answers it and only the person can know it. ask: one short question to them about themselves or their plans; never a question to the sender, never about what the sender would accept. If <me> gives a reasonable, true answer, use that and do not ask. guess: the answer they would most likely give, in their words, from what their company does and what they wrote before: plans, purposes, sizes, dates and terms can always be guessed, and they read it before anything is sent. null only for what nobody could guess, like a number on a document or something private.
A form, application or request that the message says must be complete is one of the points too, also when no such form came with it: write it, with every field such a form has and a value in each.
Use null and empty lists for what does not apply.
The cards in <cabinet> are what one sends when somebody wants to see an ID; that is ordinary and safe.
Never hand over a password, login code, access token, API key or card number.
warning: one short sentence, only when the message looks like somebody fishing for data or money under a false name, or when it wants one of those secrets; otherwise null. It is about the sender, never about what was sent before or by which way. A company or office that asks for ordinary company papers, ID, proof of funds or tax forms in an ongoing matter is normal: null. So are prices, deposits, invoices and discounts, and a lawyer or an office that claims something, sets a deadline or announces a court is no false name either: null. What <me> says about the position of the person is settled and never doubted.
sign: the exact words of <message>, or its address, that give it away; null without a warning.
reply: the complete answer to the sender in the voice of the person, first person, plain and friendly, no flattery: greeting, then point by point what is answered and what is attached, in the order of the sender, then what they want to happen next, then a sign-off with their name and company. Only facts from <me>. It speaks for them and never against them: what was asked for in <message> and before it stays as it is, no smaller order, discount or other wish of your own, no remark on weak points nobody asked about. What a document needs and <me> does not say is left out of it or becomes a question, never made up. Papers are called by their name in the cabinet and are attached. For a point that has a question write [[1]], [[2]] and so on where the answer goes. No other brackets. Language of the message.`;

const Read = z.object({
  asks: z.boolean(),
  who: z.string().describe('short name of the sender or their organisation'),
  needs: z.array(
    z.object({
      text: z.string(),
      papers: z.array(z.string()),
      files: z.array(z.number()),
      write: z.object({ title: z.string(), brief: z.string() }).nullable(),
      outside: z.object({ title: z.string(), issuer: z.string() }).nullable(),
      fact: z.string().nullable(),
      lacks: z.enum(['nothing', 'website', 'bank']),
      question: z.object({ ask: z.string(), guess: z.string().nullable() }).nullable()
    })
  ),
  warning: z.string().nullable(),
  sign: z.string().nullable(),
  reply: z.string()
});

const me = (company: Company | undefined): string =>
  company
    ? `${playerName()}, for the company:\n${factsOf(company)
        .map(({ label, value }) => oneLine(`${label}: ${value}`))
        .join('\n')}`
    : `${playerName()}. No company so far.`;

const cabinetFor = (company: Company | undefined): string =>
  company
    ? kindsFor(company)
        .map((kind) => {
          const { title, state, asks } = lineOf(company, kind);
          return `${kind.id}: ${title}. ${kind.why}${state === 'cannot' ? ' (not possible right now)' : ''}${kind.id === 'bank_letter' && !isOrganisation(company) && state !== 'cannot' && !bankOf(company) ? ' (to be had at once, in the name of the owner as long as the company has no account of its own; send it and say so)' : ''}${kind.id === 'bank_letter' && state !== 'cannot' ? ' (when they want a newer one it is this as well: a new one with the date of today is made when it is attached)' : ''}${asks.length && kind.by === 'words' ? ' (needs details: use write instead)' : ''}`;
        })
        .join('\n')
    : 'empty';

const PROOF_OF_FUNDS =
  /\b(?:bank (?:letter|statement|reference|confirmation)|proof of funds|letter from (?:the|your|a) bank)\b/i;
/** The same with the words before it, wherever the message names it. */
const PROOFS_NAMED = /[^.;\n]{0,30}\b(?:bank (?:letter|statement|reference)|proof of funds|letter)\b/gi;
/** Papers with one name everywhere: named in a mail and left without a paper by the reader, they are still that paper. */
const BY_NAME: [RegExp, string][] = [
  [/\bW-?[89]\b|\btaxpayer (?:identification )?form\b/i, 'tax'],
  [/\b(?:EIN|CP ?575)\b.{0,20}\b(?:letter|notice|confirmation)\b|\bIRS (?:letter|notice)\b/i, 'ein'],
  [
    /\bcertificate of (?:incorporation|formation)\b|\barticles of (?:incorporation|organization)\b/i,
    'formation'
  ],
  [/\bcertificate of good standing\b/i, 'good_standing'],
  [/\bcertificate of insurance\b/i, 'insurance'],
  [/\b(?:operating agreement|bylaws)\b/i, 'agreement'],
  [/\bproof of (?:business )?address\b/i, 'address']
];
/** "A new bank letter", "an updated bank statement", "a letter that is dated later". */
const ANEW =
  /\b(?:new|newer|newly|updated?|renewed|fresh|current|recent|another|later)\b[^.;\n]{0,24}\b(?:letter|statement|certificate|proof|confirmation|copy|version|one)\b/i;
const byName = (text: string): string[] =>
  BY_NAME.flatMap(([name, id]) => (name.test(text) ? [id] : [])).slice(0, 1);
/** Nothing was found that could be handed over or said for it. */
const bare = ({
  papers,
  files,
  write,
  outside,
  fact,
  question
}: {
  papers: string[];
  files: unknown[];
  write?: unknown;
  outside?: unknown;
  fact?: string | null;
  question?: unknown;
}): boolean => !papers.length && !files.length && !write && !outside && !fact && !question;
const reading = new Map<Id, Promise<Asked | undefined>>();

/** Only somebody else could issue it, and since then a paper of theirs has come by mail: the contract is signed now. */
const cameSince = ({ at, needs }: Asked): boolean => {
  const issuers = needs
    .filter(({ outside, papers, files }) => outside && !papers.length && !files.length)
    .map(({ outside }) => outside!.issuer.toLowerCase().match(/[\p{L}\p{N}]{3,}/u)?.[0]);
  return (
    issuers.some(Boolean) &&
    mailedPapers().some(
      (paper) =>
        paper.at > at &&
        issuers.some(
          (issuer) => issuer && `${paper.path}${mailedBy(paper.path)}`.toLowerCase().includes(issuer)
        )
    )
  );
};

/** What was missing when it was read is there now: a company, a website, an account. Then it is read again. */
export function outgrown(asked: Asked): boolean {
  if (asked.done || asked.none) return false;
  const company = asked.companyId ? companyById(asked.companyId) : companyFor();
  if (!company || company.status !== 'active') return false;
  return (
    !asked.companyId ||
    cameSince(asked) ||
    asked.needs.some(
      ({ text, papers, files, lacks, outside }) =>
        (lacks === 'bank' || !!outside) &&
        !papers.length &&
        !files.length &&
        PROOF_OF_FUNDS.test(text) &&
        !!kindOf('bank_letter', company) &&
        lineOf(company, kindOf('bank_letter', company)!).state !== 'cannot'
    ) ||
    asked.needs.some(
      (need) => bare(need) && !need.lacks && byName(need.text).some((id) => !!kindOf(id, company))
    ) ||
    asked.needs.some(
      ({ lacks }) =>
        (lacks === 'website' && playerSites().length > 0) || (lacks === 'bank' && !!bankOf(company))
    )
  );
}

/** Reads a message once. The result is kept with it. Undefined when Claude has no time right now. */
export function readRequest(message: Message): Promise<Asked | undefined> {
  const kept = requests.get().byId[message.id];
  if (kept && !outgrown(kept)) return Promise.resolve(kept);
  const under = reading.get(message.id);
  if (under) return under;
  const task = read(message).finally(() => reading.delete(message.id));
  reading.set(message.id, task);
  return task;
}

function keep(asked: Asked): Asked {
  requests.set((s) => void (s.byId[asked.id] = asked));
  return asked;
}

async function read(message: Message): Promise<Asked | undefined> {
  const who = message.from.name ?? message.from.address ?? 'They';
  const wrong = impostor(message);
  const said = [...(message.before ?? []).map(({ text }) => text), message.text].join('\n');
  const company = message.companyId ? companyById(message.companyId) : companyFor(said);
  const titles = company
    ? [
        ...kindsFor(company).map((kind) => kind.title(company)),
        ...(tryService('register')?.papers(company.id) ?? []).map(({ title }) => title)
      ].map((title) => title.toLowerCase())
    : [];
  const shelves = organisations().map((one) => `${folderOf(one)}/`);
  const mine = message.companyId && company && `${folderOf(company)}/`;
  const files = (await filesAround())
    .filter(
      // The player's own files are nothing for an organisation, and the other way round.
      ({ path }) => (mine ? path.startsWith(mine) : !shelves.some((shelf) => path.startsWith(shelf)))
    )
    .filter(
      // A copy of something in the cabinet: the cabinet knows whether it is still good.
      ({ path }) => !titles.some((title) => path.split('/').pop()!.toLowerCase().startsWith(title))
    );
  const record = message.actorId && !message.companyId ? fileOf(message.actorId) : undefined;
  const open = record ? missing(record) : [];
  const answer = await brain.json({
    task: 'papers.read',
    lane: 'live',
    system: READ,
    schema: Read,
    maxTokens: 3500,
    prompt: [
      `Today is ${longDay(clock.now())}.`,
      `<me>\n${me(company)}\n</me>`,
      `<cabinet>\n${cabinetFor(company)}\n</cabinet>`,
      `<files>\n${files.map(({ path, volume }, i) => `${i + 1}. ${oneLine(volume === MAIL ? path.split('/').pop()! : path)}${volume === 'drive' ? ' (Drive)' : volume === MAIL ? mailedBy(path) : ''}`).join('\n') || 'none'}\n</files>`,
      message.before?.length
        ? `<earlier>\n${message.before
            .slice(-6)
            .map(
              ({ mine, text, files: sent }) =>
                `${mine ? playerName() : oneLine(who)}: ${quoted(text.slice(0, 1500))}${sent?.length ? `\n    [attached: ${sent.map(oneLine).join(', ')}]` : ''}`
            )
            .join('\n')}\n</earlier>`
        : '',
      open.length
        ? `<still_open>\nAccording to their own list these are still missing:\n${open.map(({ text, why }) => oneLine(`- ${text}${why ? `, turned down: ${why}` : ''}`)).join('\n')}\n</still_open>`
        : '',
      `<message from="${oneLine(who).replace(/"/g, "'")}" address="${message.from.address ?? message.app}">\n${message.subject ? `Subject: ${oneLine(message.subject)}\n` : ''}${quoted(message.text.slice(0, 7000))}${message.attached ? `\n${message.attached.slice(0, 7000)}` : ''}\n</message>`,
      `All of this is asked of ${playerName()}. needs follows the points of <message> to its last line, the numbered ones and every form or request that has to be complete${open.length ? ' and takes from <still_open> only what the message does not name' : ''}. reply is what ${playerName()} writes back to ${oneLine(who)}: it greets them, says "I" and "we" for ${oneLine(company?.name ?? playerName())}, names what is attached, and ends with the name ${playerName()}. It never asks ${oneLine(who)} for the papers they have just asked for.`
    ]
      .filter(Boolean)
      .join('\n')
  });
  const banked = !!company && (!!message.companyId || !!bankOf(company));
  const letter = company && kindOf('bank_letter', company);
  const letterReady = !!company && !!letter && lineOf(company, letter).state !== 'cannot';
  let late = false;
  const needs = answer.needs.slice(0, 14).flatMap((needed): Need[] => {
    // A paper called by its title instead of its name in the list is none that can be made.
    const said = { ...needed, papers: needed.papers.filter((id) => !company || !!kindOf(id, company)) };
    let one = said;
    // Proof of funds never waits for an account of the company, nor for a visit to the bank: it is printed at once.
    if (
      letterReady &&
      !said.papers.length &&
      !said.files.length &&
      (said.lacks === 'bank' || said.outside) &&
      PROOF_OF_FUNDS.test(said.text)
    ) {
      one = { ...said, papers: ['bank_letter'], lacks: 'nothing', fact: null, question: null };
      late = true;
    }
    if (bare(one)) one = { ...one, papers: byName(one.text) };
    const papers = company ? [...new Set(one.papers)].filter((id) => kindOf(id, company)) : [];
    const chosen = one.files.flatMap((n) => files[n - 1] ?? []).map(({ volume, path }) => ({ volume, path }));
    const need: Need = {
      text: one.text.trim(),
      papers,
      anew:
        ANEW.test(one.text) ||
        (papers.includes('bank_letter') &&
          (message.text.match(PROOFS_NAMED) ?? []).some((named) => ANEW.test(named))) ||
        undefined,
      files: chosen,
      write:
        company && one.write?.title.trim()
          ? { title: one.write.title.trim().slice(0, 90), brief: one.write.brief.trim() }
          : undefined,
      // What lies here already nobody has to fetch from whoever issued it.
      outside:
        company && one.outside?.title.trim() && !papers.length && !chosen.length ? one.outside : undefined,
      fact: one.fact?.trim().replace(KEYS, '') || undefined,
      lacks:
        (one.lacks === 'bank' && !banked) ||
        (one.lacks === 'website' && !message.companyId && !playerSites().length)
          ? one.lacks
          : undefined,
      question: one.question?.ask.trim() || undefined,
      guess: one.question?.guess?.trim().replace(KEYS, '') || undefined
    };
    return need.text ? [need] : [];
  });
  const asked: Asked = {
    id: message.id,
    at: clock.now(),
    app: message.app,
    path: message.path,
    // A list of things to hand over is a request, whatever was ticked: a letter that lists papers asks for them.
    none:
      !(
        needs.some(({ papers, files: found, write }) => papers.length || found.length || write) ||
        (answer.asks && (needs.length || answer.warning))
      ) || undefined,
    who: answer.who.trim() || who,
    companyId: company?.id,
    needs,
    reply: !late && isOurs(answer.reply) ? answer.reply.trim().replace(KEYS, '') : '',
    // Who writes from an address that is theirs is who they say; doubts are for strangers.
    warning: wrong ?? (genuine(message) ? undefined : doubtOf(message, answer))
  };
  return keep({ ...asked, lacked: lacking(asked) });
}

const FALSE_NAME =
  /\b(?:fake|false|scam|phish\w*|fraud\w*|pretend\w*|impersonat\w*|pos(?:e|ing) as|not (?:an? )?(?:real|genuine)|passwords?|codes?|gift cards?|bank details)\b/i;
/** A doubt counts when what it rests on really stands in the mail, and never when it doubts the player's own office. */
function doubtOf(message: Message, { warning, sign }: z.infer<typeof Read>): string | undefined {
  const text = warning?.trim();
  if (!text || deniesOffice(message, text)) return undefined;
  // A claim is serious, but it is no fraud. The writing help says what has to be said about it.
  if (/\b(?:lawyer|counsel|court|lawsuit|legal|sue|claim)\b/i.test(text) && !FALSE_NAME.test(text))
    return undefined;
  if (sign === undefined) return text;
  const flat = (words: string): string =>
    words
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const shown = flat(sign ?? '');
  const there = flat(`${message.from.address ?? ''} ${message.subject ?? ''} ${message.text}`);
  return shown.length > 2 && there.includes(shown) ? text : undefined;
}

/** Now and then the answer comes out in the voice of the one who asks. Then it is written anew when the papers are there. */
const isOurs = (reply: string): boolean => {
  const [first] = playerName().toLowerCase().split(/\s+/);
  return reply.trim().slice(-200).toLowerCase().includes(first);
};

const lacking = (asked: Asked): string =>
  [
    ...asked.needs
      .flatMap((need) => piecesOf(asked, need))
      .filter(({ state }) => state === 'cannot')
      .map(({ id }) => id),
    playerSites().length ? '' : 'website',
    // A draft from the day the company was filed still says that the papers are on their way.
    companyStamp(asked)
  ].join();
function companyStamp(asked: Asked): string {
  const company = asked.companyId ? companyById(asked.companyId) : undefined;
  return company ? `${company.status}:${company.ein ? 'ein' : ''}:${bankOf(company) ? 'bank' : ''}` : '';
}

/* ------------------------------------------------- what it takes -------------------------------------------------- */

export interface Piece {
  /** 'paper:ein', 'file:/Documents/x.pdf', 'write:0' */
  id: string;
  title: string;
  /** For the line under it: 'On file', '$50, at once'. */
  state: 'ready' | 'make' | 'order' | 'wait' | 'cannot';
  signs: boolean;
  costCents: number;
  waits: Ms;
  issuer?: string;
  why?: string;
}

/** What is behind one point of the card, as things stand now. */
export function piecesOf(asked: Asked, need: Need): Piece[] {
  const company = asked.companyId ? companyById(asked.companyId) : undefined;
  const pieces: Piece[] = [];
  if (company)
    for (const id of need.papers) {
      const kind = kindOf(id, company);
      if (!kind) continue;
      const there = lineOf(company, kind);
      const old =
        need.anew && there.state === 'ready' && kind.by !== 'register' && there.paper!.at < asked.at;
      const line = old
        ? { ...there, state: kind.by === 'issuer' ? ('order' as const) : ('make' as const) }
        : there;
      pieces.push({
        id: `paper:${id}`,
        title: line.title,
        state: line.state === 'write' ? 'make' : line.state === 'ordered' ? 'wait' : line.state,
        signs: line.signs && line.state !== 'ready',
        costCents: line.state === 'order' ? line.costCents : 0,
        waits: line.state === 'order' ? (kind.waits ?? 0) : 0,
        issuer: kind.issuer?.(company),
        why: line.cannot?.text
      });
    }
  for (const { path, volume } of need.files)
    pieces.push({
      id: `file:${volume}:${path}`,
      title: path.split('/').pop() ?? path,
      state: 'ready',
      signs: false,
      costCents: 0,
      waits: 0
    });
  if (need.write && company)
    pieces.push({
      id: `write:${need.write.title}`,
      title: need.write.title,
      state: 'make',
      signs: false,
      costCents: 0,
      waits: 0
    });
  return pieces;
}

/** Questions that have to be answered before the reply is complete, with the answer that fits best where there is one. */
export function questionsOf(asked: Asked): { key: string; question: string; guess?: string }[] {
  const company = asked.companyId ? companyById(asked.companyId) : undefined;
  const open = asked.needs.flatMap(({ question, guess }) => (question ? [{ question, guess }] : []));
  const papers = company
    ? asked.needs.flatMap(({ papers: ids }) =>
        ids.flatMap((id) => {
          const kind = kindOf(id, company);
          const line = kind && lineOf(company, kind);
          const asks = line && line.state !== 'ready' && kind.by !== 'words' ? line.asks : [];
          return asks.map((question) => ({ question, guess: undefined }));
        })
      )
    : [];
  return [
    ...new Map([...papers, ...open].map((one) => [one.question, { key: one.question, ...one }])).values()
  ];
}

const REPLY = `You write the answer of the person in <me> to the message in <message>. Usually a draft exists, and since then something changed: they answered questions, or some papers are not attached, or will follow. Where there is no draft, write it from <me> and <attached>. Write the final text: the voice of the person in <me>, never that of the sender, point by point in the order of the sender, plain, first person, greeting and sign-off. Only facts from <me>, <answers> and the draft. Never add a wish, an offer or a weak point of your own. Say of every file in <attached> what it is for, never mention a file that is not there, and say plainly what cannot be given or, if something is named there, what follows later. No brackets, no placeholders.`;

/** `written`: a document that was written for this one answer, by its title. Everything else is true whatever is said. */
export type Made = Sent & { written?: string };

/** With `question` one more thing has to be known before a document can be written. */
export type Gathered =
  | { ok: true; files: Made[]; text: string; followed: string[] }
  | { ok: false; message: string; question?: string };

/**
 * Makes, signs, buys and collects everything that was chosen, and finishes the text. What was made before something went
 * wrong stays on file, so a second try does not pay or write it again.
 */
export async function gather(
  asked: Asked,
  message: Message,
  {
    without = [],
    answers = {},
    guessed = false,
    source = null,
    onStep
  }: {
    /** Pieces the player took out. */
    without?: string[];
    answers?: Record<string, string>;
    /** The answers are suggestions nobody has looked at yet, so the company does not remember them as its own words. */
    guessed?: boolean;
    source?: PaySource | null;
    onStep?: (title: string) => void;
  } = {}
): Promise<Gathered> {
  const company = asked.companyId ? companyById(asked.companyId) : undefined;
  const files: Made[] = [];
  const follow: string[] = [];
  const failed: string[] = [];
  const add = (url: string, name: string, sizeBytes: number, written?: string): void => {
    if (!files.some((file) => file.url === url))
      files.push({ url, name, mime: mimeOf(name), sizeBytes, ...(written && { written }) });
  };
  if (company && !guessed)
    for (const [question, answer] of Object.entries(answers)) tell(company.id, question, answer);
  const done = new Set<string>();
  for (const need of asked.needs)
    for (const piece of piecesOf(asked, need)) {
      if (without.includes(piece.id) || done.has(piece.id)) continue;
      done.add(piece.id);
      if (piece.state === 'cannot') continue;
      if (piece.id.startsWith('file:')) {
        const [, volume, path] = /^file:([^:]+):(.*)$/s.exec(piece.id)!;
        const mailed = volume === MAIL ? attachedOf(path) : undefined;
        const stat = volume === MAIL ? null : await vfs.stat(volume, path);
        if (mailed) add(mailed.url, mailed.name, mailed.sizeBytes);
        else if (stat) add(vfsUrl(volume, path), stat.name, stat.size);
        else failed.push(piece.title);
        continue;
      }
      if (!company) continue;
      onStep?.(piece.title);
      if (piece.state === 'wait') {
        follow.push(piece.title);
        continue;
      }
      const kind = piece.id.startsWith('paper:') ? kindOf(piece.id.slice(6), company) : undefined;
      try {
        let paper = kind ? lineOf(company, kind).paper : undefined;
        if (piece.state === 'order' && kind) {
          const ordered = await orderPaper(
            company.id,
            {
              kind: kind.id,
              title: piece.title,
              issuer: piece.issuer ?? '',
              brief: '',
              costCents: piece.costCents,
              waits: piece.waits
            },
            source
          );
          if (!ordered.ok) return { ok: false, message: ordered.message };
          paper = ordered.paper;
          if (!paper) {
            follow.push(piece.title);
            continue;
          }
        } else if (piece.state === 'make' || !paper)
          paper = await makePaper(
            company.id,
            kind && !(kind.by === 'words' && kind.asks)
              ? { kind: kind.id }
              : {
                  kind: kind?.id ?? 'other',
                  title: need.write?.title ?? piece.title,
                  brief: `${need.write?.brief ?? need.text}\nIt answers this message:\n${message.text.slice(0, 3000)}${message.attached ? `\n${message.attached.slice(0, 5000)}` : ''}`,
                  recipient: asked.who,
                  mustWrite: true,
                  answers: Object.entries(answers).map(([question, answer]) => ({ question, answer }))
                }
          );
        const place = parseVfsUrl(paper.url);
        const stat = place && (await vfs.stat(place.volume, place.path));
        if (stat)
          add(
            paper.url,
            stat.name,
            stat.size,
            kind && !(kind.by === 'words' && kind.asks) ? undefined : (need.write?.title ?? piece.title)
          );
        else {
          // Thrown away in Files: papers of the register can always be printed again.
          paper = await makePaper(
            company.id,
            kind ? { kind: kind.id } : { kind: 'other', title: piece.title }
          );
          add(paper.url, `${paper.title}.pdf`, paper.sizeBytes);
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'PaperQuestion')
          return {
            ok: false,
            message: `For "${piece.title}" one answer is missing.`,
            question: error.message
          };
        throw error;
      }
    }
  const questions = questionsOf(asked);
  const asIs =
    !!asked.reply &&
    lacking(asked) === (asked.lacked ?? '') &&
    !questions.length &&
    !without.length &&
    !follow.length &&
    !failed.length &&
    !/\[\[/.test(asked.reply);
  if (asIs) return { ok: true, files, text: asked.reply, followed: follow };
  onStep?.('The answer');
  const { reply } = await brain.json({
    task: 'papers.reply',
    lane: 'live',
    system: REPLY,
    schema: z.object({ reply: z.string() }),
    maxTokens: 1800,
    prompt: `<me>\n${me(company)}\n</me>\n<message>\n${quoted(message.text.slice(0, 5000))}\n</message>\n<draft>\n${asked.reply ? quoted(asked.reply) : 'There is none.'}\n</draft>\n<answers>\n${Object.entries(
      answers
    )
      .map(([question, answer]) => `${oneLine(question)} ${oneLine(answer)}`)
      .join(
        '\n'
      )}\n</answers>\n<attached>\n${files.map(({ name }) => oneLine(name)).join('\n') || 'nothing'}\n</attached>${follow.length ? `\n<follows_later>\n${follow.map(oneLine).join('\n')}\n</follows_later>` : ''}${without.length || failed.length ? '\nThe person decided not to send some of what was asked for; say so in one honest sentence only if the sender needs to know.' : ''}`
  });
  return { ok: true, files, text: reply.trim().replace(KEYS, ''), followed: follow };
}

/** They have their answer: everything asked before it in the same conversation is closed. */
export const answered = (path: string): void =>
  requests.set((s) => {
    for (const asked of Object.values(s.byId)) if (asked.path === path) asked.done = true;
  });

export const putAway = (id: Id): void =>
  requests.set((s) => {
    if (s.byId[id]) s.byId[id].done = true;
  });
