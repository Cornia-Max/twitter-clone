import type { z } from 'zod';

/* What the API insists on, whoever asks: everything here would otherwise come back as an error 400. */

type Turn = { role: 'user' | 'assistant'; content: string };

/** A text that was cut in the middle of an emoji ends in half a character, and one of those spoils the whole request. */
export const whole = (text: string): string => text.replace(/\p{Surrogate}/gu, '');

/**
 * The same for all texts of a request. The data of pictures is long and has none. `hide` takes out what nobody outside may
 * read: the tokens and passwords of this world, and real ones that were pasted by mistake.
 */
export function clean<T>(value: T, hide: (text: string) => string = (text) => text): T {
  if (typeof value === 'string') return whole(hide(value)) as T;
  if (Array.isArray(value)) return value.map((part: unknown) => clean(part, hide)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, part]) => [
      key,
      key === 'data' && typeof part === 'string' ? part : clean(part, hide)
    ])
  ) as T;
}

/** A conversation has to begin with the user, and nobody may say nothing: an answer that was stopped can be empty. */
export function turnsOf(history: Turn[] = []): Turn[] {
  const said = history.filter(({ content }) => content.trim());
  const first = said.findIndex(({ role }) => role === 'user');
  return first < 0 ? [] : said.slice(first);
}

/**
 * Claude keeps to the choices of an enum, but not always to their capitals: 'Polite no' for 'polite no'. Puts that right
 * where zod found it wrong. True when anything was changed.
 */
export function recase(answer: unknown, issues: z.core.$ZodIssue[], at: PropertyKey[] = []): boolean {
  let changed = false;
  for (const issue of issues) {
    const path = [...at, ...issue.path];
    if (issue.code === 'invalid_union')
      for (const branch of issue.errors) changed = recase(answer, branch, path) || changed;
    if (issue.code !== 'invalid_value') continue;
    const key = path.pop();
    const holder = path.reduce<unknown>(
      (part, step) => (part as Record<PropertyKey, unknown> | undefined)?.[step],
      answer
    ) as Record<PropertyKey, unknown> | undefined;
    const said = key === undefined ? undefined : holder?.[key];
    const meant =
      typeof said === 'string' &&
      issue.values.find((value) => typeof value === 'string' && value.toLowerCase() === said.toLowerCase());
    if (!meant || !holder || key === undefined) continue;
    holder[key] = meant;
    changed = true;
  }
  return changed;
}
