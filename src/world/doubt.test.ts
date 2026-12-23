import { describe, expect, it } from 'vitest';
import { asksForProof } from './doubt';

describe('asking for proof', () => {
  it.each([
    'one line. good. now show me the numbers',
    'a screenshot of the new limits in writing would be nice. imo',
    'source?',
    'big if true. any proof of that?',
    'where are the benchmarks',
    "cool, where's the data",
    'benchmarks or it didn’t happen',
    "i'll believe it when i see it",
    'would love to see the actual numbers behind this',
    'waiting for independent evals before i switch',
    'talk is cheap',
    'numbers please',
    'got a source for the 40% thing?',
    'ok prove it',
    'We will wait for the numbers before we clap.',
    'Send the same speed numbers for the big one.',
    'Show the timings and we will believe it.',
    'i want that in writing',
    'Good to hear it said out loud. Put it in the terms and link the page here.',
    'Fair start imo. Put the numbers on the page when you have them.',
    'twice as fast. Fine. Noted, pending proof',
    'Free for teachers, sure. Show me the limits in writing.',
    "i'm not switching until i see some numbers",
    'no numbers, no switch',
    'citation needed',
    'trust but verify',
    'Show us the benchmark settings before the word best.',
    'Where is the text? I want the source before I cheer.',
    'Where is the study? An hour of sport sounds good.',
    'show me the results before we spend the money',
    'before the price goes up, show me the usage numbers that justify it'
  ])('%s', (text) => expect(asksForProof(text)).toBe(true));
  it.each([
    'the numbers on this are insane',
    'proof that reading your mail works lol',
    'my numbers went up since i switched',
    'love that you share the source code',
    'where do i turn it on?',
    'show me where the setting is',
    'i put it in the notes app and it still works',
    'i need it for my data class tonight',
    'finally. i am better in writing with it than without',
    'been here since the first one. told you all',
    'does it work on my old phone?',
    'nobody believes me when i say how good this is',
    'no data leaves my phone and that is why i pay for it',
    'before i get my numbers done for the taxes i ask it',
    'show me how you do it and i will do the same',
    'my order is still pending lol',
    'where is the study group tonight?',
    'they want your data'
  ])('not: %s', (text) => expect(asksForProof(text)).toBe(false));
});
