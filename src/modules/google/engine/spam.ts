import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { DAY, HOUR } from '@/kernel/clock';
import { chaos, hash } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { playerName } from '@/world/player';
import { receive } from './receive';
import { currentGoogle, gmail } from './state';
import type { Ms } from '@/contracts/common';

const SPAM = `Write the junk mail that lands in the spam folder of an ordinary Gmail account: the clumsy, harmless kind everybody recognises from training slides. Lottery wins, unclaimed inheritances, miracle SEO, fake parcel notices, "your mailbox is full", cheap watches, business loans, surprise invoices.
Every sender and brand is invented; never name a real company, bank, person or government. No links, no phone numbers, no payment details, no attachments, no realistic instructions; where such a mail would have a button write its label in capitals.
Typical spelling, shouting and odd grammar. All different in topic, length and tone.`;

const Junk = z.object({
  mails: z
    .array(
      z.object({
        senderName: z.string(),
        senderAddress: z.string().describe('invented and nonsensical looking'),
        subject: z.string(),
        body: z.string().describe('30 to 110 words')
      })
    )
    .describe('6 to 8 mails')
});

async function letSpamIn(now: Ms): Promise<void> {
  const account = currentGoogle();
  if (!account?.email || now - account.createdAt < 8 * HOUR) return;
  const { nextSpamAt, spamStock } = gmail.get();
  if (!nextSpamAt) return gmail.set((s) => void (s.nextSpamAt = now + chaos.float(0.3, 1.5) * DAY));
  if (now < nextSpamAt) return;
  gmail.set((s) => void (s.nextSpamAt = now + chaos.float(0.7, 3) * DAY));
  if (!spamStock.length) {
    if (!brainAvailable('ambient')) return;
    const { mails } = await brain.json({
      task: 'mail.spam',
      lane: 'ambient',
      system: SPAM,
      prompt: `Mailbox owner: ${playerName()}. Season: ${new Date(now).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}. Write 6 to 8 of them.`,
      schema: Junk
    });
    const addresses = await Promise.all(mails.map(({ senderAddress }) => junkAddress(senderAddress)));
    gmail.set((s) => {
      s.spamStock = mails.map(({ senderName, subject, body }, i) => ({
        from: { name: senderName.slice(0, 80), email: addresses[i] },
        subject: subject.slice(0, 160),
        text: body.replace(/https?:\/\/\S+/g, '').trim()
      }));
    });
  }
  const [next] = gmail.get().spamStock;
  if (!next) return;
  gmail.set((s) => void s.spamStock.shift());
  receive({
    from: next.from,
    to: { name: account.displayName, email: account.email },
    subject: next.subject,
    text: next.text,
    spam: true,
    provenance: 'fictional'
  });
}

const ENDINGS = ['top', 'click', 'xyz', 'online', 'info', 'site'];
/** Whatever the model proposes, the domain is nobody's: free right now, or in the space reserved for examples. */
export async function junkAddress(proposed: string): Promise<string> {
  const [local = 'info', host = 'mail'] = proposed.toLowerCase().trim().split('@');
  const name =
    (host.replace(/\.[a-z]+$/, '').replace(/[^a-z0-9-]+/g, '-') || 'mail')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'mail';
  const domain = `${name}.${ENDINGS[hash(name) % ENDINGS.length]}`;
  const free = (await mirror.domain(domain).catch(() => null))?.registered === false;
  return `${local.replace(/[^a-z0-9._-]/g, '').slice(0, 40) || 'info'}@${free ? domain : `${name}.example`}`;
}

let busy = false;
/** Called by the world loop every half hour. */
export async function spamTick(now: Ms): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await letSpamIn(now);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  } finally {
    busy = false;
  }
}
