import { clamp, hash } from '@/kernel/rng';
import type { Speaker } from './who';

/** The part of SpeechSynthesisVoice that matters, so that it can be tested with lists copied from real devices. */
export interface DeviceVoice {
  name: string;
  lang: string;
  voiceURI: string;
  localService: boolean;
}
export interface Sound<V extends DeviceVoice = DeviceVoice> {
  /** Undefined: the browser's own choice, because it has told us of none. */
  voice?: V;
  pitch: number;
  rate: number;
}

/** Jokes, robots and singing that Apple ships along with the voices. Nobody on the phone sounds like this. */
const NOVELTY =
  /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|pipe organ|princess|ralph|superstar|trinoids|whisper|wobble|zarvox|agnes|bruce|vicki)\b/i;
/** Eloquence: the same eight robots in every language. */
const ELOQUENCE = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b|eloquence/i;
const ROBOT = /espeak|festival|mbrola|\bpico\b|compact voice/i;

const WOMEN =
  /\b(female|woman|samantha|karen|moira|tessa|veena|fiona|kate|serena|martha|catherine|nicky|allison|ava|susan|zoe|joelle|noelle|evelyn|stephanie|victoria|isha|sangeeta|matilda|zira|hazel|heera|heather|linda|libby|sonia|maisie|aria|jenny|michelle|ana|emma|clara|natasha|molly|emily|neerja|leah|luna|yan|rosa|abeo|asilia|imani|ezinne|amber|ashley|cora|elizabeth|monica|sara|jane|nancy|mia|bella|hollie|olivia|abbi)\b/i;
const MEN =
  /\b(male|daniel|rishi|aaron|arthur|gordon|tom|alex|oliver|evan|nathan|jamie|lee|malcolm|ralph|david|mark|george|ravi|james|richard|guy|christopher|eric|steffan|roger|brian|andrew|ryan|thomas|noah|william|liam|connor|mitchell|prabhat|wayne|sam|luke|elimu|chilemba|brandon|davis|jacob|jason|tony|ethan|alfie|elliot)\b/i;

