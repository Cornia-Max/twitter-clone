import { createSlice } from '@/kernel/slice';
import { getPlayer } from './player';
import type { Id } from '@/contracts/common';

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
const REAL_LINES = new Set(['988', '116123', '116117', '3114', '1737', '14416', '1813', '90101', '1767']);
export const isCrisisLine = (dialled: string): boolean => {
  const digits = dialled.replace(/\D/g, '');
  return (
    REAL_LINES.has(digits) || Object.values(CRISIS).some(({ number }) => number.replace(/\D/g, '') === digits)
  );
};

/** Open while somebody may really need it: the id of the call or conversation it came up in. */
export const helpShown = createSlice('realHelp', () => ({ for: null as Id | null }), { persist: false });

export const showRealHelp = (id: Id): void => helpShown.set((s) => void (s.for = id));

/*
 * A net under the call-taker's own judgement, and the only one when Claude cannot be reached. It would rather show the
 * card once too often: the card costs the player a glance.
 */
const OUTSIDE_THE_GAME =
  /\b(?:not|isn'?t|aint|ain'?t|no)\s+(?:a|the|part of (?:the|a)|in (?:the|a)|playing (?:the|a)?)?\s*(?:game|joke|simulation|sim|roleplay|role-play|playing)\b|\b(?:in|for)\s+real\s+life\b|\birl\b|\b(?:this|it)(?:'?s| is)\s+(?:actually\s+|really\s+)?(?:for\s+)?real\b.*\b(?:help|hurt|please)\b|\b(?:real|actual)\s+(?:emergency|help|person|police|ambulance|911|life)\b|\boutside (?:of )?(?:the|this) game\b/i;
const SELF =
  /\b(?:kill(?:ing)?|hang(?:ing)?|hurt(?:ing)?|harm(?:ing)?|cut(?:ting)?|shoot(?:ing)?)\s+(?:my\s?self|me self)\b|\bi(?:'?m| am)?\b[^.!?]{0,20}\b(?:want|wanna|ready|rather|wish)\b[^.!?]{0,24}\b(?:die|dead|end it all|end my life|disappear forever|not (?:be alive|exist|wake up))\b|\bsuicid(?:e|al)\b|\b(?:end|take|taking|ending) my (?:own )?life\b|\bi (?:don'?t|do not|dont) want to (?:live|be alive|be here anymore|wake up|exist)\b|\bno reason to live\b|\boverdos(?:e|ed|ing)\b[^.!?]{0,20}\b(?:myself|on purpose)\b|\bi (?:took|swallowed|have taken) (?:too many|all (?:my|the|of)|a (?:lot|whole|bunch)|\d+) (?:of )?(?:\w+ )?(?:pills|tablets|meds)\b|\bself[- ]harm/i;

/** They want to die, hurt themself or took something: no part of any game, whoever judges it. */
export const aboutThemself = (text: string): boolean => SELF.test(text);

/** Words that may be about the person behind the screen and not about the one they play. */
export const soundsReal = (text: string): boolean => OUTSIDE_THE_GAME.test(text) || SELF.test(text);
