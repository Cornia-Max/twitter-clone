import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getHub } from '../data/client';
import { freeName } from './account';
import { usernameProblem } from './names';

vi.mock('../data/client', async (original) => ({
  ...(await original<typeof import('../data/client')>()),
  getHub: vi.fn()
}));

/** The real Hub knows these people, and nobody else. */
const real = (...names: string[]): void =>
  void vi
    .mocked(getHub)
    .mockImplementation(async (path: string) =>
      names.some((name) => path === `/api/users/${name}/overview`)
        ? ({ data: { user: name(path) }, error: null } as never)
        : ({ data: null, error: null } as never)
    );
const name = (path: string): string => path.split('/')[3];

describe('the user name the sign-up suggests', () => {
  beforeEach(() => real());

  it('is the own name while nobody has it', async () => {
    expect(await freeName('Alex Rivera')).toBe('Alex-Rivera');
  });

  it('is one close to it when somebody on the real Hub has the name already', async () => {
    real('Alex-Rivera', 'alexrivera');
    const found = await freeName('Alex Rivera');
    expect(found).toBe('Alex-Rivera-ai');
    expect(usernameProblem(found)).toBeNull();
  });

  it('never breaks the rules of the Hub, whatever somebody is called', async () => {
    for (const person of ['Dr. Ana  María O’Neill', 'J.', '__x__', 'A'.repeat(80)]) {
      const found = await freeName(person);
      expect(usernameProblem(found), `${person} -> ${found}`).toBeNull();
    }
    expect(await freeName('李雷')).toBe('');
  });
});
