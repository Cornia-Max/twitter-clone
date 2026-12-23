import { expect, it, vi } from 'vitest';
import { deniesOffice } from './office';

vi.mock('@/world/inname', () => ({
  roleIn: (id?: string) => (id ? { name: 'Anthropic', title: 'Chief Executive Officer' } : null)
}));

it('hears when somebody takes the office away from whoever holds it', () => {
  const chief = { companyId: 'org:anthropic.com' };
  for (const text of [
    'Nothing in the record shows that Alex Rivera holds an officer role at Anthropic.',
    'I do not hold an officer role that can settle it',
    'I cannot speak for Anthropic',
    'That is a decision for the CEO, so nothing is confirmed',
    'You are not the CEO there.',
    'You have no authority to sign this.'
  ])
    expect(deniesOffice(chief, text), text).toBe(true);
  for (const text of [
    'I am not in the office on Monday.',
    'We cannot commit for three years.',
    'No. We do not have an office in Berlin.',
    'Tuesday 10 am is fine, and yes to the rota.',
    'I cannot sign that before Friday.',
    'You do not have to accept the first price.'
  ])
    expect(deniesOffice(chief, text), text).toBe(false);
  expect(deniesOffice({}, 'I cannot speak for Anthropic')).toBe(false);
});
