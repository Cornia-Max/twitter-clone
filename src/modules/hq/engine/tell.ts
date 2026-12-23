import { deliverEmail, notify } from '@/world/comms';
import { clip } from '@/world/account-desk/files';
import { getActor } from '@/world/actors';
import { companyAddress } from '@/world/inname';
import { isInstalled } from '@/os/api';
import { appPath, consoleUrl } from './state';
import type { Ms } from '@/contracts/common';
import type { Firm } from './state';

/** Something happened in a console: a push from its app, when the player has it on the phone. */
export function tell(
  firm: Firm,
  input: { title: string; body: string; path: string; at?: Ms; group?: string }
): void {
  if (!isInstalled('admin')) return;
  const { path, group, ...rest } = input;
  notify({
    appId: 'admin',
    ...rest,
    body: clip(input.body, 180),
    path: appPath(firm, path),
    group: group ?? `hq:${firm.id}:${path}`
  });
}

/** Mail from inside the company, from a person or a department. */
export function mailFrom(
  firm: Firm,
  from: { actorId?: string; name: string; box: string },
  input: { subject: string; text: string; at?: Ms; path?: string; threadId?: string }
): void {
  if (!firm.domain) return;
  const actor = from.actorId ? getActor(from.actorId) : undefined;
  const link = input.path && consoleUrl(firm, input.path);
  deliverEmail({
    to: companyAddress(firm.id) ?? undefined,
    from: { name: actor?.name ?? from.name, email: actor?.handles.email ?? `${from.box}@${firm.domain}` },
    actorId: from.actorId,
    subject: input.subject,
    text: link ? `${input.text}\n\n${link}` : input.text,
    threadId: input.threadId,
    important: true,
    provenance: 'fictional',
    at: input.at
  });
}
