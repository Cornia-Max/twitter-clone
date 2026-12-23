import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { actors, findActor, getActor } from '@/world/actors';
import { actorOfDomain } from '@/world/desks';
import { journal, overlap, record } from '@/world/journal';
import { liquidCents, usd } from '@/world/money';
import { findOrg, orgActor, ORGS } from '@/world/orgs';
import { inWords, look } from '@/world/pictures';
import { playerName } from '@/world/player';
import { stir } from './attention';
import { cancelAsk, toldOnArrival, wasPaid } from './grants';
import { agency } from './state';
import type {} from '@/contracts/events';
import type { Actor } from '@/contracts/actors';
import type { AgreementEvent } from '@/contracts/agreements';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Email } from '@/contracts/comms';
import type { Txn } from '@/contracts/money';

/**
 * Writes down what happens, one factual sentence per event, with who knows it and whether outsiders could. Whatever has
 * no event here is recorded by the module where it happens.
 */

interface Note {
  text: string;
  who?: (Id | undefined)[];
  public?: boolean;
  weight: number;
  at?: Ms;
  key?: string;
  /** False when the people in it did it themselves and need no telling. */
  tell?: boolean;
}

/** From here on it is something people chew on, whether or not they did anything about it at the time. */
const MATTERS = 0.35;

function note({ who = [], tell = true, ...entry }: Note): void {
  const ids = [...new Set(who.filter((id): id is Id => !!id))];
  const known = entry.key !== undefined && journal.get().entries.some((e) => e.key === entry.key);
  record({ ...entry, who: ids, mine: true });
  if (!known && tell && ids.length && entry.weight >= MATTERS)
    stir({ actorIds: ids, about: entry.text, within: 14 * HOUR });
}

const quote = (text: string, max = 180): string => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean;
};
/** What somebody wrote themselves, without the conversation their mail program put below it. */
const ownWords = (mail: Email): string => mail.text.split(/\n+On [^\n]{6,160}wrote:\s*\n\s*>/)[0];
const dayOf = (at: Ms): string => new Date(at).toLocaleDateString('en-CA');
const list = (items: string[]): string => items.filter(Boolean).join(', ');

/** Already told by another event in the last hours, in other words. */
function toldAlready(text: string, at: Ms): boolean {
  const { entries } = journal.get();
  for (let i = entries.length - 1; i >= 0 && i > entries.length - 80; i--)
    if (Math.abs(entries[i].at - at) < 12 * HOUR && overlap(entries[i].text, text) >= 0.75) return true;
  return false;
}

/* --------------------------------------------------- who is who --------------------------------------------------- */

const orgAt = (domain: string): Id | undefined => {
  const org = findOrg(domain);
  return org ? orgActor(org).id : actorOfDomain(domain)?.id;
};

const actorAt = (address: string): Id | undefined =>
  findActor('email', address)?.id ?? orgAt(address.toLowerCase().split('@').pop() ?? '');

const flat = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/** 'huggingface' → Hugging Face, 'x' → X and not xAI, 'google' → Google and not its cloud. */
export const orgOfService = (service: string): Id | undefined => {
  const wanted = flat(service);
  const org =
    ORGS.find(({ name }) => flat(name) === wanted) ??
    ORGS.find(({ domain }) => domain === `${wanted}.com`) ??
    ORGS.find(({ domain }) => flat(domain.split('.').at(-2) ?? '') === wanted);
  return org && orgActor(org).id;
};

const nameOfService = (service: string): string => {
  const id = orgOfService(service);
  return (id && getActor(id)?.name) || service;
};

/* ------------------------------------------------------ tallies --------------------------------------------------- */

const TALLIES: Record<string, (label: string, count: number, cents: number) => string> = {
  signups: (site, count) => `${count} ${count === 1 ? 'person' : 'people'} signed up on ${site}.`,
  sales: (what, count, cents) => `${playerName()} sold ${what} ${count} times for ${usd(cents)}.`,
  requests: (name, count, cents) =>
    `${name} served ${count.toLocaleString('en-US')} requests for ${usd(cents)}.`
};

