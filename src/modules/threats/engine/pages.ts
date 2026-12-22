import { clock } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { BRANDS } from '@/ui/brands';
import { threats } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { BrandKey } from '@/ui/brands';
import type { FakePage } from './state';

/* Pages that pretend to be somebody's sign-in. They exist in this world only, say so where every password field here
   does, and never look at what is typed: all they learn is that the button was pressed. */

const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (title: string, body: string, status = 200): SimResponse => ({
  status,
  headers: { 'content-type': 'text/html; charset=utf-8' },
  body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f5f8;color:#1d2430;font:15px/1.45 system-ui,Arial,sans-serif;padding:20px}
main{width:100%;max-width:380px;background:#fff;border:1px solid #dde2e9;border-radius:10px;padding:32px 28px}
b.mark{display:block;font-size:22px;margin-bottom:20px}h1{font-size:19px;font-weight:600;margin:0 0 6px}p{margin:0 0 18px;color:#566074}
label{display:block;font-size:13px;margin-bottom:14px}input{display:block;width:100%;margin-top:5px;padding:10px 12px;font:inherit;border:1px solid #c2cad6;border-radius:6px}
button{width:100%;padding:11px;border:0;border-radius:6px;color:#fff;font:600 15px system-ui,Arial,sans-serif;cursor:pointer}small{display:block;margin-top:16px;color:#79839a;font-size:12px}
</style></head><body><main>${body}</main></body></html>`
});

function signIn({ brand, service }: FakePage): SimResponse {
  const color = BRANDS[service as BrandKey]?.color ?? '#1a56db';
  // The fields have no names, so a browser does not send them.
  return page(
    `${brand} - Sign in`,
    `<b class="mark" style="color:${escape(color)}">${escape(brand)}</b><h1>Confirm it&#39;s you</h1><p>Sign in to continue to your account.</p>
<form method="post" action="/confirm"><label>Email or username<input type="text" autocomplete="off"></label><label>Password<input type="password" autocomplete="off"></label>
<button style="background:${escape(color)}">Continue</button></form><small>Simulated sign-in. Don&#39;t use a real password.</small>`
  );
}

const SUSPENDED = page(
  'Account Suspended',
  '<b class="mark">Account Suspended</b><p>This account has been suspended. Contact your hosting provider for more information.</p>',
  403
);

export const pageAt = (host: string): FakePage | undefined => threats.get().pages[host.toLowerCase()];

async function answer(host: string, req: SimRequest): Promise<SimResponse> {
  const fake = pageAt(host);
  if (!fake || fake.downAt) return SUSPENDED;
  const post = req.method.toUpperCase() === 'POST';
  // Only a person at a browser is a victim. Tools and other people's visitors are not.
  if (req.origin !== 'visitor')
    threats.set((s) => {
      s.pages[host].opened ??= clock.now();
      if (post) s.pages[host].givenAt ??= clock.now();
    });
  if (post && req.origin !== 'visitor') onGiven(host);
  return post
    ? page(
        fake.brand,
        `<b class="mark">${escape(fake.brand)}</b><h1>Thank you</h1><p>Your account has been confirmed. You can close this page.</p>`
      )
    : signIn(fake);
}

let onGiven: (host: string) => void = () => undefined;
export const whenGiven = (handler: (host: string) => void): void => void (onGiven = handler);

const served = new Map<string, Unsubscribe>();
/** Hosts are served for good, also after they were taken down: the name must never lead out into the real internet. */
export function servePages(): void {
  const net = tryService('net');
  if (!net) return;
  for (const host of Object.keys(threats.get().pages))
    if (!served.has(host))
      served.set(
        host,
        net.handle(host, (req) => answer(host, req))
      );
}

export const SERVICES = Object.keys(BRANDS);

/** Puts one up. The address gives it away to whoever looks: the brand is in it, but it is not the brand's. */
export function putUp(service: string, actorId: Id, at: Ms): FakePage {
  const brand = BRANDS[service as BrandKey]?.name ?? service;
  const r = rng(`${actorId}:${service}:${at}`);
  const host = `${service}-${r.pick(['account', 'verify', 'secure-login', 'support', 'billing', 'review'])}-${hash(`${actorId}${at}`).toString(36).slice(0, 5)}.${r.pick(['help', 'support', 'online', 'site'])}`;
  const fake: FakePage = { host, service, brand, actorId, createdAt: at };
  threats.set((s) => void (s.pages[host] = fake));
  servePages();
  return fake;
}

export function takeDown(host: string, at: Ms): boolean {
  const known = pageAt(host);
  if (!known || known.downAt) return false;
  threats.set((s) => void (s.pages[known.host].downAt = at));
  return true;
}
