import { isCrisisLine, isEmergencyNumber } from '@/world/emergency-numbers';

/** Phone numbers of this world. Only fictional ones, short codes and the lines listed here ever lead anywhere. */

/** Digits only. North American numbers always carry their leading 1, so one number has one key. */
export function numberKey(text: string): string {
  const digits = text.replace(/\D/g, '');
  return digits.length === 10 && !text.trim().startsWith('+') ? `1${digits}` : digits;
}

/** 'Local Power' is a sender name, '+1 (415) 555-0142' and '222-73' are numbers. */
export const isNumber = (thread: string): boolean => /^[\d\s()+\-.*#]+$/.test(thread) && /\d/.test(thread);

/** The same conversation, however the number was written. */
export const threadKey = (thread: string): string => (isNumber(thread) ? numberKey(thread) : thread.trim());

/** Short codes as carriers use them, plus every number the world's fire brigades answer. */
const EMERGENCY = new Set(
  '911 112 999 000 111 110 118 119 113 115 117 122 100 101 102 108 120 190 191 192 193 194 197 199 15 17 18 08 988 116117 116123'.split(
    ' '
  )
);

export interface CompanyLine {
  name: string;
  /** Whose desk answers. */
  domain: string;
}
/** Published service lines that other apps show. Dialling them reaches the simulated desk of this world. */
const LINES: Record<string, CompanyLine> = {
  '18009359935': { name: 'Chase', domain: 'chase.com' },
  '18009559060': { name: 'Chase', domain: 'chase.com' }
};
export const companyLine = (number: string): CompanyLine | undefined => LINES[numberKey(number)];

/**
 * - `emergency` a control room, or a help line that is never simulated: `contracts/emergency.ts` knows which
 * - `short`     a short code: texts only
 * - `line`      answered in this world
 * - `partial`   too short to be anything
 * - `real`      could belong to somebody
 */
export type NumberKind = 'emergency' | 'short' | 'line' | 'partial' | 'real';

export function kindOfNumber(text: string): NumberKind {
  const digits = text.replace(/\D/g, '');
  if (EMERGENCY.has(digits) || isEmergencyNumber(digits) || isCrisisLine(digits)) return 'emergency';
  if (companyLine(text)) return 'line';
  const national = /^(?:1?\d{3})?555(\d{4})$/.exec(digits);
  if (national && (digits.length === 7 || digits.length === 10 || digits.startsWith('1')))
    return /^01\d\d$/.test(national[1]) ? 'line' : 'real';
  if (digits.length < 5) return 'partial';
  if (digits.length <= 6) return 'short';
  return 'real';
}

/** '(415) 555-0142' the way the phone writes numbers; short codes stay as they are. */
export function prettyNumber(text: string): string {
  if (!isNumber(text)) return text;
  const digits = text.replace(/\D/g, '');
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (national.length === 10 && (digits.length === 10 || digits.startsWith('1')))
    return `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
  if (digits.length === 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  return text.trim();
}

/** As written on the dial pad while typing: '415', '(415) 55', '(415) 555-01'. */
export function typedNumber(raw: string): string {
  if (/[^\d]/.test(raw)) return raw;
  const lead = raw.length > 10 && raw.startsWith('1') ? '1 ' : '';
  const rest = lead ? raw.slice(1) : raw;
  if (rest.length > 10 || raw.length < 4) return raw;
  if (rest.length <= 7 && !lead) return `${rest.slice(0, 3)}-${rest.slice(3)}`;
  return `${lead}(${rest.slice(0, 3)}) ${rest.slice(3, 6)}${rest.length > 6 ? `-${rest.slice(6)}` : ''}`;
}

/** The form other modules store numbers in: '+1 (415) 555-0142'. `home` is a number whose area code short ones share. */
export function storedNumber(text: string, home = '+1 (415) 555-0142'): string {
  const key = numberKey(text);
  const full = key.length === 7 ? `${numberKey(home).slice(0, 4)}${key}` : key;
  if (full.length !== 11 || !full.startsWith('1')) return text.trim();
  const tollFree = /^18(00|33|44|55|66|77|88)/.test(full);
  return tollFree
    ? `1-${full.slice(1, 4)}-${full.slice(4, 7)}-${full.slice(7)}`
    : `+1 (${full.slice(1, 4)}) ${full.slice(4, 7)}-${full.slice(7)}`;
}

export const REAL_NUMBER =
  'This phone cannot reach real people. Only numbers from 555-0100 to 555-0199, which are reserved for fiction, work here.';
export const EMERGENCY_NUMBER =
  'This is a simulated phone. It cannot reach emergency services or crisis lines. If you or somebody else needs help, use a real phone now.';
