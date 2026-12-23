/** What visitors write into a form: kept in the database, and brought to the owner by mail, who would never see it there. */

export const INBOX = String.raw`import { newId, query } from './db';
import { sendMail } from './mail';
import { ownerEmail } from './owner';
import { site } from './site';

const LONGEST = 4000;
const words = (key: string) => (key[0].toUpperCase() + key.slice(1)).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');

/** Resolves with what is wrong, or with nothing when it has arrived. */
export async function receive({ about, ...rest }: Record<string, unknown>): Promise<string | undefined> {
  const fields = Object.entries(rest)
    .slice(0, 30)
    .map(([key, value]) => [key, (Array.isArray(value) ? value.join(', ') : String(value ?? '')).trim().slice(0, LONGEST)])
    .filter(([key, value]) => key && value);
  const { name = '', email = '' } = Object.fromEntries(fields);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter your email address, so that we can answer.';
  if (fields.length < 2) return 'Write a few words first.';
  const subject = String(about || 'Message').slice(0, 100);
  await query('INSERT INTO messages (id, about, name, email, fields, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
    newId(), subject, name, email, JSON.stringify(Object.fromEntries(fields)), Date.now()
  ]);
  // It is kept, whether the letter arrives or not.
  await sendMail({
    to: ownerEmail,
    subject: subject + ': ' + (name || email),
    text: fields.map(([key, value]) => words(key) + ': ' + value).join('\n') + '\n\nWrite to ' + email + ' to answer.\nSent with the form on ' + site.name + '.'
  }).catch((error) => console.error(error));
  return undefined;
}
`;

export const INBOX_ROUTE = String.raw`import { receive } from '@/lib/inbox';

/** Takes any form as JSON: { about: 'Appointment', name, email, ... }. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return Response.json({ error: 'Nothing arrived.' }, { status: 400 });
  const problem = await receive(body);
  return problem ? Response.json({ error: problem }, { status: 400 }) : Response.json({ ok: true });
}
`;
