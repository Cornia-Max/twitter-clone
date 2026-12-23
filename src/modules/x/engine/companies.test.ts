import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { accountsOf, currentAccount, switchAccount } from '@/world/accounts';
import { getActor, rememberActor } from '@/world/actors';
import { setHolding } from '@/world/holdings';
import { accountById, accountOfActor, findAccount, me, saveProfile, updateProfile } from './accounts';
import { companyAccount } from './companies';
import { importPosts, putPosts, storedPost, writtenPost } from './posts';
import { deletePost, editPost } from './publish';
import { social } from './service';
import { accounts } from './state';
import { closeTestWorld, openTestWorld, pass, profile, verdict, world } from './test-world';
import type { MirrorXPost } from '@/contracts/mirror';

const deep = profile({
  handle: 'deepseek_ai',
  id: '7',
  name: 'DeepSeek',
  bio: 'Unravel the mystery of AGI with curiosity.',
  followers: 1_000_000,
  following: 4,
  posts: 300,
  verified: 'blue'
});
const real: MirrorXPost = {
  id: '1900000000000000001',
  handle: 'deepseek_ai',
  name: 'DeepSeek',
  avatarUrl: '',
  text: 'DeepSeek-V4 is here.',
  createdAt: clock.now() - 20 * MINUTE,
  media: [],
  likes: 5000,
  reposts: 900,
  replies: 400,
  sourceUrl: 'https://x.com/deepseek_ai/status/1900000000000000001'
};
const settle = (): Promise<void> => pass(2000, 4);
/** Shares of DeepSeek change hands. */
async function own(share: number): Promise<string> {
  const { actorId } = saveProfile(deep);
  setHolding({
    companyId: actorId!,
    name: 'DeepSeek',
    share,
    costCents: 1,
    since: clock.now(),
    control: share > 0.5
  });
  await settle();
  return actorId!;
}

beforeEach(async () => {
  await openTestWorld();
  vi.spyOn(mirror, 'xProfile').mockImplementation(async (handle) =>
    handle.toLowerCase() === 'deepseek_ai' ? deep : null
  );
});
afterEach(closeTestWorld);

it('hands over the account of a bought company, next to the own one', async () => {
  const personal = me()!;
  const id = await own(0.8);
  const account = companyAccount(id)!;
  expect(account).toMatchObject({
    handle: 'deepseek_ai',
    companyId: id,
    isPlayer: true,
    followers: 1_000_000
  });
  expect(accountsOf('x').map((a) => a.username)).toEqual(['alex_builds', 'deepseek_ai']);
  // Nothing opens by itself.
  expect(me()?.id).toBe(personal.id);
  // Whatever is said in the name of the company comes from this account, not from a second one.
  expect(accountOfActor(getActor(id)!).id).toBe(account.id);
});

it('posts as the company, marked as a simulation, and the crowd knows who that is', async () => {
  const id = await own(0.8);
  let asked = '';
  world.answer = (request) => {
    if (request.task === 'x.judge') asked = request.prompt;
    return verdict({ quality: 8, hook: 8 });
  };
  const post = social.createPost({ text: 'We are lowering our prices today.' }, companyAccount(id)!.id);
  expect(post.provenance).toBe('simulated');
  await pass(5 * MINUTE);
  expect(asked).toContain('the official account of DeepSeek, a company the player runs');
  // Everybody has heard of it: some believe in it, nobody wants to see proof.
  expect(asked).toContain('Everybody here knows DeepSeek and takes for granted: what it makes');
  expect(asked).toMatch(
    /; FAN of DeepSeek, (jubilant|grateful|scheming|veteran|jesting|eager|on guard|ribbing) \(if this is bad news: [a-z ]+\); now: /
  );
  expect(asked).toMatch(/At least \d+ of them (?:is by a FAN|are by FANS)/);
  expect(social.post(post.id)!.metrics.views).toBeGreaterThan(1000);
  expect(accountById(post.authorId)!.posts).toBe(301);
});

