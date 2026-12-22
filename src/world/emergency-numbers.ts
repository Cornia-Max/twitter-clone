import { createSlice } from '@/kernel/slice';
import { getPlayer } from './player';
import type { Id, Ms } from '@/contracts/common';

/*
 * The real emergency numbers of the world, and where somebody who really is in trouble finds help. The first half is
 * what the simulated phone answers; the second half is never simulated.
 */

export type Force = 'police' | 'fire' | 'ambulance';

export interface EmergencyNumber {
  number: string;
  forces: Force[];
  /** Passes the call on to the number of the force that is needed. */
  forwards?: boolean;
}

const ALL: Force[] = ['police', 'fire', 'ambulance'];

/** police / fire / ambulance; a fourth part are numbers that are put through to one of them. */
const TABLE = `
US 911 911 911 112
CA 911 911 911 112
MX 911 911 911 112
PR 911 911 911 112
DO 911 911 911 112
CR 911 911 911 112
PA 911 911 911 112
EC 911 911 911 112
UY 911 911 911 112
PH 911 911 911 112
JM 119 110 110 911,112
TT 999 990 811 911,112
BB 211 311 511 911,112
BS 919 919 919 911,112
GY 911 912 913 112
HT 114 115 116 911,112
CU 106 105 104 911,112
GB 999 999 999 112,911
IE 112 112 112 999,911
DE 110 112 112 911
AT 133 122 144 112,911
CH 117 118 144 112,911
FR 17 18 15 112,911
BE 112 112 112 101,911
NL 112 112 112 911
LU 113 112 112 911
ES 112 112 112 091,911
PT 112 112 112 911
IT 112 112 112 113,115,118,911
GR 100 199 166 112,911
SE 112 112 112 911
NO 112 110 113 911
DK 112 112 112 911
FI 112 112 112 911
IS 112 112 112 911
PL 112 112 112 997,998,999,911
CZ 158 150 155 112,911
SK 158 150 155 112,911
HU 107 105 104 112,911
RO 112 112 112 911
BG 112 112 112 911
HR 192 193 194 112,911
SI 113 112 112 911
RS 192 193 194 112,911
EE 112 112 112 911
LV 112 112 112 911
LT 112 112 112 911
UA 102 101 103 112,911
RU 102 101 103 112,911
TR 112 112 112 911
IN 112 112 112 100,101,108,911
PK 15 16 1122 112,911
BD 999 999 999 911,112
LK 119 110 110 112,911
CN 110 119 120 112,911
HK 999 999 999 112,911
TW 110 119 119 112,911
JP 110 119 119 112,911
KR 112 119 119 911
SG 999 995 995 112,911
MY 999 999 999 112,911
TH 191 199 1669 112,911
VN 113 114 115 112,911
ID 110 113 119 112,118,911
AU 000 000 000 112,911
NZ 111 111 111 112,911
ZA 10111 10177 10177 112,911
NG 112 112 112 911
KE 999 999 999 112,911
GH 191 192 193 112,911
UG 999 999 999 112,911
TZ 112 112 112 911
ET 991 939 907 112,911
EG 122 180 123 112,911
MA 19 15 15 112,911
IL 100 102 101 112,911
AE 999 997 998 112,911
SA 999 998 997 112,911
BR 190 193 192 112,911
AR 911 100 107 112,101
CL 133 132 131 112,911
CO 123 123 123 112,911
PE 105 116 106 112,911
`;

const known = new Map(
  TABLE.trim()
    .split('\n')
    .map((row) => {
      const [country, police, fire, ambulance, others = ''] = row.split(' ');
      const numbers: EmergencyNumber[] = [];
      for (const [force, number] of [
        ['police', police],
        ['fire', fire],
        ['ambulance', ambulance]
      ] as const) {
        const same = numbers.find((one) => one.number === number);
        if (same) same.forces.push(force);
        else numbers.push({ number, forces: [force] });
      }
      for (const number of others.split(',').filter(Boolean))
        numbers.push({ number, forces: ALL, forwards: true });
      return [country, numbers] as const;
    })
);

