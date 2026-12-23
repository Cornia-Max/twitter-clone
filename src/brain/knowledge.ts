import type { BrainRequest } from './index';

/**
 * Claude remembers the world up to the day its training ended. What is newer has to be handed over with the question, or
 * the characters deny that it exists. Whoever keeps such facts adds a source here: it gets the words of a request and
 * returns the lines somebody would need to talk about them, '' when they are about something else.
 */
type Source = (words: string) => string;
const sources = new Map<string, Source>();

export function contributeKnowledge(id: string, find: Source): void {
  sources.set(id, find);
}

/** What was said last counts most, so it comes first. */
const wordsOf = ({ prompt, history }: BrainRequest): string =>
  [prompt, ...(history ?? []).slice(-4).map(({ content }) => content)].join('\n');

/** The last look at every request, also at those that are told nothing: see src/world/story/door.ts. */
const looks = new Map<string, (request: BrainRequest) => BrainRequest>();
export const onTheWayOut = (look: (request: BrainRequest) => BrainRequest, id = 'story'): void =>
  void looks.set(id, look);

/** The request with what Claude may not know about it. */
export function informed(given: BrainRequest): BrainRequest {
  const request = [...looks.values()].reduce((so, look) => look(so), given);
  if (request.uninformed) return request;
  const words = wordsOf(request);
  const lines = [...sources].flatMap(([id, find]) => {
    try {
      return find(words) || [];
    } catch (error) {
      console.error(`[knowledge] ${id}`, error);
      return [];
    }
  });
  if (!lines.length) return request;
  const facts = `<newer_than_your_memory>\nPublic facts, looked up today. They count even where your own memory says otherwise or knows nothing. Whatever stands here exists and is out: nobody calls it a rumour, unconfirmed or made up, or waits for proof of it. When somebody asks whether it is real, what it costs or how it does, at least one of those who answer knows and says it from these lines instead of sending them to look it up.\n${lines.join('\n')}\n</newer_than_your_memory>`;
  return { ...request, prompt: `${facts}\n${request.prompt}` };
}
