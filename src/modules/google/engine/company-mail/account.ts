import { clock, DAY, SECOND } from '@/kernel/clock';
import { cancelTask, schedule } from '@/kernel/scheduler';
import {
  accountsState,
  joinAccount,
  leaveAccount,
  setPassword,
  switchAccount,
  updateAccount
} from '@/world/accounts';
import { dismissNotifications, mail, notify } from '@/world/comms';
import { groupsOf, mailboxIdOf, roleIn, workAddressOf } from '@/world/inname';
import { dropCabinet } from '@/world/papers';
import { getPlayer, playerName } from '@/world/player';
import { getSeat } from '@/world/seats';
import { gmail, GOOGLE, google, prefsOf, setPrefs } from '../state';
import { boxes, editBox } from './state';
import { tellFirstPassword } from './letter';
import type { SimAccount } from '@/contracts/identity';
import type { Id } from '@/contracts/common';

/** So long the administrator of an organisation can bring back what was in an account. */
const RESTORE = DAY;

export const mailboxOf = (companyId: Id): SimAccount | undefined =>
  accountsState.get().accounts[mailboxIdOf(companyId)];

/** Gives whoever runs a company the mailbox that goes with it. Nothing happens when it is there already. */
export function openAccount(companyId: Id): SimAccount | undefined {
  const role = roleIn(companyId);
  const email = role && workAddressOf(role);
  if (!role?.domain || !email) return undefined;
  const there = mailboxOf(companyId);
  if (there) return there;
  const now = clock.now();
  const id = mailboxIdOf(companyId);
  const groups = groupsOf(role.domain);
  joinAccount({
    id,
    service: GOOGLE,
    displayName: playerName(),
    email,
    avatarUrl: getPlayer()?.avatarUrl,
    data: {
      companyId,
      organisation: role.name,
      firstName: getPlayer()?.firstName,
      lastName: getPlayer()?.lastName,
      firstPassword: true,
      aliases: groups.map((group) => group.email)
    }
  });
  if (!prefsOf(id).labels.length)
    setPrefs(id, { labels: groups.map(({ label, colour }) => ({ name: label, color: colour })) });
  const kept = boxes.get().kept[companyId];
  const back = kept && now - kept.at < RESTORE;
  boxes.set((s) => {
    s.byId[companyId] = back ? { ...kept.box, told: undefined } : { since: now };
    s.closed = s.closed.filter((one) => one.companyId !== companyId);
    delete s.kept[companyId];
  });
  if (back && kept.items.length)
    mail.set((s) => void (s.items = [...s.items, ...kept.items].sort((a, b) => b.at - a.at)));
  schedule('gmail.company.letter', { companyId }, { in: 8 * SECOND, key: `gco.letter:${companyId}` });
  if (!boxes.get().byId[companyId].filled)
    schedule('gmail.company.fill', { companyId }, { in: 20 * SECOND, key: `gco.fill:${companyId}` });
  return mailboxOf(companyId);
}

/** The company takes the account back: at once, with everything that is in it. */
export function closeAccount(companyId: Id): void {
  const account = mailboxOf(companyId);
  if (!account?.email) return;
  const { id, email } = account;
  const now = clock.now();
  const wasOpen = accountsState.get().current[GOOGLE] === id;
  for (const key of ['gco.letter', 'gco.fill', 'gco.post']) cancelTask(`${key}:${companyId}`);
  const items = mail.get().items.filter((m) => m.accountId === id);
  const threads = new Set(items.map(({ threadId }) => threadId));
  const box = boxes.get().byId[companyId];
  const left = getSeat(companyId)?.status === 'left' && !!box;
  leaveAccount(id);
  mail.set((s) => void (s.items = s.items.filter((m) => m.accountId !== id)));
  dismissNotifications(
    ({ appId, path = '' }) => appId === 'gmail' && threads.has(/^\/thread\/([^/?]+)/.exec(path)?.[1] ?? '')
  );
  google.set((s) => {
    delete s.events[id];
    delete s.grants[id];
    s.trusted = s.trusted.filter((one) => one !== id);
    s.signedOut = s.signedOut.filter((one) => one !== id);
  });
  gmail.set((s) => void delete s.prefs[id]);
  void dropCabinet({ id: companyId, name: String(account.data?.organisation ?? '') });
  const organisation = String(account.data?.organisation ?? '');
  boxes.set((s) => {
    delete s.byId[companyId];
    s.closed = [
      { companyId, organisation, email: email.toLowerCase(), at: now },
      ...s.closed.filter((one) => one.companyId !== companyId)
    ].slice(0, 12);
    if (left) s.kept[companyId] = { at: now, box, items: items.filter((m) => !m.sendAt) };
  });
  notify({
    appId: 'google',
    title: wasOpen ? 'You were signed out' : 'Account removed',
    body: `${email} was deleted by ${organisation}.`,
    path: `/closed?account=${encodeURIComponent(email)}`,
    group: `gco:${companyId}`
  });
}

/** What nobody can bring back any more. */
export function forget(now: number): void {
  const old = Object.entries(boxes.get().kept).filter(([, { at }]) => now - at >= RESTORE);
  if (old.length) boxes.set((s) => old.forEach(([id]) => delete s.kept[id]));
}

/** One tap: the company's IT set up this phone, so the account is signed in on it. */
export function enterMailbox(companyId: Id): boolean {
  const account = openAccount(companyId);
  if (!account) return false;
  if (accountsState.get().current[GOOGLE] !== account.id) switchAccount(account.id);
  visit(companyId);
  return true;
}

export function visit(companyId: Id): void {
  const account = mailboxOf(companyId);
  if (account) updateAccount(account.id, { data: { ...account.data, visitedAt: clock.now() } });
}

/** IT's letter with the address and a first password, which exists in readable form only there. */
export async function handOver(companyId: Id): Promise<void> {
  const account = mailboxOf(companyId);
  const role = roleIn(companyId);
  if (!account || !role || boxes.get().byId[companyId]?.told) return;
  const word = firstPassword();
  await setPassword(account.id, word);
  editBox(companyId, (box) => void (box.told = clock.now()));
  tellFirstPassword(role, account, word);
}

const WORDS = 'Harbor Linen Copper Meadow Falcon Granite Juniper Lantern Marble Orchid Pepper Quartz'.split(
  ' '
);
function firstPassword(): string {
  const random = crypto.getRandomValues(new Uint32Array(3));
  const one = WORDS[random[0] % WORDS.length];
  const rest = WORDS.filter((word) => word !== one);
  return `${one}-${rest[random[1] % rest.length]}-${1000 + (random[2] % 9000)}`;
}
