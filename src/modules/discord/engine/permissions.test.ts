import { describe, expect, it } from 'vitest';
import { canModerate, permissionsIn, rankOf } from './permissions';
import type { Member, Role } from './types';
import type { Permission } from './permissions';

const role = (id: string, permissions: Permission[]): Role => ({
  id,
  name: id,
  color: null,
  permissions,
  hoist: false,
  mentionable: false
});
const member = (...roleIds: string[]): Member => ({ roleIds, joinedAt: 0 });

const server = {
  id: 'everyone',
  ownerId: 'owner',
  roles: [
    role('admin', ['administrator']),
    role('mod', ['kick', 'manage_messages']),
    role('muted', []),
    role('everyone', ['view', 'send', 'history'])
  ],
  members: {
    owner: member(),
    boss: member('admin'),
    mod: member('mod'),
    mod2: member('mod'),
    quiet: member('muted'),
    ann: member()
  } as Record<string, Member>
};
const channel = (overwrites: { id: string; allow?: Permission[]; deny?: Permission[] }[]) => ({
  overwrites: overwrites.map(({ id, allow = [], deny = [] }) => ({ id, allow, deny }))
});

describe('permissions', () => {
  it('adds up roles; owner and administrators can do everything', () => {
    expect([...permissionsIn(server, 'ann')]).toEqual(['view', 'send', 'history']);
    expect(permissionsIn(server, 'mod').has('kick')).toBe(true);
    const hidden = channel([{ id: 'everyone', deny: ['view'] }]);
    expect(permissionsIn(server, 'owner', hidden).has('view')).toBe(true);
    expect(permissionsIn(server, 'boss', hidden).has('ban')).toBe(true);
  });

  it('applies overwrites for everyone, then roles, then the member', () => {
    const readOnly = channel([
      { id: 'everyone', deny: ['send'] },
      { id: 'mod', allow: ['send'] },
      { id: 'mod2', deny: ['send'] }
    ]);
    expect(permissionsIn(server, 'ann', readOnly).has('send')).toBe(false);
    expect(permissionsIn(server, 'mod', readOnly).has('send')).toBe(true);
    expect(permissionsIn(server, 'mod2', readOnly).has('send')).toBe(false);
  });

  it('lets an allow of one role beat the deny of another', () => {
    const both = { ...server, members: { x: member('mod', 'muted') } };
    const mixed = channel([
      { id: 'muted', deny: ['send'] },
      { id: 'mod', allow: ['send'] }
    ]);
    expect(permissionsIn(both, 'x', mixed).has('send')).toBe(true);
  });

  it('gives nothing in a channel one cannot see', () => {
    expect(permissionsIn(server, 'ann', channel([{ id: 'everyone', deny: ['view'] }])).size).toBe(0);
  });

  it('leaves only reading during a time out', () => {
    const timed = { ...server, members: { ann: { ...member('mod'), timeoutUntil: 100 } } };
    expect([...permissionsIn(timed, 'ann', undefined, 50)]).toEqual(['view', 'history']);
    expect(permissionsIn(timed, 'ann', undefined, 100).has('send')).toBe(true);
  });

  it('moderates only downwards', () => {
    expect(rankOf(server, 'boss')).toBeGreaterThan(rankOf(server, 'mod'));
    expect(canModerate(server, 'mod', 'ann', 'kick')).toBe(true);
    expect(canModerate(server, 'mod', 'mod2', 'kick')).toBe(false);
    expect(canModerate(server, 'mod', 'owner', 'kick')).toBe(false);
    expect(canModerate(server, 'mod', 'ann', 'ban')).toBe(false);
    expect(canModerate(server, 'owner', 'owner', 'ban')).toBe(false);
  });
});
