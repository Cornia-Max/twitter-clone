import { describe, expect, it } from 'vitest';
import { ageOn, checkBirthday } from './birthday';

const today = new Date(2026, 11, 22);
const check = (month: string, day: string, year: string): ReturnType<typeof checkBirthday> =>
  checkBirthday({ month, day, year }, today);

describe('birthday', () => {
  it('counts birthdays, not years', () => {
    expect(ageOn('2008-12-22', today)).toBe(18);
    expect(ageOn('2008-12-23', today)).toBe(17);
  });
  it('lets adults in from the day they turn 18', () => {
    expect(check('12', '22', '2008')).toEqual({ ok: true, iso: '2008-12-22' });
    expect(check('12', '23', '2008')).toMatchObject({ ok: false, reason: 'young' });
  });
  it('refuses dates that do not exist', () => {
    expect(check('2', '30', '1990')).toMatchObject({ reason: 'invalid' });
    expect(check('2', '29', '2000')).toMatchObject({ ok: true });
    expect(check('1', '1', '1850')).toMatchObject({ reason: 'invalid' });
    expect(check('1', '1', '2090')).toMatchObject({ reason: 'invalid' });
    expect(check('', '1', '1990')).toMatchObject({ reason: 'incomplete' });
    expect(check('4', '12', '98')).toMatchObject({ reason: 'incomplete' });
  });
});
