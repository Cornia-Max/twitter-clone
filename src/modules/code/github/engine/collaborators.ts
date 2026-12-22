import { BrainError } from '@/brain';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { acquaintances, findAcquaintance } from '@/world/acquaintances';
import { converse, getActor, noteAbout, rememberActor } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { bringNews, handOver } from '@/world/hands';
import { playerName } from '@/world/player';
import { personOf } from './people';
import { findRepo, fullNameOf, github, patchRepo, tell } from './state';
import { createToken, isExpired } from './tokens';
import type { Actor } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { RepoKey, RepoRole } from './types';

/* Other people in a repository of the player: they are asked, say yes or not, and work there with their own account. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'github.invited': { key: RepoKey; actorId: Id };
    'github.joined': { key: RepoKey; actorId: Id };
  }
}

export const ROLES: Record<RepoRole, { label: string; can: string }> = {
  read: {
    label: 'Read',
    can: 'can read and clone this repository, open and comment on issues and pull requests'
  },
  write: { label: 'Write', can: 'can read, clone and push to this repository, and merge pull requests' },
  admin: { label: 'Admin', can: 'can do everything a writer can, and close and lock whatever is there' }
};

export { acquaintances };
export const findPerson = (text: string): Actor | undefined =>
  findAcquaintance(text, (actor) => personOf(actor).login);

/** The name they gave in a mail or a text is their account from then on. */
function byTheirName(actor: Actor, typed: string): Actor {
  const said = typed.trim().replace(/^@/, '');
  const names = [actor.name, actor.id, personOf(actor).login, ...Object.values(actor.handles)];
  return !actor.handles.github &&
    /^[a-z\d][a-z\d-]{0,38}$/i.test(said) &&
    !names.some((one) => one?.toLowerCase() === said.toLowerCase())
    ? rememberActor({ ...actor, handles: { ...actor.handles, github: said } })
    : actor;
}

export function invite(key: RepoKey, who: string, role: RepoRole): string | null {
  const repo = github.get().repos[key];
  const found = findPerson(who);
  if (!repo) return 'This repository does not exist.';
  if (!found)
    return 'Could not find a GitHub account matching this. Pick somebody you have been in touch with.';
  const actor = byTheirName(found, who);
  const is = ({ actorId }: { actorId: Id }): boolean => actorId === actor.id;
  if (repo.collaborators?.some(is)) return `${actor.name} is a collaborator already.`;
  if (repo.invites?.some(is)) return `${actor.name} already has an invitation.`;
  const { login, avatarUrl } = personOf(actor);
  patchRepo(key, (r) => {
    r.invites = [
      ...(r.invites ?? []),
      { actorId: actor.id, login, name: actor.name, avatarUrl, role, at: clock.now() }
    ];
  });
  schedule(
    'github.invited',
    { key, actorId: actor.id },
    { in: 2 * MINUTE, key: `gh.invite:${key}:${actor.id}` }
  );
  return null;
}
export const withdraw = (key: RepoKey, actorId: Id): void =>
  patchRepo(key, (r) => void (r.invites = r.invites?.filter((one) => one.actorId !== actorId)));

export function setRole(key: RepoKey, actorId: Id, role: RepoRole): void {
  patchRepo(key, (r) => {
    const member = r.collaborators?.find((one) => one.actorId === actorId);
    if (member) member.role = role;
  });
  noteAbout(
    actorId,
    `Has the role "${ROLES[role].label}" in ${key} on GitHub now: ${ROLES[role].can}.`,
    0,
    1
  );
}
export function removeCollaborator(key: RepoKey, actorId: Id): void {
  patchRepo(key, (r) => void (r.collaborators = r.collaborators?.filter((one) => one.actorId !== actorId)));
  noteAbout(actorId, `${playerName()} removed them from the repository ${key} on GitHub.`, -2, 1);
}

