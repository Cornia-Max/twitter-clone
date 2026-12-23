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
    'Fair start imo. Put the numbers on the page when you have them.'
  ])('%s', (text) => expect(asksForProof(text)).toBe(true));
  it.each([
    'the numbers on this are insane',
    'proof that reading your mail works lol',
    'my numbers went up since i switched',
    'love that you share the source code',
    'where do i turn it on?',
    'show me where the setting is',
    'i need it for my data class tonight',
    'finally. i am better in writing with it than without',
    'been here since the first one. told you all',
    'does it work on my old phone?',
    'nobody believes me when i say how good this is'
  ])('not: %s', (text) => expect(asksForProof(text)).toBe(false));
});
