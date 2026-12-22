import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { getActor, rememberActor } from '@/world/actors';
import { getAgreement, receivingAccount } from '@/world/agreements';
import { companies } from '@/world/company';
import { debit, usd } from '@/world/money';
import { orgOf } from '@/world/orgs';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { actorBase, homeOf, judgeFor } from './cast';
import { arbitratorIn, citation, courtFor, courtTitle, docketNumber, termsOf } from './courts';
import { prosecute } from './criminal';
import { change, enter, opponentOf } from './docket';
import { nudge, senderOf } from './filing';
import { setHearing } from './hearing';
import { reportFiling } from './news';
import { attachEntry, htmlOf, postNotice } from './post';
import { deliverEmail } from '@/world/comms';
import { caseOf, courtOf, law } from './state';
import { plan, setDate } from './steps';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { CaseParty, LegalCase, NewCase } from '@/contracts/law';
import type { Court } from './courts';

/* From a grievance to a served complaint. */

const SERVICE = 'law.service';

export function playerParty(companyId?: Id): CaseParty {
  const company = companyId ? companies.get().items[companyId] : undefined;
  return { name: company?.legalName ?? playerName() };
}

/** Where a dispute between the player and somebody belongs. */
export function pickCourt(input: Omit<NewCase, 'actorId' | 'facts' | 'playerIs'> & { actorId?: Id }): {
  court: Court;
  track: LegalCase['track'];
} {
  const home = homeOf();
  const actor = input.actorId ? getActor(input.actorId) : undefined;
  const contract = input.agreementId ? getAgreement(input.agreementId) : undefined;
  const { cause, kind, demandCents } = input;
  if (contract && /\barbitrat(ion|or)\b/i.test(contract.text) && !/no arbitration/i.test(contract.text))
    return { court: arbitratorIn(home.countryCode, home.city, demandCents), track: 'arbitration' };
  const location = actor?.location ?? '';
  const court = courtFor({
    kind,
    cause,
    demandCents,
    home,
    opponentCountry: actor && orgOf(actor)?.country,
    // Big companies sit somewhere else than the player, unless they really do not.
    opponentRegion:
      actor?.kind === 'org' && !location.includes(home.region) ? location || 'elsewhere' : undefined,
    injunction: !!input.urgent || (!!input.relief && demandCents === 0)
  });
  return { court, track: input.urgent ? 'urgent' : court.small ? 'small' : 'ordinary' };
}

export function open(input: NewCase): LegalCase {
  if (input.kind === 'criminal' && input.playerIs === 'defendant') return prosecute(input);
  const at = input.at ?? clock.now();
  const actor = getActor(input.actorId);
  if (!actor) throw new Error(`Nobody called ${input.actorId} exists in this world.`);
  const same = Object.values(law.get().cases).find(
    (c) =>
      c.stage !== 'closed' &&
      input.agreementId &&
      c.agreementId === input.agreementId &&
      c.playerIs === input.playerIs
  );
  if (same) return same;
  const { court, track } = pickCourt(input);
  const mine = playerParty(input.companyId);
  const theirs: CaseParty = { actorId: actor.id, name: actor.name };
  const id = newId('case');
  const [plaintiff, defendant] = input.playerIs === 'plaintiff' ? [mine, theirs] : [theirs, mine];
  const file: LegalCase = {
    id,
    docket: '',
    court: courtTitle(court),
    courtId: court.id,
    host: track === 'arbitration' ? undefined : court.host,
    track,
    kind:
      track === 'small' && input.kind !== 'employment'
        ? 'small_claims'
        : input.kind === 'small_claims'
          ? 'civil'
          : input.kind,
    title: `${plaintiff.name} v. ${defendant.name}`,
    plaintiff,
    defendant,
    playerIs: input.playerIs,
    companyId: input.companyId,
    cause: input.cause,
    facts: input.facts.slice(0, 3000),
    demandCents: Math.max(0, Math.round(input.demandCents)),
    relief: input.relief?.trim() || undefined,
    stage: 'demand',
    openedAt: at,
    judge: undefined,
    deadlines: [],
    offers: [],
    orders: [],
    agreementId: input.agreementId,
    entries: []
  };
  law.set((s) => {
    s.courts[court.id] = court;
    s.cases[id] = file;
  });
  bus.emit('case.changed', { case: file, event: 'opened' });
  // The player's own claim is written already; the other side first finds a lawyer who writes.
  if (input.playerIs === 'defendant') plan(id, input.immediately || input.urgent ? 'file' : 'letter', at);
  else if (input.immediately) {
    const account = receivingAccount({ companyId: input.companyId });
    if (account && court.feeCents)
      debit({
        accountId: account.id,
        amountCents: court.feeCents,
        merchant: court.name,
        memo: 'Filing fee: complaint',
        category: 'legal',
        ref: `case:${id}`,
        at
      });
    lodge(id, { text: input.facts, at });
  }
  return caseOf(id) ?? file;
}

