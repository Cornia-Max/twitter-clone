import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, hash, rng } from '@/kernel/rng';
import { criminalLaw } from '@/world/criminal-law';
import { rememberActor } from '@/world/actors';
import { localName } from '@/world/local-names';
import { fullName } from '@/world/personas';
import { getPlayer, playerName } from '@/world/player';
import { actorBase, homeOf, lawyerActor } from './cast';
import { LEVEL, proposeEngagement, quality, signEngagement, work } from './counsel';
import { change } from './docket';
import { caseOf, engagementFor, law } from './state';
import { plan } from './steps';
import type { Id, Ms } from '@/contracts/common';
import type { Defender, LegalCase } from '@/contracts/law';
import type { PaySource } from '@/contracts/money';
import type { Engagement, Lawyer } from './state';

/* Who comes to a police station at night: from the one who is free and has forty files to the one everybody has seen on television. */

interface Seat {
  key: 'duty' | 'small' | 'firm' | 'star';
  firm: string;
  size: number;
  /** Dollars an hour in the United States. */
  hourly: number;
  retainerHours: number;
  years: [number, number];
  skill: [number, number];
  honesty: number;
  diligence: number;
  title: string;
  comesIn: [number, number];
  known: string;
  voice: string;
}

const SEATS: Seat[] = [
  {
    key: 'duty',
    firm: '',
    size: 40,
    hourly: 0,
    retainerHours: 0,
    years: [2, 9],
    skill: [0.42, 0.6],
    honesty: 0.9,
    diligence: 0.3,
    title: '',
    comesIn: [1, 2],
    known:
      'Free. At the station and the court every day, knows every sergeant by name, and has about forty other files on the desk.',
    voice:
      'quick, tired, warm, no small talk; mixes up which client this was and looks into the folder; says what the usual outcome is and that it could be worse'
  },
  {
    key: 'small',
    firm: '& Associates',
    size: 2,
    hourly: 170,
    retainerHours: 5,
    years: [4, 14],
    skill: [0.5, 0.64],
    honesty: 0.7,
    diligence: 0.55,
    title: 'Attorney',
    comesIn: [2, 4],
    known:
      'A small office near the court: traffic, fights, shoplifting, licences. Answers the phone in person.',
    voice: 'friendly, practical, talks a little too long, proud of knowing the clerks'
  },
  {
    key: 'firm',
    firm: '& Partners',
    size: 24,
    hourly: 520,
    retainerHours: 10,
    years: [12, 24],
    skill: [0.78, 0.86],
    honesty: 0.75,
    diligence: 0.85,
    title: 'Partner',
    comesIn: [2, 5],
    known:
      'A defence firm other lawyers send their relatives to. Prepares every witness and reads every page.',
    voice: 'calm, exact, asks three questions before saying anything, never promises'
  },
  {
    key: 'star',
    firm: 'Chambers',
    size: 9,
    hourly: 1450,
    retainerHours: 16,
    years: [22, 34],
    skill: [0.93, 0.97],
    honesty: 0.6,
    diligence: 0.9,
    title: 'Senior counsel',
    comesIn: [3, 6],
    known:
      'The one from the evening news. Judges sit up when they come in, prosecutors call beforehand, and the press comes along.',
    voice:
      'slow, quiet, theatrical when it helps, vain about it, sees the one weak sentence in a report at once'
  }
];

const place = (): string => {
  const { city, countryCode } = homeOf();
  return `defence:${city}:${countryCode}`;
};

function lawyerAt(seat: Seat): Lawyer {
  const home = homeOf();
  const seed = `${place()}:${seat.key}`;
  const id = `lawyer_${hash(seed).toString(36)}`;
  const known = law.get().lawyers[id];
  if (known) return known;
  const r = rng(seed);
  const name = localName(seed, home.countryCode)?.name ?? fullName(seed);
  const { aid } = criminalLaw(home.countryCode);
  const free = seat.key === 'duty';
  const last = name.split(' ').at(-1) ?? name;
  const firmName = free ? aid.name : `${last} ${seat.firm}`;
  const firmId = `firm_${hash(`${seed}:firm`).toString(36)}`;
  const slug = last
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]+/g, '');
  const domain = free ? `duty-counsel.${home.countryCode.toLowerCase()}.example` : `${slug}-defence.example`;
  const city = home.countryCode === 'US' ? `${home.city}, ${home.region}` : `${home.city}, ${home.country}`;
  const years = r.int(...seat.years);
  const hourly = Math.round((seat.hourly * (LEVEL[home.countryCode] ?? 0.45) * r.float(0.9, 1.15)) / 5) * 5;
  const title = free ? aid.title : seat.title;
  const lawyer: Lawyer = {
    id,
    firmId,
    name,
    title,
    practice: ['Criminal defence'],
    hourlyCents: hourly * 100,
    retainerCents: Math.round((hourly * seat.retainerHours) / 50) * 5000,
    skill: r.float(...seat.skill),
    honesty: seat.honesty,
    diligence: seat.diligence,
    admitted: new Date(clock.now()).getFullYear() - years,
    licence: String(r.int(60_000, 360_000)),
    profile: seat.known,
    reviews: []
  };
  rememberActor({
    ...actorBase(firmId),
    id: firmId,
    kind: 'org',
    name: firmName,
    real: false,
    simulatable: true,
    handles: { email: `office@${domain}` },
    headline: free ? aid.how : seat.known,
    location: city,
    voice: 'the front desk of a law office: takes the matter down, promises a call back',
    reach: 200
  });
  lawyerActor({
    id,
    seed: id,
    name,
    firm: firmName,
    domain,
    city,
    headline: `${title}, ${firmName}. Criminal defence`,
    bio: `${seat.known} ${years} years in practice.`,
    voice: `${seat.voice}. Gives honest advice also when it hurts, and gets angry when a client has lied to them.`
  });
  law.set((s) => {
    s.firms[firmId] = {
      id: firmId,
      name: firmName,
      city,
      address: home.city,
      domain,
      founded: lawyer.admitted,
      size: seat.size,
      about: seat.known
    };
    s.lawyers[id] = lawyer;
  });
  return lawyer;
}

