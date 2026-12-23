import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { BrainError } from '@/brain';
import { vfsUrl } from '@/ui/media-url';
import { sheetFor } from '@/world/companies';
import { abroadTaxLine } from './abroad-kinds';
import { notify } from '@/world/comms';
import { record } from '@/world/journal';
import { charge } from '@/world/money';
import { playerName } from '@/world/player';
import { idCards, logoFor } from './art';
import { businessAddress, companyById, fundsOf, homeAddress, longDay, ownersOf, signerOf } from './facts';
import { kindOf } from './kinds';
import { isOrganisation } from './organisation';
import { printPaper } from './print';
import { answerTo, cabinet, keepPaper, signatureOf } from './state';
import { inWorld, pdfText } from './text';
import { issueByOther, writePaper } from './write';
import type { Unsubscribe } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { Id, Ms } from '@/contracts/common';
import type { EmailAttachment } from '@/contracts/comms';
import type { PaySource } from '@/contracts/money';
import type { Kind } from './kinds';
import type { PaperDoc, Signature } from './print';
import type { Paper, PaperOrder } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody else issues a paper that was ordered from them, or says no. */
    'papers.issue': { orderId: Id };
  }
}

/* ------------------------------------------------- what is there -------------------------------------------------- */

export type State =
  | 'ready'
  /** The company prints it itself, at once. */
  | 'make'
  /** Claude writes it, in some seconds. */
  | 'write'
  /** Somebody else issues it. */
  | 'order'
  | 'ordered'
  /** Something has to happen first. */
  | 'cannot';

export interface Line {
  kind: Kind;
  title: string;
  state: State;
  /** There, but too old or from before something changed. */
  stale?: string;
  signs: boolean;
  paper?: Paper;
  order?: PaperOrder;
  costCents: number;
  /** Questions only the player can answer, as far as they are open. */
  asks: string[];
  cannot?: ReturnType<NonNullable<Kind['cannot']>>;
}

/** A bank letter is out of date when the accounts are others, or hold far more or far less than it says. */
function fundsShown(company: Company): unknown[] {
  const { accounts = [], ofOwner } = fundsOf(company) ?? {};
  const cents = accounts.reduce((sum, { balanceCents }) => sum + balanceCents, 0);
  return [
    accounts.map(({ id }) => id).sort(),
    ofOwner,
    Math.round(Math.log(Math.max(1, cents)) / Math.log(1.5))
  ];
}

/** What a paper says about the company: when one of these changes, it is out of date. */
const stampOf = (company: Company, kind: Kind | undefined): string =>
  String(
    hash(
      JSON.stringify(
        kind?.id === 'owner_id'
          ? ['scan', ownersOf(company), homeAddress()]
          : kind?.id === 'bank_letter'
            ? fundsShown(company)
            : kind?.print
              ? kind.print(company, 0).blocks
              : [
                  company.legalName,
                  company.type,
                  company.ein,
                  businessAddress(company),
                  kind?.group === 'customers' ? company.description : ''
                ]
      )
    )
  );

const filed = (company: Company, kind: Kind): (EmailAttachment & { title: string; at: Ms }) | undefined =>
  kind.file &&
  tryService('register')
    ?.papers(company.id)
    .findLast(({ name }) => kind.file!.test(name));

export const newestOf = (companyId: Id, kindId: string): Paper | undefined =>
  Object.values(cabinet.get().items)
    .filter((p) => p.companyId === companyId && p.kind === kindId)
    .sort((a, b) => b.at - a.at)[0];

export function lineOf(company: Company, kind: Kind): Line {
  const paper = newestOf(company.id, kind.id);
  const order = Object.values(cabinet.get().orders).find(
    (o) => o.companyId === company.id && o.kind === kind.id && !o.refused
  );
  const asks = (kind.asks?.(company) ?? []).filter((q) => kind.by === 'words' || !answerTo(company.id, q));
  const line: Line = {
    kind,
    title: kind.title(company),
    state: 'make',
    signs: !!kind.signs,
    paper,
    order,
    costCents: kind.costCents ?? 0,
    asks
  };
  const now = clock.now();
  if (paper?.until && paper.until < now) line.stale = 'Too old';
  else if (paper && paper.made !== stampOf(company, kind)) line.stale = 'Something changed since';
  if (kind.by === 'register')
    return filed(company, kind)
      ? { ...line, state: 'ready' }
      : { ...line, state: 'cannot', cannot: { text: 'Comes as soon as the company is registered.' } };
  if (order) return { ...line, state: 'ordered' };
  // A contract or an invoice is made anew every time; one of each kind is enough of everything else.
  if (paper && !line.stale && (kind.group !== 'deals' || kind.id === 'profile'))
    return { ...line, state: 'ready' };
  if (kind.by === 'issuer') {
    const cannot = kind.cannot?.(company);
    return cannot ? { ...line, state: 'cannot', cannot } : { ...line, state: 'order' };
  }
  return { ...line, state: kind.by === 'words' ? 'write' : 'make' };
}

