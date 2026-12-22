import { BrainError } from '@/brain';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { actors, converse, getActor, noteAbout, rememberActor } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { activeEmployees } from '@/world/company';
import { bringNews, handOver } from '@/world/hands';
import { playerName } from '@/world/player';
import { personOf } from './community';
import { colleagues } from './me';
import { hub, tell } from './state';
import { createToken, tokensOf } from './tokens';
import type { Actor } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { HubOrg, OrgRole } from './types';

/* Other people in an organisation of the player: they are asked, say yes or not, and work there with their own account. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'huggingface.invited': { org: string; actorId: Id };
    'huggingface.joined': { org: string; actorId: Id };
  }
}

export const RIGHTS: Record<OrgRole, string> = {
  read: 'sees the private repos and changes nothing',
  write: 'reads and changes every repo, creates new ones',
  admin: 'does everything a writer does'
};

const edit = (org: string, recipe: (org: HubOrg) => void): void =>
  hub.set((s) => {
    const found = s.orgs[org.toLowerCase()];
    if (found) recipe(found);
  });
const orgCalled = (name: string): HubOrg | undefined => hub.get().orgs[name.toLowerCase()];

/** Whom the player knows well enough to think of them: the team first, then who they talked with lately. */
export function acquaintances(): Actor[] {
  const team = activeEmployees().map(({ actorId }) => actorId);
  const known = Object.values(actors.get().byId)
    .filter(
      ({ id, kind, simulatable, relation }) =>
        simulatable && kind !== 'org' && kind !== 'service' && !team.includes(id) && relation.familiarity > 0
    )
    .sort((a, b) => b.relation.familiarity - a.relation.familiarity)
    .map(({ id }) => id);
  return [...team, ...known].flatMap((id) => getActor(id) ?? []);
}

export function findPerson(text: string): Actor | undefined {
  const wanted = text.trim().replace(/^@/, '').toLowerCase();
  if (!wanted) return undefined;
  return acquaintances().find(
    (actor) =>
      [actor.name, personOf(actor).name, ...Object.values(actor.handles)].some(
        (name) => name?.replace(/^@/, '').toLowerCase() === wanted
      ) || actor.id === wanted
  );
}

export function invite(org: string, who: string, role: OrgRole): string | null {
  const found = orgCalled(org);
  const actor = findPerson(who);
  if (!found) return 'This organization does not exist.';
  if (!actor) return 'User not found. Pick somebody you have been in touch with.';
  if (found.members?.some(({ actorId }) => actorId === actor.id)) return `${actor.name} is a member already.`;
  if (found.invites?.some(({ actorId }) => actorId === actor.id))
    return `${actor.name} already has an invitation.`;
  const now = clock.now();
  edit(org, (o) => {
    o.invites = [
      ...(o.invites ?? []),
      { actorId: actor.id, name: personOf(actor).name, avatarUrl: actor.avatarUrl, role, at: now }
    ];
  });
  const task = { org: found.name, actorId: actor.id };
  schedule('huggingface.invited', task, { in: 2 * MINUTE, key: `hf.invite:${found.name}:${actor.id}` });
  return null;
}
export const withdraw = (org: string, actorId: Id): void =>
  edit(org, (o) => void (o.invites = o.invites?.filter((entry) => entry.actorId !== actorId)));
export function setRole(org: string, actorId: Id, role: OrgRole): void {
  edit(org, (o) => {
    const member = o.members?.find((entry) => entry.actorId === actorId);
    if (member) member.role = role;
  });
  noteAbout(actorId, `Their role in ${org} on Hugging Face is now "${role}": ${RIGHTS[role]}.`, 0, 1);
}
export function removeMember(org: string, actorId: Id): void {
  edit(org, (o) => void (o.members = o.members?.filter((entry) => entry.actorId !== actorId)));
  noteAbout(actorId, `${playerName()} removed them from ${org} on Hugging Face.`, -2, 1);
}

/** They have an account of their own there, and their computer is signed in with it. */
function signUp(actor: Actor): string {
  const { name } = personOf(actor);
  rememberActor({ ...actor, handles: { ...actor.handles, huggingface: name } });
  colleagues.set(
    (s) =>
      void (s.byName[name.toLowerCase()] = { actorId: actor.id, username: name, avatarUrl: actor.avatarUrl })
  );
  if (!tokensOf(name).some(({ revoked }) => !revoked))
    handOver(actor.id, createToken({ owner: name, name: 'laptop', role: 'write' }).token);
  return name;
}

export const startMembers = (): Unsubscribe[] => [
  onTask('huggingface.invited', async ({ org, actorId }, task) => {
    const found = orgCalled(org);
    const invitation = found?.invites?.find((entry) => entry.actorId === actorId);
    const actor = getActor(actorId);
    if (!found || !invitation || !actor) return;
    try {
      const answer = await converse({
        actorId,
        channel: 'email',
        transcript: [
          {
            from: 'player',
            at: invitation.at,
            text: `[Automatic mail from Hugging Face] ${playerName()} has invited you to join the organization ${found.fullName} (${found.name}) on Hugging Face with the role "${invitation.role}": ${RIGHTS[invitation.role]}. Accept or decline: https://huggingface.co/organizations/${found.name}/share`
          }
        ],
        situation:
          'This is an invitation with two buttons, not a letter. They accept, decline, or leave it lying there, as they would in their own life with this person. A message is not needed.',
        abilities: [
          {
            id: 'accept_invitation',
            what: `press Accept and join ${found.name}`,
            run: () => 'Accepted.'
          },
          { id: 'decline_invitation', what: 'press Decline', run: () => 'Declined.' }
        ]
      });
      const did = answer.actions?.map(({ abilityId }) => abilityId) ?? [];
      if (did.includes('accept_invitation'))
        schedule(
          'huggingface.joined',
          { org, actorId },
          { in: Math.max(answer.delayMs, MINUTE), key: `hf.invite:${org}:${actorId}` }
        );
      else if (did.includes('decline_invitation')) {
        withdraw(org, actorId);
        tell({
          title: `${invitation.name} declined your invitation`,
          text: `to join ${found.fullName}`,
          path: `/organizations/${found.name}/members`
        });
      }
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 7 * DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
  }),
  onTask('huggingface.joined', ({ org, actorId }, { at }) => {
    const invitation = orgCalled(org)?.invites?.find((entry) => entry.actorId === actorId);
    const actor = getActor(actorId);
    if (!invitation || !actor) return;
    const name = signUp(actor);
    edit(org, (o) => {
      o.invites = o.invites?.filter((entry) => entry.actorId !== actorId);
      o.members = [...(o.members ?? []), { ...invitation, name, at }];
    });
    noteAbout(
      actorId,
      `Joined the organisation ${org} of ${playerName()} on Hugging Face as "${invitation.role}", with their own account ${name}.`,
      1,
      2
    );
    bringNews(
      actorId,
      `They have accepted the invitation to ${org} on Hugging Face and are a member now. This computer is signed in there with their own account ${name}.`
    );
    tell({
      title: `${name} joined ${org}`,
      text: `with the role ${invitation.role}`,
      path: `/organizations/${org}/members`
    });
    deliverEmail({
      from: { name: 'Hugging Face', email: 'noreply@huggingface.co' },
      brand: 'huggingface',
      subject: `[Hugging Face] ${name} joined ${org}`,
      text: `${actor.name} (${name}) accepted your invitation and is now a member of ${org} with the role "${invitation.role}".\n\nMembers: https://huggingface.co/organizations/${org}/members`,
      category: 'updates',
      provenance: 'system',
      at
    });
  })
];
