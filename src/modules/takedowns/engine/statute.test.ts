import { describe, expect, it } from 'vitest';
import {
  counterFrom,
  looksLikeCounter,
  looksLikeNotice,
  missingInCounter,
  missingInNotice,
  noticeFrom,
  redact
} from './statute';
import { addBusinessDays, businessDaysBetween, federalHolidays, isBusinessDay } from './days';

const onX = (url: string): boolean => /(?:^|\/\/|\.)x\.com\//.test(url);
const me = { name: 'Ana Ruiz', email: 'ana@example.com' };

const NOTICE = `Hello,

my photo of the harbour was posted without asking me: https://x.com/copycat/status/1234567890
I took it in May, the original is at https://ana.example.com/harbour.

I have a good faith belief that this use is not authorized by me, my agent or the law. The information in this
notice is accurate and, under penalty of perjury, I am the owner of the photo.

Ana Ruiz
14 Orange Street, Kingston
+1 876-555-0142`;

const COUNTER = `Hi,

you removed my post https://x.com/ana/status/99887766 yesterday. I swear under penalty of perjury that I have a good
faith belief that it was removed because of a mistake: the picture is mine.
I consent to the jurisdiction of the federal district court where I live and will accept service of process from the
person who complained.

Address: 14 Orange Street, Kingston
Phone: 876 555 0142
/s/ Ana Ruiz`;

describe('a notice in own words', () => {
  it('is complete when it holds what the law asks', () => {
    const form = noticeFrom({ ...me, text: NOTICE }, onX);
    expect(missingInNotice(form)).toEqual([]);
    expect(form.urls).toEqual(['https://x.com/copycat/status/1234567890']);
    expect(form.workUrl).toBe('https://ana.example.com/harbour');
    expect(form.phone).toContain('555-0142');
    expect(form.signature).toBe('Ana Ruiz');
  });

  it('says exactly what is missing', () => {
    const form = noticeFrom({ ...me, text: 'Somebody stole my photo, take it down now!!' }, onX);
    const missing = missingInNotice(form).join('\n');
    expect(missing).toMatch(/location/);
    expect(missing).toMatch(/good faith/);
    expect(missing).toMatch(/perjury/);
    expect(missing).toMatch(/contact/);
    expect(missing).toMatch(/signature/);
    expect(missing).not.toMatch(/identification of the copyrighted work/);
  });

  it('does not take a denial for a statement', () => {
    const text = NOTICE.replace('I have a good faith', 'I do not have a good faith');
    expect(missingInNotice(noticeFrom({ ...me, text }, onX)).join()).toMatch(/good faith/);
  });

  it('does not take the number of a post for a telephone number', () => {
    const text = NOTICE.replace(/\n\+1.*/, '');
    expect(noticeFrom({ ...me, text }, onX).phone).toBe('');
  });

  it('tells notices, counter-notices and questions apart', () => {
    expect(looksLikeNotice(NOTICE) || looksLikeNotice('someone copied my article')).toBe(true);
    expect(looksLikeCounter(COUNTER)).toBe(true);
    expect(looksLikeNotice(COUNTER)).toBe(false);
    expect(looksLikeNotice('Hi, how do I change my email address?')).toBe(false);
  });
});

describe('a counter-notice in own words', () => {
  it('is complete when it holds what the law asks', () => {
    expect(missingInCounter(counterFrom({ ...me, text: COUNTER }, onX))).toEqual([]);
  });

  it.each([
    [/I consent[^.]*\./, /jurisdiction/],
    [/under penalty of perjury /, /perjury/],
    [/Phone:.*\n/, /telephone/],
    [/https\S+/, /location/]
  ])('misses %s', (cut, expected) => {
    const text = COUNTER.replace(cut, '');
    expect(missingInCounter(counterFrom({ ...me, text }, onX)).join()).toMatch(expected);
  });

  it('needs more than anger', () => {
    expect(
      missingInCounter(counterFrom({ ...me, text: 'Put my post back, this is a joke.' }, onX)).length
    ).toBe(5);
  });
});

describe('a trademark complaint', () => {
  it('asks for the registration and not for perjury', () => {
    const form = {
      ...noticeFrom({ ...me, text: NOTICE }, onX),
      perjury: false,
      mark: { name: 'Orange Harbour', registration: '', office: 'USPTO', goods: 'postcards' }
    };
    expect(missingInNotice(form, 'trademark')).toEqual(['the registration number of the mark']);
  });
});

it('keeps private things out of the public record', () => {
  const form = counterFrom({ ...me, text: COUNTER }, onX);
  const clean = redact(`${COUNTER}\n${me.email}`, form);
  expect(clean).not.toMatch(/Orange Street|0142|ana@/);
  expect(clean).toContain('[private]');
});

describe('business days', () => {
  const at = (iso: string): number => Date.parse(`${iso}T18:00:00Z`);

  it('skips weekends', () => {
    expect(addBusinessDays(at('2026-03-06'), 1)).toBe(at('2026-03-09'));
    expect(addBusinessDays(at('2026-03-07'), 10)).toBe(at('2026-03-20'));
  });

  it('skips federal holidays, moved ones too', () => {
    // The fourth of July 2026 is a Saturday and is kept on Friday.
    expect(isBusinessDay(at('2026-07-03'))).toBe(false);
    expect(addBusinessDays(at('2026-12-22'), 10)).toBe(at('2027-01-07'));
    expect(federalHolidays(2026).has('2026-11-26')).toBe(true);
    expect(isBusinessDay(at('2021-12-31'))).toBe(false);
  });

  it('counts back what it added, over a change of clocks as well', () => {
    for (const start of ['2026-03-05', '2026-10-28', '2026-12-18']) {
      const late = Date.parse(`${start}T07:30:00Z`);
      expect(businessDaysBetween(late, addBusinessDays(late, 14))).toBe(14);
      expect(businessDaysBetween(at(start), addBusinessDays(at(start), 12))).toBe(12);
    }
  });
});
