import type Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';

/* An answer in a fixed form when Anthropic does not hold Claude to it: a form can be too complicated for that. */

type Node = Record<string, unknown>;

/** What a form is made of. The names somebody may choose from change every time, how it is built does not. */
export function shapeOf(schema: unknown): string {
  return JSON.stringify(schema, (key, value: unknown) =>
    key === 'description' || key === 'title' ? undefined : key === 'enum' ? 'enum' : value
  );
}

/** The form itself was turned down (too complicated, or with a part they do not take), nothing that was said in it. */
export const isAboutTheForm = (error: unknown): boolean =>
  error instanceof Error &&
  (error as { status?: number }).status === 400 &&
  /\bschemas?\b|\bgrammar\b|output_config\.format/i.test(error.message);

const RULE =
  'Answer with one JSON object and nothing else: no words before or after it, no code fence. Every key that is required has to be there, with null where the form allows null and there is nothing to say. It has to match this JSON Schema:';

/** The same question with the form as a text behind it, and what was wrong with the answer before. */
export function inWords(
  messages: Anthropic.MessageParam[],
  schema: unknown,
  wrong = ''
): Anthropic.MessageParam[] {
  const last = messages[messages.length - 1];
  const said =
    typeof last.content === 'string' ? [{ type: 'text' as const, text: last.content }] : last.content;
  const text = [
    `${RULE}\n${JSON.stringify(schema)}`,
    wrong && `An answer you gave before did not fit: ${wrong.slice(0, 600)}`
  ]
    .filter(Boolean)
    .join('\n\n');
  return [...messages.slice(0, -1), { role: 'user', content: [...said, { type: 'text', text }] }];
}

/** The JSON in an answer that has a fence or a sentence around it. */
export function jsonIn(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return JSON.parse(start < 0 || end < start ? text : text.slice(start, end + 1));
}

/** Puts null where a key was left out. True when anything was, whether null is allowed there shows the next look. */
export function fillIn(answer: unknown, issues: z.core.$ZodIssue[]): boolean {
  let changed = false;
  for (const { code, path } of issues) {
    const key = path[path.length - 1];
    if (code === 'custom' || typeof key !== 'string') continue;
    const holder = path
      .slice(0, -1)
      .reduce<unknown>((part, step) => (part as Node | undefined)?.[step as string], answer);
    if (!holder || typeof holder !== 'object' || Array.isArray(holder) || key in holder) continue;
    (holder as Node)[key] = null;
    changed = true;
  }
  return changed;
}
