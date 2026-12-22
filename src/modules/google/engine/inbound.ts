import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos, clamp, hash } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { mirror } from '@/mirror';
import { noteAbout, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { mail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { actorOfDomain, deskFor } from '@/world/desks';
import { headlines } from '@/world/headlines';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { settings } from '@/world/settings';
import { receive } from './receive';
import { currentGoogle, gmail } from './state';
import { organisationAt } from './who';
import { officeHours } from './correspondence';
import type { Headline } from '@/world/headlines';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Some hours after news about the player: who writes to them because of it? */
    'gmail.reactions': { headlineIds: Id[] };
    'gmail.arrive': {
      from: { name: string; email: string };
      actorId: Id;
      subject: string;
      text: string;
      real: boolean;
    };
  }
}

/** Institutional mailboxes that do write to people in the news. Their mail is always marked as simulated. */
const DESKS = {
  techcrunch: { name: 'TechCrunch', email: 'tips@techcrunch.com', what: 'start-up and technology news desk' },
  theverge: { name: 'The Verge', email: 'tips@theverge.com', what: 'consumer technology news desk' },
  wired: { name: 'WIRED', email: 'newsdesk@wired.com', what: 'technology and culture news desk' },
  arstechnica: {
    name: 'Ars Technica',
    email: 'tips@arstechnica.com',
    what: 'technical news desk, asks precise questions'
  },
  reuters: { name: 'Reuters', email: 'newsroom@reuters.com', what: 'wire agency, business facts only' },
  ycombinator: {
    name: 'Y Combinator',
    email: 'outreach@ycombinator.com',
    what: 'accelerator, invites founders to apply'
  },
  producthunt: { name: 'Product Hunt', email: 'hello@producthunt.com', what: 'launch platform' }
} as const;
type DeskId = keyof typeof DESKS;

const SYSTEM = `You decide who emails the player out of the blue because of what recently happened, and write those emails.
Cold interest is rare and proportional to importance: 0 for trivia (below 0.05 usually nobody), one mail around 0.1 to 0.2, three or four for something everybody talks about. Returning an empty list is normal and correct.
Possible senders:
- press: a reporter asking specific questions about this event, with a deadline. Bad news brings requests for comment.
- investor: an associate or partner at a small fund, only when there is a company or product with a sign of traction. They ask for a call or numbers; they never offer money or terms.
- customer: somebody using or considering the player's product, with a concrete question, bug or complaint.
- partner: a small business proposing something that mostly helps itself.
- recruiter: only when the player looks employable or is hiring.
- vendor: a sales mail from an agency, tool or lender that scraped the news.
desk: use one of the listed real institutions only for importance above 0.15 and only for what it really does; it signs as that desk, without a personal name. For everyone else use "fictional" and invent a small organisation and a person who do not exist; never use the name of a real private person or a real company there.
Write like busy people write: short, specific to the facts given, sometimes sloppy, no flattery padding, no placeholders in brackets, no links. The subject is what they would really type. Do not claim facts that are not given.`;

const Mails = z.object({
  mails: z
    .array(
      z.object({
        kind: z.enum(['press', 'investor', 'customer', 'partner', 'recruiter', 'vendor']),
        desk: z.enum(['fictional', ...(Object.keys(DESKS) as DeskId[])]),
        personName: z.string().describe('fictional sender; empty for a desk'),
        organisation: z
          .string()
          .describe('fictional organisation, two or three words; empty for a private person or a desk'),
        role: z.string().describe('job title, or what they do'),
        subject: z.string(),
        body: z.string().describe('complete plain-text email body, 40 to 160 words'),
        delayHours: z.number().describe('0.3 to 40')
      })
    )
    .describe('0 to 4 mails')
});

const slug = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '');

/** An address for an invented organisation that no real one uses. */
async function freeDomain(organisation: string, kind: string): Promise<string> {
  const base = slug(organisation).slice(0, 24) || `office${hash(organisation) % 1000}`;
  const endings =
    kind === 'investor'
      ? ['.vc', 'capital.com', '-ventures.com']
      : kind === 'press'
        ? ['.news', '-media.com', 'daily.net']
        : ['.co', 'hq.com', '-team.com'];
  for (const ending of endings) {
    const domain = `${base}${ending}`;
    const found = await mirror.domain(domain);
    if (found && !found.registered) return domain;
  }
  return `${base}-${(hash(organisation) % 9000) + 1000}.net`;
}