it('keeps what the player changed when the real profile is read again', async () => {
  const id = await own(0.8);
  const account = companyAccount(id)!;
  updateProfile({ bio: 'Now part of Tidepool.' }, account.id);
  saveProfile({ ...deep, followers: 1_000_500, bio: 'Something else' });
  expect(companyAccount(id)).toMatchObject({
    bio: 'Now part of Tidepool.',
    followers: 1_000_500,
    following: 4,
    isPlayer: true
  });
});

it('never changes the words of the real company', async () => {
  await own(0.8);
  importPosts([real]);
  switchAccount(findAccount('deepseek_ai')!.id);
  expect(editPost(real.id, 'We are closing down.')).toMatchObject({ ok: false });
  expect(storedPost(real.id)!.text).toBe(real.text);
  deletePost(real.id);
  importPosts([real]);
  expect(storedPost(real.id)!.status).toBe('deleted');
});

it('collects what people write to the company', async () => {
  const id = await own(0.8);
  const account = companyAccount(id)!;
  importPosts([real]);
  const somebody = accountOfActor(
    rememberActor({
      ...getActor(id)!,
      id: 'p_ana',
      kind: 'persona',
      real: false,
      name: 'Ana',
      handles: { x: 'ana_b' }
    })
  );
  const at = clock.now() - 1000;
  putPosts([
    writtenPost({ author: somebody, text: 'Finally.', at, replyTo: storedPost(real.id) }),
    writtenPost({ author: somebody, text: 'Hey @DeepSeek_AI, when is the next one?', at: at + 1 }),
    writtenPost({ author: somebody, text: 'Lunch.', at: at + 2 })
  ]);
  expect(social.mentionsOf(account.id).map((p) => p.text)).toEqual([
    'Hey @DeepSeek_AI, when is the next one?',
    'Finally.'
  ]);
  expect(social.repliesTo(real.id)).toHaveLength(1);
});

it('is gone with the company', async () => {
  const id = await own(0.8);
  const account = companyAccount(id)!;
  switchAccount(account.id);
  expect(me()?.handle).toBe('deepseek_ai');
  await own(0);
  expect(companyAccount(id)).toBeUndefined();
  expect(currentAccount('x')?.username).toBe('alex_builds');
  expect(accountById(account.id)?.isPlayer).toBeUndefined();
  expect(accountOfActor(getActor(id)!).id).toBe(account.id);
});

it('lets the founder name the account of their own company', async () => {
  const personal = me()!;
  expect(companyAccount('co:one')).toBeUndefined();
  expect(companyAccount('co:one', personal.id)?.handle).toBe('alex_builds');
  // One account speaks for one company.
  expect(companyAccount('co:two', personal.id)).toBeUndefined();
  expect(social.createPost({ text: 'We are open.' }, personal.id).provenance).toBe('player');
  expect(companyAccount('co:one', null)).toBeUndefined();
  expect(me()?.isPlayer).toBe(true);
});

it('waits until X answers', async () => {
  const { actorId, id } = saveProfile(deep);
  // Only the actor is known, as for a company bought by mail.
  accounts.set((s) => void delete s.byId[id]);
  let open = false;
  vi.mocked(mirror.xProfile).mockImplementation(async () => (open ? deep : null));
  setHolding({ companyId: actorId!, name: 'DeepSeek', share: 1, costCents: 1, since: 0, control: true });
  await settle();
  expect(companyAccount(actorId!)).toBeUndefined();
  open = true;
  await pass(20 * MINUTE, 10);
  expect(companyAccount(actorId!)?.handle).toBe('deepseek_ai');
});

it('is found again after a restart, also when the company went meanwhile', async () => {
  const id = await own(0.8);
  bus.clear();
  setHolding({ companyId: id, name: 'DeepSeek', share: 0, costCents: 0, since: 0, control: false });
  expect(companyAccount(id)).toBeDefined();
  const { startCompanies } = await import('./companies');
  startCompanies();
  await settle();
  expect(companyAccount(id)).toBeUndefined();
});
