import { expect, it } from 'vitest';
import { brandOfHost } from './brands';

it('knows whose address it is, and does not lend a logo to a lookalike', () => {
  expect(brandOfHost('spheron.network')).toBe('spheron');
  expect(brandOfHost('Spheron.ai')).toBe('spheron');
  expect(brandOfHost('mail.stripe.com')).toBe('stripe');
  // The closest one: Google and Gmail both end in google.com.
  expect(brandOfHost('google.com')).toBe('google');
  expect(brandOfHost('mail.google.com')).toBe('gmail');
  for (const host of [
    'stripe-billing.com',
    'notstripe.com',
    'spheron.ai.example.com',
    'gmail.com',
    'phone',
    ''
  ])
    expect(brandOfHost(host)).toBeUndefined();
});
