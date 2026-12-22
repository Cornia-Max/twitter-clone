import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { metricsAt } from './metrics';
import { systemNote } from './notify';
import { patchPost, storedPost } from './posts';
import { isMine, isOut } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { ActResult, XPost } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.note': { postId: Id; text: string; needed: number };
    'x.note.rate': { postId: Id; needed: number };
  }
}

/** Views after which contributors come across a post. */
const SEEN = 3000;

type Note = NonNullable<XPost['communityNote']>;

/** Contributors who usually disagree have to agree before a note is shown to everybody. */
export function noteStatus(note: Pick<Note, 'helpful' | 'notHelpful'>): Note['status'] {
  const total = note.helpful + note.notHelpful;
  if (total < 8) return 'proposed';
  const share = note.helpful / total;
  return share >= 0.68 ? 'shown' : share < 0.42 ? 'rejected' : 'proposed';
}

function propose(postId: Id, text: string, needed: number, at: number): void {
  patchPost(postId, (p) => {
    p.communityNote = { text: text.trim().slice(0, 500), helpful: 0, notHelpful: 0, status: 'proposed' };
  });
  schedule(
    'x.note.rate',
    { postId, needed },
    { at: at + chaos.float(0.6, 5) * HOUR, key: `x.note:${postId}` }
  );
}

/** Notes only appear on what this world wrote. A real post is shown exactly as it is. */
export function proposeNote(postId: Id, text: string): ActResult {
  const post = storedPost(postId);
  if (!post || post.provenance === 'mirrored')
    return { ok: false, message: 'Notes can’t be added to this post.' };
  if (post.communityNote && post.communityNote.status !== 'rejected')
    return { ok: false, message: 'Somebody already proposed a note on this post.' };
  if (text.trim().length < 20) return { ok: false, message: 'Explain the missing context and add a source.' };
  propose(postId, text, /https?:\/\//.test(text) ? 0.55 : 0.25, clock.now());
  return { ok: true };
}

export function rateNote(postId: Id, helpful: boolean): void {
  patchPost(postId, (p) => {
    if (!p.communityNote) return;
    p.communityNote[helpful ? 'helpful' : 'notHelpful']++;
    p.communityNote.status = noteStatus(p.communityNote);
  });
}

export const startNotes = (): Unsubscribe[] => [
  onTask('x.note', ({ postId, text, needed }, task) => {
    const post = storedPost(postId);
    if (!isOut(post) || post.communityNote?.status === 'shown') return;
    if (metricsAt(post.metrics, post.waves, task.at).views > SEEN)
      return propose(postId, text, needed, task.at);
    if (task.at - post.createdAt < 3 * DAY) return { retryIn: 3 * HOUR };
  }),
  onTask('x.note.rate', ({ postId, needed }, task) => {
    const post = storedPost(postId);
    if (!isOut(post) || post.communityNote?.status !== 'proposed') return;
    const { views } = metricsAt(post.metrics, post.waves, task.at);
    const raters = Math.min(400, Math.round(views / chaos.float(300, 1200)));
    const helpful = Math.round(raters * Math.min(0.96, needed * chaos.float(0.85, 1.25)));
    patchPost(postId, (p) => {
      if (!p.communityNote) return;
      p.communityNote.helpful += helpful;
      p.communityNote.notHelpful += raters - helpful;
      p.communityNote.status = noteStatus(p.communityNote);
    });
    const now = storedPost(postId)?.communityNote?.status;
    if (now === 'shown' && isMine(post.authorId))
      systemNote(
        post.authorId,
        'community_note',
        'A Community Note was added to your post.',
        postId,
        task.at
      );
    else if (now === 'proposed' && raters > 3 && task.at - post.createdAt < 48 * HOUR)
      schedule(
        'x.note.rate',
        { postId, needed },
        { at: task.at + 3 * HOUR + chaos.float(0, 90) * MINUTE, key: `x.note:${postId}` }
      );
  })
];
