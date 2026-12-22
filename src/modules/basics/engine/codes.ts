/** Words that make a number in a message a verification code, in the languages such messages come in here. */
const CODE_WORDS =
  /\b(code|codes|otp|one[- ]?time|passcode|pass code|password|pin|verification|verify|verifying|authenticat\w*|login|log in|sign[- ]?in|2fa|confirm\w*|c[oó]digo|kod|codice|best[aä]tigungscode)\b/i;

/** Something that is a number but not a code. */
const isOther = (body: string, at: number, end: number): boolean => {
  const before = body.slice(Math.max(0, at - 24), at);
  const after = body.slice(end, end + 12);
  return (
    /[$€£¥#]\s?$/.test(before) ||
    /\b(ending in|ends in|account|acct|card|call|dial|reply|text|order|invoice|case|ticket|number)\s*(no\.?|number|#|to|in|:)?\s*\(?\.*…?$/i.test(
      before
    ) ||
    /^\s?(%|usd|dollars|minutes?|mins?|hours?|hrs?|days?|seconds?|people|points|am\b|pm\b|\/|:\d)/i.test(
      after
    ) ||
    /[/:.,]\d*$/.test(before.slice(-3)) ||
    /^[.,:/]\d/.test(after) ||
    (/[-–]$/.test(before) && /\d[-–]$/.test(before))
  );
};

/**
 * The one-time code in a text message, or null. 'G-482913 is your Google verification code' → '482913',
 * 'Your code is 123-456' → '123456'.
 */
export function codeIn(body: string): string | null {
  if (!CODE_WORDS.test(body)) return null;
  const found: { code: string; score: number }[] = [];
  const pattern = /(?<![\w.$€£/])(?:[A-Z]{1,3}-)?(\d{3}[- ]\d{3}|\d{4,8})(?![\w/]|[.,]\d)/g;
  for (const match of body.matchAll(pattern)) {
    const at = match.index;
    const end = at + match[0].length;
    if (isOther(body, at, end)) continue;
    const code = match[1].replace(/\D/g, '');
    // 555-0142, 1-800-..., and years in a date are not codes.
    if (/^\s?[-–]\s?\d/.test(body.slice(end, end + 3))) continue;
    const named =
      /(code|pin|otp|password|c[oó]digo[^.\d]*|passcode)\W*(is|es|ist|est|:|=)?\W*$/i.test(
        body.slice(0, at)
      ) || /^\s*(is|:|-|–)?\s*(your|the)\b/i.test(body.slice(end, end + 10));
    if (code.length < 5 && !named) continue;
    const near = body.slice(Math.max(0, at - 40), end + 40);
    const score =
      (CODE_WORDS.test(near) ? 2 : 0) +
      (code.length === 6 ? 2 : 0) +
      (named ? 1 : 0) -
      (/^(19|20)\d\d$/.test(code) ? 3 : 0);
    if (score > 0) found.push({ code, score });
  }
  return found.sort((a, b) => b.score - a.score)[0]?.code ?? null;
}

const LINK =
  /\b(?:https?:\/\/|www\.)[^\s<>"']+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|ai|co|dev|app|info|xyz|top|link|shop|online|site|cc|ly|gd|me|us|uk|de|eu)\b(?:\/[^\s<>"']*)?/gi;

export interface TextPart {
  text: string;
  url?: string;
  /** A phone number, as written. */
  phone?: string;
}

/** Splits a message into words, links and phone numbers. */
export function partsOf(body: string): TextPart[] {
  const marks: { at: number; end: number; part: TextPart }[] = [];
  for (const match of body.matchAll(LINK)) {
    const text = match[0].replace(/[.,!?;:)\]]+$/, '');
    if (body[match.index - 1] === '@') continue;
    marks.push({
      at: match.index,
      end: match.index + text.length,
      part: { text, url: /^https?:/i.test(text) ? text : `https://${text}` }
    });
  }
  for (const match of body.matchAll(
    /(?<![\w-])(?:\+?1[-. ]?)?(?:\(\d{3}\) ?|\d{3}[-. ])\d{3}[-. ]\d{4}(?![\w-])/g
  ))
    if (!marks.some(({ at, end }) => match.index < end && match.index + match[0].length > at))
      marks.push({
        at: match.index,
        end: match.index + match[0].length,
        part: { text: match[0], phone: match[0] }
      });
  marks.sort((a, b) => a.at - b.at);
  const parts: TextPart[] = [];
  let at = 0;
  for (const mark of marks) {
    if (mark.at > at) parts.push({ text: body.slice(at, mark.at) });
    parts.push(mark.part);
    at = mark.end;
  }
  if (at < body.length) parts.push({ text: body.slice(at) });
  return parts;
}

const PRESSURE =
  /\b(urgent|immediately|act now|suspended|locked|on hold|unpaid|final notice|last chance|won|winner|prize|gift card|claim|reward|refund|overdue|toll|customs|redelivery|limited time|expires? (today|soon)|verify your (account|identity)|confirm your (details|account|address)|guaranteed|crypto|investment|earn \$?\d|work from home|hiring .* remote)\b/i;

/**
 * What the phone's own spam protection goes by: a stranger's number, a link, and pressure. Whoever is in the contacts,
 * and services that write from a short code, are left alone.
 */
export function looksLikeSpam(message: { body: string; fromShortCode: boolean; known: boolean }): boolean {
  if (message.known || message.fromShortCode) return false;
  const parts = partsOf(message.body);
  const links = parts.filter(({ url }) => url).length;
  const push = PRESSURE.test(message.body);
  return (links > 0 && push) || (push && /reply\s+(y|yes|1)\b/i.test(message.body));
}
