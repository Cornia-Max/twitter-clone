import { usd } from '@/world/money';
import { methodOnFile, setMethodOnFile } from '@/world/methods';
import { describeSource, listPaymentSources } from '@/ui/payment-sources';
import { tryService } from '@/kernel/services';
import { checkDomain, registerDomain } from '../../domains';
import { connectDomain, rememberDomain } from '../../point';
import { domainConfig } from '../../resolve';
import { cleanDomain, registrableDomain } from '../../tlds';
import { web } from '../../state';
import { domainWords, ownDomains, projectOfDomain, waitForHost, zoneWords } from '../look';
import { stopped } from './types';
import type { PaymentSource } from '@/ui/payment-sources';
import type { DomainQuote } from '@/contracts/web';
import type { Action, Context, Done } from './types';

const hostIn = (text = ''): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/?#].*$/, '');
/** What the first payment is. Some endings are only sold for two years. */
const costOf = (quote: DomainQuote): number => quote.priceCents + quote.renewalCents * (quote.minYears - 1);
const years = ({ minYears }: DomainQuote): string => (minYears > 1 ? ` for ${minYears} years` : '');

const connect: Action = {
  name: 'connect-domain',
  args: 'domain="tidewell.com"',
  about:
    'puts a domain the person owns on this project and makes it work: adds it with www, writes the right records wherever they are kept, removes parking pages and wrong or useless records, leaves mail alone, waits for the certificate, opens the page. Also THE repair for a domain that does not work, whatever is wrong with it.',
  kind: 'do',
  icon: 'domain',
  begin: ({ domain }) => `Pointing ${hostIn(domain)} at your site`,
  button: ({ domain }) => `Connect ${hostIn(domain)}`,
  async run({ domain }, { project, tell, signal }) {
    const host = hostIn(domain);
    if (!project || !host) return { ok: false, say: 'Which domain?' };
    const before = rememberDomain(host);
    const pointed = connectDomain(project.id, host);
    const undo = pointed.did.length
      ? { undo: { do: 'names' as const, projectId: project.id, before } }
      : undefined;
    const did = pointed.did.join('. ');
    if (!pointed.ok)
      return {
        ok: false,
        say: `${did ? `${did}. ` : ''}${pointed.text ?? 'That did not work.'}${
          pointed.problem === 'not_yours'
            ? ` Domains they own: ${
                ownDomains()
                  .map(({ name }) => name)
                  .join(', ') || 'none'
              }.`
            : ''
        }`,
        label: pointed.text,
        ...undo
      };
    if (!web.get().projects[project.id]?.productionId)
      return {
        ok: true,
        say: `${did || 'The records were right already'}. ${pointed.host} leads to this project, but nothing is published yet, so visitors see a 404 page. Publish now.`,
        label: `${pointed.host} leads to your site`,
        changed: true,
        ...undo
      };
    const seen = await waitForHost(project.id, pointed.host, tell, signal);
    return {
      ok: seen.ok,
      say: `${did || 'The records were right already'}. https://${pointed.host} ${seen.ok ? 'opens' : 'does not open yet'}: ${seen.text}`,
      label: seen.ok ? `${pointed.host} shows your site` : `${pointed.host} does not open yet`,
      changed: true,
      ...undo
    };
  }
};

const off: Action = {
  name: 'remove-domain',
  args: 'domain="tidewell.com"',
  about: 'takes a domain off this project. The person keeps the domain.',
  kind: 'do',
  icon: 'domain',
  begin: ({ domain }) => `Taking ${hostIn(domain)} off this project`,
  button: ({ domain }) => `Take ${hostIn(domain)} off`,
  run({ domain }, { project }) {
    const host = hostIn(domain);
    const names = (project?.domains ?? [])
      .map(({ name }) => name)
      .filter((name) => name === host || name === `www.${host}`);
    if (!project || !names.length)
      return Promise.resolve({ ok: false, say: `${host} is not on this project.` });
    const before = rememberDomain(host);
    for (const name of names) tryService('web')?.removeDomain(project.id, name);
    return Promise.resolve({
      ok: true,
      say: `${host} is off.`,
      label: `${host} taken off`,
      changed: true,
      undo: { do: 'names', projectId: project.id, before }
    });
  }
};

