import { isPublic } from './docket';
import { allCases, courtOf } from './state';
import type { LegalCase } from '@/contracts/law';
import type { CourtSystem } from './courts';

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}*]+/gu, '');

/** Court records as a clerk finds them: by number, or by the beginning of a name, with * for the rest. */
export function findCases(input: {
  number?: string;
  name?: string;
  host?: string;
  system?: CourtSystem;
}): LegalCase[] {
  const number = plain(input.number ?? '');
  const words = (input.name ?? '')
    .split(/[\s,]+/)
    .map(plain)
    .filter(Boolean)
    .map((word) => new RegExp(`^${word.replace(/\*/g, '.*')}`, 'u'));
  if (!number && !words.length) return [];
  return allCases().filter((file) => {
    if (!file.filedAt || !isPublic(file)) return false;
    if (input.host && file.host !== input.host) return false;
    if (input.system && courtOf(file).system !== input.system) return false;
    if (number && !plain(file.docket).includes(number)) return false;
    return (
      !words.length ||
      [file.plaintiff.name, file.defendant.name].some((name) => {
        const parts = name.split(/[\s,.]+/).map(plain);
        return words.every((word) => parts.some((part) => word.test(part)));
      })
    );
  });
}
