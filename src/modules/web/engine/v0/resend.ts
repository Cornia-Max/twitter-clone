import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId, newToken } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { createAccount, currentAccount } from '@/world/accounts';
import { deliverEmail, playerEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { offerConnection } from '@/world/connect';
import { openDoor } from '@/world/hands';
import { openUrl } from '@/os/api';
import type { Connector } from '@/contracts/connect';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { SimRequest, SimResponse } from '@/contracts/web';

/** Resend: letters that a site sends to its users arrive in the mailboxes of this world. */
export const resend = createSlice('resend', () => ({
  keys: {} as Record<Id, { id: Id; name: string; secret: string; at: Ms }>,
  sent: [] as { id: Id; to: string; subject: string; at: Ms }[]
}));

const json = (status: number, body: unknown): SimResponse => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});
const problem = (statusCode: number, name: string, message: string): SimResponse =>
  json(statusCode, { statusCode, name, message });

const keyOf = (secret: string): { id: Id; name: string } | undefined =>
  Object.values(resend.get().keys).find((key) => key.secret === secret);

async function answer(request: SimRequest): Promise<SimResponse> {
  const authorization = request.headers.authorization ?? request.headers.Authorization ?? '';
  if (!authorization) return problem(401, 'missing_api_key', 'Missing API key in the authorization header');
  if (!keyOf(authorization.replace(/^Bearer /i, '')))
    return problem(401, 'validation_error', 'API key is invalid');
  const { pathname } = new URL(request.url);
  if (pathname === '/domains' && request.method === 'GET') return json(200, { data: [] });
  if (pathname !== '/emails' || request.method !== 'POST')
    return problem(404, 'not_found', 'The requested endpoint does not exist');
  const mail = JSON.parse(request.body || '{}') as {
    from?: string;
    to?: string | string[];
    subject?: string;
    text?: string;
    html?: string;
  };
  const to = [mail.to ?? []].flat();
  if (!mail.from || !to.length || !mail.subject)
    return problem(422, 'missing_required_field', 'Missing `from`, `to` or `subject` field');
  const [, name, address] = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(mail.from) ?? [null, '', mail.from];
  const id = crypto.randomUUID();
  for (const one of to) {
    if (one.toLowerCase() === playerEmail()?.email.toLowerCase())
      deliverEmail({
        from: { name: name || address, email: address },
        subject: mail.subject,
        text:
          mail.text ??
          (mail.html ?? '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim(),
        category: 'updates'
      });
    resend.set((s) => {
      s.sent.unshift({ id, to: one, subject: mail.subject!, at: clock.now() });
      s.sent.length = Math.min(s.sent.length, 200);
    });
  }
  return json(200, { id });
}

export function createResendKey(name: string): { id: Id; secret: string } {
  const key = { id: newId('rk'), name, secret: newToken('re_', 32), at: clock.now() };
  resend.set((s) => void (s.keys[key.id] = key));
  return key;
}
export const deleteResendKey = (id: Id): void => resend.set((s) => void delete s.keys[id]);

/** A free account with the player's own address, after they tapped for it. */
export async function openResend(): Promise<void> {
  const mine = playerEmail();
  if (!mine) return openUrl('https://accounts.google.com/', { preferApp: true });
  await createAccount({
    service: 'resend',
    displayName: currentCompany()?.name ?? mine.name,
    email: mine.email,
    via: 'google'
  });
}

const connector: Connector = {
  id: 'mail',
  name: 'Resend',
  brand: 'resend',
  what: 'Mail for forgotten passwords',
  order: 30,
  reads: (name) => /RESEND/.test(name),
  wanted: ({ names }) => names.some((name) => /RESEND/.test(name)),
  keys: ({ names }) => [
    {
      name: names.find((name) => /RESEND.*KEY/.test(name)) ?? 'RESEND_API_KEY',
      label: 'API key',
      example: 're_…',
      secret: true,
      where: 'https://resend.com/api-keys'
    }
  ],
  problem: (_name, value) =>
    !/^re_\w{16,}$/.test(value)
      ? 'A Resend key begins with re_.'
      : keyOf(value)
        ? null
        : 'Resend does not know this key.',
  account() {
    const account = currentAccount('resend');
    return (
      account && { name: account.displayName, why: 'your Resend account, free up to 3,000 mails a month' }
    );
  },
  open: {
    text: 'You have no Resend account yet.',
    label: 'Open a free Resend account',
    run: openResend,
    async make() {
      if (!playerEmail()) throw new Error('You need an email address first.');
      await openResend();
    }
  },
  async attach(site, earlier) {
    const known = earlier && resend.get().keys[earlier.refs.key];
    const key = known ?? createResendKey(site.name);
    return { env: { [connector.keys(site)[0].name]: key.secret }, detail: '', refs: { key: key.id } };
  },
  async check(site) {
    const secret = site.env[connector.keys(site)[0].name];
    const answered = await tryService('net')?.fetch({
      url: 'https://api.resend.com/domains',
      method: 'GET',
      headers: { authorization: `Bearer ${secret ?? ''}` },
      body: null,
      origin: 'app'
    });
    if (answered?.status !== 200)
      throw new Error(
        (JSON.parse(answered?.body || '{}') as { message?: string }).message ?? 'Resend said no.'
      );
    return 'letters can be sent';
  },
  detach: ({ refs }) => deleteResendKey(refs.key)
};

export function startResend(): Unsubscribe[] {
  let stop: Unsubscribe | undefined;
  const serve = (): void => void (stop ??= tryService('net')?.handle('api.resend.com', answer));
  serve();
  return [
    offerConnection(connector),
    bus.on('world.booted', serve),
    () => stop?.(),
    openDoor({
      service: 'resend',
      keysIn: (text) =>
        text.includes('re_')
          ? [...new Set(text.match(/\bre_[A-Za-z0-9]{24,}\b/g) ?? [])].map((secret) => {
              const known = keyOf(secret);
              return {
                secret,
                shown: `re_…${secret.slice(-4)}`,
                works: !!known,
                what: known ? `the Resend key ${known.name}` : 'a key Resend does not know',
                ...(!known && { unknown: true })
              };
            })
          : [],
      rights: (_actor, keys) => keys.map(({ shown }) => `${shown}, a key for sending mail with Resend`)
    })
  ];
}
