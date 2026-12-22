import { BrainError } from '@/brain';
import { clock, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { actors, converse } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { FROM, INVITE_DAYS, isEmail, me, team } from './account';
import type { Actor } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Role } from './account';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'spheron.invited': { invitationId: Id };
    'spheron.joined': { invitationId: Id; actorId: Id };
  }
}

const actorAt = (email: string): Actor | undefined =>
  Object.values(actors.get().byId).find((a) => a.handles.email?.toLowerCase() === email);

export function invite(address: string, role: Exclude<Role, 'owner'>): { ok: boolean; message?: string } {
  const email = address.trim().toLowerCase();
  if (!isEmail(email)) return { ok: false, message: 'Enter a valid email address.' };
  const { members, invitations } = team.get();
  if (members.some((m) => m.email.toLowerCase() === email))
    return { ok: false, message: 'This person is already on the team.' };
  const now = clock.now();
  if (invitations.some((i) => i.email === email && i.expiresAt > now))
    return { ok: false, message: 'This person already has an open invitation.' };
  const id = newId('invite');
  team.set((s) => {
    s.invitations = s.invitations.filter((i) => i.email !== email);
    s.invitations.unshift({ id, email, role, sentAt: now, expiresAt: now + INVITE_DAYS });
  });
  schedule('spheron.invited', { invitationId: id }, { in: 2 * MINUTE, key: `spheron.invite:${id}` });
  return { ok: true };
}
export const revokeInvite = (id: Id): void =>
  team.set((s) => void (s.invitations = s.invitations.filter((i) => i.id !== id)));
export const removeMember = (id: Id): void =>
  team.set((s) => void (s.members = s.members.filter((m) => m.id !== id || m.role === 'owner')));
export const setRole = (id: Id, role: Exclude<Role, 'owner'>): void =>
  team.set((s) => {
    const member = s.members.find((m) => m.id === id);
    if (member && member.role !== 'owner') member.role = role;
  });

/** The invited person reads the mail and decides. Nobody in this world has the address: it stays open until it expires. */
export const watchInvites = (): Unsubscribe[] => [
  onTask('spheron.invited', async ({ invitationId }) => {
    const invitation = team.get().invitations.find((i) => i.id === invitationId);
    const actor = invitation && actorAt(invitation.email);
    if (!invitation || !actor) return;
    const { name } = team.get();
    try {
      let joins = false;
      const answer = await converse({
        actorId: actor.id,
        channel: 'email',
        transcript: [
          {
            from: 'player',
            at: invitation.sentAt,
            text: `[Automatic mail from Spheron AI, a GPU cloud] ${me()?.displayName} invites you to join the team "${name}" on Spheron AI as ${invitation.role}. Members can deploy GPUs and see SSH keys, volumes and billing. Accept the invitation within 7 days.`
          }
        ],
        situation:
          'This is an invitation link, not a letter. Accept only if you know this person or work with them and it makes sense; otherwise do nothing.',
        abilities: [
          {
            id: 'accept_invitation',
            what: `click the link and join the player's Spheron team "${name}"`,
            run: () => 'Joined the team.'
          }
        ]
      });
      joins = !!answer.actions?.some((a) => a.abilityId === 'accept_invitation');
      if (joins)
        schedule(
          'spheron.joined',
          { invitationId, actorId: actor.id },
          { in: Math.max(answer.delayMs, MINUTE), key: `spheron.invite:${invitationId}` }
        );
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: 30 * MINUTE };
      throw error;
    }
  }),
  onTask('spheron.joined', ({ invitationId, actorId }, { at }) => {
    const invitation = team.get().invitations.find((i) => i.id === invitationId);
    const actor = actors.get().byId[actorId];
    if (!invitation || !actor || invitation.expiresAt < at) return;
    team.set((s) => {
      s.invitations = s.invitations.filter((i) => i.id !== invitationId);
      s.members.push({
        id: newId('member'),
        actorId,
        name: actor.name,
        email: invitation.email,
        avatarUrl: actor.avatarUrl,
        role: invitation.role,
        joinedAt: at
      });
    });
    deliverEmail({
      from: FROM,
      brand: 'spheron',
      subject: `${actor.name} joined ${team.get().name}`,
      text: `${actor.name} (${invitation.email}) accepted your invitation and is now ${invitation.role === 'admin' ? 'an admin' : 'a member'} of ${team.get().name}.\n\nManage your team: https://app.spheron.ai/team`,
      category: 'updates',
      provenance: 'system',
      at
    });
  })
];
