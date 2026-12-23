import { HOUR } from '@/kernel/clock';
import type { Id, Ms, Provenance } from '@/contracts/common';

/** Everything the "For you" ranking looks at. Kept free of state so it can be tested and reasoned about. */
export interface Candidate {
  id: Id;
  authorId: Id;
  /** Whose repost brings it. */
  repostedBy?: Id;
  /** Whose post is shown inside it. */
  quoted?: Id;
  createdAt: Ms;
  provenance: Provenance;
  likes: number;
  reposts: number;
  replies: number;
  hasMedia: boolean;
  followed: boolean;
  /** 0..1, how much the player engages with this subject. */
  taste: number;
  /** 0..100, how well the author knows the player. */
  familiarity: number;
  boosted?: boolean;
  /** The one matter it is about, when that is something of the player's: their company, their own name. */
  matter?: string;
}

type Voices = Pick<Candidate, 'authorId' | 'repostedBy' | 'quoted'>;
export const voicesOf = ({ authorId, repostedBy, quoted }: Voices): Id[] =>
  [authorId, repostedBy, quoted].flatMap((id) => id ?? []);

const HALF_LIFE = 7;

export function scoreOf(c: Candidate, now: Ms): number {
  const hours = Math.max(0, (now - c.createdAt) / HOUR);
  const fresh = (1 + hours / HALF_LIFE) ** -1.4;
  const loud = Math.min(1, Math.log10(1 + c.likes + 2 * c.reposts + c.replies) / 5.5);
  const mine = (c.followed ? 0.5 : 0) + c.taste * 0.45 + Math.min(0.3, c.familiarity / 100);
  return fresh * (0.35 + 0.5 * loud + mine + (c.hasMedia ? 0.08 : 0) + (c.boosted ? 0.3 : 0));
}

/** Real voices and the people of this world alternate at roughly this rate when both have something to say. */
const INVENTED_SHARE = 0.4;
/** An ordinary person nobody follows is seen once on a page, not three times. */
const PAGE = 24;
/** Of ten posts in a row so many may be about the same matter, however many people talk about it. */
const SAME_MATTER = 3;

/**
 * Orders posts for reading: best first, never two in a row by one author, nobody more than twice within ten posts, an
 * ordinary person once on a page, no matter of the player's in more than three of ten, and a steady mix of mirrored
 * posts and people of this world. Reposting counts as speaking. When too few people have said something the list is
 * short: nobody gets to fill a timeline alone.
 */
export function rankFeed(
  candidates: Candidate[],
  options: { now: Ms; limit: number; previous?: Id[][] }
): Id[] {
  const { now, limit } = options;
  const byScore = (a: { score: number }, b: { score: number }): number => b.score - a.score;
  const scored = candidates.map((c) => ({ c, score: scoreOf(c, now) }));
  const real = scored.filter(({ c }) => c.provenance === 'mirrored').sort(byScore);
  const invented = scored.filter(({ c }) => c.provenance !== 'mirrored').sort(byScore);

  /** Who spoke in each of the last posts. */
  const recent = [...(options.previous ?? [])].slice(-PAGE);
  const matters: (string | undefined)[] = [];
  const isSmall = (c: Candidate): boolean => c.provenance === 'fictional' && !c.followed;
  const varied = (c: Candidate): boolean =>
    !(isSmall(c) && recent.some((voices) => voices.includes(c.authorId))) &&
    !(c.matter && matters.slice(-9).filter((one) => one === c.matter).length >= SAME_MATTER);
  const fits = (id: Id, most: number): boolean =>
    !recent.at(-1)?.includes(id) && recent.slice(-9).filter((voices) => voices.includes(id)).length < most;
  const takeFrom = (queue: typeof scored, most: number): Candidate | undefined => {
    const index = queue.findIndex(({ c }) => varied(c) && voicesOf(c).every((id) => fits(id, most)));
    return index < 0 ? undefined : queue.splice(index, 1)[0].c;
  };

  const out: Id[] = [];
  let credit = 0.3;
  while (out.length < limit) {
    credit += INVENTED_SHARE;
    const inventedTurn = credit >= 1 && invented.length > 0;
    const [first, second] = inventedTurn ? [invented, real] : [real, invented];
    const next = takeFrom(first, 2) ?? takeFrom(second, 2) ?? takeFrom(first, 3) ?? takeFrom(second, 3);
    if (!next) break;
    if (next.provenance !== 'mirrored') credit = Math.max(0, credit - 1);
    out.push(next.id);
    recent.push(voicesOf(next));
    matters.push(next.matter);
    if (recent.length > PAGE) recent.shift();
  }
  return out;
}

export interface ReplyCandidate {
  id: Id;
  authorId: Id;
  createdAt: Ms;
  likes: number;
  byThreadAuthor: boolean;
  byPlayer: boolean;
  followed: boolean;
  verified: boolean;
  disliked: boolean;
  limited: boolean;
}

/** "Relevant" order of replies: people you know and well-liked answers first, downvoted ones at the bottom. */
export function rankReplies(list: ReplyCandidate[], now: Ms): Id[] {
  const score = (r: ReplyCandidate): number =>
    Math.log2(2 + r.likes) +
    (r.byPlayer ? (now - r.createdAt < 10 * 60_000 ? 60 : 4) : 0) +
    (r.byThreadAuthor ? 3 : 0) +
    (r.followed ? 4 : 0) +
    (r.verified ? 0.8 : 0) -
    (r.disliked ? 12 : 0) -
    (r.limited ? 40 : 0) +
    1 / (1 + Math.max(0, now - r.createdAt) / HOUR);
  return [...list].sort((a, b) => score(b) - score(a) || a.createdAt - b.createdAt).map(({ id }) => id);
}
