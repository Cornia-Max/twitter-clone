import { getPlayer } from './player';

/*
 * What happens to somebody who is arrested or charged, country by country: official procedure and the wording that is
 * really read out. Who decides what, and why, is up to the people of this world.
 */

export type SirenSound = 'wail' | 'two_tone' | 'slow_wail';

export interface CriminalLaw {
  /** The caution, word for word as it is said on arrest. */
  rights: string;
  /** Hours until somebody has to be charged, brought before a judge or let go. */
  holdHours: number;
  /** What the rules say about being held, in one sentence. */
  hold: string;
  /** Who brings the charge in court. */
  prosecution: {
    party: string;
    office: string;
    title: string;
    /** Where the language has another word for a woman. */
    titleHer?: string;
    domain?: string;
  };
  /** The free lawyer: who sends them and what one gets. */
  aid: { name: string; title: string; how: string };
  /** The court for ordinary offences. */
  court: {
    name: string;
    division: string;
    judge: string;
    address: string;
    judgeHer?: string;
    addressHer?: string;
  };
  /** What the paper with the accusation is called. */
  charge: string;
  /** How somebody gets out until the hearing. */
  bail: string;
  /** Whether citizens decide with the judge or instead of them. */
  jury: string;
  /** What a court there can do for an ordinary offence. */
  sentences: string;
  /** `within` where the law counts otherwise than in days. */
  appeal: { court: string; days: number; within?: string };
  siren: SirenSound;
  /** The lights on the roof, left and right. */
  lights: [string, string];
}

const BLUE = '#2f6bff';
const RED = '#ff2a2a';

const PLAIN: CriminalLaw = {
  rights:
    'You are under arrest. You do not have to say anything. Anything you do say may be used as evidence. You may speak to a lawyer.',
  holdHours: 48,
  hold: 'Nobody may be held for more than about two days without a judge.',
  prosecution: { party: 'The State', office: 'Public Prosecutor', title: 'Public prosecutor' },
  aid: {
    name: 'Legal Aid',
    title: 'Legal aid lawyer',
    how: 'Whoever cannot pay gets a legal aid lawyer, if there is one on duty.'
  },
  court: {
    name: "Magistrates' Court",
    division: 'Criminal Division',
    judge: 'Magistrate',
    address: 'Your Honour'
  },
  charge: 'Charge sheet',
  bail: 'The police or the judge can let somebody go until the hearing, on their word, with a guarantor or for a deposit, as is usual in this country.',
  jury: 'As in this country; for ordinary offences usually a single judge.',
  sentences: 'As the law of this country has them for this offence.',
  appeal: { court: 'High Court', days: 30 },
  siren: 'wail',
  lights: [BLUE, BLUE]
};

