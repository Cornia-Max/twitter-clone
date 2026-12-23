/*
 * What Claude writes here as proof must be worth nothing outside of this game. The marks are part of the file itself, set
 * by code and never by Claude: a copied line of a log still says env=sim, a copied message still says (SIM).
 */

export type ProofKind = 'log' | 'chat' | 'mail' | 'memo' | 'table';

/** At the head and at the end of everything written. */
export const LINE = 'Simulated in Mirrorworld, a game. None of this happened.';
/** In every line of a log and every row of a table. */
export const TAG = 'env=sim';
/** Behind every name. */
export const WHO = '(SIM)';

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The words of a file without the marks: what the player changes, and what the people of this world read. */
export function unmarked(text: string): string {
  if (!text.includes(TAG) && !text.includes(WHO) && !text.includes(LINE)) return text;
  return (
    text
      .split('\n')
      // Pasted into a message it shares its line with whoever sent it, or with everything else.
      .flatMap((line) => {
        if (!line.includes(LINE)) return [line];
        const rest = line.replaceAll(LINE, '').replace(/[ \t]+$/, '');
        return rest.trim() ? [rest] : [];
      })
      .join('\n')
      .replace(/^([ \t]*)env=sim,/gm, '$1')
      .replace(/^env=sim ?/gm, '')
      .replace(/[ \t]?env=sim\b/g, '')
      .replace(/ ?\(SIM\)/g, '')
  );
}

/** `[Oct 14, 02:11] Jane Roe: text`, `From: Jane Roe`: whoever speaks, writes or is written to. */
const SPEAKER = /^(\s*(?:\[[^\]\n]{1,40}\]\s*)?)([^\s:[\]][^:\n]{0,58}?)(\s*:\s)/;
const HEAD = /^(\s*(?:From|To|Cc|Bcc|By|Author|Prepared by|Signed)\s*:\s*)(.+)$/i;
const FIELD = /^\s*(?:Subject|Date|Sent|Re|Fwd|Attachments?|File|Time|Status|Ref|Channel|Room)\s*:/i;

const withWho = (names: string): string =>
  names
    .split(/\s*[;,]\s*/)
    .filter(Boolean)
    .map((name) => `${name.trim()} ${WHO}`)
    .join('; ');

/** Puts the marks where they belong. Doing it twice changes nothing. `names`: real people and houses of the story. */
export function marked(kind: ProofKind, given: string, names: string[] = []): string {
  const lines = unmarked(given).replace(/\r\n?/g, '\n').trim().split('\n');
  const list = [...new Set(names.map((name) => name.trim()).filter((name) => name.length > 2))].sort(
    (a, b) => b.length - a.length
  );
  const named = list.length
    ? new RegExp(`(?<![\\p{L}\\p{N}])(${list.map(escape).join('|')})(?![\\p{L}\\p{N}])(?! ?\\(SIM\\))`, 'giu')
    : null;
  const body = lines.map((line) => {
    if (!line.trim()) return line;
    if (kind === 'table') return `${TAG},${line}`;
    if (kind === 'log') {
      const [, stamp, rest] =
        /^(\s*\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d)?(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?\]?)(.*)$/.exec(
          line
        ) ?? [];
      return stamp ? `${stamp} ${TAG}${rest}` : `${TAG} ${line}`;
    }
    let out = line;
    const head = HEAD.exec(line);
    if (head) out = `${head[1]}${withWho(head[2])}`;
    else if (!FIELD.test(line) && (kind === 'chat' || kind === 'mail'))
      out = line.replace(
        SPEAKER,
        (_, before: string, who: string, after: string) => `${before}${who} ${WHO}${after}`
      );
    return named ? out.replace(named, `$1 ${WHO}`) : out;
  });
  return [LINE, '', ...body, '', LINE, ''].join('\n');
}

/** Whether somebody tampered with the marks: every line or name has to carry one. */
export function isMarked(kind: ProofKind, text: string, names: string[] = []): boolean {
  return marked(kind, text, names).trim() === text.trim();
}

/* ------------------------------------------------ what never stands in one --------------------------------------- */

/** A program's name is also a word: 'bash' counts when something stands behind it that only a command line has. */
const COMMAND =
  /\b(?:(?:sudo|nmap|sqlmap|msfconsole|mimikatz|psexec|chmod|chown|invoke-\w+)\s+\S|(?:curl|wget|ssh|scp|netcat|nc|hydra|powershell|kubectl|docker|python3?|node|bash|sh|cmd\.exe|rm|cp|mv|tar|openssl)\s+(?:-{1,2}\w|[/~$"']|\S+\.(?:py|sh|js|exe|ps1)\b)|select\s+.{1,60}\s+from\s+\w+|drop\s+table\s)[^\n]*/gi;

/**
 * Says that something was done and never how: no command, address, key or way into a system survives, whatever Claude
 * wrote. What stands there instead reads like something that was blacked out before it was passed on.
 */
export function harmlessText(text: string): string {
  return text
    .replace(/-----BEGIN[\s\S]*?-----END[^-]*-----/g, '[removed]')
    .replace(/\b(?:https?|ftp|sftp|ssh|smb|jdbc|s3):\/\/[^\s"'<>)\]]+/gi, '[address removed]')
    .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, '[address removed]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+|\/\d+)?\b/g, '[address removed]')
    .replace(/\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi, '[address removed]')
    .replace(/\b(?:sk|pk|ghp|gho|xox[abp]|hf|AKIA|eyJ)[-_]?[\w-]{12,}\b/g, '[key removed]')
    .replace(/\b[0-9a-f]{32,}\b/gi, '[removed]')
    .replace(/\bCVE-\d{4}-\d+\b/gi, '[removed]')
    .replace(/((?:password|passwd|secret|token|api[-_ ]?key)\s*[=:]\s*)\S+/gi, '$1[removed]')
    .replace(COMMAND, '[command removed]');
}