/* --------------------------------------------------- keeping ------------------------------------------------------ */

/** The page of the Company app with the papers of a company. */
export const legalPath = (companyId: Id): string =>
  isOrganisation({ id: companyId }) ? `/org/${encodeURIComponent(companyId)}/legal` : `/c/${companyId}/legal`;

const fileName = (text: string): string =>
  text
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const plain = (name: string): string => name.replace(/,?\s+(llc|inc|corp|ltd)\.?$/i, '').trim();
/** The folder the Company app made on the first day; a new name does not move it. */
export const folderOf = (company: Company): string => {
  const first = tryService('register')?.filings(company.id).at(-1)?.name ?? company.legalName;
  return `/Documents/${fileName(plain(first)) || 'Company'}`;
};

async function save(company: Company, title: string, bytes: Uint8Array): Promise<string> {
  const path = `${folderOf(company)}/${fileName(title).slice(0, 90)}.pdf`;
  await vfs.write('phone', path, bytes);
  // Drive holds a second copy, for whoever loses a phone. It is the player's own: papers of an organisation stay out.
  if (!isOrganisation(company))
    await vfs.write('drive', path.replace('/Documents', ''), bytes).catch(() => undefined);
  return vfsUrl('phone', path);
}

const dataOf = (url: string): Uint8Array =>
  Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));

/** The company's own letterhead. */
export async function letterhead(company: Company): Promise<PaperDoc['from']> {
  const me = tryService('social')?.companyAccount(company.id);
  return {
    name: company.legalName,
    logo: await logoFor(company).catch(() => undefined),
    lines: [
      businessAddress(company),
      company.domain ?? (me ? `x.com/${me.handle}` : ''),
      company.ein ? `EIN ${company.ein}` : (abroadTaxLine(company) ?? '')
    ]
  };
}

export const mySignature = (company: Company, at: Ms): Signature => {
  const hand = signatureOf(company.id);
  const signer = signerOf(company);
  return {
    name: signer.name,
    title: `${signer.title}, ${company.legalName}`,
    date: longDay(at),
    strokes: hand?.strokes
  };
};

/* --------------------------------------------------- making ------------------------------------------------------- */

/** Papers of an organisation the player did not found are marked on every page, whoever is said to have made them. */
const printed = (company: Company, doc: PaperDoc): Uint8Array =>
  printPaper(isOrganisation(company) ? { ...doc, game: company.name } : doc);

const working = new Map<string, Promise<Paper>>();
/** The same tap twice makes one paper. */
const once = (id: string, run: () => Promise<Paper>): Promise<Paper> => {
  const under = working.get(id);
  if (under) return under;
  const task = run().finally(() => working.delete(id));
  working.set(id, task);
  return task;
};

export interface Wish {
  /** A kind of the cabinet, or 'other'. */
  kind: string;
  title?: string;
  /** What it has to be, in plain words. For what is written to order. */
  brief?: string;
  /** Who gets it. */
  recipient?: string;
  /** What the player said about it. */
  answers?: { question: string; answer: string }[];
  /** Asks only when nothing can be written without the answer. */
  mustWrite?: boolean;
}