const check: Action = {
  name: 'check-domain',
  args: 'domain="tidewell.com"',
  about: 'who keeps the records of a domain, what they are, what the internet finds, on which project it is.',
  kind: 'look',
  icon: 'look',
  free: true,
  begin: ({ domain }) => `Checking ${hostIn(domain)}`,
  async run({ domain }) {
    const host = hostIn(domain);
    const own = ownDomains().find(({ name }) => name === registrableDomain(host));
    if (!own) {
      const quote = await checkDomain(host, 'Vercel');
      return {
        ok: true,
        say: quote.available
          ? `Nobody owns ${host}. It costs ${usd(costOf(quote))}${years(quote)}, then ${usd(quote.renewalCents)} a year.`
          : `${host} belongs to somebody else. ${quote.reason ?? ''}`
      };
    }
    const project = projectOfDomain(host);
    const on = project?.domains.map(({ name }) => `${name} ${domainWords(domainConfig(project, name))}`);
    return {
      ok: true,
      say: `${zoneWords(own)}. ${project ? `On the project ${project.name}: ${on?.join(' | ')}` : 'On no project yet.'}`,
      label: `Checked ${host}`
    };
  }
};

const MONEY = String.raw`(?:(?:us)?\$\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:\$|usd|us dollars?|dollars?|bucks))`;
const cents = (text: string): number => Math.round(Number(text.replace(/,/g, '')) * 100);
/** What a sum belongs to when it is not the price of the domain: something the site sells. */
const SOLD =
  /^\s*(?:\/|(?:a|per|each)\s+(?:month|mo\b|seat|user|person|ticket|bag|piece)|monthly|(?:[\w-]+\s+){0,2}(?:plan|plans|subscription|membership|tier|ticket|tape|album|course|shirt|bag|box|book|product|item)\b)/i;
const NAME = /\b(?:domains?|address|web ?name|names?|url)\b|[a-z0-9-]+\.[a-z]{2,}\b/i;
/** 'under', 'must not cost more than', '... tops': whatever follows or stands before is the most they pay. */
const BEFORE_LIMIT =
  /(?:under|below|less than|cheaper than|(?:not|no|never)(?: \w+){0,3} (?:more|over|above)(?: than)?|not (?:over|above)|at most|up to|max(?:imum)?(?: of)?|budget(?: is| of|:)?|limit(?: is| of|:)?|within|(?:can|will|could|want to|wanna) (?:pay|spend)(?: up to)?|unter|höchstens|maximal|bis(?: zu)?|nicht mehr als)\s*$/i;
const AFTER_LIMIT =
  /^\s*(?:tops|max(?:imum)?\b|at (?:the )?most|or (?:less|under|cheaper)|is (?:my|the) (?:limit|max|budget))/i;
/** A bare number is money only where a sum belongs: 'under 15', not 'up to 500 members'. */
const BARE = /^\s*(?:$|[.,;!?)]|for\b|and\b|a year\b|per year\b|or\b|pls\b|please\b)/i;

/** The prices the person named for a domain, in cents. */
function limitsIn(asked: string): number[] {
  const found: number[] = [];
  // 'and', a comma or a full stop begins something else: '$19 plan and a domain under $15'.
  const clauses = asked.split(/(?<=[.!?;\n])\s+|,\s+|\s+(?:and|but|und|aber)\s+/i);
  for (const [i, clause] of clauses.entries()) {
    for (const hit of clause.matchAll(new RegExp(MONEY, 'gi'))) {
      const [before, after] = [clause.slice(0, hit.index), clause.slice(hit.index + hit[0].length)];
      const limit = BEFORE_LIMIT.test(before) || AFTER_LIMIT.test(after);
      if (SOLD.test(after)) continue;
      const near = NAME.test(clause) || (limit && NAME.test(clauses.slice(0, i).join(' ')));
      if (limit || near) found.push(cents(hit[1] ?? hit[2]));
    }
    for (const hit of clause.matchAll(/(?<![$\d.,])\d[\d,]*(?:\.\d+)?/g)) {
      const [before, after] = [clause.slice(0, hit.index), clause.slice(hit.index + hit[0].length)];
      if ((BEFORE_LIMIT.test(before) && BARE.test(after)) || AFTER_LIMIT.test(after))
        found.push(cents(hit[0]));
    }
  }
  return found;
}

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}$.]+/gu, ' ')
    .trim();
