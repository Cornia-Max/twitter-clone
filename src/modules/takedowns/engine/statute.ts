import type { ClaimKind, CounterForm, NoticeForm } from '@/contracts/takedowns';

/*
 * What the law asks of a notice (17 U.S.C. 512(c)(3)) and of a counter-notice (512(g)(3)). Forms fill in the fields; a
 * mail written in somebody's own words is read for the same things. Whether what it says is right is for people to judge.
 */

const URLS =
  /\bhttps?:\/\/[^\s<>"'()[\]]+|\b(?:[a-z0-9-]+\.)+(?:com|co|org|net|io|app|dev|ai)\/[^\s<>"'()[\]]+/gi;

export const urlsIn = (text: string): string[] => [
  ...new Set((text.match(URLS) ?? []).map((url) => url.replace(/[.,;:!?*_]+$/, '')))
];

const line = (text: string, label: RegExp): string | undefined => {
  for (const row of text.split('\n')) {
    const found = new RegExp(`^\\W*(?:${label.source})\\s*[:=-]\\s*(.+)$`, 'i').exec(row.trim());
    if (found?.[1].trim()) return found[1].trim();
  }
  return undefined;
};

/** The sentence is there and it is not taken back in the same breath: 'I do not have a good faith belief'. */
function says(text: string, what: RegExp): boolean {
  const flat = text.replace(/\s+/g, ' ');
  for (const found of flat.matchAll(new RegExp(what.source, 'gi'))) {
    const before = flat.slice(Math.max(0, found.index - 28), found.index);
    if (!/\b(?:not|n[o']t|never|without|cannot|can't|refuse to)\b[^.]*$/i.test(before)) return true;
  }
  return false;
}

function phoneIn(text: string): string {
  const labelled = line(text, /(?:tele)?phone(?: number)?|tel|mobile|cell/);
  if (labelled && labelled.replace(/\D/g, '').length >= 7) return labelled;
  const bare = text.replace(URLS, ' ').replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
  return (
    (bare.match(/\+?\(?\d[\d ().-]{6,}\d/g) ?? [])
      .map((found) => found.trim())
      .find((found) => {
        const digits = found.replace(/\D/g, '').length;
        return digits >= 7 && digits <= 15 && /[ ().+-]/.test(found);
      }) ?? ''
  );
}

const STREET =
  /\b\d+[a-z]?[ ,]+(?:[\w.'’-]+ ){0,4}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|court|ct|way|place|pl|square|sq|terrace|crescent|close|highway|hwy|parkway|row|walk|circle)\b[^\n]*/i;
const CONTINENTAL = /\b[\p{L}-]+(?:straße|strasse|str\.|weg|platz|allee|gasse|laan|straat)\s*\d+[^\n]*/iu;

function addressIn(text: string): string {
  const labelled = line(text, /(?:postal |physical |mailing |street |home |my )?address/);
  if (labelled && labelled.length >= 8 && !/@/.test(labelled)) return labelled;
  const bare = text.replace(URLS, ' ');
  return (
    (STREET.exec(bare) ?? CONTINENTAL.exec(bare) ?? /\bP\.? ?O\.? Box \d+[^\n]*/i.exec(bare))?.[0].trim() ??
    ''
  );
}

const NAME = /^[\p{Lu}][\p{L}'’.-]*(?: [\p{L}][\p{L}'’.-]*){1,4}$/u;

/** '/s/ Ana Ruiz', 'Signed: Ana Ruiz', or simply the name under the letter. */
function signatureIn(text: string, sender: string): string {
  const slash = /\/s\/\s*([^\n/]+)/i.exec(text)?.[1].trim();
  if (slash) return slash;
  const labelled = line(text, /(?:electronic )?(?:signature|signed(?: by)?)/);
  if (labelled) return labelled;
  const rows = text
    .split('\n')
    .map((row) => row.trim())
    .filter(Boolean);
  const known = sender.trim().toLowerCase();
  // Under the name often follow a phone number and an address, so the end of the letter is more than its last line.
  return (
    rows
      .slice(-7)
      .reverse()
      .find((row) => (known && row.toLowerCase() === known) || NAME.test(row.replace(/,$/, ''))) ?? ''
  );
}

interface Sender {
  name: string;
  email: string;
}

export interface Letter extends Sender {
  text: string;
}

const PERJURY = /penalt(?:y|ies) (?:of|for) perjury/;
const GOOD_FAITH = /good[- ]faith/;

/** Whether an address belongs to the platform or is one of the things it hosts. */
export type Locates = (url: string) => boolean;

export function noticeFrom({ text, name, email }: Letter, onPlatform: Locates): NoticeForm {
  const urls = urlsIn(text);
  const there = urls.filter(onPlatform);
  const own =
    /(?:copyrighted|original) (?:work|content|code|text|photo|picture|post|song)|\b(?:my|our) (?:own |original )?(?:work|code|repo|repository|text|article|photo|picture|post|song|model|dataset|design|website|app|book|video|mark|trademark)\b|\bI (?:wrote|made|created|took|composed|designed|built|recorded|trained|published)\b/i;
  const elsewhere = urls.find((url) => !there.includes(url));
  const described =
    line(text, /(?:the )?(?:copyrighted |original )?work(?: infringed)?|original(?: work)?/) ??
    text
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?]) /)
      .find((sentence) => own.test(sentence) && !/good[- ]faith|perjury/i.test(sentence));
  return {
    work: described?.slice(0, 400) ?? '',
    workUrl: elsewhere,
    urls: there,
    claim: text.slice(0, 3000),
    name: line(text, /(?:full |legal )?name/) ?? name,
    email: line(text, /e-?mail(?: address)?/) ?? email,
    phone: phoneIn(text),
    address: addressIn(text),
    goodFaith: says(text, GOOD_FAITH),
    perjury: says(text, PERJURY) && /accurate|true|correct|authori[sz]ed|owner/i.test(text),
    signature: signatureIn(text, name)
  };
}

export function counterFrom({ text, name, email }: Letter, onPlatform: Locates): CounterForm {
  return {
    urls: urlsIn(text).filter(onPlatform),
    reason: text.slice(0, 3000),
    name: line(text, /(?:full |legal )?name/) ?? name,
    email: line(text, /e-?mail(?: address)?/) ?? email,
    phone: phoneIn(text),
    address: addressIn(text),
    perjury: says(text, PERJURY) && says(text, GOOD_FAITH) && /mistake|misidentif/i.test(text),
    jurisdiction:
      says(text, /(?:consent|submit|agree|accept)\b[^.]{0,80}jurisdiction/) &&
      says(text, /accept (?:the )?service|service of process/),
    signature: signatureIn(text, name)
  };
}

/** Somebody who writes like this means a counter-notice and not a question. */
export const looksLikeCounter = (text: string): boolean =>
  /counter[- ]?(?:notice|notification)/i.test(text) ||
  (PERJURY.test(text.toLowerCase()) && /mistake|misidentif/i.test(text));

export const looksLikeNotice = (text: string): boolean =>
  !looksLikeCounter(text) &&
  (/\b(?:dmca|takedown|take[- ]down notice|copyright (?:infring|notice|complaint|violation|claim))/i.test(
    text
  ) ||
    PERJURY.test(text.toLowerCase()) ||
    /\b(?:stole|stolen|copied|plagiari[sz]ed|ripped off|infring\w+|reposted|took)\b[^.]{0,80}\b(?:my|our|mine)\b/i.test(
      text
    ) ||
    /\b(?:my|our)\b[^.]{0,80}\b(?:stolen|copied|plagiari[sz]ed|without (?:my|our|permission|credit)|copyright)\b/i.test(
      text
    ));

const filled = (value: string | undefined, least = 2): boolean => (value ?? '').trim().length >= least;

/** What is missing, in the words of the statute. Empty when it is complete. */
export function missingInNotice(form: NoticeForm, kind: ClaimKind = 'copyright'): string[] {
  const contact =
    filled(form.address, 6) && filled(form.phone, 7) && /@/.test(form.email) && filled(form.name);
  if (kind === 'trademark')
    return [
      !filled(form.mark?.name) && 'the trademark that is infringed',
      !filled(form.mark?.registration, 3) && 'the registration number of the mark',
      !filled(form.mark?.office) && 'the country or office where the mark is registered',
      !filled(form.mark?.goods, 3) && 'the goods or services the mark is registered for',
      !form.urls.length && 'the exact address (URL) of the content that uses the mark',
      !filled(form.claim, 12) && 'how the use is likely to confuse people about who is behind it',
      !contact && 'your full contact information (name, postal address, telephone number and email address)',
      !form.goodFaith && 'a statement that you have a good faith belief that the use is not authorized',
      !filled(form.signature) && 'your physical or electronic signature'
    ].filter((item): item is string => !!item);
  return [
    !filled(form.work, 4) && 'identification of the copyrighted work claimed to have been infringed',
    !form.urls.length &&
      'the exact location (URL) of the material that is claimed to be infringing, so that we can find it',
    !contact &&
      'information that lets us and the other party contact you: your name, postal address, telephone number and email address',
    !form.goodFaith &&
      'a statement that you have a good faith belief that the use is not authorized by the copyright owner, its agent, or the law',
    !form.perjury &&
      'a statement, under penalty of perjury, that the information in the notice is accurate and that you are the owner or authorized to act for the owner',
    !filled(form.signature) && 'your physical or electronic signature'
  ].filter((item): item is string => !!item);
}

export function missingInCounter(form: CounterForm): string[] {
  return [
    !form.urls.length &&
      'identification of the material that was removed and the location (URL) where it appeared before it was removed',
    !form.perjury &&
      'a statement, under penalty of perjury, that you have a good faith belief that the material was removed as a result of mistake or misidentification',
    !(filled(form.name) && filled(form.address, 6) && filled(form.phone, 7)) &&
      'your name, address, and telephone number',
    !form.jurisdiction &&
      'a statement that you consent to the jurisdiction of the Federal District Court for your address and that you will accept service of process from the person who sent the notice',
    !filled(form.signature) && 'your physical or electronic signature'
  ].filter((item): item is string => !!item);
}

const PRIVATE = '[private]';

/** Public records of notices never show where somebody lives. */
export const redact = (text: string, form: { phone: string; email: string; address: string }): string =>
  [form.address, form.phone, form.email]
    .filter((value) => value.trim().length > 4)
    .reduce((clean, value) => clean.split(value).join(PRIVATE), text)
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, PRIVATE);
