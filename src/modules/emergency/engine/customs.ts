import type { Cents } from '@/contracts/common';
import type { Force } from '@/world/emergency-numbers';

/*
 * How emergency services work in a country: official procedure, published targets and the law. What people say and do
 * within that is up to them.
 */

/** Minutes until somebody is there: from, to. */
type Range = [number, number];

export interface Customs {
  /** Who comes. `domain` is where their mail is from; without one they write texts. */
  forces: Record<Force, { name: string; domain?: string; officer: string }>;
  /** The first words on the line. `{city}` is filled in. */
  opening: (forces: Force[]) => string;
  /** How a call goes there, for whoever plays the call-taker. */
  room: string;
  minutes: Record<'immediate' | 'soon', Record<Force, Range>>;
  /** Seconds until somebody picks up. */
  ring: Range;
  /** Whether a text to the number reaches somebody, and what comes back when not. */
  texts: { ok: true } | { ok: false; bounce: string };
  /** What pranks and false reports lead to. */
  misuse: string;
  /** The most a fine for it can be. */
  maxFineCents: Cents;
  /** An ambulance ride is billed, in this range. */
  ambulanceBill?: [Cents, Cents];
  /** 'mail' or 'text': how a report number reaches the person who reported. */
  prefers: 'mail' | 'text';
  /** Calls without a word: what the rules say. */
  silent: string;
}

const NO_TEXTS = { ok: false, bounce: 'Message not delivered. This number cannot receive texts.' } as const;

const PLAIN: Customs = {
  forces: {
    police: { name: '{city} Police', officer: 'Officer' },
    fire: { name: '{city} Fire Service', officer: 'Firefighter' },
    ambulance: { name: '{city} Ambulance Service', officer: 'Paramedic' }
  },
  opening: () => 'Emergency services, what is happening?',
  room: 'One control room answers and sends whoever is needed.',
  minutes: {
    immediate: { police: [7, 20], fire: [7, 16], ambulance: [8, 25] },
    soon: { police: [30, 120], fire: [15, 40], ambulance: [30, 90] }
  },
  ring: [3, 9],
  texts: NO_TEXTS,
  misuse:
    'Calling an emergency number without need, or reporting something that did not happen, is an offence: usually a warning the first time, then a fine, and a charge when units were sent for nothing on purpose.',
  maxFineCents: 100_000,
  prefers: 'mail',
  silent:
    'A call without a word is called back. When nobody answers or it sounded wrong, a patrol is sent to the position.'
};

type Partly = Partial<Omit<Customs, 'forces' | 'minutes'>> & {
  forces?: Partial<Customs['forces']>;
  minutes?: Partial<Customs['minutes']>;
};