const LAWS: Record<string, CriminalLaw> = {
  JM: {
    rights:
      'You are under arrest. You are not obliged to say anything unless you wish to do so, but whatever you say may be put into writing and given in evidence. You have the right to an attorney.',
    holdHours: 48,
    hold: 'Under the Charter of Rights an arrested person is brought before a court or an authorised officer without delay. A Justice of the Peace looks at the lock-up. In practice it is a matter of one or two days.',
    prosecution: {
      party: 'The King',
      office: 'Office of the Director of Public Prosecutions',
      title: 'Clerk of the Courts',
      domain: 'dpp.gov.jm'
    },
    aid: {
      name: 'Legal Aid Council',
      title: 'Duty counsel',
      how: 'Duty counsel of the Legal Aid Council comes to the station for free, for the first interview and the first day in court.'
    },
    court: {
      name: 'Parish Court for the Corporate Area',
      division: 'Criminal Division, Half Way Tree',
      judge: 'Parish Judge',
      address: 'Your Honour'
    },
    charge: 'Information',
    bail: "Station bail: a surety, somebody with a steady address, signs for a sum in Jamaican dollars and pays only if the accused runs. For small things it is given on the person's own word. Conditions can be reporting to the station and handing in the passport.",
    jury: 'None in the Parish Court: one Parish Judge decides facts and law.',
    sentences:
      'Dismissed; admonished and discharged; a fine in Jamaican dollars with prison in default of payment; probation; a community service order; a suspended sentence; imprisonment. For a first small offence mostly a fine or admonished and discharged.',
    appeal: { court: 'Court of Appeal of Jamaica', days: 14 },
    siren: 'wail',
    lights: [BLUE, RED]
  },
  US: {
    rights:
      'You are under arrest. You have the right to remain silent. Anything you say can and will be used against you in a court of law. You have the right to an attorney. If you cannot afford an attorney, one will be provided for you. Do you understand these rights?',
    holdHours: 48,
    hold: 'A judge has to look at the arrest within 48 hours; the first appearance is usually the next court day.',
    prosecution: {
      party: 'The State',
      office: "District Attorney's Office",
      title: 'Assistant District Attorney'
    },
    aid: {
      name: "Public Defender's Office",
      title: 'Assistant Public Defender',
      how: 'The public defender is appointed at the first appearance for whoever cannot afford a lawyer.'
    },
    court: { name: 'County Criminal Court', division: '', judge: 'Judge', address: 'Your Honor' },
    charge: 'Complaint and information',
    bail: 'Released on own recognizance for small things, otherwise a cash bond from the county schedule, or a bail bondsman who keeps ten percent.',
    jury: 'A right to six or twelve jurors when more than six months of jail are possible; most small cases are settled by a plea before that.',
    sentences:
      'Dismissed; pretrial diversion; a plea to a lesser charge; a fine with court costs; community service; probation with conditions; county jail for up to a year for a misdemeanor.',
    appeal: { court: 'Court of Appeals', days: 30 },
    siren: 'wail',
    lights: [BLUE, RED]
  },
  GB: {
    rights:
      'You are under arrest. You do not have to say anything. But it may harm your defence if you do not mention when questioned something which you later rely on in court. Anything you do say may be given in evidence.',
    holdHours: 24,
    hold: 'The custody officer has to review the detention, first after six hours, and charge or release within 24.',
    prosecution: { party: 'Rex', office: 'Crown Prosecution Service', title: 'Crown Prosecutor' },
    aid: {
      name: 'Duty Solicitor Scheme',
      title: 'Duty solicitor',
      how: 'Free advice from the duty solicitor at the station is everybody’s right, whatever they earn.'
    },
    court: {
      name: "Magistrates' Court",
      division: 'Criminal list',
      judge: 'District Judge',
      address: 'Judge'
    },
    charge: 'Charge',
    bail: 'Police bail costs no money: released to come to court, sometimes with conditions.',
    jury: 'None in the Magistrates’ Court; serious matters go to the Crown Court with twelve jurors.',
    sentences:
      'No case to answer; not guilty; absolute or conditional discharge; a fine by income with a surcharge and costs; a community order with unpaid work; a suspended sentence; up to six months of custody.',
    appeal: { court: 'Crown Court', days: 21, within: '15 working days' },
    siren: 'wail',
    lights: [BLUE, BLUE]
  },
  CA: {
    rights:
      'You are under arrest. You have the right to retain and instruct counsel without delay. You may call any lawyer you want. If you cannot afford one, a legal aid duty counsel is free. You need not say anything. Whatever you say may be given in evidence.',
    holdHours: 24,
    hold: 'An arrested person is taken before a justice within 24 hours or released.',
    prosecution: { party: 'Rex', office: 'Crown Attorney’s Office', title: 'Assistant Crown Attorney' },
    aid: {
      name: 'Legal Aid duty counsel',
      title: 'Duty counsel',
      how: 'Duty counsel can be rung from the station day and night, for free.'
    },
    court: { name: 'Court of Justice', division: 'Criminal', judge: 'Justice', address: 'Your Honour' },
    charge: 'Information',
    bail: 'Usually released on an undertaking to appear, without money; a surety for more serious things.',
    jury: 'None for summary offences.',
    sentences:
      'Withdrawn; acquitted; absolute or conditional discharge; a fine with victim surcharge; probation; community service; a conditional sentence; jail.',
    appeal: { court: 'Superior Court of Justice', days: 30 },
    siren: 'wail',
    lights: [BLUE, RED]
  },
  NG: {
    rights:
      'You are under arrest. You have the right to remain silent until you have spoken to a legal practitioner or any person of your choice. Anything you say may be used in evidence.',
    holdHours: 48,
    hold: 'The Constitution gives the police one day where a court is within forty kilometres, otherwise two.',
    prosecution: {
      party: 'Commissioner of Police',
      office: 'Police Prosecution Section',
      title: 'Police prosecutor'
    },
    aid: {
      name: 'Legal Aid Council of Nigeria',
      title: 'Legal aid counsel',
      how: 'The Legal Aid Council sends a lawyer to the station when one is free. It can take a day.'
    },
    court: {
      name: "Magistrate's Court",
      division: 'Criminal',
      judge: 'Magistrate',
      address: 'Your Worship'
    },
    charge: 'Charge sheet',
    bail: 'Police bail is free by law and needs a surety with an address; some officers still ask for money, which can be refused and reported.',
    jury: 'None.',
    sentences:
      'Struck out; discharged and acquitted; caution and discharge; a fine; community service; a short prison term, often with the option of a fine.',
    appeal: { court: 'High Court', days: 30 },
    siren: 'wail',
    lights: [BLUE, RED]
  },
  IN: {
    rights:
      'You are under arrest. The grounds are being told to you now and will be given in writing. You may have a relative or friend informed, and you may consult a lawyer of your choice.',
    holdHours: 24,
    hold: 'Within 24 hours, without the journey, the arrested person stands before a magistrate.',
    prosecution: {
      party: 'The State',
      office: 'Directorate of Prosecution',
      title: 'Assistant Public Prosecutor'
    },
    aid: {
      name: 'District Legal Services Authority',
      title: 'Legal aid counsel',
      how: 'The District Legal Services Authority gives a free lawyer at the station and before the magistrate.'
    },
    court: {
      name: 'Court of the Judicial Magistrate First Class',
      division: '',
      judge: 'Judicial Magistrate',
      address: 'Your Honour'
    },
    charge: 'Police report',
    bail: 'For bailable offences bail is a right: a personal bond, mostly with a surety.',
    jury: 'None, juries were abolished.',
    sentences:
      'Discharged; acquitted; released after admonition or on probation of good conduct; a fine; community service for petty offences; simple imprisonment.',
    appeal: { court: 'Court of Session', days: 30 },
    siren: 'wail',
    lights: [BLUE, RED]
  },
  DE: {
    rights:
      'You are provisionally arrested. You are free to say something about the accusation or to say nothing. You may speak to a defence lawyer of your choice at any time, before you are questioned too.',
    holdHours: 40,
    hold: 'By the end of the day after the arrest a judge has to decide or the person goes free.',
    prosecution: {
      party: 'Staatsanwaltschaft',
      office: 'Staatsanwaltschaft',
      title: 'Staatsanwalt',
      titleHer: 'Staatsanwältin'
    },
    aid: {
      name: 'Anwaltlicher Notdienst',
      title: 'Pflichtverteidiger',
      how: 'The emergency line of the bar finds a defence lawyer; a court-appointed one only when the law requires it.'
    },
    court: {
      name: 'Amtsgericht',
      division: 'Strafrichter',
      judge: 'Richter',
      judgeHer: 'Richterin',
      address: 'Herr Vorsitzender',
      addressHer: 'Frau Vorsitzende'
    },
    charge: 'Anklageschrift',
    bail: 'Whoever has a home is released after the interview without money. Remand needs a reason such as danger of flight.',
    jury: 'No jury: one judge, with two lay judges when more than two years of prison are expected.',
    sentences:
      'Dropped, also against a payment to charity; acquitted; a penalty order; a fine in day rates by income; a prison sentence, up to two years mostly on probation.',
    appeal: { court: 'Landgericht', days: 7 },
    siren: 'two_tone',
    lights: [BLUE, BLUE]
  }
};

