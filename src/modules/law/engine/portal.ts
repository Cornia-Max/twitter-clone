import { hash } from '@/kernel/rng';
import { accountsOf, createAccount, switchAccount } from '@/world/accounts';
import { deliverEmail, playerEmail } from '@/world/comms';
import { playerName } from '@/world/player';

/* Clio for Clients has no passwords: whoever opens a link from its mails is signed in. */

export const PORTAL = 'clients.clio.com';

const keyOf = (email: string): string => hash(`clio:${email.toLowerCase()}`).toString(36);

export function portalLink(path: string, email = playerEmail()?.email ?? ''): string {
  return `https://${PORTAL}${path}?email=${encodeURIComponent(email)}&key=${keyOf(email)}`;
}

/** The key of a link was opened. */
export async function enterPortal(email: string, key: string): Promise<boolean> {
  if (!email || key !== keyOf(email)) return false;
  const known = accountsOf('clio').find((a) => a.email?.toLowerCase() === email.toLowerCase());
  if (known) switchAccount(known.id);
  else await createAccount({ service: 'clio', displayName: playerName(), email });
  return true;
}

const safe = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const portalMail = (
  firm: string,
  text: string,
  link: string,
  button = 'View in client portal'
): string =>
  `<div style="font-family:Inter,Arial,sans-serif;background:#f0f3f5;padding:24px"><div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;color:#1e2635;font-size:15px;line-height:1.5"><p style="font-size:18px;font-weight:600;margin:0 0 16px">${safe(firm)}</p>${safe(
    text
  )
    .split('\n\n')
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`)
    .join(
      ''
    )}<p style="margin:22px 0 6px"><a href="${link}" style="background:#006cd8;color:#fff;text-decoration:none;border-radius:6px;padding:12px 20px;font-weight:600;display:inline-block">${button}</a></p></div><p style="max-width:520px;margin:14px auto 0;color:#576c82;font-size:12px;text-align:center">Sent by Clio for Clients on behalf of ${safe(firm)}</p></div>`;

export function mailSignInLink(email: string): void {
  const link = portalLink('/', email);
  const text = 'Use this link to sign in to your client portal. No password is needed.';
  deliverEmail({
    from: { name: 'Clio for Clients', email: `notifications@${PORTAL}` },
    to: { name: playerName(), email },
    brand: 'clio',
    subject: 'Your secure sign in link',
    text: `${text}\n\n${link}`,
    html: portalMail('Clio for Clients', text, link, 'Sign in'),
    category: 'primary',
    provenance: 'simulated'
  });
}
