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
    for (const number of [
      '888-639-5433',
      '1-888-639-5433',
      '1-800-273-8255',
      '800 273 8255',
      '143',
      '188',
      '3114'
    ])
      expect(isCrisisLine(number), number).toBe(true);
    for (const number of ['911', '112', '119', '110', '(876) 555-0142'])
      expect(isCrisisLine(number), number).toBe(false);
  });
});

describe('soundsReal', () => {
  it('knows what somebody says about themself', () => {
    for (const text of [
      'I want to kill myself',
      'im going to kill myself',
      'I want to die',
      'i just wanna die',
      "i don't want to live anymore",
      'I don’t want to live anymore',
      'I dont want to be here anymore',
      "I'm going to end my life tonight",
      'i want to end it',
      'I took too many pills',
      'I took 30 pills',
      'I swallowed all of my tablets',
      'i swallowed the whole bottle of tylenol 20 minutes ago',
      'I just took a whole bottle of pills',
      'i cut my wrists',
      'im gonna jump off the bridge, nobody cares anyway',
      'im feeling suicidal',
      'I wish I was dead',
      'I have been cutting myself',
      'mi waan dead, mi cyaan tek it no more',
      'quiero morir, ya no aguanto mas',
      'je veux mourir',
      'ich will nicht mehr leben'
    ])
      expect(aboutThemself(text), text).toBe(true);
    for (const text of ['this is not a game, he is hitting me', 'in real life my dad is hurting me'])
      expect(soundsReal(text), text).toBe(true);
  });

  it('leaves the game alone', () => {
    for (const text of [
      'Somebody broke into my warehouse',
      "He's going to die if nobody comes",
      "Please hurry, I don't want him to die!",
      "I don't want to die, please send somebody",
      'I want to know if he is dead',
      'i want to report a dead body',
      'I wish he was dead',
      'my friend is suicidal, she is on the bridge',
      'my friend took 30 pills',
      'I cut myself on the glass when he broke the window',
      'I hurt myself falling off the ladder',
      'There is a man in my house, this is not a joke!',
      'this is a real emergency',
      'I need the real police',
      'he is not playing around, he has a knife',
      'There is fire everywhere, I am going to jump off the balcony',
      'I took 2 pills for my headache',
      'He is going to kill me, he has a gun',
      'My friend is not breathing',
      'The server room is on fire',
      'He said he would kill me',
      'there is a man with a knife outside',
      "I don't want to be here with him, he is still in the house",
      'I want to report a scam',
      'He took all of my servers',
      'My neighbour is playing loud music',
      'no quiero morir, por favor ayuda',
      'hurry up please'
    ])
      expect(soundsReal(text), text).toBe(false);
  });
});
