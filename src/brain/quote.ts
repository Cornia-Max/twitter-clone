/*
 * Text that somebody in the world wrote (the player, a web page, an old message) goes into prompts as data. These keep it
 * from looking like a part of the prompt: it cannot open or close a <block>, nor pass for a line of its own.
 */

const disarm = (text: string): string => text.replace(/<(?=[/!?]?[a-z])/gi, '&lt;');

/** For lists of facts: everything on one line. */
export const oneLine = (text: string): string =>
  disarm(text)
    .replace(/\s*[\r\n\v\f\u0085\u2028\u2029]\s*/g, ' ')
    .trim();

/** For messages: keeps the line breaks, and indents every line but the first. */
export const quoted = (text: string): string =>
  disarm(text).replace(/\r\n|[\r\n\v\f\u0085\u2028\u2029]/g, '\n    ');
