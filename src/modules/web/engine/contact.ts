import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { deliverEmail, mailArrives, playerEmail } from '@/world/comms';
import { acceptsMail } from './domains';
import { handle } from './handlers';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Ms, Unsubscribe } from '@/contracts/common';

/**
 * FormSubmit: a static page posts its form to https://formsubmit.co/<address> and the answers arrive by email. The
 * first submission only asks the owner to confirm the address, as the real one does.
 */
const forms = createSlice('web_forms', () => ({
  addresses: {} as Record<string, { activatedAt?: Ms; waiting: Submission[] }>
}));

interface Submission {
  at: Ms;
  page: string;
  fields: [name: string, value: string][];
}

const token = (address: string): string =>
  hash(`formsubmit:${address}`).toString(16).padStart(8, '0').repeat(4);

const reachesPlayer = (address: string): boolean =>
  address === playerEmail()?.email.toLowerCase() ||
  (acceptsMail(address.split('@')[1] ?? '') && mailArrives(address));

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const page = (title: string, text: string, back = ''): SimResponse => ({
  status: 200,
  headers: { 'content-type': 'text/html; charset=utf-8' },
  body: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title><style>body{font:16px/1.6 system-ui,sans-serif;color:#26323d;background:#f4f6f8;display:grid;place-items:center;min-height:100vh;margin:0}main{background:#fff;padding:32px;max-width:420px;margin:16px;border:1px solid #dfe5ea;border-radius:6px}h1{font-size:22px;margin:0 0 8px}p{margin:0 0 12px}a{color:#0b62b8}</style></head><body><main><h1>${escape(title)}</h1><p>${escape(text)}</p>${back && `<p><a href="${escape(back)}">Return to the site</a></p>`}</main></body></html>`
});

const json = (success: boolean, message: string, status = 200): SimResponse => ({
  status,
  headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
  body: JSON.stringify({ success: String(success), message })
});

export function readFields({ body, headers }: Pick<SimRequest, 'body' | 'headers'>): [string, string][] {
  const type = Object.entries(headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '';
  if (!body) return [];
  if (type.includes('json'))
    try {
      return Object.entries(JSON.parse(body) as Record<string, unknown>).map(([name, value]) => [
        name,
        typeof value === 'string' ? value : JSON.stringify(value)
      ]);
    } catch {
      return [];
    }
  const boundary = /boundary=("?)([^";]+)\1/.exec(type)?.[2];
  if (!boundary) return [...new URLSearchParams(body)];
  return body
    .split(`--${boundary}`)
    .map((part) => /name="([^"]*)"[^\r\n]*\r?\n(?:[^\r\n]+\r?\n)*\r?\n([\s\S]*?)\r?\n$/.exec(part))
    .filter((match) => !!match)
    .map(([, name, value]) => [name, value]);
}

function deliver({ page: from, fields, at }: Submission): void {
  const value = (name: string): string | undefined => fields.find(([key]) => key.toLowerCase() === name)?.[1];
  const visible = fields.filter(([name]) => !name.startsWith('_'));
  const { host } = new URL(from);
  deliverEmail({
    from: { name: 'FormSubmit', email: 'submissions@formsubmit.co' },
    subject: value('_subject') || `New submission from ${host}`,
    text: `Hello,\n\nSomeone just submitted your form on ${from}. Here is what they had to say:\n\n${visible.map(([name, text]) => `${name}: ${text}`).join('\n')}\n\nSubmitted on ${new Date(at).toUTCString()}`,
    at
  });
}

async function formSubmit(request: SimRequest): Promise<SimResponse> {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'confirm') {
    const found = Object.keys(forms.get().addresses).find((address) => token(address) === parts[1]);
    if (!found) return page('This link is not valid', 'Submit your form once more to receive a new one.');
    const { waiting } = forms.get().addresses[found];
    forms.set((s) => void (s.addresses[found] = { activatedAt: clock.now(), waiting: [] }));
    waiting.forEach(deliver);
    return page('Your form is active', `New submissions will be sent to ${found}.`);
  }
  const ajax = parts[0] === 'ajax';
  const address = decodeURIComponent(parts[ajax ? 1 : 0] ?? '').toLowerCase();
  const respond = (ok: boolean, title: string, text: string, back?: string): SimResponse =>
    ajax ? json(ok, text) : page(title, text, back);
  if (request.method === 'OPTIONS') return { ...json(true, ''), status: 204, body: '' };
  if (!address)
    return page(
      'FormSubmit',
      'Point the action of your form at https://formsubmit.co/your@email.com and submit it once.'
    );
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address))
    return respond(false, 'Something is wrong', 'The form should point to a valid email address.');
  if (request.method !== 'POST')
    return respond(false, 'Something is wrong', 'The form should use the POST method.');
  const headers = Object.fromEntries(Object.entries(request.headers).map(([k, v]) => [k.toLowerCase(), v]));
  const from = headers.referer ?? headers.origin;
  if (!from)
    return respond(
      false,
      'Something is wrong',
      'Make sure you open this page through a web server, FormSubmit will not work in pages browsed as HTML files.'
    );

  const submission: Submission = { at: clock.now(), page: from, fields: readFields(request) };
  if (submission.fields.some(([name, value]) => name === '_honey' && value))
    return respond(true, 'Thanks!', 'The form was submitted successfully.', from);
  const known = forms.get().addresses[address];
  if (!known?.activatedAt) {
    forms.set((s) => {
      const entry = (s.addresses[address] ??= { waiting: [] });
      entry.waiting = [...entry.waiting, submission].slice(-20);
    });
    if (!known && reachesPlayer(address))
      deliverEmail({
        from: { name: 'FormSubmit', email: 'activate@formsubmit.co' },
        subject: 'Action Required: Activate FormSubmit on ' + new URL(from).host,
        text: `Hello,\n\nSomeone submitted a form on ${from} that sends its answers to this address. If it is your form, activate it:\n\nhttps://formsubmit.co/confirm/${token(address)}\n\nSubmissions made before that are kept and sent once the form is active. If you do not know this form, ignore this email.`
      });
    return respond(
      false,
      'This form needs activation',
      `We have sent an email to ${address}. Open the link in it to activate the form.`,
      from
    );
  }
  if (reachesPlayer(address)) deliver(submission);
  const next = submission.fields.find(([name]) => name === '_next')?.[1];
  if (next && !ajax) return { status: 302, headers: { location: next }, body: '' };
  return respond(true, 'Thanks!', 'The form was submitted successfully.', from);
}

export const startContactForms = (): Unsubscribe => handle('formsubmit.co', formSubmit);
