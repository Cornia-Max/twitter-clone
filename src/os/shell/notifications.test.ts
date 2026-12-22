import { expect, it } from 'vitest';
import { groupNotifications } from './notifications';
import type { OsNotification } from '@/contracts/comms';

const n = (id: string, appId: string, at: number, extra: Partial<OsNotification> = {}): OsNotification => ({
  id,
  appId,
  title: id,
  body: '',
  at,
  read: false,
  ...extra
});

it('groups by app, newest first, silent and muted ones last, read ones gone', () => {
  const groups = groupNotifications(
    [
      n('a', 'x', 5),
      n('b', 'gmail', 9),
      n('c', 'x', 7),
      n('d', 'files', 20, { silent: true }),
      n('e', 'x', 1, { read: true })
    ],
    []
  );
  expect(groups.map((g) => g.appId)).toEqual(['gmail', 'x', 'files']);
  expect(groups[1].items.map((i) => i.id)).toEqual(['c', 'a']);
  expect(groupNotifications([n('a', 'x', 9), n('b', 'gmail', 1)], ['x'])[0].appId).toBe('gmail');
});

it('keeps the conversations of a chat app apart and the news of any other app together', () => {
  const [messages, gmail] = groupNotifications(
    [
      n('a', 'messages', 9, { group: 'sms:1' }),
      n('b', 'messages', 8, { group: 'sms:2' }),
      n('c', 'messages', 7, { group: 'sms:1' }),
      n('d', 'gmail', 6, { group: 'mail:1' }),
      n('e', 'gmail', 5, { group: 'mail:2' })
    ],
    []
  );
  expect(messages.cards.map(({ items }) => items.map(({ id }) => id))).toEqual([['a', 'c'], ['b']]);
  expect(gmail.cards.map(({ items }) => items.map(({ id }) => id))).toEqual([['d', 'e']]);
});
