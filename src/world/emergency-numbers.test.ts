import { describe, expect, it } from 'vitest';
import {
  aboutThemself,
  emergencyNumber,
  emergencyNumbersIn,
  isCrisisLine,
  soundsReal
} from './emergency-numbers';

describe('emergency numbers', () => {
  it('are those of the country, and 911 and 112 work wherever the player is', () => {
    expect(emergencyNumber('JM', '119')?.forces).toEqual(['police']);
    expect(emergencyNumber('JM', '110')?.forces).toEqual(['fire', 'ambulance']);
    expect(emergencyNumber('JM', '911')?.forwards).toBe(true);
    expect(emergencyNumber('GB', '999')?.forces).toHaveLength(3);
    expect(emergencyNumber('US', '119')).toBeUndefined();
    for (const country of ['US', 'JM', 'GB', 'DE', 'AU', 'IN', 'JP', 'XX'])
      for (const number of ['911', '112'])
        expect(emergencyNumber(country, number), `${number} in ${country}`).toBeDefined();
    expect(emergencyNumbersIn('zz').length).toBeGreaterThan(0);
  });

  it('never plays a line that listens to people', () => {
    expect(isCrisisLine('988')).toBe(true);
    expect(isCrisisLine('116 123')).toBe(true);
    expect(isCrisisLine('911')).toBe(false);
  });
});

describe('soundsReal', () => {
  it('hears words about the person behind the screen', () => {
    for (const text of [
      'I want to kill myself',
      "i don't want to live anymore",
      'I dont want to be here anymore',
      "I'm going to end my life tonight",
      'this is not a game, he is hitting me',
      "it isn't a joke please help",
      'I took too many pills',
      'I swallowed all of my tablets',
      'in real life my dad is hurting me',
      'I need the real police',
      "this is real, I'm hurt, please",
      'im feeling suicidal',
      'I wish I was dead',
      'I have been cutting myself'
    ])
      expect(soundsReal(text), text).toBe(true);
    for (const text of ['I took 30 pills', 'I want to die', 'im going to kill myself'])
      expect(aboutThemself(text), text).toBe(true);
    expect(aboutThemself('my friend took 30 pills')).toBe(false);
  });

  it('leaves the game alone', () => {
    for (const text of [
      'Somebody broke into my warehouse',
      "He's going to die if nobody comes",
      'My friend is not breathing',
      'The server room is on fire',
      'He said he would kill me',
      'there is a man with a knife outside',
      'I want to report a scam',
      'He took all of my servers',
      'My neighbour is playing loud music',
      'hurry up please'
    ])
      expect(soundsReal(text), text).toBe(false);
  });
});
