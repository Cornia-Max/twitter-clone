import { afterEach, expect, it, vi } from 'vitest';
import { mirror } from '@/mirror';
import { readInvite, realServers, searchReal } from './real';

afterEach(() => vi.restoreAllMocks());

it('takes name, picture and numbers of a real server from its public invite', async () => {
  const body = JSON.stringify({
    guild: { id: '7', name: 'Python', icon: 'abc', splash: null, description: 'A language' },
    approximate_member_count: 428_747,
    approximate_presence_count: 42_070
  });
  const raw = vi.spyOn(mirror, 'raw').mockResolvedValue({ body } as never);
  await readInvite('python');
  const { byCode } = realServers.get();
  expect(searchReal(byCode, 'language', 'Education')).toMatchObject([
    { code: 'python', name: 'Python', members: 428_747, online: 42_070 }
  ]);
  expect(searchReal(byCode, '', 'Gaming')).toEqual([]);
  raw.mockResolvedValue({ body: '{"message":"Unknown Invite","code":10006}' } as never);
  expect(await readInvite('openai')).toBeNull();
  expect(searchReal(realServers.get().byCode, '')).toHaveLength(1);
});