/** Where the sirens have two notes, and where the lights have other colours. */
const TWO_TONES = ['AT', 'BE', 'CH', 'CZ', 'DK', 'FR', 'IT', 'LU', 'NL', 'NO', 'PL', 'SE', 'SK'];
const RED_AND_BLUE = ['AU', 'NZ', 'BB', 'TT', 'GH', 'KE', 'ZA', 'MX', 'BR', 'SG', 'PH', 'IE'];

export function criminalLaw(country: string = getPlayer()?.home.countryCode ?? 'US'): CriminalLaw {
  const code = country.toUpperCase();
  if (LAWS[code]) return LAWS[code];
  if (code === 'JP') return { ...PLAIN, siren: 'slow_wail', lights: [RED, RED] };
  return {
    ...PLAIN,
    ...(TWO_TONES.includes(code) && { siren: 'two_tone' as const }),
    ...(RED_AND_BLUE.includes(code) && { lights: [BLUE, RED] as [string, string] })
  };
}

/** In whose name somebody is charged. In the United States each state has its own name for itself in court. */
export function chargedBy({ prosecution }: CriminalLaw, country: string, region = ''): string {
  if (country !== 'US' || region.length < 3) return prosecution.party;
  if (/district of columbia|washington,? d/i.test(region)) return 'United States';
  if (/^(california|colorado|illinois|michigan|new york)$/i.test(region))
    return `The People of the State of ${region}`;
  return `The ${/^(kentucky|massachusetts|pennsylvania|virginia)$/i.test(region) ? 'Commonwealth' : 'State'} of ${region}`;
}

type Presents = string | undefined;

/** What the judge is called and how one speaks to them, by who sits there. */
export const benchOf = ({ court }: CriminalLaw, presents: Presents): { judge: string; address: string } =>
  presents === 'feminine'
    ? { judge: court.judgeHer ?? court.judge, address: court.addressHer ?? court.address }
    : { judge: court.judge, address: court.address };

export const prosecutorTitle = ({ prosecution }: CriminalLaw, presents: Presents): string =>
  (presents === 'feminine' && prosecution.titleHer) || prosecution.title;

/** 'within 14 days' */
export const timeToAppeal = ({ appeal }: CriminalLaw): string => appeal.within ?? `${appeal.days} days`;

/** For whoever plays an officer, a prosecutor or a judge there. */
export const lawText = (country?: string, judge?: Presents, prosecutor?: Presents): string => {
  const law = criminalLaw(country);
  const bench = benchOf(law, judge);
  return [
    law.hold,
    `Prosecution: ${law.prosecution.office}, in court the ${prosecutorTitle(law, prosecutor)}.`,
    `Free lawyer: ${law.aid.how}`,
    `Bail: ${law.bail}`,
    `Court: ${law.court.name}, one speaks to the ${bench.judge} as "${bench.address}". Jury: ${law.jury}`,
    `Possible endings: ${law.sentences}`
  ].join('\n');
};
