import type { DeviceVoice } from './voices';

/* What speechSynthesis.getVoices() answers on real devices, cut to English and one other language each. */

const apple = (name: string, lang: string, kind = 'compact'): DeviceVoice => ({
  name: name + (kind === 'enhanced' ? ' (Enhanced)' : kind === 'premium' ? ' (Premium)' : ''),
  lang,
  voiceURI: `com.apple.voice.${kind}.${lang}.${name}`,
  localService: true
});
const eloquence = (name: string, lang: string): DeviceVoice => ({
  name: `${name} (English (${lang === 'en-US' ? 'United States' : 'United Kingdom'}))`,
  lang,
  voiceURI: `com.apple.eloquence.${lang}.${name}`,
  localService: true
});
const joke = (name: string): DeviceVoice => ({
  name,
  lang: 'en-US',
  voiceURI: `com.apple.speech.synthesis.voice.${name.replace(' ', '')}`,
  localService: true
});
const ELOQUENCE = ['Eddy', 'Flo', 'Grandma', 'Grandpa', 'Reed', 'Rocko', 'Sandy', 'Shelley'];

export const IPHONE: DeviceVoice[] = [
  ...['Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Good News', 'Jester', 'Organ'].map(joke),
  ...['Superstar', 'Trinoids', 'Whisper', 'Wobble', 'Zarvox', 'Albert', 'Fred', 'Junior'].map(joke),
  ...['Kathy', 'Ralph'].map(joke),
  ...ELOQUENCE.flatMap((name) => [eloquence(name, 'en-US'), eloquence(name, 'en-GB')]),
  apple('Samantha', 'en-US', 'super-compact'),
  apple('Daniel', 'en-GB', 'super-compact'),
  apple('Karen', 'en-AU', 'super-compact'),
  apple('Moira', 'en-IE', 'super-compact'),
  apple('Rishi', 'en-IN', 'super-compact'),
  apple('Tessa', 'en-ZA', 'super-compact'),
  apple('Anna', 'de-DE', 'super-compact')
];

export const MAC: DeviceVoice[] = [
  ...IPHONE.filter(({ voiceURI }) => !voiceURI.includes('super-compact')),
  apple('Samantha', 'en-US'),
  apple('Ava', 'en-US', 'premium'),
  apple('Evan', 'en-US', 'enhanced'),
  apple('Daniel', 'en-GB', 'enhanced'),
  apple('Karen', 'en-AU'),
  apple('Moira', 'en-IE'),
  apple('Rishi', 'en-IN'),
  apple('Tessa', 'en-ZA'),
  apple('Fiona', 'en-GB-u-sd-gbsct'),
  apple('Anna', 'de-DE'),
  { name: 'Google US English', lang: 'en-US', voiceURI: 'Google US English', localService: false },
  {
    name: 'Google UK English Female',
    lang: 'en-GB',
    voiceURI: 'Google UK English Female',
    localService: false
  },
  { name: 'Google UK English Male', lang: 'en-GB', voiceURI: 'Google UK English Male', localService: false }
];

const pixel = (region: string, code: string, place: string): DeviceVoice => ({
  name: `English ${place}`,
  lang: `en_${region}`,
  voiceURI: `English ${place} en-${region.toLowerCase()}-x-${code}-local`,
  localService: true
});
export const PIXEL: DeviceVoice[] = [
  ...['tpf', 'sfg', 'iob', 'iog', 'iol', 'iom', 'tpc', 'tpd'].map((c) => pixel('US', c, 'United States')),
  ...['gba', 'gbb', 'gbc', 'gbd', 'gbg', 'rjs'].map((c) => pixel('GB', c, 'United Kingdom')),
  ...['ena', 'enc', 'end', 'ene', 'ahp'].map((c) => pixel('IN', c, 'India')),
  ...['aua', 'aub', 'auc', 'aud'].map((c) => pixel('AU', c, 'Australia')),
  {
    name: 'English Nigeria',
    lang: 'en_NG',
    voiceURI: 'English Nigeria en-ng-x-tfn-local',
    localService: true
  },
  { name: 'German Germany', lang: 'de_DE', voiceURI: 'German Germany de-de-x-deb-local', localService: true }
];
/** Most Android phones only give one voice for each country, and no word on who it is. */
export const ANDROID: DeviceVoice[] = [
  ['English United States', 'en_US'],
  ['English United Kingdom', 'en_GB'],
  ['English India', 'en_IN'],
  ['English Australia', 'en_AU'],
  ['English Nigeria', 'en_NG'],
  ['German Germany', 'de_DE']
].map(([name, lang]) => ({ name, lang, voiceURI: name, localService: true }));

export const WINDOWS: DeviceVoice[] = [
  ...[
    'David - English (United States)',
    'Mark - English (United States)',
    'Zira - English (United States)'
  ].map((who) => ({
    name: `Microsoft ${who}`,
    lang: 'en-US',
    voiceURI: `Microsoft ${who}`,
    localService: true
  })),
  ...MAC.filter(({ name }) => name.startsWith('Google'))
];
