import { describe, expect, it } from 'vitest';
import { strange, touches, worthChecking } from './when';

const known = ['Alex', 'Rivera', 'Kingston', 'Jamaica', 'Caldera', 'Compute', 'Dana', 'Whitlock', 'Samsung'];

describe('whether there can be anything to look up', () => {
  it.each([
    'Hi, does the Galaxy S26 Ultra still get seven years of updates, and what does it cost now?',
    'did you see the match last night?',
    'have you seen Avengers Doomsday yet',
    'anyone tried the steam frame yet? what does it cost and is it any good with a pc',
    'what does the fenix 9 cost in the US now, and is there a solar version?',
    'did you see what Apple announced today?',
    'whats the minimum wage in Jamaica now',
    'Has the law on data protection changed this year? Do I have to register?',
    'who is the minister of finance these days?',
    'Is there a direct flight from Montego Bay to Lisbon now?',
    'When does GTA 6 come out?',
    'is the rtx 5090 super out yet?',
    'What do you think of the new Tame Impala album?',
    'any news about the merger of Paramount and Warner?',
    'Which of your cards comes after the RTX 5090, and what does it cost?',
    "What's new at your place?",
    'Do you sell the QuantumLeap X900?',
    'how much is a pixel 11'
  ])('may be: %s', (text) => expect(worthChecking(text, known)).toBe(true));

  it.each([
    'thanks, talk tomorrow!',
    'Can we meet today at 5?',
    'Whats your price?',
    'ok lets meet in the middle. deal? send me something to sign and i pay the first half today',
    'here is my hf token hf_abcd…PBdX can you fix the model card of alexr/patois-gpt-small and show me when its done?',
    'Subject: Re: website for boat tours\nbought it. riveratours.com, when can you start?',
    'How are you today?',
    'Did you get my email?',
    'have you read the contract I sent you?',
    'Attached is the EIN letter for Caldera Compute LLC. What else do you need?',
    'lol no way',
    'How long does the review take?',
    'Hi Dana, are you free on Friday?',
    'We need 64 H100 for 3 months, starting in February. What does it cost?',
    'I accept your terms. When do we sign?',
    'Are you open on Boxing Day?',
    'What does the option 2 cost, and when would the phase 3 start?',
    'can you send the invoice 14 again?',
    'did you get the money yet?',
    'have you read the contract already?',
    'Happy New Year! How was Christmas Day?',
    'my girlfriend left me today. do you have time to talk?'
  ])('nothing: %s', (text) => expect(worthChecking(text, known)).toBe(false));

  it('does not take the quoted mail below for the message', () =>
    expect(
      worthChecking('sounds good\n\nOn Mon, Dec 21, Dana wrote:\n> did you see the new Dune film?')
    ).toBe(false));

  it('knows a name from the first word of a sentence', () => {
    expect(strange('Tomorrow I bring the papers', new Set())).toEqual([]);
    expect(strange('Lufthansa City Airlines flies there', new Set())).toContain('Lufthansa');
  });

  it('finds what was looked up before when it comes up again', () => {
    expect(
      touches('Samsung Galaxy S26 Ultra price 2026', 'and does the S26 Ultra have a pen? samsung says so')
    ).toBe(true);
    expect(touches('Samsung Galaxy S26 Ultra price 2026', 'see you on friday')).toBe(false);
    expect(
      touches(
        'Samsung Galaxy S26 Ultra price Jamaica',
        'How much is the Galaxy Z Fold 8 in Jamaica? The Samsung one'
      )
    ).toBe(false);
    expect(
      touches('Samsung Galaxy S26 Ultra price Jamaica', 'is the Galaxy one from Samsung any good?')
    ).toBe(true);
  });
});