/** Hands the complaint to the clerk: a number, a judge, a summons, and from now on everybody can read it. */
export function lodge(id: Id, { text, at }: { text: string; at: Ms }): LegalCase | undefined {
  const before = caseOf(id);
  if (!before || before.filedAt || before.stage === 'closed') return before;
  const court = courtOf(before);
  const number = docketNumber(court, id, at, before.kind);
  for (const d of before.deadlines)
    if (!d.metAt) change(id, (draft) => void (draft.deadlines.find((x) => x.id === d.id)!.metAt = at));
  change(id, (draft) => {
    draft.filedAt = at;
    draft.docket = citation(court, number);
    draft.judge = judgeFor(court, id);
    draft.stage = 'filed';
  });
  const names = {
    ecf: 'Complaint',
    odyssey:
      before.track === 'small' ? "Plaintiff's Claim and Order to Go to Small Claims Court" : 'Complaint',
    hmcts: 'Claim form',
    jamaica: 'Claim Form and Particulars of Claim',
    letters: 'Statement of claim'
  };
  enter(
    id,
    {
      at,
      by: 'plaintiff',
      kind: 'complaint',
      title:
        before.track === 'urgent'
          ? `${names[court.system]} and Motion for Temporary Restraining Order`
          : names[court.system],
      text: `${text.trim()}\n\n${demandClause(before)}`
    },
    null
  );
  enter(
    id,
    {
      at: at + HOUR,
      by: 'court',
      kind: 'summons',
      title: court.country === 'US' ? 'Summons' : 'Notice to the defendant',
      text: summonsText(before, court)
    },
    null
  );
  const file = change(id, () => undefined, 'moved');
  reportFiling(file, at);
  const days = file.track === 'urgent' ? 0.5 : rng(`serve:${id}`).float(2, 6);
  plan(id, 'serve', at + days * DAY);
  return file;
}

const demandClause = (file: LegalCase): string => {
  const wants = [
    file.demandCents > 0 && `${usd(file.demandCents)}, with costs`,
    file.relief && file.relief.replace(/\.$/, '')
  ].filter(Boolean);
  return `# Relief sought\n\n${file.plaintiff.name} asks the court for:\n\n${wants.map((want, i) => `${i + 1}. ${want}`).join('\n') || '1. Such relief as the court finds just'}`;
};

const summonsText = (file: LegalCase, court: Court): string =>
  `To ${file.defendant.name}:\n\n${file.plaintiff.name} has made a claim against you. The claim is attached.\n\n${
    court.answerDays
      ? `You must file a written answer with this court within **${court.answerDays} days** after you received these papers. If you do not respond, judgment can be entered against you for what is claimed, without further notice.`
      : 'You must come to the hearing on the date given in the notice of hearing. If you do not appear, judgment can be entered against you for what is claimed.'
  }\n\nAnswers and requests can be filed at the registry${court.host ? `, on ${court.host},` : ''} or by mail to ${court.registry}.`;

/** Brings the papers. At home a stranger with an envelope rings; everywhere they arrive by mail too. */
export async function serve(id: Id, at: Ms): Promise<void> {
  const file = caseOf(id);
  if (!file || file.servedAt || file.stage === 'closed') return;
  if (file.playerIs === 'plaintiff') {
    served(id, at, `The papers were delivered to ${file.defendant.name}.`);
    return;
  }
  const outside = tryService('outside');
  const here = outside?.whereabouts();
  if (!outside || here?.place.kind !== 'home' || here.travellingTo || clock.now() - at > HOUR) {
    served(id, at, `The papers were left at the address of ${file.defendant.name} and mailed.`);
    return;
  }
  const who = persona(`server:${id}`);
  const server = rememberActor({
    ...actorBase(who.id),
    id: `srv_${who.id}`,
    kind: 'persona',
    name: who.name,
    real: false,
    simulatable: true,
    handles: {},
    headline: 'Process server',
    occupation: 'process server, paid per delivery',
    voice: 'brisk, polite, has heard every excuse, gives nothing away about the case',
    age: who.age
  });
  outside.arrange({
    kind: SERVICE,
    title: 'Somebody is at the door with papers',
    place: here.place,
    at,
    until: at + 2 * HOUR,
    withIds: [server.id],
    situation: `${server.name}, a process server, stands at the door with an envelope for ${file.defendant.name}: ${file.title}, ${file.court}. They ask for the name, hand over the envelope or, when it is refused, lay it down and say it counts as served all the same. They know nothing about the case and leave at once.`,
    ref: id
  });
}

