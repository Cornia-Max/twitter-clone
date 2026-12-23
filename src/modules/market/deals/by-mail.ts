import { schedule } from '@/kernel/scheduler';
import { actors, getActor } from '@/world/actors';
import { mail } from '@/world/comms';
import { actorOfDomain } from '@/world/desks';
import { controls } from '@/world/holdings';
import { roleInMail } from '@/world/inname';
import { findOrg, orgActor, orgOf } from '@/world/orgs';
import { change, deals, isRunning, pursuitOf, startPursuit } from './state';
import { learnWorth } from './steps';
import { hear, listen } from './talk';
import type { Email } from '@/contracts/comms';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id } from '@/contracts/common';

/**
 * Whoever writes to a company that they want to buy it, writes to its owners, whichever mailbox the letter lands in.
 * Such a mail opens a deal at once; support and sales never get to answer it.
 */

const UNIT: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mm: 1e6,
  mn: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9
};
const SUM =
  /(?:\b(?:for|of|at|offer(?:ing)?|pay|price|bid)\b[^.\n$]{0,40}?)(?:US)?\$\s?(\d[\d,]*(?:\.\d+)?)\s?(k|thousand|mm|mn|m|million|bn|b|billion)?\b/gi;

/** The price they name, when it is plain which number that is. */
export function priceIn(text: string): Cents | undefined {
  const all = new Set(
    [...text.matchAll(SUM)].map(([, value, unit]) =>
      Math.round(Number(value.replaceAll(',', '')) * (UNIT[unit?.toLowerCase() ?? ''] ?? 1) * 100)
    )
  );
  const [only] = all;
  return all.size === 1 && only > 100_000 ? only : undefined;
}

/** The part they are after, 0..1. */
export function shareIn(text: string): number {
  const [, value] = /\b(\d{1,3}(?:\.\d+)?)\s?(?:%|per ?cent)\s+(?:of|stake|share|interest)/i.exec(text) ?? [];
  if (value) return Math.min(1, Math.max(0.001, Number(value) / 100));
  if (/\bmajority\b/i.test(text)) return 0.51;
  return /\bminority (?:stake|share|interest)\b/i.test(text) ? 0.1 : 1;
}

