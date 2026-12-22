import { describe, expect, it } from 'vitest';
import { badgeOf, firstUnread, mentions, shouldNotify, startsGroup } from './unread';
import type { Message, NotifySettings } from './types';

const message = (at: number, authorId: string, text = 'hi', more: Partial<Message> = {}): Message => ({
  id: `m${at}`,
  channelId: 'c',
  authorId,
  at,
  kind: 'text',
  text,
  provenance: 'fictional',
  ...more
});
const me = { id: 'me', roleIds: ['r1'] };

describe('unread', () => {
  const list = [message(1, 'a'), message(2, 'me'), message(3, 'a'), message(4, 'me'), message(5, 'b')];
  it('finds the first message of others after the read marker', () => {
    expect(firstUnread(list, 1, 'me')).toBe(2);
    expect(firstUnread(list, 3, 'me')).toBe(4);
    expect(firstUnread(list, 5, 'me')).toBe(-1);
    expect(firstUnread([message(9, 'me')], 0, 'me')).toBe(-1);
  });
  it('counts mentions, and every message in direct messages', () => {
    const pings = [
      message(1, 'a', '<@me>'),
      message(2, 'a', '<@&r1>'),
      message(3, 'a'),
      message(4, 'a', '@here')
    ];
    expect(badgeOf(pings, 0, me)).toEqual({ unread: true, mentions: 3 });
    expect(badgeOf(pings, 0, me, { suppressEveryone: true, suppressRoles: true }).mentions).toBe(1);
    expect(badgeOf(pings, 3, me, { everyMessage: true }).mentions).toBe(1);
    expect(badgeOf(pings, 4, me)).toEqual({ unread: false, mentions: 0 });
  });
  it('counts a reply that pings, not one with the ping switched off', () => {
    const mine = message(1, 'me');
    const reply = message(2, 'a', 'ok', { replyToId: 'm1', pingReply: true });
    expect(badgeOf([mine, reply], 1, me).mentions).toBe(1);
    expect(badgeOf([mine, { ...reply, pingReply: false }], 1, me).mentions).toBe(0);
    expect(mentions(message(1, 'me', '<@me>'), me)).toBe(false);
  });
});

describe('notifications', () => {
  const base = { reader: me, channelIds: ['c'], now: 1000 };
  const ping = message(1, 'a', 'yo <@me>');
  const plain = message(1, 'a');
  it('follows the level: channel, then server, then its default', () => {
    expect(shouldNotify({ ...base, message: plain, fallback: 'mentions' })).toBe(false);
    expect(shouldNotify({ ...base, message: ping, fallback: 'mentions' })).toBe(true);
    const all: NotifySettings = { level: 'nothing', channels: { c: { level: 'all' } } };
    expect(shouldNotify({ ...base, message: plain, fallback: 'mentions', settings: all })).toBe(true);
    expect(shouldNotify({ ...base, message: ping, fallback: 'all', settings: { level: 'nothing' } })).toBe(
      false
    );
  });
  it('stays quiet while muted and starts again afterwards', () => {
    const muted: NotifySettings = { mutedUntil: 2000 };
    expect(shouldNotify({ ...base, message: ping, fallback: 'all', settings: muted })).toBe(false);
    expect(shouldNotify({ ...base, now: 2000, message: ping, fallback: 'all', settings: muted })).toBe(true);
  });
});

it('groups messages of one author within seven minutes', () => {
  const day = new Date(2026, 5, 1, 12).getTime();
  const first = message(day, 'a');
  expect(startsGroup(first, undefined)).toBe(true);
  expect(startsGroup(message(day + 6 * 60_000, 'a'), first)).toBe(false);
  expect(startsGroup(message(day + 8 * 60_000, 'a'), first)).toBe(true);
  expect(startsGroup(message(day + 1000, 'b'), first)).toBe(true);
  expect(startsGroup(message(day + 1000, 'a', 'x', { replyToId: 'm' }), first)).toBe(true);
});
