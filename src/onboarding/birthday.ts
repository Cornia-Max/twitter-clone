export interface BirthInput {
  month: string;
  day: string;
  year: string;
}

export type BirthCheck =
  { ok: true; iso: string } | { ok: false; reason: 'incomplete' | 'invalid' | 'young'; message: string };

export const ADULT = 18;

export function ageOn(iso: string, today: Date): number {
  const [year, month, day] = iso.split('-').map(Number);
  const had = today.getMonth() + 1 > month || (today.getMonth() + 1 === month && today.getDate() >= day);
  return today.getFullYear() - year - (had ? 0 : 1);
}

/** The three fields as an ISO date of someone who may play. */
export function checkBirthday({ month, day, year }: BirthInput, today = new Date()): BirthCheck {
  if (!month || !day.trim() || year.trim().length < 4)
    return { ok: false, reason: 'incomplete', message: 'Enter your full birthday.' };
  const [y, m, d] = [Number(year), Number(month), Number(day)];
  const date = new Date(y, m - 1, d);
  const real = date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
  if (!real || date > today || y < today.getFullYear() - 120)
    return { ok: false, reason: 'invalid', message: 'That date does not exist. Check the day and year.' };
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (ageOn(iso, today) < ADULT)
    return {
      ok: false,
      reason: 'young',
      message:
        'Mirrorworld is made for adults. Its characters argue, go broke and discuss real news without a filter. Come back when you turn 18.'
    };
  return { ok: true, iso };
}
