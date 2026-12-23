import { describe, expect, it } from 'vitest';
import { claimIn } from './house-ways';

describe('whether somebody says that a thing is done', () => {
  it('hears it in what people really write', () => {
    for (const said of [
      'Pinned the new post, old one is deleted.',
      "I've taken the banner down.",
      'On it. We just posted it from the company account.',
      'Done.',
      'The old post is gone.'
    ])
      expect(claimIn([said]), said).toBeTruthy();
  });
  it('takes no plan, no question and no refusal for it', () => {
    for (const said of [
      'I will post it before noon.',
      'Put it on the page yourself, I am on a train.',
      'I have not deleted anything yet.',
      'Once it is posted I tell you.',
      'Do you want it pinned?',
      'Set the price first, then we talk.',
      'On it, should be up in ten minutes.'
    ])
      expect(claimIn([said]), said).toBeUndefined();
  });
});