async function senderFor(input: {
  kind: string;
  desk: string;
  personName: string;
  organisation: string;
  role: string;
}): Promise<{ actor: Actor; from: { name: string; email: string } } | null> {
  if (input.desk in DESKS) {
    const desk = DESKS[input.desk as DeskId];
    const domain = desk.email.split('@')[1];
    const actor = actorOfDomain(domain) ?? (await organisationAt(domain));
    return { actor, from: { name: desk.name, email: desk.email } };
  }
  const name = input.personName.trim().slice(0, 60);
  if (!name) return null;
  const organisation = input.organisation.trim().slice(0, 60);
  const base = persona(`inbound:${name}:${organisation}`);
  const [first, ...rest] = name.toLowerCase().split(/\s+/).map(slug).filter(Boolean);
  const email = organisation
    ? `${first}${rest.length && hash(name) % 2 ? `.${rest.at(-1)}` : ''}@${await freeDomain(organisation, input.kind)}`
    : `${[first, ...rest].join('.')}${hash(name) % 90}@gmail.com`;
  const actor = rememberActor({
    ...base,
    id: `mail:${email}`,
    name,
    handles: { email },
    avatarUrl: undefined,
    occupation: [input.role.trim(), organisation].filter(Boolean).join(', '),
    headline: `${input.kind}: ${input.role}${organisation ? ` at ${organisation}` : ''}`,
    bio: organisation ? `Works at ${organisation}, a small fictional organisation.` : ''
  });
  return { actor, from: { name, email } };
}

async function askWhoWrites(prompt: string): Promise<void> {
  const { mails } = await brain.json({
    task: 'mail.inbound',
    lane: 'ambient',
    system: SYSTEM,
    prompt,
    schema: Mails
  });
  for (const item of mails.slice(0, 4)) {
    const subject = item.subject.trim();
    const body = item.body.trim();
    if (!subject || !body) continue;
    const sender = await senderFor(item);
    if (!sender) continue;
    const at = clock.now() + clamp(item.delayHours, 0.3, 40) * HOUR;
    schedule(
      'gmail.arrive',
      { from: sender.from, actorId: sender.actor.id, subject, text: body, real: sender.actor.real },
      { at: item.kind === 'customer' ? at : officeHours(at, `${sender.from.email}${at}`) }
    );
  }
}

const describe = (h: Headline): string =>
  `<event importance="${h.importance.toFixed(2)}" kind="${h.kind}">\n${h.title}\n${h.facts}\n</event>`;
const deskList = `<desks>\n${Object.entries(DESKS)
  .map(([id, { name, what }]) => `${id}: ${name}, ${what}`)
  .join('\n')}\n</desks>`;

const WINDOW = 90 * MINUTE;

/** Several events close together are one story: they wait for each other and cost one call. */
function onHeadline(headline: Headline): void {
  if (headline.about !== 'player' || headline.importance < 0.05 || !currentGoogle()) return;
  if (gmail.get().toldPress.includes(headline.id)) return;
  const waiting = pendingTasks('gmail.reactions')[0];
  schedule(
    'gmail.reactions',
    { headlineIds: [...(waiting?.payload.headlineIds ?? []), headline.id].slice(-8) },
    { at: waiting?.at ?? headline.at + (0.3 + chaos.next()) * WINDOW, key: 'gmail.reactions' }
  );
}

/** Now and then somebody writes without a fresh reason: a customer, a vendor, a partner. */
async function coldMail(now: Ms): Promise<void> {
  const company = currentCompany();
  if (company?.status !== 'active') return;
  const pace = { calm: 8, normal: 4, busy: 2 }[settings.get().activity] * DAY;
  if (!gmail.get().nextColdAt)
    return gmail.set((s) => void (s.nextColdAt = now + (0.5 + chaos.next()) * pace));
  if (now < gmail.get().nextColdAt || !brainAvailable('ambient')) return;
  gmail.set((s) => void (s.nextColdAt = now + (0.5 + chaos.next()) * pace));
  await askWhoWrites(
    `${worldBrief()}\n${deskList}\nNo particular event happened. It is an ordinary week for ${company.name}, run by ${playerName()}. Decide whether anybody writes, at most one or two mails, and never from a desk.`
  );
}

/* ------------------------------------------------------- spam ----------------------------------------------------- */

const SPAM = `Write the junk mail that lands in the spam folder of an ordinary Gmail account: the clumsy, harmless kind everybody recognises from training slides. Lottery wins, unclaimed inheritances, miracle SEO, fake parcel notices, "your mailbox is full", cheap watches, business loans, surprise invoices.
Every sender and brand is invented; never name a real company, bank, person or government. No links, no phone numbers, no payment details, no attachments, no realistic instructions; where such a mail would have a button write its label in capitals.
Typical spelling, shouting and odd grammar. All different in topic, length and tone. phishing is true when it pretends to be some service asking for a login or a payment.`;