function tally(kind: keyof typeof TALLIES, label: string, at: Ms, count: number, cents = 0): void {
  if (count <= 0) return;
  settleTallies(at);
  const key = `${kind}|${dayOf(at)}|${label}`;
  agency.set((s) => {
    const entry = (s.tallies[key] ??= { at, count: 0, cents: 0 });
    entry.count += count;
    entry.cents += cents;
    entry.at = Math.max(entry.at, at);
  });
}

/** Days that are over become one line each. */
export function settleTallies(now: Ms = clock.now()): void {
  const today = dayOf(now);
  for (const [key, { at, count, cents }] of Object.entries(agency.get().tallies)) {
    const [kind, day, label] = key.split('|');
    if (day >= today) continue;
    agency.set((s) => void delete s.tallies[key]);
    note({ text: TALLIES[kind](label, count, cents), weight: 0.1, at, key: `tally:${key}` });
  }
}

/* ------------------------------------------------------- money ---------------------------------------------------- */

/** Bills that come by themselves are no story. The first one is told by whatever was bought. */
const ROUTINE = /^(renew|usage|compute|interest)/;

function onTxn(txn: Txn): void {
  if (txn.status === 'declined') return;
  const cents = Math.abs(txn.amountCents);
  const payee = txn.amountCents < 0 ? payeeIn(txn.merchant) : undefined;
  // Whoever is paid on a rail between people writes it down when it arrives.
  if (toldOnArrival(txn.ref) && (payee || txn.ref?.startsWith('stripe-page:'))) {
    if (payee) cancelAsk(payee.id);
    return;
  }
  if (payee) wasPaid(payee, cents);
  // Moving one's own money around is nobody's business.
  else if (txn.category === 'transfer') return;
  const sensible = Math.max(50_00, Math.min(500_00, Math.abs(liquidCents()) * 0.002));
  if (cents < sensible && !payee) return;
  if (ROUTINE.test(txn.ref ?? '') || ['compute', 'hosting', 'interest'].includes(txn.category)) {
    if (cents < sensible * 10) return;
  }
  const big = cents >= 5_000_00;
  const verb = txn.amountCents < 0 ? `paid ${usd(cents)} to` : `received ${usd(cents)} from`;
  note({
    text: `${playerName()} ${verb} ${txn.merchant}${txn.memo ? ` (${quote(txn.memo, 80)})` : ''}.`,
    who: [payee?.id ?? orgOfService(txn.merchant)],
    weight: Math.min(0.6, 0.08 + 0.09 * Math.log10(Math.max(1, cents / sensible))),
    at: txn.at,
    // The same shop three times in a week is one habit, a large amount is an event of its own.
    key: big ? `txn:${txn.id}` : `money:${txn.merchant}:${Math.floor(txn.at / (3 * DAY))}`,
    tell: false
  });
}

/** 'Zelle payment to Priya Nair' → the person, when the player paid a person. */
function payeeIn(merchant: string): Actor | undefined {
  const name = /^(?:zelle|paypal|venmo|cash app|payment|transfer)\b.*?(?:\bto\b|[*:])\s*(.+)$/i.exec(
    merchant
  )?.[1];
  const wanted = name?.trim().toLowerCase();
  return wanted
    ? Object.values(actors.get().byId).find(
        (actor) => actor.kind === 'persona' && actor.name.toLowerCase() === wanted
      )
    : undefined;
}

/* -------------------------------------------------------- mail ---------------------------------------------------- */

function onMail(email: Email, sent: boolean): void {
  if (sent) {
    const names = email.to.map((to) => {
      const id = actorAt(to.email);
      return { id, label: `${(id && getActor(id)?.name) || to.name || to.email} (${to.email})` };
    });
    return note({
      text: `${playerName()} emailed ${list(names.map(({ label }) => label))}: "${quote(email.subject, 80)}". ${quote(ownWords(email))}`,
      who: names.map(({ id }) => id),
      weight: 0.22,
      at: email.at,
      key: `mail:${email.id}`,
      tell: false
    });
  }
  // Receipts, codes and newsletters are paper, not events.
  if (email.folder === 'spam' || email.provenance === 'system' || email.provenance === 'mirrored') return;
  if (email.category === 'promotions' || email.category === 'social') return;
  note({
    text: `${email.from.name} emailed ${playerName()}: "${quote(email.subject, 80)}". ${quote(ownWords(email))}`,
    who: [email.actorId ?? actorAt(email.from.email)],
    weight: 0.22,
    at: email.at,
    key: `mail:${email.id}`,
    tell: false
  });
}

