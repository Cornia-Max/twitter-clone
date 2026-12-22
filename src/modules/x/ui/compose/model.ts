import { useState } from 'react';
import { createSlice } from '@/kernel/slice';
import { newId } from '@/kernel/ids';
import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import {
  checkPost,
  createPost,
  createThread,
  deleteDraft,
  lengthLimit,
  postLength,
  saveDraft,
  unschedule,
  useMyId,
  XError
} from '../../engine';
import type { Id, MediaItem, Ms } from '@/contracts/common';
import type { NewXPost, XPost } from '../../engine';

export interface PollDraft {
  options: string[];
  days: number;
  hours: number;
  minutes: number;
}
/** One post of the thread being written. */
export interface Segment {
  key: string;
  text: string;
  media: MediaItem[];
  poll?: PollDraft;
}
export type Audience = XPost['whoCanReply'];

/** The other posts of an unsent thread; the engine's drafts hold the first. */
const threads = createSlice('x.draftThreads', () => ({ rest: {} as Record<Id, NewXPost[]> }));
export const threadLength = (draftId: Id): number => 1 + (threads.get().rest[draftId]?.length ?? 0);

export const MAX_MEDIA = 4;
export const emptySegment = (text = ''): Segment => ({ key: newId('seg'), text, media: [] });
export const pollLength = ({ days, hours, minutes }: PollDraft): Ms =>
  days * DAY + hours * HOUR + minutes * MINUTE;
export const isEmpty = ({ text, media, poll }: Segment): boolean =>
  !text.trim() && !media.length && !poll?.options.some((option) => option.trim());

const toInput = ({ text, media, poll }: Segment): NewXPost => ({
  text,
  media: media.length ? media : undefined,
  poll: poll && { options: poll.options, durationMs: pollLength(poll) }
});
function toSegment({ text, media, poll }: NewXPost): Segment {
  const minutes = Math.round((poll?.durationMs ?? 0) / MINUTE);
  return {
    key: newId('seg'),
    text,
    media: media ?? [],
    poll: poll && {
      options: poll.options,
      days: Math.floor(minutes / 1440),
      hours: Math.floor((minutes % 1440) / 60),
      minutes: minutes % 60
    }
  };
}

export interface ComposerOptions {
  replyTo?: Id;
  quote?: Id;
  draft?: { id: Id; input: NewXPost };
  text?: string;
  media?: MediaItem[];
  /** Posts into this Community. */
  communityId?: Id;
}

export interface Composer {
  segments: Segment[];
  active: number;
  setActive: (index: number) => void;
  change: (index: number, patch: Partial<Segment>) => void;
  /** Reads the newest state, for files that arrive later. */
  addMedia: (index: number, items: MediaItem[]) => void;
  addSegment: () => void;
  removeSegment: (index: number) => void;
  audience: Audience;
  setAudience: (audience: Audience) => void;
  scheduledFor?: Ms;
  setSchedule: (at: Ms | undefined) => void;
  replyTo?: Id;
  quote?: Id;
  dirty: boolean;
  ready: boolean;
  /** Publishes, or throws the engine's XError with X's words. Returns nothing for a scheduled post. */
  send: () => XPost[];
  keep: () => void;
  reset: () => void;
}

/** Everything a composer remembers until the post is sent. */
export function useComposer(options: ComposerOptions = {}): Composer {
  const me = useMyId();
  const { replyTo = options.draft?.input.replyToId, quote = options.draft?.input.quoteId, draft } = options;
  const [segments, setSegments] = useState<Segment[]>(() =>
    draft
      ? [draft.input, ...(threads.get().rest[draft.id] ?? [])].map(toSegment)
      : [{ ...emptySegment(options.text), media: options.media ?? [] }]
  );
  const [active, setActive] = useState(0);
  const [audience, setAudience] = useState<Audience>(draft?.input.whoCanReply ?? 'everyone');
  const [scheduledFor, setSchedule] = useState<Ms | undefined>(draft?.input.scheduledFor);
  const limit = lengthLimit(me);
  const dirty = segments.some((segment) => !isEmpty(segment));

  const change = (index: number, patch: Partial<Segment>): void =>
    setSegments((all) => all.map((segment, i) => (i === index ? { ...segment, ...patch } : segment)));
  const reset = (): void => {
    setSegments([emptySegment()]);
    setActive(0);
    setAudience('everyone');
    setSchedule(undefined);
  };
  const forget = (): void => {
    if (!draft) return;
    deleteDraft(draft.id);
    unschedule(draft.id);
    threads.set((s) => void delete s.rest[draft.id]);
  };
  const inputs = (): NewXPost[] =>
    segments
      .filter((segment, i) => !isEmpty(segment) || (i === 0 && quote))
      .map((segment, i) => ({
        ...toInput(segment),
        ...(i === 0 && { replyToId: replyTo, quoteId: quote, whoCanReply: replyTo ? undefined : audience }),
        communityId: options.communityId
      }));

  return {
    segments,
    active: Math.min(active, segments.length - 1),
    setActive,
    change,
    addMedia: (index, items) =>
      setSegments((all) =>
        all.map((segment, i) =>
          i === index ? { ...segment, media: [...segment.media, ...items].slice(0, MAX_MEDIA) } : segment
        )
      ),
    addSegment: () => {
      setSegments((all) => [...all.slice(0, active + 1), emptySegment(), ...all.slice(active + 1)]);
      setActive(active + 1);
    },
    removeSegment: (index) => {
      setSegments((all) => all.filter((_, i) => i !== index));
      setActive(Math.max(0, index - 1));
    },
    audience,
    setAudience,
    scheduledFor,
    setSchedule,
    replyTo,
    quote,
    dirty,
    ready:
      (dirty || !!quote) &&
      segments.every(
        (segment, i) =>
          postLength(segment.text) <= limit &&
          (!segment.poll || segment.poll.options.filter((option) => option.trim()).length >= 2) &&
          (!segment.poll || !!segment.text.trim()) &&
          (segments.length === 1 || !isEmpty(segment) || (i === 0 && !!quote))
      ),
    send: () => {
      const posts = inputs();
      if (scheduledFor) {
        createPost({ ...posts[0], scheduledFor });
        forget();
        return [];
      }
      // A thread is refused as a whole, not after half of it is out.
      for (const post of posts.slice(1)) {
        const allowed = checkPost(post);
        if (!allowed.ok) throw new XError(allowed.message);
      }
      const sent = createThread(posts);
      forget();
      return sent;
    },
    keep: () => {
      const [first, ...rest] = inputs();
      if (!first) return;
      if (draft) unschedule(draft.id);
      const id = saveDraft(first, draft?.id);
      threads.set((s) => {
        if (rest.length) s.rest[id] = rest;
        else delete s.rest[id];
      });
    },
    reset
  };
}

/** Where the part begins that no longer fits, for marking it; undefined while everything fits. */
export function overflowAt(text: string, limit: number): number | undefined {
  if (postLength(text) <= limit) return undefined;
  let [low, high] = [0, text.length];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (postLength(text.slice(0, middle)) <= limit) low = middle;
    else high = middle - 1;
  }
  return /[\ud800-\udbff]/.test(text[low - 1] ?? '') ? low - 1 : low;
}