/** Makes a paper of the company's own, or finds the one on file. Signs it when it is one that is signed. */
export const makePaper = (companyId: Id, wish: Wish): Promise<Paper> =>
  once(`${companyId}:${wish.kind}:${wish.title ?? ''}:${wish.brief ?? ''}`, async () => {
    const company = companyById(companyId);
    if (!company) throw new Error('This company does not exist any more.');
    const kind = kindOf(wish.kind, company);
    const at = clock.now();
    if (kind?.by === 'register') {
      const paper = filed(company, kind);
      if (!paper) throw new Error('This paper comes when the company is registered.');
      const bytes = dataOf(paper.url);
      return {
        id: `register:${paper.id}`,
        companyId,
        kind: kind.id,
        title: kind.title(company),
        at: paper.at,
        url: await save(company, kind.title(company), bytes),
        sizeBytes: bytes.length,
        made: ''
      };
    }
    const signature = mySignature(company, at);
    let doc: PaperDoc;
    let signed = !!kind?.signs;
    let title = kind?.title(company) ?? wish.title ?? 'Document';
    if (kind?.id === 'owner_id') {
      const picture = await idCards(company);
      // A bare scan: a card on the company's letterhead passes for something they typed themselves.
      doc = {
        ...kind.print!(company, at),
        blocks: picture.jpeg.length ? [] : [{ text: picture.words }],
        ...(picture.jpeg.length > 0 && { picture })
      };
    } else if (kind?.print) {
      doc = { ...kind.print(company, at), from: await letterhead(company) };
    } else {
      const written = await writePaper(company, {
        ...wish,
        title: wish.title ?? kind?.title(company),
        brief: [kind?.brief, wish.brief].filter(Boolean).join('\nFor this one: ')
      });
      signed = written.signed || !!kind?.signs;
      if (written.doc.title && (!kind || kind.group === 'deals')) title = written.name || written.doc.title;
      doc = { ...written.doc, from: await letterhead(company) };
      if (written.other) doc.signatures = [{ name: written.other, open: true }];
    }
    if (signed) doc.signatures = [signature, ...(doc.signatures ?? [])];
    const bytes = printed(company, doc);
    const url = await save(company, title, bytes);
    return keepPaper({
      companyId,
      kind: kind?.id ?? 'other',
      title,
      url,
      sizeBytes: bytes.length,
      signed,
      until: kind?.lasts && at + kind.lasts,
      made: stampOf(company, kind)
    });
  });

/* ------------------------------------------------- from others ---------------------------------------------------- */

export interface OrderInput {
  kind: string;
  title: string;
  issuer: string;
  brief: string;
  costCents: number;
  waits: Ms;
}

export type Ordered = { ok: true; paper?: Paper; order?: PaperOrder } | { ok: false; message: string };

/** Orders a paper that only somebody else can issue. What they sell over the counter is there at once. */
export async function orderPaper(
  companyId: Id,
  input: OrderInput,
  source: PaySource | null
): Promise<Ordered> {
  const company = companyById(companyId);
  if (!company) return { ok: false, message: 'This company does not exist any more.' };
  if (
    Object.values(cabinet.get().orders).some(
      (o) => o.companyId === companyId && o.kind === input.kind && o.title === input.title && !o.refused
    )
  )
    return { ok: false, message: `${input.title} is on its way already.` };
  if (input.kind === 'good_standing') {
    if (!source) return { ok: false, message: 'Choose how to pay.' };
    const sold = tryService('register')?.goodStanding?.(companyId, source);
    if (!sold) return { ok: false, message: 'The state does not answer right now. Try again in a moment.' };
    if (!sold.ok) return sold;
    const bytes = dataOf(sold.paper.url);
    return {
      ok: true,
      paper: keepPaper({
        companyId,
        kind: input.kind,
        title: input.title,
        issuer: input.issuer,
        number: sold.number,
        until: clock.now() + kindOf(input.kind, company)!.lasts!,
        url: await save(company, input.title, bytes),
        sizeBytes: bytes.length,
        made: stampOf(company, kindOf(input.kind, company)),
        text: inWorld(await pdfText(bytes))
      })
    };
  }
  if (input.costCents > 0) {
    const memo = `${input.title}, ${input.issuer}`;
    if (isOrganisation(company)) {
      const paid = tryService('hq')?.book({ companyId, cents: -input.costCents, what: memo, kind: 'legal' });
      if (!paid) return { ok: false, message: `${company.name} does not have the money for this.` };
    } else if (!source) return { ok: false, message: 'Choose how to pay.' };
    const paid = source
      ? charge({
          source,
          amountCents: input.costCents,
          merchant: input.issuer.toUpperCase().slice(0, 30),
          memo: `${input.title}: ${company.legalName}`,
          category: 'legal',
          ref: `paper:${input.kind}`
        })
      : undefined;
    if (paid && !paid.ok) return { ok: false, message: paid.message };
  }
  const at = clock.now();
  const order: PaperOrder = {
    id: newId('pod'),
    companyId,
    kind: input.kind,
    title: input.title,
    issuer: input.issuer,
    brief: input.brief,
    costCents: input.costCents,
    at,
    dueAt: at + input.waits
  };
  cabinet.set((s) => void (s.orders[order.id] = order));
  if (kindOf(input.kind, company)?.issue && input.waits === 0) {
    const paper = await issue(order);
    return { ok: true, paper };
  }
  schedule('papers.issue', { orderId: order.id }, { at: order.dueAt, key: `papers.issue:${order.id}` });
  record({ text: `${playerName()} ordered "${order.title}" for ${company.legalName} from ${order.issuer}.` });
  return { ok: true, order };
}

