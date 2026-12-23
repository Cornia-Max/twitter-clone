/**
 * A Hugging Face token in the startup script. The form has no secrets of its own, so the token travels as two real lines
 * of the script: one for the script itself, one for every login afterwards.
 */
const OWN =
  /^([ \t]*- |)export HF_TOKEN=(\S*)\n\1echo "HF_TOKEN=\$HF_TOKEN" >> \/etc\/environment[ \t]*(?:\n|$)/m;

/** Only what this form wrote. A script may have lines of its own about HF_TOKEN: they stay as they are. */
export const tokenIn = (script: string): string => OWN.exec(script)?.[2] ?? '';

/** The script with this token in place of the one it had; an empty token takes the lines out again. */
export function withToken(script: string, token: string): string {
  const rest = script.replace(OWN, '');
  // What is left when the token was all there was.
  const empty = !rest.trim() || rest.trim() === '#!/bin/bash';
  if (!token) return empty ? '' : rest;
  const lines = [`export HF_TOKEN=${token}`, 'echo "HF_TOKEN=$HF_TOKEN" >> /etc/environment'];
  if (empty) return `#!/bin/bash\n${lines.join('\n')}\n`;
  if (!/^#cloud-config\b/.test(rest.trimStart())) {
    const [first, ...others] = rest.split('\n');
    return (first.startsWith('#!') ? [first, ...lines, ...others] : [...lines, ...[first, ...others]]).join(
      '\n'
    );
  }
  const items = lines.map((line) => `  - ${line}`).join('\n');
  return /^runcmd:[ \t]*$/m.test(rest)
    ? rest.replace(/^runcmd:[ \t]*$/m, (key) => `${key}\n${items}`)
    : `${rest.trimEnd()}\n\nruncmd:\n${items}\n`;
}

/** Another script takes the place of this one: the token of the form goes along, unless the new one brings its own. */
export const keepToken = (next: string, before: string): string => {
  const token = tokenIn(before);
  return !token || tokenIn(next) || /^[ \t]*(?:- |)export HF_TOKEN=["']?hf_/m.test(next)
    ? next
    : withToken(next, token);
};

/**
 * The script after somebody changed it in the box. The clipboard of a phone's keyboard does not say that it pasted, so what
 * tells a pasted script from an edited line is how much came at once. `cleared` is the token of a box emptied just before.
 */
export function edited(next: string, before: string, cleared = ''): string {
  if (!before) return cleared && next.length > 1 ? keepToken(next, withToken('', cleared)) : next;
  let start = 0;
  while (start < Math.min(next.length, before.length) && next[start] === before[start]) start++;
  let end = 0;
  while (end < Math.min(next.length, before.length) - start && next.at(-1 - end) === before.at(-1 - end))
    end++;
  // Who takes the line of the token out, or types in it, means it.
  return next.length - end - start >= 8 ? keepToken(next, before) : next;
}

/** Tokens in a text that is shown later, the way the Hub itself lists them. */
export const hideTokens = (text: string): string =>
  text.replace(/hf_[A-Za-z0-9]{12,}/g, (token) => `hf_...${token.slice(-4)}`);
