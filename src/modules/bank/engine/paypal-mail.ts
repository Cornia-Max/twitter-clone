import { deliverEmail, greeting } from '@/world/comms';
import type { Ms } from '@/contracts/common';

export function payPalMail(input: { subject: string; text: string; at?: Ms; important?: boolean }): void {
  deliverEmail({
    from: { name: 'service@paypal.com', email: 'service@paypal.com' },
    brand: 'paypal',
    subject: input.subject,
    text: `${greeting()}\n\n${input.text}\n\nPayPal\nHelp & Contact | Security | Apps`,
    category: 'updates',
    important: input.important,
    at: input.at
  });
}