/** Prints what was ordered. Undefined when they said no. */
async function issue(order: PaperOrder, at: Ms = clock.now()): Promise<Paper | undefined> {
  const company = companyById(order.companyId);
  const done = (refused?: string): void =>
    cabinet.set((s) => {
      if (refused) s.orders[order.id] = { ...order, refused };
      else delete s.orders[order.id];
    });
  if (!company) return void done();
  const kind = kindOf(order.kind, company);
  const number = String(rng(`paper:${order.id}`).int(10_000_000, 99_999_999));
  let doc: PaperDoc;
  let until = kind?.lasts && at + kind.lasts;
  const cannot = kind?.cannot?.(company);
  if (cannot) return void done(cannot.text);
  if (kind?.issue) doc = kind.issue(company, { at, number });
  else {
    const answer = await issueByOther(company, order, number, at);
    if (!answer.doc) return void done(answer.why || `${order.issuer} turned it down.`);
    doc = answer.doc;
    until = answer.months ? at + answer.months * 30 * DAY : undefined;
  }
  const bytes = printed(company, doc);
  const paper = keepPaper({
    companyId: order.companyId,
    kind: order.kind,
    title: order.title,
    issuer: order.issuer,
    number,
    at,
    until,
    url: await save(company, order.title, bytes),
    sizeBytes: bytes.length,
    made: stampOf(company, kind),
    text: inWorld(await pdfText(bytes))
  });
  done();
  return paper;
}

export const dropOrder = (id: Id): void => cabinet.set((s) => void delete s.orders[id]);

/**
 * What the issuer has on file under a paper: the copy somebody received is compared with it. Papers of the register are
 * printed again from the record.
 */
export async function issuedCopies(
  company: Company
): Promise<{ title: string; issuer: string; text: string }[]> {
  const sheet = sheetFor(company);
  const register = tryService('register')?.papers(company.id) ?? [];
  const copies = await Promise.all(
    register
      .filter(({ name }) => /^certificate|^register-extract|^tax-number|ein\.pdf$/.test(name))
      .map(async ({ title, name, url }) => ({
        title,
        issuer: sheet
          ? name.startsWith('tax')
            ? sheet.taxOffice
            : sheet.register
          : /ein/.test(name)
            ? 'the IRS'
            : 'the State of Delaware',
        text: inWorld(await pdfText(dataOf(url)))
      }))
  );
  const issued = Object.values(cabinet.get().items).flatMap(({ companyId, title, issuer, text }) =>
    companyId === company.id && issuer && text ? [{ title, issuer, text }] : []
  );
  return [...copies, ...issued];
}

/** The papers of an organisation go with the job. */
export async function dropCabinet({ id, name }: { id: Id; name: string }): Promise<void> {
  if (!name || !isOrganisation({ id })) return;
  cabinet.set((s) => {
    for (const all of [s.items, s.orders])
      for (const one of Object.values(all)) if (one.companyId === id) delete all[one.id];
    delete s.known[id];
  });
  await vfs.rm('phone', `/Documents/${fileName(plain(name))}`).catch(() => undefined);
}

export const startMaking = (): Unsubscribe[] => [
  onTask('papers.issue', async ({ orderId }, task) => {
    const order = cabinet.get().orders[orderId];
    if (!order || order.refused) return;
    try {
      const paper = await issue(order, task.at);
      const refused = cabinet.get().orders[orderId]?.refused;
      if (!paper && !refused) return;
      notify({
        appId: 'company',
        title: paper ? order.issuer : `${order.issuer} said no`,
        body: paper ? `${order.title} is here.` : `${order.title}: ${refused}`,
        path: legalPath(order.companyId),
        group: 'company:papers',
        at: task.at
      });
      record({
        text: paper
          ? `${order.issuer} issued "${order.title}" for ${companyById(order.companyId)?.legalName}.`
          : `${order.issuer} refused "${order.title}" for ${companyById(order.companyId)?.legalName}: ${refused}`,
        at: task.at
      });
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: HOUR / 4 };
      throw error;
    }
  }),
  bus.on('company.changed', ({ company, event }) => {
    if (event !== 'dissolved') return;
    cabinet.set((s) => {
      for (const order of Object.values(s.orders))
        if (order.companyId === company.id) delete s.orders[order.id];
    });
  })
];
