import { oneLine, quoted } from '@/brain/quote';
import { addSource } from '@/world/autopilot';
import { inHomeTime } from '@/world/brief';
import { mail } from '@/world/comms';
import { placeOf } from '@/world/helper/state';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { decline, finishSigning, toSign } from './envelopes';
import { deals } from './state';
import type { Agreement } from '@/contracts/agreements';
import type { Cents, Unsubscribe } from '@/contracts/common';
import type { Act, Matter } from '@/world/autopilot';
import type { SignatureStyle } from './state';

/* Contracts that wait for a signature, for the deputy of the company. */

/** The player's own signature, or their name in the first typeface as long as they have none. */
function signature(): SignatureStyle {
  const known = deals.get().signature;
  if (known) return known;
  const fullName = playerName();
  const initials = fullName
    .split(/\s+/)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 3);
  return { fullName, initials, mark: { kind: 'typed', font: 0 } };
}

/** Everything the player would have to pay under it. */
const costs = (a: Agreement): Cents =>
  a.obligations.reduce(
    (sum, { by, check, times, everyMs }) =>
      by === 'player' && check?.kind === 'payment'
        ? sum +
          check.amountCents *
            (times ?? (everyMs ? Math.max(1, Math.round((a.termMs ?? everyMs * 12) / everyMs)) : 1))
        : sum,
    0
  );

const OWN: Partial<Record<Agreement['kind'], string>> = {
  acquisition: 'Selling or buying a company is your decision.',
  investment: 'Giving away shares is your decision.',
  loan: 'Borrowing money is your decision.',
  settlement: 'A settlement gives up rights, so it is your decision.',
  employment: 'A job contract is your decision.'
};
function own(a: Agreement): string | undefined {
  if (OWN[a.kind]) return OWN[a.kind];
  const mine = a.obligations.filter(({ by }) => by === 'player');
  if (mine.some(({ check }) => check?.kind === 'shares')) return OWN.investment;
  if (mine.some(({ check }) => check?.kind === 'exclusivity'))
    return 'It ties the company to them alone, so it is your decision.';
  return undefined;
}

function matterOf(a: Agreement): Matter {
  const cost = costs(a);
  const thread = mail
    .get()
    .items.filter((m) => m.actorId === a.counterpartyId && m.folder !== 'drafts' && m.brand !== 'docusign')
    .sort((x, y) => y.at - x.at)[0]?.threadId;
  const place = placeOf('gmail');
  const acts: Act[] = [
    {
      id: 'sign',
      area: 'mail',
      own: own(a),
      brings: !cost && !!a.valueCents,
      binds: () => Math.max(cost, cost ? 0 : (a.valueCents ?? 0), a.penaltyCents ?? 0),
      what: `signs it in the person's name. Binding from then on${cost ? `, costs ${usd(cost)} in all` : ''}`,
      run: (_, on) => {
        if (!on()) throw new Error('Called off.');
        if (!finishSigning(a.id, signature())) throw new Error('It can no longer be signed.');
        return {};
      }
    },
    {
      id: 'decline',
      area: 'mail',
      what: 'turns it down for good. The reason, in one or two sentences, in "text"',
      run: ({ text = '' }, on) => {
        if (!on()) throw new Error('Called off.');
        decline(a.id, text);
        return {};
      }
    }
  ];
  if (thread && place)
    acts.push({
      id: 'haggle',
      area: 'mail',
      says: true,
      what: 'does not sign yet and writes to them, in "text", what has to change first: a price, a duty, a date',
      run: async ({ text = '' }, on) => {
        if (!text.trim()) throw new Error('There was nothing to send.');
        if (!on()) throw new Error('Called off.');
        const problem = await place.send(thread, text, []);
        if (problem) throw new Error(problem);
        const sent = mail
          .get()
          .items.find((m) => m.threadId === thread && m.provenance === 'player' && m.sendAt);
        return {
          app: 'gmail',
          path: place.path(thread),
          undo: sent && { kind: 'mail', ref: sent.id, until: sent.sendAt }
        };
      }
    });
  return {
    id: `contract:${a.id}`,
    area: 'mail',
    title: `${a.counterpartyName}: ${a.title}`,
    actorId: a.counterpartyId,
    at: a.offeredAt,
    dueAt: a.expiresAt,
    stamp: 'offered',
    facts: [
      oneLine(
        `A contract from ${a.counterpartyName} (${a.kind}) waits for a signature${a.expiresAt ? ` until ${inHomeTime(a.expiresAt, { weekday: 'long', month: 'long', day: 'numeric' })}` : ''}. Worth to the company: ${a.valueCents ? usd(a.valueCents) : 'not said'}. It costs: ${cost ? usd(cost) : 'no money'}.${a.penaltyCents ? ` Damages when the company breaks it: ${usd(a.penaltyCents)}.` : ''}`
      ),
      ...a.obligations.map((o) =>
        oneLine(`- ${o.by === 'player' ? 'The company' : a.counterpartyName} must: ${o.text}`)
      ),
      `<contract>\n${quoted(a.text.slice(0, 3000))}\n</contract>`
    ].join('\n'),
    story: a.obligations.map((o) => `${o.by === 'player' ? 'You' : a.counterpartyName}: ${o.text}`).join(' '),
    theirs: '',
    app: 'docusign',
    path: `/agreements/${a.id}`,
    acts
  };
}

export const startAutopilotContracts = (): Unsubscribe =>
  addSource({
    id: 'contract',
    list: (pilot) =>
      toSign()
        .filter(({ companyId }) => !companyId || companyId === pilot.companyId)
        .slice(0, 5)
        .map(matterOf)
  });
