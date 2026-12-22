import { MINUTE } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { containerVolume } from '@/contracts/runtime';
import { BRANDS } from '@/ui/brands';
import { accountsState } from '@/world/accounts-state';
import { deliverEmail, mailboxAt, receiveSms } from '@/world/comms';
import { getPlayer } from '@/world/player';
import type { Id, Ms } from '@/contracts/common';
import type { BrandKey } from '@/ui/brands';

/* How the player finds out: from machines and companies that notice something, in their own words. None of them knows
   what is behind it. */

/** An address from the blocks kept for documentation, always the same for the same somebody. */
export function addressOf(seed: string): string {
  const n = hash(`ip:${seed}`);
  const block = ['192.0.2', '198.51.100', '203.0.113'][n % 3];
  return `${block}.${2 + ((n >>> 4) % 250)}`;
}

const CITIES = [
  'Bucharest, Romania',
  'Lagos, Nigeria',
  'Hanoi, Vietnam',
  'São Paulo, Brazil',
  'Amsterdam, Netherlands',
  'Manila, Philippines',
  'Warsaw, Poland',
  'Columbus, Ohio, USA',
  'Karachi, Pakistan',
  'Singapore'
];
export const cityOf = (seed: string): string => rng(`city:${seed}`).pick(CITIES);

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const stamp = (at: Ms): string => {
  const d = new Date(at);
  return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2)} ${d.toISOString().slice(11, 19)}`;
};

/** A line in the log of logins, where one is kept. */
export async function logLogin(
  machineId: Id,
  hostName: string,
  seed: string,
  how: 'password' | 'publickey',
  at: Ms
): Promise<void> {
  const volume = containerVolume(machineId);
  const r = rng(`${seed}:${at}`);
  const pid = r.int(1800, 31000);
  const from = `${addressOf(seed)} port ${r.int(30000, 61000)} ssh2`;
  const failed =
    how === 'password'
      ? Array.from(
          { length: 6 },
          (_, i) =>
            `${stamp(at - (6 - i) * 2100)} ${hostName} sshd[${pid - 6 + i}]: Failed password for root from ${from}\n`
        )
      : [];
  const text = [
    ...failed,
    `${stamp(at)} ${hostName} sshd[${pid}]: Accepted ${how} for root from ${from}\n`
  ].join('');
  if (await vfs.exists(volume, '/var/log').catch(() => false))
    await vfs.append(volume, '/var/log/auth.log', text);
}

const nameOf = (service: string): string => BRANDS[service as BrandKey]?.name ?? service;
const senderOf = (service: string): string =>
  ({
    google: 'no-reply@accounts.google.com',
    x: 'verify@x.com',
    chase: 'no.reply.alerts@chase.com',
    paypal: 'service@paypal.com',
    github: 'noreply@github.com',
    huggingface: 'noreply@huggingface.co',
    discord: 'noreply@discord.com'
  })[service] ?? `no-reply@${BRANDS[service as BrandKey]?.domain ?? `${service}.com`}`;

/** The company noticed a login from somewhere new. */
export function newSignIn(accountId: Id, seed: string, at: Ms): void {
  const account = accountsState.get().accounts[accountId];
  if (!account) return;
  const name = nameOf(account.service);
  const when = new Date(at).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: getPlayer()?.home.timezone
  });
  deliverEmail({
    from: { name, email: senderOf(account.service) },
    to: mailboxAt(account.email) ?? undefined,
    brand: account.service,
    subject: `New sign-in to your ${name} account`,
    text: `We noticed a new sign-in to your ${name} account${account.username || account.email ? ` ${account.username ?? account.email}` : ''}.\n\nDevice: Chrome on Windows\nLocation: near ${cityOf(seed)}\nIP address: ${addressOf(seed)}\nTime: ${when}\n\nIf this was you, you don't need to do anything. If not, change your password and turn on two-factor authentication.`,
    category: 'updates',
    at
  });
}

const CODE_SENDERS: Record<string, string> = {
  google: '22000',
  x: '40404',
  discord: '222-73',
  paypal: '729725',
  chase: '28107',
  stripe: '828-27'
};

/** Two-factor login did its work: a code nobody here asked for. */
export function strayCode(service: string, at: Ms): string {
  if (!getPlayer()) return '';
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
  const thread = CODE_SENDERS[service] ?? '78836';
  receiveSms({
    thread,
    threadName: thread,
    body: `${service === 'google' ? `G-${code}` : code} is your ${nameOf(service)} verification code. Don't share it with anyone.`,
    at
  });
  return code;
}

/** What a host writes when a site gets far more requests than usual. */
export function trafficSpike(input: { project: string; host: string; requests: number; at: Ms }): void {
  const { project, host, requests, at } = input;
  deliverEmail({
    from: { name: 'Vercel', email: 'notifications@vercel.com' },
    brand: 'vercel',
    subject: `Usage anomaly detected for ${project}`,
    text: `We detected unusual usage on your project ${project}.\n\nEdge Requests\n${requests.toLocaleString('en-US')} requests to ${host} in the last ${Math.round((15 * MINUTE) / 60_000)} minutes, far above the average of the last 24 hours.\n\nYou can look at the requests in the Observability tab of your project:\nhttps://vercel.com/dashboard`,
    category: 'updates',
    at
  });
}

/** Somebody bought computing power with the player's credit. */
export function newInstance(input: { name: string; what: string; hourlyCents: number; at: Ms }): void {
  deliverEmail({
    from: { name: 'Spheron', email: 'noreply@spheron.ai' },
    brand: 'spheron',
    subject: `Your instance ${input.name} is running`,
    text: `Your instance is ready.\n\nName: ${input.name}\nHardware: ${input.what}\nPrice: $${(input.hourlyCents / 100).toFixed(2)} per hour\nCreated with: API key\n\nSee it in your dashboard: https://app.spheron.ai/instances`,
    category: 'updates',
    at: input.at
  });
}