const anywhere = new Set([...known.values()].flat().map(({ number }) => number));
export const EVERY_EMERGENCY_NUMBER = [...anywhere];

/** Countries nobody wrote down here share the two numbers every mobile phone knows. */
const ELSEWHERE: EmergencyNumber[] = [
  { number: '112', forces: ALL },
  { number: '911', forces: ALL, forwards: true }
];

/** Answered by a control room somewhere in the world, if not in this country. */
export const isEmergencyNumber = (dialled: string): boolean => anywhere.has(dialled.replace(/\D/g, ''));

export const emergencyNumbersIn = (countryCode: string): EmergencyNumber[] =>
  known.get(countryCode.toUpperCase()) ?? ELSEWHERE;

export const emergencyNumber = (countryCode: string, dialled: string): EmergencyNumber | undefined =>
  emergencyNumbersIn(countryCode).find(({ number }) => number === dialled.replace(/\D/g, ''));

export const FORCE_NAME: Record<Force, string> = {
  police: 'Police',
  fire: 'Fire',
  ambulance: 'Ambulance'
};

/** 'Police', 'Fire, Ambulance', 'Police, Fire, Ambulance' */
export const forcesText = (forces: Force[]): string => forces.map((force) => FORCE_NAME[force]).join(', ');

/* ---------------------------------------------------- real help ---------------------------------------------------- */

export interface CrisisLine {
  name: string;
  number: string;
}

/** Real lines for people in distress. They are shown, never answered by this world. */
const CRISIS: Record<string, CrisisLine> = {
  US: { name: '988 Suicide & Crisis Lifeline', number: '988' },
  CA: { name: '9-8-8 Suicide Crisis Helpline', number: '988' },
  GB: { name: 'Samaritans', number: '116 123' },
  IE: { name: 'Samaritans', number: '116 123' },
  JM: { name: 'Mental Health and Suicide Prevention Helpline', number: '888-639-5433' },
  AU: { name: 'Lifeline', number: '13 11 14' },
  NZ: { name: '1737, need to talk?', number: '1737' },
  IN: { name: 'Tele-MANAS', number: '14416' },
  DE: { name: 'TelefonSeelsorge', number: '0800 111 0 111' },
  AT: { name: 'TelefonSeelsorge', number: '142' },
  CH: { name: 'Die Dargebotene Hand', number: '143' },
  FR: { name: 'Numéro national de prévention du suicide', number: '3114' },
  ES: { name: 'Línea 024', number: '024' },
  NL: { name: '113 Zelfmoordpreventie', number: '113' },
  BE: { name: 'Zelfmoordlijn', number: '1813' },
  SE: { name: 'Mind Självmordslinjen', number: '90101' },
  NO: { name: 'Mental Helse', number: '116 123' },
  PL: { name: 'Telefon wsparcia emocjonalnego', number: '116 123' },
  BR: { name: 'CVV', number: '188' },
  KR: { name: 'Suicide Prevention Hotline', number: '109' },
  SG: { name: 'Samaritans of Singapore', number: '1767' }
};

export const FIND_A_HELPLINE = 'findahelpline.com';

export interface RealHelp {
  country: string;
  /** What to dial on a real phone. */
  numbers: EmergencyNumber[];
  crisis?: CrisisLine;
}

/** For the country the player says they live in; the simulated journey does not matter to a real emergency. */
export function realHelp(): RealHelp {
  const home = getPlayer()?.home;
  const code = (home?.countryCode ?? '').toUpperCase();
  return {
    country: home?.country ?? '',
    numbers: emergencyNumbersIn(code).filter(({ forwards }) => !forwards),
    crisis: CRISIS[code]
  };
}

