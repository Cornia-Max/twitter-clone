import { describe, expect, it } from 'vitest';
import { nextOf, routeOf } from './routes';

describe('routeOf', () => {
  it('knows the links other apps use', () => {
    expect(routeOf('/channels/@me/actor/a:1')).toEqual({ at: 'actor', actorId: 'a:1' });
    expect(routeOf('/channels/srv/ch/msg')).toEqual({
      at: 'server',
      serverId: 'srv',
      channelId: 'ch',
      messageId: 'msg'
    });
    expect(routeOf('/channels/@me/dm_1')).toEqual({ at: 'dm', channelId: 'dm_1', messageId: undefined });
    expect(routeOf('/channels/@me/friends/pending')).toEqual({ at: 'friends', tab: 'pending' });
    expect(routeOf('/invite/abc?x=1')).toEqual({ at: 'invite', code: 'abc' });
    expect(routeOf('/abc', 'discord.gg')).toEqual({ at: 'invite', code: 'abc' });
    expect(routeOf('/channels/s1/c1', 'discord.gg')).toMatchObject({ at: 'server', serverId: 's1' });
    expect(routeOf('/invite/abc?accept=1', 'discord.gg')).toEqual({ at: 'invite', code: 'abc' });
  });
  it('survives nonsense', () => {
    expect(routeOf('/%E0%A4%A')).toEqual({ at: 'home' });
    expect(routeOf('')).toEqual({ at: 'home' });
  });
});
describe('nextOf', () => {
  it('only leads to places inside Discord', () => {
    expect(nextOf('/login?next=%2Finvite%2Fabc')).toBe('/invite/abc');
    expect(nextOf('/login?next=https%3A%2F%2Fevil.example')).toBeNull();
    expect(nextOf('/login?next=%2F%2Fevil.example')).toBeNull();
  });
});