const escaped = (text: string): string => text.replace(/[^\p{L}\p{N}]+/gu, '[^\\p{L}\\p{N}]+');
const WISH = String.raw`\b(?:buy(?:ing)?|acquir(?:e|ing)|purchas(?:e|ing)|take over|taking over|acquisition of|takeover of|purchase of|buyout of|merger with|merge with)\s+(?:out\s+)?(?:(?:all|the|a|an|100 ?%|whole|entire|full|\d{1,3}(?:\.\d+)? ?(?:%|percent)|majority|minority|controlling|stake|share|shares|interest|part|of|in|company)\s+){0,8}`;
/** What may stand behind the name when the company is meant and not something it sells. */
const AFTER = String.raw`(?=\s*(?:$|[.,;:!?)\n]|\b(?:for|at|in|and|as|or|outright|with|from|because|to|on|by|this|now|entirely|completely|is|would|inc|corp|ltd|llc|so|if|before|through|under|today|together|directly)\b))`;
const NOT = /\b(?:not|never|no longer|don['’]t|nobody|without)\b[^.!?\n]{0,30}$/i;

/** 'We want to acquire Cohere', 'an offer to buy your company', but neither 'buy your GPUs' nor 'Cohere's licence'. */
export function wantsToBuy(text: string, names: string[]): boolean {
  const whole = names.filter((name) => name.length > 1).map(escaped);
  const wish = new RegExp(
    `${WISH}(?:(?:${whole.join('|') || '(?!)'})${AFTER}|your (?:whole |entire )?(?:company|business|firm|start-?up)(?!['’]s|\\s+(?:plan|licen|account|subscription|service|product|tier))|you (?:out|outright|entirely)\\b)`,
    'giu'
  );
  return [...text.matchAll(wish)].some(({ index }) => !NOT.test(text.slice(Math.max(0, index - 60), index)));
}

/** The words of the mail itself, without what is quoted below it. */
const ownWords = (text: string): string =>
  text
    .split(/\n(?:On .{6,140} wrote:|-{2,} ?(?:Original|Forwarded) message)/i)[0]
    .split('\n')
    .filter((line) => !line.startsWith('>'))
    .join('\n')
    .trim();

const domainOf = (address: string): string => address.toLowerCase().split('@').pop() ?? '';

function companyAt(address: string): Actor | undefined {
  const domain = domainOf(address);
  const org = findOrg(domain);
  if (org) return org.sector === 'government' || org.sector === 'regulator' ? undefined : orgActor(org);
  const known =
    actorOfDomain(domain) ??
    Object.values(actors.get().byId).find(
      ({ kind, handles }) => kind === 'org' && handles.email?.split('@').pop()?.toLowerCase() === domain
    );
  return known?.kind === 'org' ? known : undefined;
}

/** 'Stability AI' for stability.ai: what a company nobody has met yet may be called in the letter. */
function namesIn(domain: string): string[] {
  const [label, ...rest] = domain.split('.').slice(-2);
  return [domain, label, [label, ...rest].join(' '), label.replaceAll('-', ' ')];
}
export const readsAsOffer = (item: Email, address: string): boolean =>
  wantsToBuy(`${item.subject}\n${ownWords(item.text)}`, namesIn(domainOf(address)));

/** Goes to the people who handle such offers there, together with the conversation it belongs to. */
export function offerByMail(item: Email, address: string): boolean {
  const thread = Object.values(deals.get().items).find((p) => isRunning(p) && p.thread?.id === item.threadId);
  // What they add before anybody has answered went to the first address again.
  if (thread && domainOf(thread.thread!.to) === domainOf(address)) {
    listen(thread);
    void hear(thread.id, { ...item, text: ownWords(item.text) });
    return true;
  }
  const company = companyAt(address);
  if (!company || controls(company.id)) return false;
  const words = ownWords(item.text);
  const said = `${item.subject}\n${words}`;
  const org = orgOf(company);
  if (!wantsToBuy(said, [company.name, org?.name ?? '', ...namesIn(domainOf(address))])) return false;
  // Somebody there is in the middle of this conversation: they pass it on themselves, see `pass_on_offer`.
  const begun = mail
    .get()
    .items.some(
      (m) => m.threadId === item.threadId && m.provenance !== 'player' && m.provenance !== 'system'
    );
  if (begun) return false;
  const role = roleInMail(item);
  const running = pursuitOf(company.id);
  const p = startPursuit({
    companyId: company.id,
    share: shareIn(said),
    bidCents: priceIn(said),
    buyerId: role?.companyId,
    thread: { id: item.threadId, subject: item.subject, to: address }
  });
  if (running && !running.thread && running.stage === 'opening')
    change(p.id, (d) => void (d.thread = { id: item.threadId, subject: item.subject, to: address }));
  listen(p);
  void learnWorth(p.id).catch(() => undefined);
  void hear(p.id, { ...item, text: words }).then(() =>
    schedule(
      'market.answer',
      {
        id: p.id,
        about: `This letter reached ${address} and was carried over to the few who handle offers for the company. They answer it themselves, for the first time: who they are, and what they make of it.`,
        // Nobody leaves the letter of a company lying that everybody knows.
        sure: !!role?.real
      },
      { in: 3000, key: `answer:${p.id}` }
    )
  );
  return true;
}

/** Their last conversation by mail, for whoever sells without a marketplace. */
export function threadWith(actorId: Id): { id: Id; subject: string; to: string } | undefined {
  const last = mail
    .get()
    .items.filter((m) => m.actorId === actorId && m.folder !== 'spam')
    .reduce<Email | undefined>((latest, m) => (latest && latest.at > m.at ? latest : m), undefined);
  return (
    last && {
      id: last.threadId,
      subject: last.subject.replace(/^(?:(?:re|fwd?):\s*)+/i, ''),
      to: getActor(actorId)?.handles.email ?? last.from.email
    }
  );
}
