import { counter, submit, type Submitted } from '../engine/flow';
import { houseOf, isAbout } from '../engine/houses';
import { allCases } from '../engine/state';
import { urlsIn } from '../engine/statute';
import type { ClaimKind, CounterForm, NoticeForm, TakedownCase } from '@/contracts/takedowns';
import type { Values } from './form';

/* From what stands in the fields to what the law calls a notice. */

const rows = (text = ''): string[] =>
  text
    .split(/[\n,]+|\s+(?=https?:)/)
    .map((row) => row.trim())
    .filter(Boolean);

const addresses = (text = ''): string[] =>
  rows(text).flatMap((row) => urlsIn(/^https?:/i.test(row) ? row : `https://${row}`));

export const list = (missing: string[]): string =>
  missing.length === 1 ? `Still missing: ${missing[0]}.` : `Still missing: ${missing.join('; ')}.`;

export interface Sent {
  case?: TakedownCase;
  problems?: Values;
}

/** Reads the form of a site and sends it. Field names are the ones of NoticeForm. */
export function sendNotice(platform: string, values: Values, kind: ClaimKind = 'copyright'): Sent {
  const house = houseOf(platform);
  const urls = addresses(values.urls);
  if (!urls.length) return { problems: { urls: 'Enter a complete address that begins with https://' } };
  const strange = house && urls.find((url) => !isAbout(house, url));
  if (strange) return { problems: { urls: `${strange} is not on ${house.name}.` } };
  const text = (name: string): string => values[name]?.trim() ?? '';
  const form: NoticeForm = {
    work: text('work'),
    workUrl: addresses(values.workUrl)[0] ?? (text('workUrl') || undefined),
    urls,
    claim: text('claim'),
    remedy: text('remedy') || undefined,
    files: rows(values.files),
    name: text('name'),
    email: text('email'),
    phone: text('phone'),
    address: text('address'),
    goodFaith: values.goodFaith === 'yes',
    perjury: values.perjury === 'yes',
    signature: text('signature'),
    behalfOf: text('behalfOf') || undefined,
    ...(kind === 'trademark' && {
      mark: {
        name: text('mark'),
        registration: text('registration'),
        office: text('office'),
        goods: text('goods')
      }
    })
  };
  if (!form.files?.length) delete form.files;
  if (!/^\S+@\S+\.\S+$/.test(form.email)) return { problems: { email: 'Enter a valid email address.' } };
  const answer: Submitted = submit({ platform, kind, form });
  return answer.ok ? { case: answer.case } : { problems: { '': list(answer.missing) } };
}

const same = (a: string, b: string): boolean =>
  a.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '') ===
  b.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '');

/** Content of the player that is offline at this platform and may still be answered for. */
export const removedHere = (platform: string): TakedownCase[] =>
  allCases().filter((c) => c.platform === platform && c.playerIs === 'uploader' && c.stage === 'removed');

export function sendCounter(platform: string, values: Values): Sent {
  const urls = addresses(values.urls);
  const item = removedHere(platform).find(({ material }) => urls.some((url) => same(url, material.url)));
  if (!item)
    return { problems: { urls: 'We have not removed or disabled content of yours at this address.' } };
  const text = (name: string): string => values[name]?.trim() ?? '';
  const form: CounterForm = {
    urls,
    reason: text('reason'),
    name: text('name'),
    email: text('email'),
    phone: text('phone'),
    address: text('address'),
    perjury: values.perjury === 'yes',
    jurisdiction: values.jurisdiction === 'yes',
    signature: text('signature')
  };
  const answer = counter(item.id, form);
  return answer.ok ? { case: item } : { problems: { '': list(answer.missing) } };
}
