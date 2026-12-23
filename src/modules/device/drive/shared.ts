import { z } from 'zod';
import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { basename, vfs } from '@/kernel/vfs';
import { bytes } from '@/ui/format';
import { currentAccount } from '@/world/accounts';
import { deliverEmail, notify } from '@/world/comms';
import { offerTools } from '@/world/hands/tools';
import { grantPowers, NOT_DONE } from '@/world/powers';
import { addressOf, drive, newLinkId } from './drive';
import type { Actor } from '@/contracts/actors';
import type { DeskFile, Tool } from '@/contracts/hands';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';

/* Files of other people that they opened for the player. They stay theirs: nothing here counts against the player's storage. */

export const SHARED = 'drive_shared';

export interface SharedFile {
  /** Of its link. */
  id: Id;
  path: string;
  size: number;
  from: { actorId: Id; name: string; email: string; avatarUrl?: string };
  note?: string;
  at: Ms;
}

const KEEP = 60;
const MOST = 20_000_000;
/** Newest first. */
export const shared = createSlice('device_drive_shared', () => ({ items: [] as SharedFile[] }));

/** A name that is safe as a file name. */
const cleanName = (name: string): string =>
  [...basename(name.replace(/[\\]/g, '/'))]
    .filter((char) => char >= ' ')
    .join('')
    .trim()
    .slice(0, 120);

const mailOf = ({ handles, id }: Actor): string =>
  handles.email ?? `${id.replace(/[^a-z0-9]/gi, '')}@gmail.com`;

/** Somebody opens a file of theirs for the player: it stands in "Shared with me", and Google writes a mail about it. */
export async function shareWithPlayer(
  actor: Actor,
  {
    name,
    data,
    note = '',
    at = clock.now()
  }: { name: string; data: string | Uint8Array; note?: string; at?: Ms }
): Promise<SharedFile | string> {
  if (!currentAccount('google')) return 'the player has no Google Account to share it with';
  const file = cleanName(name);
  const content = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  if (!file || !content.length) return 'the file is empty';
  if (content.length > MOST) return `the file is larger than ${bytes(MOST)}`;
  const id = newLinkId();
  const path = `/${id}/${file}`;
  await vfs.write(SHARED, path, content);
  const from = {
    actorId: actor.id,
    name: actor.name,
    email: mailOf(actor),
    ...(actor.avatarUrl && { avatarUrl: actor.avatarUrl })
  };
  const words = note.trim().slice(0, 600);
  const item: SharedFile = { id, path, size: content.length, from, at, ...(words && { note: words }) };
  const old = shared.get().items.slice(KEEP - 1);
  shared.set((s) => void (s.items = [item, ...s.items].slice(0, KEEP)));
  drive.set((s) => void (s.links[id] = { volume: SHARED, path, open: true }));
  for (const gone of old) void forget(gone);
  const address = addressOf(id);
  deliverEmail({
    from: { name: `${actor.name} (via Google Drive)`, email: 'drive-shares-dm-noreply@google.com' },
    subject: `Item shared with you: "${file}"`,
    text: `${actor.name} (${from.email}) has shared an item with you.\n${words ? `\n${words}\n` : ''}\n${file}\n${address}\n\nIf you don't want to receive files from this person, remove the item from Drive.`,
    category: 'primary',
    brand: 'drive',
    actorId: actor.id,
    provenance: 'fictional',
    at
  });
  notify({
    appId: 'drive',
    title: `${actor.name} shared an item`,
    body: file,
    path: `/file/d/${id}/view`,
    ...(actor.avatarUrl && { avatarUrl: actor.avatarUrl }),
    at
  });
  return item;
}

const forget = async ({ id, path }: SharedFile): Promise<void> => {
  drive.set((s) => void delete s.links[id]);
  await vfs.rm(SHARED, path).catch(() => undefined);
};
export function removeShared(item: SharedFile): void {
  shared.set((s) => void (s.items = s.items.filter(({ id }) => id !== item.id)));
  void forget(item);
}

/** What can be written as text; everything else has to be made at a computer. */
const WRITABLE =
  /^[^\n/\\:*?"<>|]{1,80}\.(txt|md|csv|tsv|json|html|svg|py|js|ts|sh|sql|yaml|yml|toml|tex|ipynb)$/i;

function parse(text = ''): { name: string; content: string; note: string } {
  const [head = '', ...rest] = text.replace(/^\s+/, '').split('\n');
  const noted = /^note:\s*(.+)$/i.exec(rest[0] ?? '');
  return {
    name: head.replace(/^(file|name):\s*/i, '').trim(),
    note: noted?.[1] ?? '',
    content: rest
      .slice(noted ? 1 : 0)
      .join('\n')
      .replace(/^\s*```\w*\n([\s\S]*?)\n```\s*$/, '$1')
      .trim()
  };
}

export function sharingPowers(actor: Actor): Power[] {
  if (actor.kind !== 'persona' || !currentAccount('google') || actor.relation.blockedPlayer) return [];
  return [
    {
      id: 'share_in_drive',
      what: 'writes a file and shares it with the player in Google Drive: a list, a table, a draft, a plan, some code, when a file says more than a message. Done from the phone in a minute, no computer and no skill needed. text: first line the file name with its ending (.csv, .md, .txt, .html, .json, .py ...), second line "note: a few words that go with it", then the complete content of the file, finished and usable, without placeholders',
      toPlayer: true,
      weight: 0.25,
      allow: ({ text }) => {
        const { name, content } = parse(text);
        if (!WRITABLE.test(name)) return 'the first line must be a file name such as budget.csv or plan.md';
        return content.length >= 10 ? true : 'the content of the file is missing';
      },
      run: async ({ text }, moment) => {
        const { name, note, content } = parse(text);
        const done = await shareWithPlayer(actor, {
          name,
          note,
          data: content,
          ...(moment && { at: moment.at })
        });
        return typeof done === 'string'
          ? `${NOT_DONE}${done}.`
          : `${actor.name} shared the file "${name}" (${bytes(done.size)}) with the player in Google Drive: ${addressOf(done.id)}`;
      }
    }
  ];
}

const input = z.object({
  path: z.string().describe('the file on this computer'),
  note: z.string().describe('a few words that go with it, or ""')
});
const tool: Tool<z.infer<typeof input>> = {
  name: 'drive_share',
  what: 'Shares a file from this computer with the player through Google Drive: for what is too large for the chat, or when they want it as a file to keep. Google mails them the link, which comes back here.',
  input,
  run: async ({ path, note }, { actor, desk }) => {
    const file: DeskFile | null = await desk.file(path);
    const data = file && (await vfs.read(desk.volume, file.path).catch(() => null));
    if (!file || !data) return { text: `${path}: no such file`, failed: true };
    const done = await shareWithPlayer(actor, { name: file.name, note, data });
    if (typeof done === 'string') return { text: `Not shared: ${done}.`, failed: true };
    const link = addressOf(done.id);
    return {
      text: `Shared with the player: ${link}`,
      did: `shared ${file.name} (${bytes(done.size)}) in Google Drive: ${link}`,
      minutes: 1
    };
  }
};

export const startSharing = (): Unsubscribe[] => [
  grantPowers('drive.share', sharingPowers),
  offerTools('drive', () => (currentAccount('google') ? [tool] : []))
];