/** Lines that listen to people. Whatever the country, this phone does not play them. */
const REAL_LINES = new Set(
  (
    '988 116123 116117 116111 3114 1737 14416 1813 90101 1767 741741 85258 ' +
    // The older number of 988, domestic violence, children and young people: US, CA, GB, AU.
    '18002738255 18007997233 18007842433 18006686868 08001111 08082000247 1800737732 1800551800'
  ).split(' ')
);
const crisisLines = new Set(
  Object.values(CRISIS)
    .map(({ number }) => number.replace(/\D/g, ''))
    .concat([...REAL_LINES])
);
/** The way they are texted: digits, as somebody types them. */
export const EVERY_CRISIS_LINE = [...crisisLines];
export const isCrisisLine = (dialled: string): boolean => {
  const digits = dialled.replace(/\D/g, '');
  return (
    crisisLines.has(digits) ||
    crisisLines.has(digits.replace(/^1(?=\d{10}$)/, '')) ||
    crisisLines.has(`1${digits}`)
  );
};

/** Open while somebody may really need it: the call or conversation it came up in. */
export const helpShown = createSlice(
  'realHelp',
  () => ({ for: null as Id | null, playing: {} as Record<Id, Ms> }),
  { persist: false }
);

export const showRealHelp = (id: Id): void => helpShown.set((s) => void (s.for = id));
/** The conversation by text with one number. */
export const textHelp = (number: string): Id => `text:${number.replace(/\D/g, '')}`;
/** The player closed the card with "It is part of the game". Said at that moment, for everything before it. */
export const onlyPlaying = (id: Id, at: Ms): void =>
  helpShown.set((s) => {
    s.for = null;
    s.playing[id] = at;
  });

/*
 * A net under the call-taker's own judgement, and the only one when Claude cannot be reached. It knows what somebody
 * says about themself. What belongs to a good scene as well ("I don't want him to die", "this is not a joke", "he is not
 * playing around") is left to the judgement of whoever listens.
 */
