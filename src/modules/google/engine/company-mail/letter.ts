import { deliverEmail } from '@/world/comms';
import { groupsOf } from '@/world/inname';
import { getPlayer, playerName } from '@/world/player';
import type { SimAccount } from '@/contracts/identity';
import type { Role } from '@/world/inname';

/** From the IT of the company to the address the player had until then. */
export function tellFirstPassword(role: Role, account: SimAccount, password: string): void {
  const { name, domain = '', real } = role;
  const groups = groupsOf(domain).map(({ email }) => email);
  deliverEmail({
    from: { name: `${name} IT`, email: `it-support@${domain}` },
    subject: `Your new ${name} mailbox`,
    text: [
      `Hi ${getPlayer()?.firstName ?? playerName()},`,
      `your mailbox at ${name} is ready.`,
      `Address: ${account.email}\nFirst password: ${password}`,
      `Sign in here:\nhttps://accounts.google.com/signin/identifier?login_hint=${encodeURIComponent(account.email ?? '')}&continue=${encodeURIComponent('app://gmail/')}`,
      'Google will ask you for a password of your own right away. We never need to know it.',
      `The account is also on your phone already: open Gmail, tap your picture at the top and pick ${name}.`,
      `Mail to ${groups.slice(0, -1).join(', ')} and ${groups.at(-1)} reaches you too, each under its own label, and you can answer from those addresses.`,
      `What you write from there, ${name} has written. Please keep private mail out of it, and send no company papers from your private address. The account belongs to ${name} and ends with the job.`,
      `IT Support, ${name}`
    ].join('\n\n'),
    important: true,
    provenance: real ? 'simulated' : 'fictional'
  });
}