const COUNTRIES: Record<string, Partly> = {
  JM: {
    forces: {
      police: { name: 'Jamaica Constabulary Force', domain: 'jcf.gov.jm', officer: 'Constable' },
      fire: { name: 'Jamaica Fire Brigade', domain: 'jfb.gov.jm', officer: 'Firefighter' },
      ambulance: { name: 'National Emergency Medical Service', domain: 'moh.gov.jm', officer: 'EMT' }
    },
    opening: (forces) =>
      forces.includes('police')
        ? 'Police emergency, good {hour}.'
        : 'Fire and ambulance, what is your emergency?',
    room: '119 is answered by a police emergency communications centre, 110 by the fire brigade, which also sends ambulances; 911 and 112 are passed on to them. Most calls to 119 are pranks or not emergencies, so they are quick to doubt and ask twice for the exact address, the nearest landmark and a callback number. They speak Jamaican English, with patois when it gets heated, and are blunt. Cars and ambulances are few: they say so, and tell people with a badly injured person that driving to the hospital may be faster.',
    minutes: {
      immediate: { police: [12, 35], fire: [9, 24], ambulance: [20, 60] },
      soon: { police: [45, 180], fire: [20, 60], ambulance: [45, 120] }
    },
    ring: [5, 14],
    misuse:
      'Prank calls to 119 are prosecuted. Reporting what did not happen is "creating a public mischief": a fine of up to J$3 million (about US$19,000) or prison, decided by the Parish Court. The first time it is mostly a hard warning, and the number is noted.',
    maxFineCents: 1_900_000,
    prefers: 'text',
    silent:
      'A call without a word is called back once. Most of them are pranks; a car is sent only when something was heard.'
  },
  US: {
    forces: {
      police: { name: '{city} Police Department', officer: 'Officer' },
      fire: { name: '{city} Fire Department', officer: 'Firefighter' },
      ambulance: { name: '{city} EMS', officer: 'Paramedic' }
    },
    opening: () => '911, what is the address of your emergency?',
    room: '911 is answered by a dispatch centre for police, fire and EMS. The address comes first, then what is happening. Medical calls follow a protocol card with instructions given word for word until the crew is there. The dispatcher types while talking and units roll before the call is over.',
    minutes: {
      immediate: { police: [5, 12], fire: [4, 9], ambulance: [6, 13] },
      soon: { police: [25, 90], fire: [10, 25], ambulance: [15, 40] }
    },
    ring: [2, 7],
    texts: { ok: true },
    misuse:
      'Misuse of 911 and false reports are misdemeanors nearly everywhere: citation or arrest, up to a year in jail and $1,000, more when somebody is hurt or armed officers are sent on purpose (swatting is a felony).',
    maxFineCents: 100_000,
    ambulanceBill: [94_000, 260_000],
    silent:
      'An abandoned or silent 911 call is called back at once. If nobody answers, or something is heard, officers are sent for a welfare check.'
  },
  CA: {
    forces: { police: { name: '{city} Police Service', officer: 'Constable' } },
    opening: () => '911, do you need police, fire or ambulance?',
    room: '911 asks for the service first and puts the caller through to its call-taker, who asks the rest.',
    minutes: { immediate: { police: [6, 14], fire: [5, 10], ambulance: [7, 15] } },
    ring: [2, 7],
    texts: {
      ok: false,
      bounce: 'Please make a voice call to 9-1-1. There is no text to 9-1-1 service available at this time.'
    },
    misuse:
      'False reports are public mischief under the Criminal Code; provinces fine misuse of 911, often several hundred dollars.',
    maxFineCents: 350_000,
    ambulanceBill: [4_500, 28_000]
  },
  GB: {
    forces: {
      police: { name: '{city} Police', officer: 'PC' },
      fire: { name: '{city} Fire and Rescue Service', officer: 'Firefighter' },
      ambulance: { name: 'NHS Ambulance Service', officer: 'Paramedic' }
    },
    opening: () => 'Emergency, which service do you require? Fire, police or ambulance?',
    room: 'A BT operator asks which service, says "connecting you", and the control room of that service takes over with its own first question ("Police, what\'s your emergency?", "Ambulance, is the patient breathing?"). Calls that are not emergencies are sent to 101 or 111, politely and firmly.',
    minutes: {
      immediate: { police: [7, 16], fire: [7, 11], ambulance: [7, 14] },
      soon: { police: [45, 240], fire: [12, 30], ambulance: [30, 110] }
    },
    ring: [2, 5],
    texts: {
      ok: false,
      bounce: 'emergencySMS: this phone is not registered. Text "register" to 999 to set up the service.'
    },
    misuse:
      'Wasting police time: a £90 penalty notice or court, up to six months. Persistent misuse of a public communications network goes to a magistrate.',
    maxFineCents: 125_000,
    silent:
      'The Silent Solution: the operator asks a silent mobile caller to cough, tap or press 55. Without a sound or a key the call is ended and nobody is sent.'
  },
  IE: {
    forces: {
      police: { name: 'An Garda Síochána', domain: 'garda.ie', officer: 'Garda' },
      fire: { name: '{city} Fire Brigade', officer: 'Firefighter' },
      ambulance: { name: 'HSE National Ambulance Service', domain: 'hse.ie', officer: 'Paramedic' }
    },
    opening: () => 'Emergency, which service do you require?',
    room: 'An ECAS operator asks for the service (Garda, ambulance, fire, coast guard) and stays on until it answers.',
    texts: { ok: true }
  },
  DE: {
    forces: {
      police: { name: 'Polizei {city}', officer: 'Police officer' },
      fire: { name: 'Feuerwehr {city}', officer: 'Firefighter' },
      ambulance: { name: 'Rettungsdienst {city}', officer: 'Paramedic' }
    },
    opening: (forces) =>
      forces.includes('police')
        ? 'Police emergency line.'
        : 'Fire and ambulance, where exactly is the emergency?',
    room: '110 is the police, 112 fire and ambulance; both ask where, what, how many are hurt, and end the call themselves. They speak English with somebody who does.',
    minutes: { immediate: { police: [6, 15], fire: [8, 12], ambulance: [8, 14] } },
    misuse:
      'Misuse of emergency calls is a crime (§ 145 StGB), up to one year or a fine, and the deployment is billed.',
    maxFineCents: 300_000
  },
  AU: {
    forces: {
      police: { name: '{region} Police', officer: 'Constable' },
      fire: { name: 'Fire and Rescue {region}', officer: 'Firefighter' },
      ambulance: { name: 'Ambulance {region}', officer: 'Paramedic' }
    },
    opening: () => 'Emergency. Police, fire or ambulance?',
    room: 'A Telstra operator asks for the service and the town and connects.',
    misuse: 'Improper use of Triple Zero is a crime, up to three years; hoax calls are fined.',
    maxFineCents: 660_000,
    ambulanceBill: [27_000, 92_000]
  },
  NZ: {
    forces: {
      police: { name: 'New Zealand Police', domain: 'police.govt.nz', officer: 'Constable' },
      fire: { name: 'Fire and Emergency New Zealand', domain: 'fireandemergency.nz', officer: 'Firefighter' },
      ambulance: { name: 'Hato Hone St John', domain: 'stjohn.org.nz', officer: 'Paramedic' }
    },
    opening: () => '111 emergency, do you need fire, ambulance or police?',
    ambulanceBill: [6_000, 6_500]
  },
  IN: {
    forces: {
      police: { name: '{city} Police', officer: 'Constable' },
      fire: { name: '{region} Fire Services', officer: 'Fireman' },
      ambulance: { name: '108 Ambulance', officer: 'EMT' }
    },
    opening: () => 'Namaste, emergency 112, how can I help you?',
    room: 'The state emergency response centre answers in the local language, Hindi or English and passes the case to a patrol vehicle nearby.',
    minutes: { immediate: { police: [10, 25], fire: [15, 35], ambulance: [15, 35] } },
    maxFineCents: 12_000,
    prefers: 'text'
  },
  FR: {
    forces: {
      police: { name: 'Police nationale {city}', officer: 'Brigadier' },
      fire: { name: 'Sapeurs-pompiers {city}', officer: 'Firefighter' },
      ambulance: { name: 'SAMU {city}', officer: 'Ambulance nurse' }
    },
    room: '17 is the police, 18 the fire brigade, 15 the SAMU, where a doctor decides on the phone what is sent. They speak some English.',
    maxFineCents: 3_200_000
  },
  JP: {
    opening: (forces) =>
      forces.includes('police') ? 'Police 110. An incident or an accident?' : '119. Fire or ambulance?',
    minutes: { immediate: { police: [6, 10], fire: [6, 10], ambulance: [8, 11] } }
  }
};

/** Neighbours in custom: small Caribbean countries work much like Jamaica, the rest of the EU like each other. */
export function customsOf(country: string): Customs {
  const own = COUNTRIES[country.toUpperCase()] ?? {};
  return {
    ...PLAIN,
    ...own,
    forces: { ...PLAIN.forces, ...own.forces },
    minutes: { ...PLAIN.minutes, ...own.minutes }
  };
}

export const filled = (text: string, place: { city: string; region: string }, hour = ''): string =>
  text
    .replace('{city}', place.city || place.region)
    .replace('{region}', place.region || place.city)
    .replace('{hour}', hour)
    .trim();