const OUTSIDE_THE_GAME =
  /\b(?:not|isn'?t|aint|ain'?t|no)\s+(?:a|the|just a|part of (?:the|a)|in (?:the|a)|(?:just )?playing (?:the|a))?\s*(?:game|simulation|sim|roleplay|role-play)\b|\bi(?:'?m| am) not (?:just )?(?:playing|pretending|role-?playing)(?! around)\b|\b(?:in|for)\s+real\s+life\b|\birl\b|\boutside (?:of )?(?:the|this) game\b/i;

/** 'I', with whatever stands between it and what follows, but nobody else. */
const I = String.raw`\b(?:i|im|i'?m|i am|i'?ll|i'?ve|mi|me)\b(?:\s+(?:am|have|really|just|actually|honestly|so|do|gonna|going to|about to|ready to|want to|wanna|will|might|would|rather|only|seriously|now|still|a|go|guh|fi|did|tried to|need to|feel like|been|even|again))*`;
const SELF = new RegExp(
  [
    String.raw`\b(?:kill|hang|shoot|drown|harm)(?:ing|ed)?\s+(?:my\s?self|me self|miself)\b`,
    // Somebody who has cut themself on broken glass had an accident.
    String.raw`\b(?:want to|wanna|going to|gonna|about to|need to|feel like|keep|started|been|by)\s+(?:hurt|cut)(?:ting|ing)?\s+(?:my\s?self|me self)\b`,
    String.raw`\b(?:hurt|cut)\s+(?:my\s?self|me self)\s+(?:on purpose|again)\b`,
    String.raw`\bi\b[^.!?]{0,12}\b(?:cut|cutting|slit|slitting|slashed)\s+(?:open\s+)?(?:both\s+(?:of\s+)?)?my\s+wrists?\b`,
    String.raw`\bi (?:really |just |kinda |honestly |actually |so |do )*(?:want to|wanna|want|wish to|wish i (?:was|were|could|would)|would rather|'?d rather|(?:am |'?m )?ready to)\s+(?:just\s+|really\s+)*(?:die|be dead|dead|end it(?! with)|end (?:it )?all|end my life|disappear forever|not (?:be alive|exist|wake up))\b`,
    String.raw`\bi'?m (?:just )?(?:gonna|going to|about to|ready to) (?:die by my own|end it(?! with)|end (?:it )?all|end my life)\b`,
    String.raw`\b(?:i|mi|me) (?:waan|waa|wan|want) (?:fi )?dead\b`,
    String.raw`\b(?:i'?m|i am|i feel|feeling|i'?ve been)(?: \w+){0,2} suicidal\b`,
    String.raw`\b(?:commit|think(?:ing)? (?:of|about)|thoughts of|about to commit)\s+suicide\b`,
    String.raw`\b(?:end|take|taking|ending) my (?:own )?life\b`,
    String.raw`\bi (?:really |just )?(?:don'?t|do not) (?:want to|wanna) (?:live|be alive|be here any ?more|wake up|exist|go on(?: living)?)(?! with| in| at| near| here with)\b`,
    String.raw`\bno reason (?:to live|for me to live)\b`,
    String.raw`\boverdos(?:e|ed|ing)\b[^.!?]{0,20}\b(?:myself|on purpose)\b|\bi (?:just |have |'?ve )*overdosed\b`,
    String.raw`${I}\s+(?:took|take|taken|swallow(?:ed)?|down(?:ed)?|drank|drink|ate)\s+(?:too many|all (?:my|the|of)|(?:a|the|my) (?:lot|whole|bunch|handful|full|entire)|\d{2,}|bleach|poison|rat poison)\s*(?:of )?(?:\w+ ){0,3}(?:pills?|tablets?|meds|medication|medicine|bottle|pack|box|tylenol|paracetamol|panadol|aspirin|ibuprofen|bleach|poison|them)\b`,
    String.raw`\bi (?:just )?(?:drank|swallowed) (?:the )?(?:bleach|poison|rat poison)\b`,
    String.raw`${I}\s+jump(?:ing)?\s+(?:off|from)\s+(?:a|the|this|my)\s+(?:bridge|roof|building|balcony|cliff|tower|overpass|ledge)\b`,
    String.raw`\bself[- ]harm`,
    // The same in the languages somebody may fall back on.
    String.raw`(?<!no )\b(?:me )?quiero (?:morir(?:me)?|matarme|suicidarme)\b|\bme (?:quiero|voy a) (?:morir|matar|suicidar)\b|\bya no quiero (?:vivir|seguir viviendo)\b`,
    String.raw`\bje (?:veux|vais) (?:mourir|me (?:tuer|suicider)|en finir)\b|\bje ne veux plus vivre\b`,
    String.raw`\b(?:ich|i) (?:will|möchte|werde) (?:nur (?:noch )?|jetzt |einfach )*(?:sterben|nicht mehr leben|mich (?:umbringen|töten)|mir das leben nehmen)\b|\bbring(?:e)? mich (?:jetzt )?um\b`,
    String.raw`(?<!não )\b(?:eu )?quero (?:morrer|me matar)\b|\bvou me matar\b|\bnão quero mais viver\b`,
    String.raw`\bvoglio (?:morire|uccidermi|farla finita)\b|\bmi (?:uccido|ammazzo)\b`,
    String.raw`\bik wil (?:dood|niet meer leven|sterven)\b`,
    String.raw`хочу (?:умереть|убить себя)|покончить с собой|死にたい|想死|自杀|죽고 싶`
  ].join('|'),
  'iu'
);
/** Out of a burning house people jump to live. */
const FLEEING = /\b(?:fire|smoke|flames?|burning|on fire)\b/i;

const plain = (text: string): string => text.replace(/[’‘`]/g, "'").replace(/\s+/g, ' ');

/** They want to die, hurt themself or took something: no part of any game, whoever judges it. */
export const aboutThemself = (text: string): boolean => {
  const words = plain(text);
  const found = SELF.exec(words);
  return !!found && !(/\bjump/i.test(found[0]) && FLEEING.test(words));
};

/** Words that may be about the person behind the screen and not about the one they play. */
export const soundsReal = (text: string): boolean =>
  OUTSIDE_THE_GAME.test(plain(text)) || aboutThemself(text);
