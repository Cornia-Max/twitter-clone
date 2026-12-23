import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { rememberActor } from '@/world/actors';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { policeActor } from '@/world/police';
import { customsOf, forceAt } from './customs';
import { caseOf, change, changeUnit } from './state';
import { send, unitOf } from './units';
import { baseOf } from './where';
import type { Ability, Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Visit } from '@/contracts/outside';
import type { Force } from '@/world/emergency-numbers';
import type { Case, Responder, Unit } from './state';

/* What police, firefighters and medics can really do. Whether they do it is up to them. */

const log = (caseId: Id, text: string): void =>
  change(caseId, (one) => void one.log.push({ at: clock.now(), text }));

export const forceName = (one: Case, force: Force): string => forceAt(force, one.country, one.place).name;

/** The organisation itself, as a party in court and as the sender of letters. */
export function forceActor(one: Case, force: Force): Actor {
  if (force === 'police') return policeActor({ ...one.place, countryCode: one.country });
  const { domain, name } = forceAt(force, one.country, one.place);
  return rememberActor({
    id: domain
      ? `org:${domain}`
      : `emergency:org:${one.country.toLowerCase()}:${name.toLowerCase().replace(/\W+/g, '-')}`,
    kind: 'org',
    name,
    real: true,
    simulatable: true,
    handles: domain ? { email: domain } : {},
    ...(domain && { website: `https://${domain}` }),
    headline: force === 'fire' ? 'Fire brigade' : 'Ambulance service',
    location: one.place.country,
    interests: [],
    voice: 'official, exact, short, no opinion about anything',
    traits: {
      warmth: 0.3,
      skepticism: 0.7,
      humor: 0,
      generosity: 0.2,
      techSavvy: 0.4,
      temper: 0.2,
      activity: 0.5
    },
    reach: 0,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
}

const by = (unit: Unit): Responder => unit.crew[0];
const nameOf = (unit: Unit): string => `${by(unit).rank} ${by(unit).name}`;

/** Written into the book of that station. The number is what an insurer or a bank asks for. */
function takeReport(one: Case, unit: Unit, text: string): string {
  const ref = one.report?.ref ?? `${one.country}-${one.number}`;
  change(one.id, (open) => {
    open.report = { ref, by: by(unit).actorId, at: clock.now(), text: text.slice(0, 500) };
  });
  schedule(
    'emergency.paper',
    { caseId: one.id, unitId: unit.id, what: 'report' },
    { in: chaos.float(10, 90) * MINUTE, key: `emergency:paper:${one.id}` }
  );
  log(one.id, `${nameOf(unit)} took a statement (${ref}): ${text}`);
  return `${nameOf(unit)} took ${playerName()}'s statement. Report number ${ref}: ${text}`;
}

function charge(one: Case, unit: Unit, offence: string): string {
  const law = tryService('law');
  if (!law) return '';
  const force = forceActor(one, 'police');
  law.open({
    kind: 'criminal',
    actorId: force.id,
    playerIs: 'defendant',
    cause: offence.slice(0, 160),
    facts: [
      `Report ${one.country}-${one.number}. Emergency call to ${one.dialled} on ${new Date(one.openedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC from ${playerName()}'s phone.`,
      one.what && `Reported: ${one.what}`,
      `Found on the spot: ${one.truth ?? 'nothing'}`,
      ...one.log.slice(-8).map(({ text }) => text)
    ]
      .filter(Boolean)
      .join(' '),
    demandCents: customsOf(one.country).maxFineCents,
    relief: 'Conviction and a sentence within the law.',
    witnessIds: [by(unit).actorId],
    immediately: true
  });
  log(one.id, `${nameOf(unit)} charged ${playerName()}: ${offence}`);
  return `${nameOf(unit)} charged ${playerName()} with ${offence}. The court sends a date.`;
}

function fine(one: Case, unit: Unit, dollars: number, reason: string): string {
  const bill = tryService('locality')?.levy({
    kind: 'fine',
    label: reason.slice(0, 90),
    dollars,
    at: clock.now(),
    days: 21
  });
  log(one.id, `${nameOf(unit)} imposed a fine of ${usd(Math.round(dollars * 100))}: ${reason}`);
  return `${nameOf(unit)} imposed a fine of ${bill ? usd(bill.amountCents) : usd(Math.round(dollars * 100))} on ${playerName()}: ${reason}. The notice comes by mail.`;
}

/** An ambulance ride costs money in some countries, and nobody mentions it at the time. */
export function billRide(one: Case, label: string): void {
  const range = customsOf(one.country).ambulanceBill;
  if (range)
    schedule(
      'emergency.bill',
      { caseId: one.id, label, cents: chaos.int(...range) },
      { in: chaos.float(4, 16) * DAY }
    );
}

/** They take the player along. What happens there is a visit of its own. */
async function takeAlong(
  one: Case,
  unit: Unit,
  force: 'police' | 'ambulance',
  reason: string
): Promise<void> {
  const outside = tryService('outside');
  if (!outside) return;
  const base = await baseOf(force, one.place);
  outside.takeAlong(base, force === 'police' ? 'Police car' : 'Ambulance');
  schedule('emergency.receive', { caseId: one.id, unitId: unit.id, place: base, reason }, { in: 1000 });
}

const site = (one: Case): Id | undefined =>
  tryService('datacenter')
    ?.sites()
    .find(({ id, kind }) => id === one.place.id || (kind === 'home' && one.place.kind === 'home'))?.id;

function closeBuilding(one: Case, unit: Unit, hours: number, reason: string): string {
  const id = site(one);
  const by = forceName(one, 'fire');
  if (id && one.place.kind !== 'home') tryService('halls')?.cutOff(id, { by, hours });
  else if (one.place.kind === 'home')
    tryService('locality')?.cutHome({
      cause: `switched off by ${by}: ${reason}`,
      hours: Math.min(hours, 48)
    });
  schedule(
    'emergency.inspect',
    { caseId: one.id, unitId: unit.id, reason },
    { in: clamp(hours / 2, 4, 40) * HOUR }
  );
  log(one.id, `${nameOf(unit)} closed ${one.place.name} for ${Math.round(hours)} hours: ${reason}`);
  return `${nameOf(unit)} closed ${one.place.name} for ${Math.round(hours)} hours and had the power switched off there: ${reason}. An inspector decides when it opens again.`;
}

const said = ({ text }: { text?: string }): true | string => (text?.trim() ? true : 'say what for');

/** Whoever called because they believed it is not punished for it, whatever was found. */
const goodFaith = (one: Case): boolean => one.found !== 'invented' && one.belief !== 'prank';
const ABOUT_THE_CALL =
  /\b(?:false|hoax|prank|mischief|misus\w*|needless|unnecessary|nuisance|wast(?:e|ed|ing)|bogus|fake|made[- ]up)\b/i;
const notForCalling =
  (one: Case) =>
  ({ text }: { text?: string }): true | string =>
    !text?.trim()
      ? 'say what for'
      : goodFaith(one) && ABOUT_THE_CALL.test(text)
        ? 'the call was made in good faith, nobody is punished for that'
        : true;
/** Follows what an officer can do to the player. */
const reasonFor = (one: Case): string =>
  goodFaith(one) ? ' Never for the call itself: it was made in good faith.' : '';

/** Offered to everybody of this unit while they are with the player, and used by them when the player is not there. */
export function deedsOf(ref: string | undefined): Ability[] {
  const found = unitOf(ref);
  if (!found) return [];
  const { one, unit } = found;
  const now = (): Case => caseOf(one.id) ?? one;
  const customs = customsOf(one.country);
  const most = customs.maxFineCents / 100;
  const others = (['police', 'fire', 'ambulance'] as const).filter(
    (force) =>
      !now().units.some((other) => other.force === force && ['there', 'on_the_way'].includes(other.status))
  );
  const more = others.map((force): Ability => ({
    id: `call_${force}`,
    what: `calls ${force === 'police' ? 'the police' : force === 'fire' ? 'the fire brigade' : 'an ambulance'} to this place by radio, because it is needed here. text: why.`,
    allow: said,
    run: ({ text = '' }) => {
      send(one.id, { force, priority: 'immediate', why: text });
      return `${nameOf(unit)} called ${force === 'police' ? 'the police' : force === 'fire' ? 'the fire brigade' : 'an ambulance'}: ${text}`;
    }
  }));
  const door: Ability[] =
    one.place.kind === 'home' && unit.priority === 'immediate'
      ? [
          {
            id: 'force_door',
            what: 'breaks the front door open, only when it is shut, nobody opens, and somebody inside may be in danger. text: why.',
            allow: said,
            run: ({ text = '' }) => {
              log(one.id, `${nameOf(unit)} forced the door: ${text}`);
              return `${nameOf(unit)} forced the front door of ${playerName()}'s home: ${text.replace(/[.\s]+$/, '')}. The lock is broken.`;
            }
          }
        ]
      : [];
  if (unit.force === 'police')
    return [
      {
        id: 'take_report',
        what: 'takes the statement and files a report, once it is clear what was seen, when, and what is missing or damaged. text: the report in one or two factual sentences, as an officer writes it.',
        allow: said,
        run: ({ text = '' }) => takeReport(now(), unit, text)
      },
      {
        id: 'secure_evidence',
        what: 'photographs, bags or notes a trace that is really there. text: what it is.',
        allow: said,
        run: ({ text = '' }) => {
          log(one.id, `Evidence: ${text}`);
          return `${nameOf(unit)} secured evidence: ${text}`;
        }
      },
      {
        id: 'hand_to_detective',
        what: 'passes the case to a detective, who may or may not get in touch within days. Only for a real crime that is worth it. text: what should be looked into.',
        allow: said,
        run: ({ text = '' }) => {
          schedule(
            'emergency.detective',
            { caseId: one.id, about: text },
            { in: chaos.float(1, 6) * DAY, key: `emergency:detective:${one.id}` }
          );
          log(one.id, `Handed to a detective: ${text}`);
          return `${nameOf(unit)} passed the case to the detectives: ${text}`;
        }
      },
      {
        id: 'detain_other',
        what: 'handcuffs and takes away somebody else who is really here and did something. text: who, and what for.',
        allow: ({ text }) =>
          !text?.trim()
            ? 'say who and what for'
            : now().log.some((entry) => entry.text.startsWith('Taken away:') && clock.now() - entry.at < HOUR)
              ? 'that was done a moment ago'
              : true,
        run: ({ text = '' }) => {
          log(one.id, `Taken away: ${text}`);
          return `The police took somebody away: ${text}`;
        }
      },
      {
        id: 'warn_player',
        what: `gives the player a formal warning that is noted under their number${goodFaith(one) ? ', for something they do in front of the officers' : '. The usual end of a first false or needless call'}. text: what for.${reasonFor(one)}`,
        allow: ({ text }) =>
          !goodFaith(one) && tryService('justice')?.lastWarningGiven?.()
            ? 'they have had their final written warning, the next step is a charge or an arrest'
            : notForCalling(one)({ text }),
        run: ({ text = '' }) => {
          log(one.id, `Formal warning: ${text}`);
          return `${nameOf(unit)} gave ${playerName()} a formal warning: ${text}`;
        }
      },
      {
        id: 'fine_player',
        what: `imposes a fine, when the law of this place has one for what the player did (misuse, obstruction, disorder). amount: US dollars, at most ${Math.round(most)}. text: the offence in a few words.${reasonFor(one)}`,
        allow: ({ amount = 0, text }) =>
          notForCalling(one)({ text }) !== true
            ? notForCalling(one)({ text })
            : amount > 0 && amount <= most
              ? true
              : `the fine must be between 1 and ${Math.round(most)} dollars`,
        run: ({ amount = 0, text = '' }) => fine(now(), unit, amount, text)
      },
      {
        id: 'charge_player',
        what: `charges the player with an offence, on real grounds: ${goodFaith(one) ? '' : 'units sent for nothing on purpose, '}again after a warning, a threat, violence, something illegal found. Goes to court. text: the offence as the law of this place names it.${reasonFor(one)}`,
        allow: ({ text }) =>
          notForCalling(one)({ text }) !== true
            ? notForCalling(one)({ text })
            : now().log.some(({ text: done }) => done.includes(' charged '))
              ? 'the player is charged already'
              : true,
        run: ({ text = '' }) => charge(now(), unit, text)
      },
      {
        id: 'arrest_player',
        what: `arrests the player and takes them to the station. Only for something serious, or somebody who will not stop or say who they are. No force for show. text: the reason that is given to them.${reasonFor(one)}`,
        allow: notForCalling(one),
        run: async ({ text = '' }) => {
          await takeAlong(now(), unit, 'police', text);
          log(one.id, `${playerName()} was arrested: ${text}`);
          return `${nameOf(unit)} arrested ${playerName()}: ${text.replace(/[.\s]+$/, '')}. They go to the station.`;
        }
      },
      ...door,
      ...more
    ];
  if (unit.force === 'ambulance')
    return [
      {
        id: 'treat',
        what: 'examines and treats somebody on the spot. text: who, and what was done in plain words without details of injuries.',
        allow: said,
        run: ({ text = '' }) => {
          log(one.id, `Treated: ${text}`);
          return `The ambulance crew treated somebody: ${text}`;
        }
      },
      {
        id: 'take_player_to_hospital',
        what: 'takes the player to hospital, when the player is the patient and agrees or cannot decide. text: why.',
        allow: said,
        run: async ({ text = '' }) => {
          await takeAlong(now(), unit, 'ambulance', text);
          billRide(now(), 'Ambulance transport and treatment');
          log(one.id, `${playerName()} was taken to hospital: ${text}`);
          return `The ambulance took ${playerName()} to hospital: ${text}`;
        }
      },
      {
        id: 'take_patient_to_hospital',
        what: 'takes somebody else who is really here to hospital. text: who, in what state, in plain words.',
        allow: said,
        run: ({ text = '' }) => {
          billRide(now(), 'Ambulance transport');
          log(one.id, `Taken to hospital: ${text}`);
          return `The ambulance took somebody to hospital: ${text}`;
        }
      },
      ...door,
      ...more
    ];
  return [
    {
      id: 'make_safe',
      what: 'puts out, airs, switches off or secures what is really dangerous here. text: what was done.',
      allow: said,
      run: ({ text = '' }) => {
        log(one.id, `Made safe: ${text}`);
        return `The fire brigade made ${now().place.name} safe: ${text}`;
      }
    },
    {
      id: 'close_building',
      what: 'closes the building or the room and has the power switched off, because it is not safe. amount: hours, 2 to 336. text: why.',
      allow: ({ amount = 0, text }) =>
        !text ? 'say why' : amount >= 2 && amount <= 336 ? true : 'between 2 and 336 hours',
      run: ({ amount = 24, text = '' }) => closeBuilding(now(), unit, amount, text)
    },
    {
      id: 'order_inspection',
      what: 'sends a fire inspector in the next days, for a fault that is no danger tonight. text: what has to be looked at.',
      allow: said,
      run: ({ text = '' }) => {
        schedule(
          'emergency.inspect',
          { caseId: one.id, unitId: unit.id, reason: text },
          { in: chaos.float(1, 4) * DAY }
        );
        log(one.id, `Inspection ordered: ${text}`);
        return `The fire brigade ordered an inspection of ${now().place.name}: ${text}`;
      }
    },
    {
      id: 'warn_player',
      what: `gives the player a formal warning for ${goodFaith(one) ? 'something dangerous they did' : 'a needless or false alarm'}. text: what for.${reasonFor(one)}`,
      allow: notForCalling(one),
      run: ({ text = '' }) => {
        log(one.id, `Formal warning: ${text}`);
        return `${nameOf(unit)} gave ${playerName()} a formal warning: ${text}`;
      }
    },
    ...door,
    ...more
  ];
}

/** The unit has gone. When it was the last one, the control room closes the file. */
export function unitLeft(visit: Visit, summary: string): void {
  const found = unitOf(visit.ref);
  if (!found) return;
  const { one, unit } = found;
  changeUnit(one.id, unit.id, (open) => void (open.status = 'gone'));
  change(one.id, (open) => {
    // Two crews that were there together leave with the same words.
    if (!open.log.some(({ text }) => text === summary)) open.log.push({ at: clock.now(), text: summary });
    if (open.units.every(({ status }) => status === 'gone' || status === 'called_off'))
      open.status = 'closed';
  });
  const people = unit.crew.map(({ actorId }) => actorId);
  record({ text: summary, who: people, weight: 0.45, key: `emergency:gone:${unit.id}` });
}
