import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { fileOf } from '@/world/account-desk/files';
import { agreementsWith } from '@/world/agreements';
import { inHomeTime } from '@/world/brief';
import { mail, sms } from '@/world/comms';
import { holdings, standing } from '@/world/holdings';
import { roleIn } from '@/world/inname';
import { overlap, readJournal } from '@/world/journal';
import { money, usd } from '@/world/money';
import { companyById, companyFor, factsOf } from '@/world/papers/facts';
import { kindsFor } from '@/world/papers/kinds';
import { lineOf } from '@/world/papers/make';
import { getPlayer, playerName } from '@/world/player';
import { playerKnows } from '@/world/story/door';
import { getBrand } from '@/ui/brands';
import { isOurs } from './state';
import type { Agreement } from '@/contracts/agreements';
import type { Company } from '@/contracts/company';
import type { JournalEntry } from '@/world/journal';
import type { Ms } from '@/contracts/common';
import type { Talk } from './types';

/** What the player knows, as blocks for a prompt. Never what only the other side knows: no opinion of theirs, no plan. */

const day = (at: Ms): string => inHomeTime(at, { month: 'short', day: 'numeric', year: 'numeric' });
const when = (at: Ms): string =>
  inHomeTime(at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** How much of a long conversation is read: the beginning says what it is about, the end what is open. */
const LINES = 14;
const LONG = 2600;

const cut = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max * 0.7)}\n[...]\n${text.slice(-max * 0.3)}`;

export function conversation({ lines, with: other }: Talk): string {
  if (!lines.length)
    return '<conversation>\nNothing was said yet. This is the first message.\n</conversation>';
  const shown = lines.length > LINES ? [lines[0], ...lines.slice(1 - LINES)] : lines;
  const text = shown.map((line, i) => {
    const newest = i >= shown.length - 3;
    const who = line.mine ? `${playerName()} (you)` : (line.name ?? other);
    const files = line.files?.length ? `\n[with the files: ${line.files.join(', ')}]` : '';
    return `[${when(line.at)}] ${oneLine(who)}: ${quoted(cut(line.text, newest ? LONG * 2 : LONG / 2) + files)}`;
  });
  if (lines.length > LINES) text.splice(1, 0, `[${lines.length - LINES} more messages in between]`);
  // The assistants work without the rules of the world, so what a GIF is has to be said here.
  const note = text.some((line) => /\[(?:gif|image|sent a)\b/i.test(line))
    ? '\nIn square brackets stands what somebody sent as a picture: what it usually says and what it shows. It was said like words: take it as it is meant here, to whom and about what, and answer that, not the picture.'
    : '';
  return `<conversation>\n${text.join('\n')}\n</conversation>\nIrony counts as what it means: praise or applause for something that went wrong is scorn, not praise.${note}`;
}

const duty = (o: Agreement['obligations'][number], who: string): string =>
  `${o.by === 'player' ? 'you' : who} ${o.status === 'met' ? 'did' : 'must'}: ${o.text}${o.dueAt && o.status !== 'met' ? ` (by ${day(o.dueAt)})` : ''}${o.status === 'missed' ? ' (missed)' : ''}`;

function contracts({ actorId, companyId }: Talk): string[] {
  if (!actorId) return [];
  return agreementsWith(actorId)
    .filter(
      ({ status, offeredAt }) => ['offered', 'signed'].includes(status) || clock.now() - offeredAt < 90 * DAY
    )
    .filter((a) => (companyId ? a.companyId === companyId : !roleIn(a.companyId)))
    .slice(-4)
    .map((a) =>
      oneLine(
        [
          `Contract "${a.title}" (${a.kind}), ${a.status === 'offered' ? 'waits for a signature' : a.status}`,
          a.valueCents && `worth ${usd(a.valueCents)}`,
          a.penaltyCents && `damages if you break it ${usd(a.penaltyCents)}`,
          a.endsAt && `runs until ${day(a.endsAt)}`,
          a.confidential && 'confidential',
          ...a.obligations.slice(0, 8).map((o) => duty(o, a.counterpartyName)),
          a.claim && `they demand ${usd(a.claim.amountCents)}: ${a.claim.reason}`,
          a.owed && `they owe you ${usd(a.owed.amountCents)}`
        ]
          .filter(Boolean)
          .join('; ')
      )
    );
}

/** What the other side's own customer page shows the player. */
function record({ actorId, companyId }: Talk): string[] {
  // What they keep is a file on the player as a customer, not on a company they run.
  const file = actorId && !companyId ? fileOf(actorId) : undefined;
  if (!file) return [];
  const list = (label: string, all: string[]): string | false =>
    all.length > 0 && `${label}: ${all.join('; ')}`;
  return [
    `Your customer record with them (${file.number}): ${file.subject}, ${file.status}${file.reason ? `, ${file.reason}` : ''}`,
    list(
      'They want',
      file.requirements.map(({ text, state, why }) => `${text} (${state}${why ? `, ${why}` : ''})`)
    ),
    list(
      'Your terms',
      file.terms.map(({ label, value }) => `${label}: ${value}`)
    ),
    list(
      'Invoices',
      file.invoices
        .filter(({ status }) => status === 'open' || status === 'paid')
        .slice(-4)
        .map((i) => `${i.number} ${usd(i.amountCents)} for ${i.text}, ${i.status}, due ${day(i.dueAt)}`)
    ),
    list(
      'They keep for you',
      file.bookings.filter((b) => b.status !== 'cancelled').map((b) => b.what)
    ),
    list(
      'They promised',
      file.promises.filter((p) => p.status === 'open').map((p) => `${p.text} by ${day(p.dueAt)}`)
    )
  ].flatMap((line) => (line ? [oneLine(line)] : []));
}

const DEALT =
  /^(.{2,60}?) (?:emailed|texted|messaged|wrote to|phoned|called|answered|approved|declined|refused|offered)\b/;

/** Mail, calls and decisions between the player and somebody else, of whom nobody has said a word here. */
export function elsewhere(
  { who, text, public: open }: Pick<JournalEntry, 'who' | 'text' | 'public'>,
  talk: Pick<Talk, 'actorId'>,
  said: string
): boolean {
  const by = DEALT.exec(text)?.[1];
  if (!by || open || !talk.actorId || who.includes(talk.actorId)) return false;
  const low = said.toLowerCase();
  const names = [...who.flatMap((id) => getActor(id)?.name ?? []), ...(by === playerName() ? [] : [by])];
  return names.length > 0 && !names.some((name) => low.includes(name.toLowerCase()));
}

/** What happened with them, and what else in the player's life touches this. */
function past(talk: Talk, said: string): string[] {
  const all = readJournal({ limit: 600 }).entries;
  const now = clock.now();
  const scored = all.map((entry) => ({
    entry,
    score:
      (talk.actorId && entry.who.includes(talk.actorId) ? 1 : 0) +
      overlap(entry.text, said) * 1.5 +
      entry.weight * 0.5 -
      Math.min(1, (now - entry.at) / (120 * DAY)) * 0.4
  }));
  const began = talk.lines[0]?.at ?? now;
  return scored
    .filter(
      ({ entry, score }) =>
        score > 0.55 &&
        // What they asked one company is not asked again at the next one, however alike the two matters sound.
        !elsewhere(entry, talk, said) &&
        // Getting into the console comes with the job. Read alone it sounds like a break-in.
        !/ got access to the internal console of /.test(entry.text) &&
        // What stands in the conversation itself is read there.
        !(talk.actorId && entry.who.includes(talk.actorId) && entry.at >= began - 60_000)
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .sort((a, b) => a.entry.at - b.entry.at)
    .map(({ entry }) => oneLine(`${day(entry.at)}: ${entry.text}`));
}

const NAMES = /(?<![@\w.-])(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi;
const BROKEN =
  /\b(?:outages?|down(?:time)?|offline|incidents?|degraded|broke|broken|unavailable|crash\w*|failures?)\b/i;

/** What can be looked up about the thing they ask: whose a web address is, and what really failed at the company. */
function lookedUp(talk: Talk, said: string): string[] {
  const lines: string[] = [];
  const owned = tryService('web')?.domains() ?? [];
  const theirs = talk.address?.split('@')[1]?.toLowerCase();
  if (/\b(?:domains?|names?|web address)\b/i.test(said))
    for (const host of [
      ...new Set((said.toLowerCase().match(NAMES) ?? []).map((n) => n.replace(/^www\./, '')))
    ].slice(0, 4)) {
      if (host === theirs) continue;
      const mine = owned.find(({ name }) => name === host);
      lines.push(
        mine
          ? `The web address ${host} is theirs, registered until ${day(mine.expiresAt)}.`
          : `The web address ${host} is not among the ones they have registered here.`
      );
    }
  const domain = companyIn(talk)?.domain;
  if (domain && BROKEN.test(said)) {
    const all = tryService('status')?.incidents(domain, 60).slice(0, 4) ?? [];
    lines.push(
      ...all.map(({ title, impact, components, from, resolvedAt, updates: [last] }) =>
        oneLine(
          `Outage on the public status page of ${domain}: ${title} (${impact}, ${components.slice(0, 4).join(', ')}), from ${when(from)} ${resolvedAt ? `until ${when(resolvedAt)}` : 'and not over'}${last ? `. ${last.text.slice(0, 260)}` : ''}`
        )
      ),
      ...(all.length ? [] : [`No outage of ${domain} is on record in the last 60 days.`])
    );
  }
  return lines;
}

export const saidIn = ({ subject = '', lines }: Talk): string =>
  [subject, ...lines.map(({ text }) => text)].join('\n');

/** Whoever pays or proves something does it with a card or a paper, never with a number in a chat. */
const PRIVATE = /^(For payments to the company|Bank of the company|Money of the owner|Owners|Income so far)$/;
/** What a public text may hold. A number, an address or a tax number in a post stays there for everybody. */
const PUBLIC = /^(Company|Legal name|Website|X account|What the company does|Products|Founded|Offices)$/;

/** The company a conversation runs for: the one whose mailbox it lies in, or one of the player's own. */
export const companyIn = (talk: Talk): Company | undefined =>
  talk.companyId ? companyById(talk.companyId) : companyFor(saidIn(talk));

function self(talk: Talk): string[] {
  const company = companyIn(talk);
  const tells = (label: string): boolean => !talk.open || PUBLIC.test(label);
  const role = roleIn(talk.companyId);
  if (talk.companyId && company)
    return [
      // Whoever plays them remembers somebody else in this chair and would doubt it.
      role
        ? `${playerName()} is the ${role.title} of ${company.name}, since ${day(role.since)}. That is settled: whoever else you remember in this office does not hold it here. They decide, sign and speak for ${company.name} to staff, clients, courts and the press, ${role.seated ? `alone up to ${usd(role.aloneCents, { compact: true })}, above that with its board` : 'without asking anybody'}.`
        : `${playerName()}, for ${company.name}:`,
      ...factsOf(company)
        .filter(({ label }) => tells(label))
        .map(({ label, value }) => oneLine(`${label}: ${value}`))
    ];
  const domains = (tryService('web')?.domains() ?? []).filter(({ releasedAt }) => !releasedAt).slice(-30);
  const elsewhere = [
    ...Object.keys(holdings.get().items).map(standing),
    !talk.open &&
      getPlayer()?.phone &&
      `Their phone, only for somebody who has to call them: ${getPlayer()?.phone}`,
    domains.length > 0 && `Domains they own: ${domains.map(({ name }) => name).join(', ')}`
  ].filter((line) => !!line) as string[];
  if (!company) return [`${playerName()}. They have no company of their own.`, ...elsewhere];
  return [
    `${playerName()}, for the company ${company.legalName}:`,
    ...factsOf(company)
      .filter(({ label }) => !PRIVATE.test(label) && tells(label))
      .map(({ label, value }) => oneLine(`${label}: ${value}`)),
    ...elsewhere
  ];
}

/** Everything one could say to the other side. No balances: those only an adviser gets to see. */
export function knowledge(talk: Talk): string {
  const actor = talk.actorId ? getActor(talk.actorId) : undefined;
  const block = (name: string, lines: string[]): string | false =>
    lines.length > 0 && `<${name}>\n${lines.join('\n')}\n</${name}>`;
  return [
    `Now: ${inHomeTime(clock.now(), { dateStyle: 'full', timeStyle: 'short' })}.`,
    block('me', self(talk)),
    block('other_side', [
      oneLine(
        [
          talk.with,
          talk.address,
          actor && (actor.occupation ?? actor.headline ?? actor.bio),
          actor && actor.reach > 5000 && `followed by ${actor.reach.toLocaleString('en-US')} people`
        ]
          .filter(Boolean)
          .join(', ')
      ),
      ...record(talk)
    ]),
    block('contracts_with_them', contracts(talk)),
    block('what_happened_before', past(talk, saidIn(talk))),
    playerKnows(saidIn(talk), actor),
    block('also_true', [...(talk.facts ? [talk.facts] : []), ...lookedUp(talk, saidIn(talk))])
  ]
    .filter(Boolean)
    .join('\n');
}

/** Papers that can really go along with an answer. */
export function cabinet(talk: Talk): string {
  const company = talk.papers ? companyIn(talk) : undefined;
  if (!company) return '<papers>\nNothing can be attached here.\n</papers>';
  const lines = kindsFor(company).flatMap((kind) => {
    const { title, state, asks } = lineOf(company, kind);
    // What costs money or needs an answer first is ordered on the card in the mail, not by a sentence.
    if (!['ready', 'make'].includes(state) || asks.length > 0) return [];
    return [`${kind.id}: ${title}`];
  });
  return `<papers>\n${lines.join('\n') || 'none'}\n</papers>`;
}

/** Cash, cards and debts, for advice alone. */
export function purse(): string {
  const { accounts } = money.get();
  const lines = Object.values(accounts)
    .filter(({ status }) => status !== 'closed')
    .map((a) =>
      oneLine(
        `${getBrand(a.institution)?.name ?? a.institution} ${a.kind} (${a.owner}, ${a.holder}): ${usd(a.balanceCents)}`
      )
    );
  return `<money>\n${lines.join('\n') || 'no account'}\n</money>`;
}

/* ------------------------------------------------- how they write ------------------------------------------------ */

const strip = (text: string): string =>
  text
    .split(/\n(?:On .{8,120}wrote:|-{5,}|>)/)[0]
    .replace(/\s+/g, ' ')
    .trim();

/** The player's own words, newest first: what they typed themselves, not what was written for them. */
export function ownWords(talk?: Talk): string[] {
  const here = (talk?.lines ?? [])
    .filter(({ mine }) => mine)
    .map(({ text, at }) => ({ text, at: at + 30 * DAY }));
  const mails = mail
    .get()
    .items.filter(({ provenance, folder }) => provenance === 'player' && folder === 'sent')
    .slice(0, 40)
    .map(({ text, at }) => ({ text, at }));
  const texts = sms
    .get()
    .messages.filter(({ direction }) => direction === 'out')
    .slice(-30)
    .map(({ body, at }) => ({ text: body, at }));
  const seen = new Set<string>();
  return [...here, ...mails, ...texts]
    .sort((a, b) => b.at - a.at)
    .map(({ text }) => strip(text))
    .filter((text) => text.length > 3 && !isOurs(text) && !seen.has(text) && !!seen.add(text))
    .slice(0, 9)
    .map((text) => (text.length > 220 ? `${text.slice(0, 220)}...` : text));
}

export function manner(talk: Talk | undefined, raw: boolean): string {
  const words = ownWords(talk);
  return `<how_i_write>\n${
    words.length
      ? words.map((text) => `- ${oneLine(text)}`).join('\n')
      : 'Nothing is known yet: short, direct, plain words.'
  }\n${raw ? 'Keep their spelling, lower case and slips.' : 'Keep their directness and length, but with clean spelling and punctuation.'}\n</how_i_write>`;
}
