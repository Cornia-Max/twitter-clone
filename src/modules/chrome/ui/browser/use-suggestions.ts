import { useEffect, useMemo, useState } from 'react';
import { clock } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { isOnline } from '@/os/api';
import { library } from '../../engine/browser';
import { suggest } from '../../engine/suggest';
import { answerFor, showNumber } from '../../search/answers';
import type { Suggestion } from '../../engine/suggest';

const quickAnswer = (text: string): { text: string } | undefined => {
  const answer = answerFor(text);
  if (answer?.kind === 'calc') return { text: `= ${showNumber(answer.value)}` };
  if (answer?.kind === 'unit')
    return { text: `= ${showNumber(Number(answer.value.toPrecision(6)))} ${answer.to.name.toLowerCase()}` };
  return undefined;
};

/** Completions of a half-typed search; the last ones stay until the next arrive. */
export function useCompletions(text: string): string[] {
  const [found, setFound] = useState<{ for: string; list: string[] }>({ for: '', list: [] });
  const typed = text.trim();
  useEffect(() => {
    if (!typed || /^https?:/i.test(typed) || !isOnline()) return;
    let current = true;
    const timer = setTimeout(() => {
      mirror.suggest(typed).then(
        (list) => current && setFound({ for: typed, list }),
        () => undefined
      );
    }, 110);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [typed]);
  if (!typed) return [];
  const low = typed.toLowerCase();
  return found.for === typed ? found.list : found.list.filter((one) => one.toLowerCase().startsWith(low));
}

export function useSuggestions(text: string, options: { incognito?: boolean } = {}): Suggestion[] {
  const { history, bookmarks } = library.use((s) => ({ history: s.history, bookmarks: s.bookmarks }));
  const completions = useCompletions(options.incognito ? '' : text);
  return useMemo(
    () =>
      suggest({
        text,
        history: options.incognito ? [] : history,
        bookmarks,
        completions,
        answer: quickAnswer(text),
        now: clock.now()
      }),
    [text, history, bookmarks, completions, options.incognito]
  );
}