export const defenders = (): Defender[] =>
  SEATS.map((seat) => {
    const lawyer = lawyerAt(seat);
    const r = rng(`${lawyer.id}:comes:${Math.floor(clock.now() / HOUR)}`);
    return {
      id: lawyer.id,
      name: lawyer.name,
      firm: law.get().firms[lawyer.firmId]?.name ?? '',
      title: lawyer.title,
      known: seat.known,
      hourlyCents: lawyer.hourlyCents,
      retainerCents: lawyer.retainerCents,
      years: new Date(clock.now()).getFullYear() - lawyer.admitted,
      good: clamp(Math.round(lawyer.skill * 9 - 0.6), 1, 9),
      comesIn: r.float(...seat.comesIn) * MINUTE
    };
  });

const isDefender = (lawyerId: Id): boolean => defenders().some(({ id }) => id === lawyerId);

/** Hired at the station, before there was a case. */
const waiting = (): Engagement | undefined =>
  Object.values(law.get().engagements)
    .filter((e) => e.status === 'active' && !e.caseId && isDefender(e.lawyerId))
    .sort((a, b) => b.at - a.at)[0];

/** Whoever stood by the player at the station also defends them in court. */
export function takeTheCase(caseId: Id): void {
  const e = engagementFor(caseId) ?? waiting();
  const file = caseOf(caseId);
  const lawyer = e && law.get().lawyers[e.lawyerId];
  if (!e || !file || !lawyer) return;
  law.set((s) => {
    const open = s.engagements[e.id];
    if (open) Object.assign(open, { caseId, matter: file.title });
  });
  change(
    caseId,
    (d) =>
      void (d[d.playerIs].counsel = {
        firm: law.get().firms[e.firmId]?.name ?? '',
        lawyer: lawyer.name,
        actorId: lawyer.id
      })
  );
  plan(caseId, 'counsel', clock.now() + (2 - lawyer.diligence) * 5 * HOUR, {
    why: 'The client has been charged. Read the file, tell them honestly where they stand and how to behave in court.'
  });
}

export function retain(
  lawyerId: Id,
  { source, about, caseId }: { source: PaySource | null; about: string; caseId?: Id }
): { ok: true } | { ok: false; message: string } {
  const lawyer = law.get().lawyers[lawyerId];
  if (!lawyer) return { ok: false, message: 'Nobody answers there.' };
  const before = caseId ? engagementFor(caseId) : waiting();
  if (before?.lawyerId === lawyerId) return { ok: true };
  const offer = proposeEngagement(lawyerId, { about, retainerCents: lawyer.retainerCents, caseId });
  if (!offer) return { ok: false, message: 'Nobody answers there.' };
  const signed = signEngagement(offer.id, playerName(), source);
  if (!signed.ok) {
    law.set((s) => void delete s.engagements[offer.id]);
    return signed;
  }
  // One speaks for the accused, not two.
  if (before)
    law.set((s) => {
      Object.assign(s.engagements[before.id], {
        status: 'ended',
        endedAt: clock.now(),
        endedWhy: 'another lawyer took over'
      });
    });
  return { ok: true };
}

/** What good preparation means in a small courtroom, for whoever plays the lawyer. */
const PREPARED: [number, string][] = [
  [
    0.9,
    'Has read every page twice and rung a witness. Finds the one weak point in what the police wrote and builds everything on it; objects seldom and always rightly; asks witnesses short questions that leave no way out; has already spoken with the prosecutor, who comes with a real offer; the closing words are short and stay in the room.'
  ],
  [
    0.72,
    'Well prepared: knows the dates, contradictions and the usual sentence, objects when a question is improper, has a letter or a number ready that helps, asks for the mildest outcome the law allows and says why.'
  ],
  [
    0.5,
    'Knows the routine and little of this case: read the file in the corridor. Makes the obvious points, misses one good argument, objects once too late, asks for a fine instead of something worse.'
  ],
  [0, 'Badly prepared: gets a detail wrong, overlooks the strongest point, agrees too quickly.']
];

export function defence(caseId?: Id): { id: Id; name: string; how: string } | undefined {
  const e = caseId ? engagementFor(caseId) : waiting();
  const lawyer = e && law.get().lawyers[e.lawyerId];
  if (!e || !lawyer) return undefined;
  const ready = lawyer.skill * 0.8 + lawyer.diligence * 0.2;
  return {
    id: lawyer.id,
    name: lawyer.name,
    how: `${lawyer.name}, ${lawyer.title}, ${lawyer.hourlyCents ? 'paid by the player' : 'free legal aid'}. Their work is ${quality(lawyer)}. ${PREPARED.find(([from]) => ready >= from)?.[1] ?? ''}`
  };
}

/** The day in court is on the bill. */
export function billCourtDay(file: LegalCase, at: Ms): void {
  const e = engagementFor(file.id);
  if (e && getPlayer()) work(e.id, 'Preparation and hearing', 2.4, at);
}