/** They have an account of their own there, and git on their computer is signed in with it. */
function signUp(actor: Actor): string {
  const { login } = personOf(actor);
  rememberActor({ ...actor, handles: { ...actor.handles, github: login } });
  const { tokens } = github.get();
  if (!tokens.some((token) => token.owner === login && !token.revoked && !isExpired(token)))
    handOver(actor.id, createToken({ owner: login, note: 'laptop', scopes: ['repo'] }));
  return login;
}

export const startCollaborators = (): Unsubscribe[] => [
  onTask('github.invited', async ({ key, actorId }, task) => {
    const repo = findRepo(key);
    const invitation = repo?.invites?.find((one) => one.actorId === actorId);
    const actor = getActor(actorId);
    if (!repo || !invitation || !actor) return;
    const name = fullNameOf(repo);
    try {
      const { actions = [], delayMs } = await converse({
        actorId,
        channel: 'email',
        transcript: [
          {
            from: 'player',
            at: invitation.at,
            text: `[Automatic mail from GitHub] ${playerName()} (${repo.owner}) has invited you to collaborate on the ${repo.private ? 'private' : 'public'} repository ${name}${repo.description ? `: ${repo.description}` : ''}. With the role "${ROLES[invitation.role].label}" you ${ROLES[invitation.role].can}. Accept or decline: https://github.com/${name}/invitations`
          }
        ],
        situation:
          'This is an invitation with two buttons, not a letter. They accept, decline, or leave it lying there, as they would in their own life with this person. A message is not needed.',
        abilities: [
          { id: 'accept_invitation', what: `press Accept and join ${name}`, run: () => 'Accepted.' },
          { id: 'decline_invitation', what: 'press Decline', run: () => 'Declined.' }
        ]
      });
      const did = actions.map(({ abilityId }) => abilityId);
      if (did.includes('accept_invitation'))
        schedule(
          'github.joined',
          { key, actorId },
          { in: Math.max(delayMs, MINUTE), key: `gh.invite:${key}:${actorId}` }
        );
      else if (did.includes('decline_invitation')) {
        withdraw(repo.key, actorId);
        tell({
          title: `${invitation.login} declined your invitation to ${name}`,
          repo: name,
          path: `/${name}/settings/collaborators`,
          kind: 'alert',
          reason: 'invitation'
        });
      }
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 7 * DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
  }),
  onTask('github.joined', ({ key, actorId }, { at }) => {
    const repo = findRepo(key);
    const invitation = repo?.invites?.find((one) => one.actorId === actorId);
    const actor = getActor(actorId);
    if (!repo || !invitation || !actor) return;
    const name = fullNameOf(repo);
    const login = signUp(actor);
    patchRepo(repo.key, (r) => {
      r.invites = r.invites?.filter((one) => one.actorId !== actorId);
      r.collaborators = [...(r.collaborators ?? []), { ...invitation, login, at }];
    });
    noteAbout(
      actorId,
      `Accepted the invitation of ${playerName()} to the repository ${name} on GitHub, as ${login} with the role "${ROLES[invitation.role].label}".`,
      1,
      2
    );
    bringNews(
      actorId,
      `They have accepted the invitation to ${name} on GitHub. git on this computer is signed in there with their own account ${login}.`
    );
    tell({
      title: `${login} accepted your invitation to ${name}`,
      repo: name,
      path: `/${name}/settings/collaborators`,
      kind: 'alert',
      reason: 'invitation',
      at
    });
    deliverEmail({
      from: { name: 'GitHub', email: 'noreply@github.com' },
      brand: 'github',
      subject: `[GitHub] ${login} accepted your invitation to ${name}`,
      text: `${actor.name} (@${login}) accepted your invitation to collaborate on ${name} with the role "${ROLES[invitation.role].label}".\n\nManage access: https://github.com/${name}/settings/collaborators`,
      category: 'updates',
      provenance: 'system',
      at
    });
  })
];