export const genderOfVoice = ({ name, voiceURI }: DeviceVoice): Speaker['gender'] | undefined => {
  // 'female' contains 'male', so it is asked first.
  const text = `${name} ${voiceURI.replace(/[._-]/g, ' ')}`;
  // It does not say so, but it is.
  if (/^google us english$/i.test(name)) return 'female';
  if (
    WOMEN.test(text) ||
    /#female|-x-(sfg|tpc|tpf|iob|iog|iol|gba|gbc|gbg|fis|ena|enc|aua|auc)\b/i.test(voiceURI)
  )
    return 'female';
  if (MEN.test(text) || /#male|-x-(tpd|iom|gbb|gbd|rjs|ahp|end|ene|aub|aud)\b/i.test(voiceURI)) return 'male';
  return undefined;
};

/** 'en_GB', 'en-GB-x-rjs' and Apple's Scottish Fiona. */
const accentOf = ({ lang, voiceURI, name }: DeviceVoice): string => {
  const [language = '', region = ''] = lang.replace(/_/g, '-').split('-');
  if (/scotland/i.test(lang) || (/^fiona/i.test(name) && language === 'en') || /scotland/i.test(voiceURI))
    return 'en-SCOTLAND';
  return `${language.toLowerCase()}${region ? `-${region.toUpperCase()}` : ''}`;
};

/** How human it sounds. Two voices of the same worth are as good as each other. */
function quality({ name, voiceURI, localService }: DeviceVoice): number {
  const text = `${name} ${voiceURI}`;
  if (NOVELTY.test(name)) return -100;
  if (ELOQUENCE.test(name) || /eloquence/i.test(voiceURI)) return -60;
  if (ROBOT.test(text)) return -40;
  if (/natural|neural/i.test(text)) return 40;
  if (/premium/i.test(text)) return 38;
  if (/enhanced/i.test(text)) return 32;
  if (/siri/i.test(text)) return 30;
  if (/google/i.test(name)) return 26;
  if (/super-compact/i.test(voiceURI)) return 8;
  return localService ? 14 : 18;
}

/** Accents one takes for each other on a bad line. An Indian from Ohio is noticed at once, a Briton or Australian later. */
const WESTERN = /^en-(US|CA|GB|AU|NZ|IE|SCOTLAND)$/;
const kin = (a: string, b: string): boolean => WESTERN.test(a) && WESTERN.test(b);

/** Language first, then the accent, then how human it is, then whether it is a man or a woman. */
function fit(voice: DeviceVoice, who: Speaker, language: string): number {
  const accent = accentOf(voice);
  const spoken = accent.split('-')[0];
  if (spoken !== language) return -1000;
  const wanted = language === 'en' ? who.accents : [];
  const rank = wanted.indexOf(accent);
  // English of the wrong place is still better than a robot from the right one.
  const near = !wanted.length ? 20 : rank >= 0 ? 42 - rank * 11 : kin(wanted[0], accent) ? 14 : -10;
  const gender = genderOfVoice(voice);
  const same = gender === who.gender ? 30 : gender ? -12 : 14;
  // A recording is one voice for all, and rather a flat one.
  return quality(voice) + near + (who.machine ? (gender === 'female' ? 6 : 0) : same);
}

/**
 * The voice of somebody on this device, always the same one. `taken` are the voices of the others in the room, so that
 * two people do not sound alike where the device has more than one.
 */
export function soundOf<V extends DeviceVoice>(
  who: Speaker,
  voices: readonly V[],
  { language = 'en', taken = [] }: { language?: string; taken?: readonly string[] } = {}
): Sound<V> {
  const rated = voices
    .map((voice) => ({ voice, worth: fit(voice, who, language) }))
    .filter(({ worth }) => worth > -500);
  const best = Math.max(...rated.map(({ worth }) => worth));
  // Everybody of the same kind would otherwise share the single best voice.
  const near = rated.filter(({ worth }) => worth >= best - (who.machine ? 0 : 7));
  const free = (all: typeof rated): typeof rated =>
    all.filter(({ voice }) => !taken.includes(voice.voiceURI));
  // Two people in one room rather come from elsewhere than sound the same.
  const wide = rated.filter(
    ({ voice: v, worth }) => worth >= best - 40 && genderOfVoice(v) === who.gender && quality(v) > 0
  );
  const pool = ([free(near), free(wide), near].find(({ length }) => length) ?? []).sort((a, b) =>
    a.voice.voiceURI.localeCompare(b.voice.voiceURI)
  );
  const voice = pool.length ? pool[hash(`voice:${who.seed}`) % pool.length].voice : undefined;
  if (who.machine) return { voice, pitch: 1, rate: 0.95 };

  const wobble = (key: string): number => (hash(`${key}:${who.seed}`) % 101) / 100 - 0.5;
  const gender = voice && genderOfVoice(voice);
  const age = who.age ?? 38;
  // Where all of them share one voice they are told apart by how high it is.
  let pitch = 1 + wobble('pitch') * (pool.length > 1 ? 0.16 : 0.26);
  // Without a man or a woman of that accent, the other one is moved as far as it still sounds human.
  if (gender === 'female' && who.gender === 'male') pitch -= 0.3;
  else if (gender === 'male' && who.gender === 'female') pitch += 0.32;
  else if (!gender) pitch += who.gender === 'male' ? -0.2 : 0.06;
  if (age > 60) pitch -= 0.05;
  if (age < 24) pitch += 0.04;
  const rate = 1.04 + wobble('rate') * 0.14 + (age > 62 ? -0.08 : age < 28 ? 0.04 : 0);
  return { voice, pitch: clamp(pitch, 0.65, 1.4), rate: clamp(rate, 0.88, 1.18) };
}