/* ----------------------------------------------------- contracts -------------------------------------------------- */

const AGREEMENT: Partial<
  Record<AgreementEvent, { weight: number; say: (who: string, title: string) => string }>
> = {
  offered: {
    weight: 0.3,
    say: (who, title) => `${who} sent ${playerName()} a contract to sign: "${title}".`
  },
  signed: { weight: 0.5, say: (who, title) => `${playerName()} signed "${title}" with ${who}.` },
  declined: { weight: 0.35, say: (who, title) => `${playerName()} turned down "${title}" from ${who}.` },
  expired: {
    weight: 0.25,
    say: (who, title) => `${playerName()} let the offer "${title}" from ${who} expire.`
  },
  met: { weight: 0.15, say: (who, title) => `An obligation under "${title}" with ${who} was fulfilled.` },
  missed: { weight: 0.45, say: (who, title) => `A deadline under "${title}" with ${who} was missed.` },
  breached: {
    weight: 0.75,
    say: (who, title) => `${who} ended "${title}" because ${playerName()} broke it.`
  },
  sued: { weight: 0.8, say: (who, title) => `${who} sued ${playerName()} over "${title}".` },
  claim_closed: { weight: 0.5, say: (who, title) => `The claim of ${who} over "${title}" was closed.` },
  completed: {
    weight: 0.35,
    say: (who, title) => `"${title}" between ${playerName()} and ${who} was completed.`
  },
  terminated: {
    weight: 0.5,
    say: (who, title) => `"${title}" between ${playerName()} and ${who} was terminated.`
  }
};

/* -------------------------------------------------------- start --------------------------------------------------- */

