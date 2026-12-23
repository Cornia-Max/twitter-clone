import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pendingTasks } from '@/kernel/scheduler';
import { getActor } from '@/world/actors';
import { startTalk, comment, fill, isOwn, numberIn, removeComment, talk, videoRef, vote } from './talk';
import { changeVideo } from './changed';
import { youtube } from './videos';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', async (original) => ({
  ...(await original<object>()),
  brain: { json },
  brainAvailable: () => true
}));

const ID = 'aircAruvnKk';
const ref = videoRef(ID);
const someone = {
  name: 'Dana Whitlock',
  handle: 'dwhit',
  city: 'Ohio',
  work: 'nurse',
  voice: 'dry',
  picture: 'none'
};

describe('comments of this world', () => {
  beforeEach(() => {
    json.mockReset();
    talk.set((s) => void (s.byRef = {}));
    youtube.set(
      (s) =>
        void (s.videos[ID] = {
          id: ID,
          title: 'But what is a neural network?',
          channel: '3Blue1Brown',
          channelPath: '/@3blue1brown',
          text: ''
        })
    );
    startTalk();
  });

  it('is written once, in the past, with answers under what they answer', async () => {
    json.mockResolvedValue({
      comments: [
        {
          who: 'n2',
          ...someone,
          name: 'Ray Ito',
          handle: 'rayito',
          text: 'no it is not',
          to: 'n1',
          share: 1,
          early: 1
        },
        { who: 'n1', ...someone, text: 'this is just matrices', to: 'none', share: 40, early: 0.4 }
      ]
    });
    expect(await Promise.all([fill(ref), fill(ref)])).toEqual([null, null]);
    expect(await fill(ref)).toBeNull();
    expect(json).toHaveBeenCalledTimes(1);
    const [head, answer] = talk.get().byRef[ref].comments;
    expect(answer.to).toBe(head.id);
    expect(answer.at).toBeGreaterThan(head.at);
    expect(answer.at).toBeLessThanOrEqual(Date.now() + 1000);
    expect(getActor(head.actorId!)?.name).toBe('Dana Whitlock');
  });

  it('brings people to what the player writes, and takes it away with its answers', () => {
    const said = comment(ref, ' first ')!;
    expect(said).toMatchObject({ text: 'first' });
    expect(said.owner).toBeUndefined();
    expect(isOwn(ref)).toBe(false);
    expect(
      pendingTasks('buzz.round').some(({ payload }) => payload.why === 'said' && payload.to === said.id)
    ).toBe(true);
    comment(ref, 'second', said.id);
    vote(ref, said.id, 'up');
    vote(ref, said.id, 'down');
    expect(talk.get().byRef[ref].comments[0]).toMatchObject({ likes: 0, mine: 'down' });
    removeComment(ref, said.id);
    expect(talk.get().byRef[ref].comments).toEqual([]);
  });

  it('is closed where the channel turned comments off', () => {
    changeVideo(ID, { commentsOff: true });
    expect(comment(ref, 'hello')).toBeNull();
    changeVideo(ID, { commentsOff: false });
  });

  it('reads the numbers of a channel', () => {
    expect(numberIn('2.5M')).toBe(2_500_000);
    expect(numberIn('12,345')).toBe(12_345);
    expect(numberIn()).toBe(0);
  });
});