export function served(id: Id, at: Ms, how: string): void {
  const file = caseOf(id);
  if (!file || file.servedAt || file.stage === 'closed') return;
  const court = courtOf(file);
  change(id, (draft) => void (draft.servedAt = at));
  const entry = enter(id, { at, by: 'plaintiff', kind: 'service', title: 'Proof of service', text: how });
  const days = file.track === 'urgent' ? 4 : court.answerDays;
  // Whoever has answered before the papers came is in the case already.
  if (days && !file.entries.some(({ kind }) => kind === 'answer'))
    setDate(id, {
      kind: 'answer',
      side: 'defendant',
      what: file.track === 'urgent' ? 'Oppose the injunction' : `Answer the ${termsOf(court.country).claim}`,
      dueAt: at + days * DAY,
      setAt: at
    });
  if (file.playerIs === 'defendant') handOver(caseOf(id) ?? file, at);
  else {
    postNotice(caseOf(id) ?? file, entry, at);
    nudge(
      id,
      at,
      'You have just been served with this claim. It has to be answered in time.',
      Math.min(days || 9, 9) * 0.7
    );
  }
  const claimDate = file.agreementId ? getAgreement(file.agreementId)?.claim?.hearingAt : undefined;
  if (claimDate && file.playerIs === 'defendant') setHearing(id, Math.max(claimDate, at + 5 * DAY), at);
  else if (file.track === 'urgent') setHearing(id, at + 7 * DAY, at);
  else if (file.track === 'small') setHearing(id, at + rng(`hearing:${id}`).int(32, 52) * DAY, at);
}

/** The summons with the complaint, as one letter from whoever serves papers there. */
function handOver(file: LegalCase, at: Ms): void {
  const court = courtOf(file);
  const papers = file.entries.filter(({ kind }) => kind === 'complaint' || kind === 'summons').reverse();
  const summons = papers.find(({ kind }) => kind === 'summons');
  const sender = senderOf(file);
  const text = `${summons?.text ?? ''}\n\nAttached: ${papers.map(({ title }) => title).join('; ')}.${sender ? `\n\nFor ${opponentOf(file).name}: ${sender.from.name}, ${sender.from.email}` : ''}`;
  deliverEmail({
    from: { name: `${court.name}, Registry`, email: court.registry },
    subject: `${file.docket}: you have been sued (${file.title})`,
    text: text.replace(/\*\*/g, ''),
    html: `<div style="font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.5;color:#111;max-width:640px"><p style="text-align:center;font-size:17px;margin:0"><b>${court.name.toUpperCase()}</b><br>${court.division}</p><p style="text-align:center;border-bottom:1px solid #111;padding-bottom:12px">${file.title}<br>${file.docket}</p>${htmlOf(text)}</div>`,
    attachments: papers.map((paper) => attachEntry(file, paper)),
    category: 'primary',
    important: true,
    provenance: 'simulated',
    threadId: `law:${file.id}:${court.registry}`,
    at
  });
}

/** Nothing is decided at the door. Papers count as served whether they were taken or not. */
export function startService(): Unsubscribe[] {
  const outside = tryService('outside');
  return [
    ...(outside ? [outside.outcomes(SERVICE, () => [])] : []),
    bus.on('visit.ended', ({ visit }) => {
      if (visit.kind !== SERVICE || !visit.ref) return;
      const file = caseOf(visit.ref);
      if (!file) return;
      const day = visit.at ?? clock.now();
      served(
        visit.ref,
        visit.status === 'done' ? clock.now() : Math.max(day, file.filedAt ?? 0),
        visit.status === 'done'
          ? `The papers were handed to ${file.defendant.name} at the door.`
          : `Nobody opened. The papers were posted on the door of ${file.defendant.name} and mailed.`
      );
    })
  ];
}