/** Without a price in the message, this is as far as a yes to "buy a domain" goes. */
const USUAL = 6000;
/** "Do not buy", "how much is it to buy": the words are there, the order is not. */
const NO_ORDER =
  /(?:\b(?:not|never|without|dont|don t|doesn t|won t|wouldn t|nicht|kein(?:e|en)?|how much|what (?:does|would|do)|was kostet|should i|is it (?:worth|smart))\b)(?:\s+[\p{L}\p{N}$]+){0,6}\s*$/u;

/**
 * Whether the person asked for this purchase themselves: their own words have to be in the message as an order, and a
 * price they named anywhere in it is never passed.
 */
export function mayPay(asked: string, words: string | undefined, price: number): boolean {
  const said = plain(words ?? '');
  if (said.length < 6) return false;
  const orders = asked
    .split(/(?<=[.!?;\n])\s+/)
    .map(plain)
    .filter((sentence) => sentence.includes(said) || said.includes(sentence));
  if (!plain(asked).includes(said) || !orders.length) return false;
  const ordered = orders.some((sentence) => {
    const at = sentence.indexOf(said);
    return (
      !NO_ORDER.test(sentence.slice(0, Math.max(0, at))) &&
      !/^(?:do not|don t|dont|never|how much|should i)\b/.test(sentence.slice(Math.max(0, at)))
    );
  });
  if (!ordered) return false;
  const limits = limitsIn(asked);
  return price <= (limits.length ? Math.min(...limits) : USUAL);
}

/** The card on file at Vercel, or the first one with enough money. */
export function payerFor(costs: number): PaymentSource | undefined {
  const good = (source: PaymentSource | undefined): PaymentSource | undefined =>
    source && !source.disabled && source.availableCents >= costs ? source : undefined;
  return good(describeSource(methodOnFile('vercel'))) ?? listPaymentSources().find(good);
}

const find: Action = {
  name: 'find-domains',
  args: 'names="tidewell.com, tidewell.studio, gettidewell.com" max="15"',
  about:
    'asks the registry which of up to 15 names nobody owns, and what they cost. You think up the names: short, easy to say, fitting the company; nearly every single English word with .com is taken, so mix in two-word names and other endings (.co .app .studio .dev .io .shop .site .xyz).',
  kind: 'look',
  icon: 'domain',
  free: true,
  begin: () => 'Looking for free domains',
  async run({ names = '', max }, { signal, tell }) {
    const wanted = [...new Set(names.split(/[\s,]+/).map(cleanDomain))].filter(Boolean).slice(0, 15);
    if (!wanted.length) return { ok: false, say: 'Give names to look for.' };
    tell(`Asking for ${wanted.slice(0, 3).join(', ')}${wanted.length > 3 ? ' and more' : ''}`);
    const quotes = await Promise.all(wanted.map((name) => checkDomain(name, 'Vercel').catch(() => null)));
    stopped(signal);
    const most = max ? Number(max.replace(/[^\d.]/g, '')) * 100 : Infinity;
    const free = quotes.filter((q): q is DomainQuote => !!q?.available);
    const good = free.filter((q) => costOf(q) <= most).sort((a, b) => costOf(a) - costOf(b));
    const dear = free.filter((q) => costOf(q) > most);
    const silent = quotes.filter((q) => !q || q.unknown).length;
    return {
      ok: good.length > 0,
      say: [
        good.length
          ? `Free: ${good.map((q) => `${q.name} ${usd(costOf(q))}${years(q)} (then ${usd(q.renewalCents)} a year)`).join(', ')}.`
          : 'None of them can be had at this price. Think of others.',
        dear.length &&
          `Free but too expensive: ${dear.map((q) => `${q.name} ${usd(costOf(q))}`).join(', ')}.`,
        silent && `No answer from the registry for ${silent}.`,
        'The others belong to somebody.'
      ]
        .filter(Boolean)
        .join(' '),
      label: good.length
        ? `Found ${good.length} free ${good.length === 1 ? 'domain' : 'domains'}`
        : 'All of these are taken'
    };
  }
};

