import { BrainError } from '@/brain';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { newId, newToken } from '@/kernel/ids';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { findAcquaintance } from '@/world/acquaintances';
import { converse, getActor, noteAbout } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { activeEmployees } from '@/world/company';
import { bringNews } from '@/world/hands';
import { playerName } from '@/world/player';
import { currentScope, vercel } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { TeamInvite, TeamMember, VercelToken } from './state';

/* Who besides the player gets at the websites: people in the team, who works for the company, and whoever has a token. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'vercel.invited': { inviteId: Id; actorId: Id };
    'vercel.joined': { inviteId: Id; actorId: Id };
  }
}

/* ------------------------------------------------------ tokens ---------------------------------------------------- */

/** Compared by a plain fingerprint: they are simulated, random and long, nothing can be guessed from it. */
const print = (token: string): string => [0, 1, 2, 3].map((n) => hash(`${n}:${token}`).toString(36)).join('');

/** The only moment the token itself exists. */
export function createToken(name: string, expiresAt?: Ms): string {
  const token = `vcp_${newToken('', 56)}`;
  vercel.set((s) => {
    s.tokens.unshift({
      id: newId('vct'),
      name: name.trim(),
      hash: print(token),
      end: token.slice(-4),
      createdAt: clock.now(),
      ...(expiresAt && { expiresAt })
    });
  });
  return token;
}
export const deleteToken = (id: Id): void =>
  vercel.set((s) => {
    const token = s.tokens.find((one) => one.id === id);
    if (token) token.deletedAt = clock.now();
  });
export const findToken = (secret: string): VercelToken | undefined => {
  const wanted = print(secret.trim());
  return vercel.get().tokens.find((one) => one.hash === wanted);
};
export const opens = (token: VercelToken | undefined): boolean =>
  !!token && !token.deletedAt && !(token.expiresAt && token.expiresAt <= clock.now());
/** Somebody signs in with it. */
export function signInWith(secret: string): VercelToken | null {
  const token = findToken(secret);
  if (!token || !opens(token)) return null;
  const now = clock.now();
  if (now - (token.lastUsedAt ?? 0) > MINUTE)
    vercel.set((s) => {
      const known = s.tokens.find(({ id }) => id === token.id);
      if (known) known.lastUsedAt = now;
    });
  return token;
}

/* ------------------------------------------------------ people ---------------------------------------------------- */

export const canDeploy = (role: TeamInvite['role']): boolean => role === 'Member' || role === 'Developer';

/** Whoever works for the player's company is in its team from the first day, until somebody takes them out. */
export const staffIn = (barred: Id[]): Actor[] =>
  activeEmployees()
    .filter(({ actorId }) => !barred.includes(actorId))
    .flatMap(({ actorId }) => getActor(actorId) ?? []);

export function roleOf(actorId: Id): TeamInvite['role'] | null {
  const { members, barred } = vercel.get();
  const member = members.find((one) => one.actorId === actorId);
  if (member) return member.role;
  return activeEmployees().some((one) => one.actorId === actorId) && !barred.includes(actorId)
    ? 'Developer'
    : null;
}

export function invite(email: string, role: TeamInvite['role']): void {
  const invitation = { id: newId('inv'), email, role, at: clock.now() };
  vercel.set((s) => void s.invites.unshift(invitation));
  const actor = findAcquaintance(email, ({ name }) => name);
  if (actor)
    schedule(
      'vercel.invited',
      { inviteId: invitation.id, actorId: actor.id },
      { in: 2 * MINUTE, key: `vercel.invite:${invitation.id}` }
    );
}
export const withdraw = (id: Id): void =>
  vercel.set((s) => void (s.invites = s.invites.filter((one) => one.id !== id)));

export function removeMember(actorId: Id): void {
  vercel.set((s) => {
    s.members = s.members.filter((one) => one.actorId !== actorId);
    if (!s.barred.includes(actorId)) s.barred.push(actorId);
  });
  noteAbout(actorId, `${playerName()} took them out of the team on Vercel, where the websites are.`, -2, 1);
}

export const startAccess = (): Unsubscribe[] => [
  onTask('vercel.invited', async ({ inviteId, actorId }, task) => {
    const invitation = vercel.get().invites.find(({ id }) => id === inviteId);
    if (!invitation || !getActor(actorId)) return;
    const team = currentScope()?.name ?? 'the team';
    try {
      const { actions = [], delayMs } = await converse({
        actorId,
        channel: 'email',
        transcript: [
          {
            from: 'player',
            at: invitation.at,
            text: `[Automatic mail from Vercel] ${playerName()} has invited you to join the team ${team} on Vercel as ${invitation.role}. ${canDeploy(invitation.role) ? 'You can then change and deploy its websites.' : 'You can then see its projects.'} Accept or decline: https://vercel.com/teams/invite`
          }
        ],
        situation:
          'This is an invitation with two buttons, not a letter. They accept, decline, or leave it lying there, as they would in their own life with this person. A message is not needed.',
        abilities: [
          { id: 'accept_invitation', what: `press Join and enter ${team}`, run: () => 'Accepted.' },
          { id: 'decline_invitation', what: 'press Decline', run: () => 'Declined.' }
        ]
      });
      const did = actions.map(({ abilityId }) => abilityId);
      if (did.includes('accept_invitation'))
        schedule('vercel.joined', { inviteId, actorId }, { in: Math.max(delayMs, MINUTE) });
      else if (did.includes('decline_invitation')) withdraw(inviteId);
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 7 * DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
  }),
  onTask('vercel.joined', ({ inviteId, actorId }, { at }) => {
    const invitation = vercel.get().invites.find(({ id }) => id === inviteId);
    const actor = getActor(actorId);
    const scope = currentScope();
    if (!invitation || !actor || !scope) return;
    const { email, role } = invitation;
    const member: TeamMember = { actorId, name: actor.name, email, role, at };
    vercel.set((s) => {
      s.invites = s.invites.filter(({ id }) => id !== inviteId);
      s.members = [...s.members.filter((one) => one.actorId !== actorId), member];
      s.barred = s.barred.filter((id) => id !== actorId);
    });
    noteAbout(actorId, `Joined ${playerName()}'s team ${scope.name} on Vercel as ${role}.`, 1, 2);
    bringNews(actorId, `They have joined the team ${scope.name} on Vercel as ${role}.`);
    deliverEmail({
      from: { name: 'Vercel', email: 'notifications@vercel.com' },
      brand: 'vercel',
      subject: `${actor.name} joined ${scope.name}`,
      text: `${actor.name} (${email}) accepted your invitation and is now a ${role} of ${scope.name}.\n\nMembers: https://vercel.com/${scope.slug}/~/settings/members`,
      category: 'updates',
      provenance: 'system',
      at
    });
  })
];