export function startChronicle(): Unsubscribe[] {
  const me = playerName;
  return [
    bus.on('money.txn', onTxn),
    bus.on('money.declined', ({ request, message }) => {
      const at = request.at ?? clock.now();
      note({
        text: `A payment of ${usd(request.amountCents)} by ${me()} to ${request.merchant} was declined: ${message}`,
        weight: 0.1,
        at,
        key: `declined:${request.merchant}:${dayOf(at)}`
      });
    }),
    bus.on('money.subscription', ({ subscription, event }) => {
      if (event === 'renewed') return;
      const { merchant, plan, amountCents, interval, id } = subscription;
      const price = `${usd(amountCents)} a ${interval}`;
      note({
        text:
          event === 'started'
            ? `${me()} subscribed to ${merchant} ${plan} for ${price}.`
            : event === 'canceled'
              ? `${me()}'s subscription to ${merchant} ${plan} ended.`
              : `A renewal of ${merchant} ${plan} (${price}) could not be paid.`,
        who: [orgOfService(merchant)],
        weight: event === 'failed' ? 0.2 : 0.12,
        key: `sub:${id}:${event}:${event === 'failed' ? dayOf(clock.now()) : ''}`
      });
    }),

    bus.on('mail.sent', (email) => onMail(email, true)),
    bus.on('mail.received', (email) => onMail(email, false)),
    bus.on('sms.sent', ({ id, thread, threadName, body, at }) => {
      const actorId = findActor('phone', thread)?.id;
      note({
        text: `${me()} texted ${threadName}: ${quote(body)}`,
        who: [actorId],
        weight: 0.12,
        at,
        key: `sms:${id}`
      });
    }),
    bus.on('sms.received', ({ id, actorId, threadName, body, at }) => {
      if (!actorId) return;
      note({
        text: `${getActor(actorId)?.name ?? threadName} texted ${me()}: ${quote(body)}`,
        who: [actorId],
        weight: 0.12,
        at,
        key: `sms:${id}`
      });
    }),

    bus.on('account.created', ({ id, service, username, createdAt }) =>
      note({
        text: `${me()} opened an account at ${nameOfService(service)}${username ? ` as ${username}` : ''}.`,
        who: [orgOfService(service)],
        weight: 0.08,
        at: createdAt,
        key: `account:${id}`
      })
    ),
    bus.on('account.restricted', ({ id, service, restriction }) => {
      if (!restriction) return;
      const what = { limited: 'limited', suspended: 'suspended', banned: 'closed for good' }[
        restriction.kind
      ];
      note({
        text: `${nameOfService(service)} ${what} ${me()}'s account: ${restriction.reason}`,
        who: [orgOfService(service)],
        weight: 0.5,
        at: restriction.since,
        key: `restricted:${id}:${restriction.since}`,
        tell: false
      });
    }),
    bus.on('account.restored', ({ id, service }) =>
      note({
        text: `${nameOfService(service)} gave ${me()} the account back.`,
        who: [orgOfService(service)],
        weight: 0.25,
        key: `restored:${id}:${dayOf(clock.now())}`
      })
    ),

    bus.on('x.posted', (post) => {
      const social = tryService('social');
      const target = post.replyToId && social?.post(post.replyToId);
      const author = target ? social?.account(target.authorId) : undefined;
      const from = social?.account(post.authorId);
      const asCompany = from?.companyId ? ` as @${from.handle}, the account of ${from.name}` : '';
      const write = (): void =>
        note({
          text: `${me()} ${author ? `replied to @${author.handle} on X` : 'posted on X'}${asCompany}: ${quote(inWords(post.text, post.media), 260) || 'a picture'}`,
          who: [author?.actorId ?? undefined, from?.companyId],
          public: true,
          weight: asCompany ? 0.25 : 0.12,
          at: post.createdAt,
          key: `post:${post.id}`
        });
      // What a GIF said is remembered, not that there was one: whoever reacts looks at it now anyway.
      if (post.media.length)
        void look(post.media)
          .catch(() => undefined)
          .then(write);
      else write();
      agency.set((s) => void (s.posts = [...s.posts, post.id].slice(-30)));
    }),

    bus.on('company.changed', ({ company, event }) => {
      if (event === 'updated') return;
      const { id, name, legalName, type, state, description } = company;
      note({
        text: {
          filed: `${me()} filed to incorporate ${legalName} (${type}) in ${state}.`,
          incorporated: `${legalName} was incorporated in ${state}, founded by ${me()}. ${description}`,
          bankruptcy: `${name}, the company of ${me()}, filed for bankruptcy.`,
          dissolved: `${name}, the company of ${me()}, was dissolved.`
        }[event],
        public: event !== 'filed',
        weight: { filed: 0.2, incorporated: 0.5, bankruptcy: 0.9, dissolved: 0.8 }[event],
        key: `company:${id}:${event}`
      });
    }),
    bus.on('employee.joined', ({ id, actorId, title, salaryCents }) =>
      note({
        text: `${getActor(actorId)?.name ?? 'Somebody'} started working for ${me()} as ${title} at ${usd(salaryCents)} a year.`,
        who: [actorId],
        weight: 0.45,
        key: `joined:${id}`,
        tell: false
      })
    ),
    bus.on('employee.left', ({ employee, reason, note: why }) =>
      note({
        text: `${getActor(employee.actorId)?.name ?? 'An employee'} (${employee.title}) ${reason === 'fired' ? `was fired by ${me()}` : `resigned from the company of ${me()}`}${why ? `: ${quote(why)}` : ''}.`,
        who: [employee.actorId],
        weight: 0.6,
        at: employee.endedAt,
        key: `left:${employee.id}`,
        tell: reason === 'fired'
      })
    ),
    bus.on('work.done', ({ id, employeeId, title, status, result }) => {
      const actorId = tryService('workforce')
        ?.employees()
        .find((e) => e.id === employeeId)?.actorId;
      note({
        text: `${(actorId && getActor(actorId)?.name) || 'An employee'} ${status === 'done' ? 'finished' : 'did not finish'} "${title}"${result ? `: ${quote(result)}` : ''}.`,
        who: [actorId],
        weight: 0.12,
        key: `work:${id}`,
        tell: false
      });
    }),

    bus.on('machine.status', ({ machine, previous, reason }) => {
      const { id, name, gpuCount, skuId, provider, hourlyCents, status, statusSince } = machine;
      const label = `${gpuCount ? `${gpuCount}x ${skuId}` : name}${provider ? ` on ${nameOfService(provider)}` : ''}`;
      const at = statusSince ?? clock.now();
      const who = [orgOfService(provider)];
      if (previous === null && machine.kind === 'pod')
        note({
          text: `${me()} rented ${label} for ${usd(hourlyCents)} an hour.`,
          who,
          weight: 0.15,
          at,
          key: `machine:${id}`
        });
      else if (status === 'offline' || status === 'degraded')
        note({
          text: `${me()}'s machine ${label} went ${status}${reason ? `: ${quote(reason, 120)}` : ''}.`,
          who,
          weight: 0.25,
          at,
          key: `machine:${id}:${status}:${dayOf(at)}`
        });
      else if (status === 'terminated' && previous)
        note({
          text: `${me()}'s machine ${label} was shut down${reason ? `: ${quote(reason, 120)}` : ''}.`,
          who,
          weight: 0.1,
          at,
          key: `machine:${id}:end`
        });
    }),
    bus.on('hazard.started', ({ id, title, detail, severity, machineIds, startsAt }) => {
      if (!machineIds.length && (severity === 'minor' || severity === 'moderate')) return;
      note({
        text: `${title}: ${quote(detail)}${machineIds.length ? ` It hit ${machineIds.length} of ${me()}'s machines.` : ''}`,
        public: true,
        weight: machineIds.length ? 0.35 : 0.2,
        at: startsAt,
        key: `hazard:${id}`
      });
    }),
    bus.on('hazard.ended', ({ id, title, machineIds, endsAt }) => {
      if (machineIds.length)
        note({
          text: `${title} was over.`,
          public: true,
          weight: 0.08,
          at: endsAt,
          key: `hazard:${id}:end`
        });
    }),

    bus.on('job.status', ({ job }) => {
      if (job.status !== 'completed' && !job.failure) return;
      note({
        text: job.failure
          ? `A training run of ${me()} stopped: ${quote(job.failure.message, 120)}`
          : `A training run of ${me()} finished.`,
        weight: 0.2,
        at: job.finishedAt ?? job.failure?.at,
        key: `job:${job.id}:${job.status}`
      });
    }),
    bus.on('artifact.created', ({ id, name, params, createdAt }) =>
      note({
        text: `${me()} has a new model, ${name}, with ${params.toLocaleString('en-US')} parameters.`,
        weight: 0.25,
        at: createdAt,
        key: `artifact:${id}`
      })
    ),
    bus.on('endpoint.status', ({ endpoint, previous }) => {
      const { id, modelId, host, status, listed } = endpoint;
      if (status === previous || status === 'deploying') return;
      note({
        text: `The API ${modelId} of ${me()} at ${host} is ${status}.`,
        public: listed,
        weight: 0.2,
        key: `endpoint:${id}:${status}:${dayOf(clock.now())}`
      });
    }),
    bus.on('endpoint.settled', ({ endpoint, requests, revenueCents, to }) =>
      tally('requests', endpoint.modelId, to, requests, revenueCents)
    ),

    bus.on('domain.registered', ({ name, privacy, registrar, registeredAt }) => {
      note({
        text: `${me()} registered the domain ${name} at ${nameOfService(registrar)}.`,
        public: !privacy,
        weight: 0.15,
        at: registeredAt,
        key: `domain:${name}:${registeredAt}`
      });
    }),
    bus.on('site.deployed', ({ project, deployment }) => {
      if (deployment.status !== 'ready' || deployment.target === 'preview') return;
      const at = deployment.readyAt ?? deployment.createdAt;
      const host = project.domains.find(({ redirect }) => !redirect)?.name ?? project.defaultHost;
      const first = !journal.get().entries.some(({ key }) => key?.startsWith(`site:${project.id}:`));
      note({
        text: `${me()} ${first ? 'put a website online at' : 'updated the website'} ${host}.`,
        public: true,
        weight: first ? 0.2 : 0.06,
        at,
        key: `site:${project.id}:${dayOf(at)}`
      });
    }),
    bus.on('site.signups', ({ project, count, at }) =>
      tally('signups', project.domains[0]?.name ?? project.defaultHost, at, count)
    ),
    bus.on('billing.collected', ({ amountCents, payments, description, at }) =>
      tally('sales', quote(description, 60), at, payments, amountCents)
    ),
    bus.on('billing.ready', ({ accountId }) =>
      note({ text: `${me()} can take card payments now.`, weight: 0.15, key: `billing:${accountId}` })
    ),
    bus.on('hub.repo', ({ repo, event }) => {
      if (repo.provenance !== 'player') return;
      const at = clock.now();
      const text = `${me()} ${{ created: 'created', uploaded: 'updated', deleted: 'deleted' }[event]} the ${repo.private ? 'private ' : ''}${repo.type} ${repo.id} on Hugging Face.`;
      note({
        text,
        public: !repo.private,
        weight: event === 'uploaded' ? 0.1 : 0.2,
        at,
        key: `repo:${repo.type}:${repo.id}:${event}:${dayOf(at)}`
      });
      agency.set((s) => {
        s.things = s.things.filter(({ id }) => id !== `hf:${repo.id}`);
        if (!repo.private && event !== 'deleted')
          s.things.push({
            id: `hf:${repo.id}`,
            text: `the public ${repo.type} ${repo.id} on Hugging Face (${repo.downloads} downloads, ${repo.likes} likes)`,
            at,
            ...(repo.volume && { volume: repo.volume })
          });
      });
    }),

    bus.on('order.delivered', ({ orderId, at, items }) => {
      const cents = items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);
      note({
        text: `${list(items.map((i) => `${i.quantity}x ${quote(i.title, 60)}`))} worth ${usd(cents)} arrived at ${me()}'s door.`,
        weight: Math.min(0.4, 0.05 + cents / 5_000_000),
        at,
        key: `order:${orderId}`
      });
    }),
    bus.on('race.release', ({ id, labId, name, releasedAt, provenance, blurb, artifactId }) => {
      if (provenance === 'mirrored') return;
      const lab = tryService('race')
        ?.labs()
        .find((l) => l.id === labId);
      const text = `${artifactId ? me() : (lab?.name ?? 'A lab')} released ${name}. ${quote(blurb)}`;
      if (toldAlready(text, releasedAt)) return;
      const actorId = lab?.xHandle && findOrg(lab.xHandle);
      record({
        text,
        who: actorId ? [orgActor(actorId).id] : [],
        public: true,
        weight: 0.45,
        at: releasedAt,
        key: `release:${id}`
      });
    }),
    bus.on('press.published', ({ id, outlet, outletDomain, title, publishedAt }) =>
      record({
        text: `${outlet} wrote: "${title}"`,
        who: [orgAt(outletDomain)].filter((x): x is Id => !!x),
        public: true,
        weight: 0.3,
        at: publishedAt,
        key: `article:${id}`
      })
    ),
    bus.on('headline', ({ id, title, facts, actorId, importance, at }) => {
      const told = journal.get().entries.findLast((e) => e.text === facts || e.text === title);
      const text = told?.text ?? (overlap(title, facts) > 0.6 ? facts : `${title}. ${facts}`);
      if (!told && toldAlready(text, at)) return;
      record({
        text,
        who: actorId ? [actorId] : [],
        public: true,
        weight: 0.1 + importance * 0.8,
        at,
        ...(!told && { key: `headline:${id}` })
      });
    }),

    bus.on('agreement.changed', ({ agreement, event, obligationId }) => {
      const kind = AGREEMENT[event];
      if (!kind) return;
      const last = agreement.log.at(-1);
      const detail = ['met', 'missed', 'breached', 'claim_closed', 'terminated'].includes(event)
        ? last?.text
        : '';
      note({
        text: `${kind.say(agreement.counterpartyName, agreement.title)}${detail ? ` ${quote(detail)}` : ''}`,
        who: [agreement.counterpartyId],
        public: event === 'sued',
        weight: kind.weight,
        at: last?.at,
        key: `agreement:${agreement.id}:${event}:${obligationId ?? ''}:${event === 'met' || event === 'missed' ? (last?.at ?? '') : ''}`,
        tell: !['offered', 'sued', 'met'].includes(event)
      });
    }),
    bus.on('case.changed', ({ case: suit, event }) => {
      const last = suit.entries.at(-1);
      const { outcome } = suit;
      note({
        text:
          event === 'closed' && outcome
            ? `${suit.title} ended: ${me()} ${{ won: 'won', lost: 'lost', settled: 'settled', dismissed: 'saw it dismissed', default: 'lost by not answering' }[outcome.result]}${outcome.amountCents ? `, ${usd(outcome.amountCents)}` : ''}${outcome.orders.length ? `. Ordered: ${quote(outcome.orders.join('; '))}` : ''}.`
            : event === 'opened'
              ? `${suit.plaintiff.name} went after ${suit.defendant.name} over ${suit.cause}${suit.demandCents ? `, demanding ${usd(suit.demandCents)}` : ''}. ${quote(suit.facts)}`
              : `${suit.title} (${suit.court}), now at the stage of ${suit.stage}${last ? `: ${quote(last.title, 120)}` : ''}.`,
        who: [suit.plaintiff.actorId, suit.defendant.actorId],
        // Letters, arbitration and what an authority looks into are nobody else's business.
        public: !!suit.filedAt && suit.track !== 'arbitration' && suit.track !== 'authority',
        weight: event === 'moved' ? 0.3 : 0.8,
        at: event === 'opened' ? suit.openedAt : last?.at,
        key: `case:${suit.id}:${event}:${event === 'moved' ? suit.entries.length : ''}`,
        tell: event === 'closed'
      });
    }),
    bus.on('calendar.responded', ({ event, response }) => {
      if (response === 'pending') return;
      const invited = `${event.title} ${event.notes ?? ''}`;
      note({
        text: `${me()} ${{ yes: 'accepted', no: 'declined', maybe: 'answered "maybe" to' }[response]} the invitation "${event.title}".`,
        who: Object.values(actors.get().byId).flatMap(({ id, name, relation }) =>
          relation.familiarity >= 3 && name.length > 3 && invited.includes(name) ? [id] : []
        ),
        weight: 0.25
      });
    }),
    bus.on('visit.ended', ({ visit, summary }) =>
      note({
        text: `${visit.title}, ${visit.place.name}: ${quote(summary, 260)}`,
        who: visit.withIds,
        weight: 0.35,
        key: `visit:${visit.id}`
      })
    ),
    bus.on('site.changed', ({ host, change, page }) => {
      const byId = change?.byId ?? page?.byId;
      if (!byId) return;
      record({
        text: change
          ? `${getActor(byId)?.name ?? host} changed ${host}: ${quote(change.summary)}`
          : `${getActor(byId)?.name ?? host} published "${page?.title}" on ${host}.`,
        who: [byId],
        public: true,
        weight: 0.25,
        at: change?.at ?? page?.publishedAt,
        key: `web:${change?.id ?? page?.url}`
      });
    }),
    bus.on('holding.changed', ({ holding, previousShare }) => {
      const { companyId, name, share, control, seat } = holding;
      // A chair is not a purchase: its own module writes down who got it and who lost it.
      if (seat || share === previousShare) return;
      const percent = (value: number): string => `${(value * 100).toPrecision(value < 0.01 ? 2 : 3)}%`;
      const took = control && previousShare < 0.5;
      note({
        text: took
          ? `${me()} took over ${name}.`
          : share > previousShare
            ? `${me()} now owns ${percent(share)} of ${name}.`
            : share > 0
              ? `${me()} sold part of ${name} and still owns ${percent(share)}.`
              : `${me()} sold everything they owned of ${name}.`,
        who: control || previousShare >= 0.05 ? [companyId] : [],
        // Large stakes have to be disclosed.
        public: control || share >= 0.05,
        weight: took ? 0.95 : share >= 0.05 ? 0.5 : 0.18,
        key: `holding:${companyId}:${share}`
      });
    }),
    bus.on('bill.changed', ({ bill }) => {
      const { id, issuer, issuerId, kind, amountCents, status, dueAt } = bill;
      if (status === 'open') return;
      const late = status !== 'paid' || (bill.paidAt ?? 0) > dueAt;
      if (!late) return;
      note({
        text:
          status === 'paid'
            ? `${me()} paid the ${kind} bill of ${issuer} late (${usd(amountCents)}).`
            : `${me()} has not paid the ${kind} bill of ${issuer} (${usd(amountCents)})${status === 'collections' ? '; it went to collections' : ''}.`,
        who: [issuerId],
        weight: status === 'collections' ? 0.5 : 0.25,
        key: `bill:${id}:${status}`
      });
    })
  ];
}