const buy: Action = {
  name: 'buy-domain',
  args: 'domain="tidewell.com" words="get me a good domain under $15"',
  about:
    'buys a free domain. words: the exact words in which the person asked for a domain to be bought, copied from their message; without such words, leave it out and the person gets a button with the price. Never above a price they named. Connect the domain afterwards.',
  kind: 'pay',
  icon: 'pay',
  free: true,
  begin: ({ domain }) => `Buying ${hostIn(domain)}`,
  async run({ domain, words, upTo }, context) {
    const quote = await checkDomain(hostIn(domain), 'Vercel');
    stopped(context.signal);
    const { name } = quote;
    if (ownDomains().some((d) => d.name === name))
      return { ok: true, say: `${name} is theirs already.`, label: `${name} is yours already` };
    if (!quote.available) return { ok: false, say: `${name} cannot be bought. ${quote.reason ?? ''}` };
    const costs = costOf(quote);
    const price = usd(costs);
    // A button of days ago stands for the price that was on it.
    const agreed = context.confirmed ? !upTo || costs <= Number(upTo) : mayPay(context.asked, words, costs);
    if (!agreed)
      return {
        ok: false,
        say: `Not bought: the person sees a button "Buy ${name} for ${price}" and decides.`,
        label: `${name} is free for ${price}`,
        offer: {
          label: `Buy ${name} for ${price}`,
          args: { domain: name, upTo: String(costs) },
          note: `${quote.minYears > 1 ? `${quote.minYears} years, then` : 'The first year, then'} ${usd(quote.renewalCents)} a year.`
        }
      };
    return pay(context, quote, costs);
  }
};

async function pay({ tell }: Context, quote: DomainQuote, costs: number): Promise<Done> {
  const { name } = quote;
  const price = usd(costs);
  const payer = payerFor(costs);
  if (!payer) {
    const best = listPaymentSources()
      .filter(({ disabled }) => !disabled)
      .sort((a, b) => b.availableCents - a.availableCents)[0];
    return {
      ok: false,
      say: best
        ? `Not bought: ${name} costs ${price}, and no card or account of theirs has that much. The most is on ${best.title}: ${best.balanceHint}. Everything that costs nothing can still be done.`
        : `Not bought: ${name} costs ${price}, and they have no card or bank account yet. Everything that costs nothing can still be done.`,
      label: `${name} costs ${price}: not enough money on any card`,
      offer: {
        label: `Buy ${name} for ${price}`,
        args: { domain: name, upTo: String(costs) },
        note: 'Tap once there is money on a card.'
      }
    };
  }
  tell(`Buying ${name} for ${price}`);
  try {
    await registerDomain(name, {
      registrar: 'Vercel',
      years: quote.minYears,
      autoRenew: true,
      privacy: true,
      source: payer.source
    });
  } catch (error) {
    const why = error instanceof Error ? error.message : 'The payment did not go through.';
    return {
      ok: false,
      say: `Not bought: ${why}`,
      label: `${name}: ${why}`,
      offer: { label: `Buy ${name} for ${price}`, args: { domain: name, upTo: String(costs) } }
    };
  }
  if (!methodOnFile('vercel')) setMethodOnFile('vercel', payer.source);
  return {
    ok: true,
    say: `Bought ${name} for ${price}, paid with ${payer.title}. It renews by itself for ${usd(quote.renewalCents)} a year. It is not on the project yet.`,
    label: `Bought ${name} for ${price}, paid with ${payer.title}`
  };
}

export const domainActions = [connect, off, check, find, buy];