const Junk = z.object({
  mails: z
    .array(
      z.object({
        senderName: z.string(),
        senderAddress: z.string().describe('invented, nonsensical looking, ends in .example'),
        subject: z.string(),
        body: z.string().describe('30 to 110 words'),
        phishing: z.boolean()
      })
    )
    .describe('6 to 8 mails')
});

async function letSpamIn(now: Ms): Promise<void> {
  const account = currentGoogle();
  if (!account?.email || now - account.createdAt < 8 * HOUR) return;
  const { nextSpamAt, spamStock } = gmail.get();
  if (!nextSpamAt) return gmail.set((s) => void (s.nextSpamAt = now + chaos.float(0.3, 1.5) * DAY));
  if (now < nextSpamAt) return;
  gmail.set((s) => void (s.nextSpamAt = now + chaos.float(0.7, 3) * DAY));
  if (!spamStock.length) {
    if (!brainAvailable('ambient')) return;
    const { mails } = await brain.json({
      task: 'mail.spam',
      lane: 'ambient',
      system: SPAM,
      prompt: `Mailbox owner: ${playerName()}. Season: ${new Date(now).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}. Write 6 to 8 of them.`,
      schema: Junk
    });
    gmail.set((s) => {
      s.spamStock = mails.map(({ senderName, senderAddress, subject, body, phishing }) => ({
        from: { name: senderName.slice(0, 80), email: junkAddress(senderAddress) },
        subject: subject.slice(0, 160),
        text: body.replace(/https?:\/\/\S+/g, '').trim(),
        phishing
      }));
    });
  }
  const [next] = gmail.get().spamStock;
  if (!next) return;
  gmail.set((s) => void s.spamStock.shift());
  receive({
    from: next.from,
    to: { name: account.displayName, email: account.email },
    subject: next.subject,
    text: next.text,
    spam: true,
    provenance: 'fictional'
  });
}

/** Whatever the model proposes, the domain stays in the space reserved for examples: it can never be somebody's. */
export function junkAddress(proposed: string): string {
  const [local = 'info', host = 'mail'] = proposed.toLowerCase().trim().split('@');
  const name =
    (host.replace(/\.[a-z]+$/, '').replace(/[^a-z0-9-]+/g, '-') || 'mail')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'mail';
  return `${local.replace(/[^a-z0-9._-]/g, '').slice(0, 40) || 'info'}@${name}.example`;
}

export const startInbound = (): Unsubscribe[] => [
  bus.on('headline', onHeadline),
  onTask('gmail.reactions', async ({ headlineIds }) => {
    const events = headlines.get().items.filter(({ id }) => headlineIds.includes(id));
    if (!events.length || !currentGoogle()) return;
    if (clock.now() - events[0].at > 3 * DAY) return;
    if (!brainAvailable('ambient')) return { retryIn: 2 * HOUR };
    const already = mail
      .get()
      .items.filter(
        (m) => m.folder === 'inbox' && m.provenance === 'fictional' && clock.now() - m.at < 7 * DAY
      )
      .slice(0, 8)
      .map((m) => `- ${m.from.name}: ${m.subject}`);
    try {
      await askWhoWrites(
        `${worldBrief()}\n${deskList}\n${events.map(describe).join('\n')}\n${already.length ? `Already written to the player this week:\n${already.join('\n')}\n` : ''}Who writes to ${playerName()} because of this?`
      );
      gmail.set((s) => void s.toldPress.push(...headlineIds));
    } catch (error) {
      if (error instanceof BrainError) return error.problem === 'refused' ? undefined : { retryIn: HOUR };
      throw error;
    }
  }),
  onTask('gmail.arrive', ({ from, actorId, subject, text, real }, task) => {
    const account = currentGoogle();
    if (!account?.email) return;
    noteAbout(actorId, `Wrote to the player: "${subject}"`, 0, 3);
    receive({
      from,
      to: { name: account.displayName, email: account.email },
      subject,
      text,
      actorId: deskFor(from.email) ? undefined : actorId,
      provenance: real ? 'simulated' : 'fictional',
      at: task.at
    });
  })
];

let busy = false;
/** Called by the world loop every half hour. */
export async function inboundTick(now: Ms): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await letSpamIn(now);
    await coldMail(now);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  } finally {
    busy = false;
  }
}
