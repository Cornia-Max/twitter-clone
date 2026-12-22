import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { currentAccount } from '@/world/accounts';
import { inHomeTime } from '@/world/brief';
import { deliverEmail, greeting } from '@/world/comms';
import { names } from './state';
import type { Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'web.names.contact': { email: string; step: 'ask' | 'remind' | 'hold' };
  }
}

/** ICANN gives whoever registers a name fifteen days to show that the address of the contact works. */
const WITHIN = 15 * DAY;

const codeOf = (email: string): string => hash(`contact:${email}`).toString(36);

function letter(subject: string, text: string, email: string, at: Ms): void {
  deliverEmail({
    from: { name: 'Namecheap', email: 'support@namecheap.com' },
    brand: 'namecheap',
    subject,
    text: `${greeting()}\n\n${text}\n\nVerify now: https://www.namecheap.com/domains/verify/?code=${codeOf(email)}`,
    category: 'updates',
    important: true,
    at
  });
}

/** Once per address: the first name registered with it asks, later ones do not. */
function ask(at: Ms): void {
  const email = currentAccount('namecheap')?.email;
  if (!email || names.get().contact?.email === email) return;
  names.set((s) => void (s.contact = { email, dueAt: at + WITHIN, done: false }));
  schedule('web.names.contact', { email, step: 'ask' }, { at: at + 2 * MINUTE, key: 'names.contact:ask' });
  schedule(
    'web.names.contact',
    { email, step: 'remind' },
    { at: at + 10 * DAY, key: 'names.contact:remind' }
  );
  schedule('web.names.contact', { email, step: 'hold' }, { at: at + WITHIN, key: 'names.contact:hold' });
}

/** Returns what is wrong with the link, or null when the address is confirmed now. */
export function verifyContact(code: string): string | null {
  const contact = names.get().contact;
  if (!contact || codeOf(contact.email) !== code) return 'This link is not valid any more.';
  names.set((s) => {
    if (s.contact) s.contact.done = true;
  });
  for (const step of ['ask', 'remind', 'hold']) cancelTask(`names.contact:${step}`);
  return null;
}

function step({ email, step: which }: { email: string; step: 'ask' | 'remind' | 'hold' }, at: Ms): void {
  const contact = names.get().contact;
  if (!contact || contact.done || contact.email !== email) return;
  const day = inHomeTime(contact.dueAt, { month: 'long', day: 'numeric' });
  if (which === 'hold')
    letter(
      'Your domains are on hold',
      `You did not confirm ${email} in time, so ICANN's rules make us put your domains on hold. Websites and mail on them do not work until you confirm it. It takes one tap.`,
      email,
      at
    );
  else
    letter(
      which === 'ask' ? 'Verify your contact details' : `Reminder: verify your contact details by ${day}`,
      `ICANN requires that we check the contact address of every domain owner. Please confirm that ${email} is yours by ${day}. After that your domains stop working until you do.`,
      email,
      at
    );
}

export const startContact = (): Unsubscribe[] => [
  bus.on('domain.registered', ({ registrar }) => {
    if (registrar === 'Namecheap') ask(clock.now());
  }),
  onTask('web.names.contact', (payload, { at }) => step(payload, Math.min(at, clock.now())))
];
