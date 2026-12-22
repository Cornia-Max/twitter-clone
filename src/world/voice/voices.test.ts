import { describe, expect, it } from 'vitest';
import { ANDROID, IPHONE, MAC, PIXEL, WINDOWS } from './devices.fixture';
import { languageOf } from './language';
import { genderOfVoice, soundOf } from './voices';
import { accentsOf, genderOfName, nameSaid } from './who';
import type { Speaker } from './who';

const who = (over: Partial<Speaker> = {}): Speaker => ({
  seed: 'a',
  gender: 'male',
  accents: ['en-US', 'en-CA'],
  ...over
});
const DEVICES = { IPHONE, MAC, PIXEL, ANDROID, WINDOWS };
const people = Array.from({ length: 60 }, (_, i) =>
  who({ seed: `p${i}`, gender: i % 2 ? 'female' : 'male', age: 18 + i })
);

describe('voices', () => {
  it('never sounds like a joke or a robot', () => {
    for (const [device, voices] of Object.entries(DEVICES))
      for (const place of ['London', 'Mumbai', 'Kingston', 'Lagos', 'Ohio, USA', 'Berlin'])
        for (const person of people) {
          const { voice, pitch, rate } = soundOf({ ...person, accents: accentsOf(place) }, voices);
          expect(voice?.voiceURI, `${device} ${place}`).not.toMatch(/eloquence|synthesis\.voice/);
          expect(voice?.lang).toMatch(/^en/);
          expect(pitch).toBeGreaterThanOrEqual(0.65);
          expect(pitch).toBeLessThanOrEqual(1.4);
          expect(rate).toBeGreaterThanOrEqual(0.88);
          expect(rate).toBeLessThanOrEqual(1.18);
        }
  });

  it('keeps the voice somebody has, and gives a phone full of voices to different people', () => {
    const uris = people.map((person) => soundOf(person, PIXEL).voice?.voiceURI);
    expect(people.map((person) => soundOf(person, [...PIXEL].reverse()).voice?.voiceURI)).toEqual(uris);
    expect(new Set(uris).size).toBeGreaterThan(5);
  });

  it('sounds like where they are from', () => {
    const lang = (place: string, voices: typeof PIXEL): string | undefined =>
      soundOf(who({ accents: accentsOf(place) }), voices).voice?.lang.replace('_', '-');
    expect(lang('Bengaluru, India', PIXEL)).toBe('en-IN');
    expect(lang('Bengaluru, India', IPHONE)).toBe('en-IN');
    expect(lang('London', IPHONE)).toBe('en-GB');
    expect(lang('Hackney, London', ANDROID)).toBe('en-GB');
    expect(lang('Lagos', PIXEL)).toBe('en-NG');
    expect(lang('Pune, India', WINDOWS)).toBe('en-GB');
    // No device has a Jamaican.
    expect(lang('Kingston, Jamaica', PIXEL)).toMatch(/en-(NG|GB)/);
    expect(lang('Kingston, Jamaica', IPHONE)).toBe('en-GB');
    expect(lang('Austin, Texas', WINDOWS)).toBe('en-US');
  });

  it('is a woman or a man, as far as the device has both', () => {
    for (const voices of [PIXEL, MAC, WINDOWS])
      for (const person of people) {
        const { voice } = soundOf(person, voices);
        expect(voice && (genderOfVoice(voice) ?? person.gender)).toBe(person.gender);
      }
    // An iPhone has one American voice, a woman. A man rather comes from London than sounds like her.
    expect(soundOf(who({ gender: 'female' }), IPHONE).voice?.name).toBe('Samantha');
    expect(soundOf(who(), IPHONE).voice?.name).toBe('Daniel');
    expect(
      genderOfVoice({ name: 'Google UK English Female', lang: '', voiceURI: '', localService: false })
    ).toBe('female');
  });

  it('never makes an American sound Indian, or a man like the one voice of Google', () => {
    for (const [device, voices] of Object.entries(DEVICES))
      for (const { seed } of people) {
        const { voice } = soundOf(who({ seed }), voices);
        expect(voice?.lang.replace('_', '-'), device).toMatch(/^en-(US|GB)/);
        expect(voice?.name).not.toBe('Google US English');
        if (voices !== ANDROID) expect(genderOfVoice(voice!), `${device} ${voice?.name}`).toBe('male');
      }
  });

  it('reads every line in its own language', () => {
    expect(languageOf('Hi, this is Priya with Chase, how can I help?', 'de')).toBe('en');
    expect(languageOf('Hello?', 'de')).toBe('en');
    expect(languageOf('Guten Tag, hier ist Priya von Chase. Wie kann ich helfen?', 'de')).toBe('de');
    expect(languageOf('Claro, ¿quién habla?', 'es')).toBe('es');
    expect(languageOf('Ja?', 'de')).toBe('de');
    expect(languageOf('Priya Nair.', 'fr')).toBe('fr');
    expect(languageOf('はい、もしもし。', 'ja')).toBe('ja');
    expect(languageOf('The die is cast, hier und da.')).toBe('en');
  });

  it('gives everybody in a room a voice of their own', () => {
    const taken: string[] = [];
    for (const person of people.slice(0, 4)) {
      const { voice } = soundOf(person, PIXEL, { taken });
      expect(taken).not.toContain(voice?.voiceURI);
      taken.push(voice!.voiceURI);
    }
  });

  it('speaks the language of the player where the device can', () => {
    expect(soundOf(who(), IPHONE, { language: 'de' }).voice?.name).toBe('Anna');
  });

  it('copes with a browser that names no voices', () => {
    expect(soundOf(who(), []).voice).toBeUndefined();
  });
});

describe('who somebody is', () => {
  it('knows first names', () => {
    expect(genderOfName('Priya Nair')).toBe('female');
    expect(genderOfName('Dr. Marcus Webb')).toBe('male');
    expect(genderOfName('xX_dev_Xx')).toBeUndefined();
  });
  it('hears the name an agent gives', () => {
    expect(nameSaid('Thanks for calling Chase, this is Dana, how can I help?')).toBe('Dana');
    expect(nameSaid("Hi, I'm sorry about the wait.")).toBeUndefined();
    expect(nameSaid('My name is Rahul.')).toBe('Rahul');
  });
});
