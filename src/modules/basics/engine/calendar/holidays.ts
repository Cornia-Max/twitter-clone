import { addDays, dayFrom, dayOfUtc, partsOfDay, utcOf, weekdayOf } from '../time';
import { nthWeekday } from './recurrence';
import type { Day } from '../time';

export interface Holiday {
  day: Day;
  name: string;
  /** A day off; the others are observances. */
  public: boolean;
}

/** Gregorian Easter Sunday (Meeus, Jones, Butcher). */
export function easter(year: number): Day {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return dayFrom(year, Math.floor(n / 31), (n % 31) + 1);
}

/** Orthodox Easter Sunday, in our calendar (valid until 2099). */
export function orthodoxEaster(year: number): Day {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const n = d + e + 114;
  return addDays(dayFrom(year, Math.floor(n / 31), (n % 31) + 1), 13);
}

const calendars = new Map<string, Intl.DateTimeFormat>();
/** Days of a year that are this month and day in another calendar. */
function inCalendar(calendar: string, year: number, month: number, date: number): Day[] {
  let format = calendars.get(calendar);
  if (!format) {
    format = new Intl.DateTimeFormat(`en-u-ca-${calendar}`, {
      month: 'numeric',
      day: 'numeric',
      timeZone: 'UTC'
    });
    calendars.set(calendar, format);
  }
  const found: Day[] = [];
  for (let at = utcOf(dayFrom(year, 1, 1)); at <= utcOf(dayFrom(year, 12, 31)); at += 86_400_000) {
    const parts = format.formatToParts(at);
    // A leap month ("6bis") is not the month itself.
    if (
      parts.find(({ type }) => type === 'month')?.value === String(month) &&
      Number(parts.find(({ type }) => type === 'day')?.value) === date
    )
      found.push(dayOfUtc(at));
  }
  return found;
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/* The rules, one holiday each: '7/4' a date; 'mon#3/1' the third Monday in January, 'mon#-1/5' the last in May;
   'mon<5/25' the Monday before, 'sat>10/31' that day or the Saturday after; 'e-2' days from Easter, 'o-2' from Orthodox
   Easter; 'isl:10/1', 'chi:1/1' in the Islamic and Chinese calendars; 'spring' and 'autumn' the equinoxes in Japan. A
   leading '(' marks observances that are no day off. */
function daysFor(rule: string, year: number): Day[] {
  let match = /^(\d+)\/(\d+)$/.exec(rule);
  if (match) return [dayFrom(year, Number(match[1]), Number(match[2]))];
  match = /^(\w{3})#(-?\d)\/(\d+)([+-]\d+)?$/.exec(rule);
  if (match) {
    const day = nthWeekday(year, Number(match[3]), DAYS.indexOf(match[1]), Number(match[2]));
    return day ? [addDays(day, Number(match[4] ?? 0))] : [];
  }
  match = /^(\w{3})([<>])(\d+)\/(\d+)$/.exec(rule);
  if (match) {
    const pivot = dayFrom(year, Number(match[3]), Number(match[4]));
    const gap = weekdayOf(pivot) - DAYS.indexOf(match[1]);
    return [match[2] === '<' ? addDays(pivot, -(((gap + 6) % 7) + 1)) : addDays(pivot, (7 - gap) % 7)];
  }
  match = /^([eo])([+-]\d+)?$/.exec(rule);
  if (match) return [addDays((match[1] === 'e' ? easter : orthodoxEaster)(year), Number(match[2] ?? 0))];
  match = /^(isl|chi):(\d+)\/(\d+)([+-]\d+)?$/.exec(rule);
  if (match) {
    const calendar = match[1] === 'isl' ? 'islamic-umalqura' : 'chinese';
    return inCalendar(calendar, year, Number(match[2]), Number(match[3])).map((d) =>
      addDays(d, Number(match?.[4] ?? 0))
    );
  }
  if (rule === 'spring' || rule === 'autumn') {
    const drift = 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4);
    return rule === 'spring'
      ? [dayFrom(year, 3, Math.floor(20.8431 + drift))]
      : [dayFrom(year, 9, Math.floor(23.2488 + drift))];
  }
  if (rule.startsWith('on:'))
    return rule
      .slice(3)
      .split(',')
      .filter((day) => day.startsWith(String(year)));
  return [];
}

/** What happens when a day off falls on a weekend. */
type Observed = 'us' | 'gb' | 'jp' | 'none';

const EU = "1/1 New Year's Day|e-2 Good Friday|e Easter Sunday|e+1 Easter Monday|12/25 Christmas Day";
const EID = 'isl:10/1 Eid al-Fitr (tentative)|isl:12/10 Eid al-Adha (tentative)';
const DIWALI = 'on:2024-10-31,2025-10-20,2026-11-08,2027-10-29,2028-10-17,2029-11-05,2030-10-26 Diwali';

const RULES: Record<string, [observed: Observed, holidays: string]> = {
  US: [
    'us',
    "1/1 New Year's Day|mon#3/1 Martin Luther King Jr. Day|(2/14 Valentine's Day|mon#3/2 Presidents' Day|(3/17 St. Patrick's Day|(sun#2/3 Daylight Saving Time starts|(4/15 Tax Day|(e Easter Sunday|(sun#2/5 Mother's Day|mon#-1/5 Memorial Day|6/19 Juneteenth|(sun#3/6 Father's Day|7/4 Independence Day|mon#1/9 Labor Day|mon#2/10 Columbus Day|(10/31 Halloween|(sun#1/11 Daylight Saving Time ends|11/11 Veterans Day|thu#4/11 Thanksgiving Day|(thu#4/11+1 Black Friday|(12/24 Christmas Eve|12/25 Christmas Day|(12/31 New Year's Eve"
  ],
  CA: [
    'gb',
    "1/1 New Year's Day|(mon#3/2 Family Day (regional)|e-2 Good Friday|(e Easter Sunday|(sun#2/5 Mother's Day|mon<5/25 Victoria Day|(sun#3/6 Father's Day|7/1 Canada Day|(mon#1/8 Civic Holiday (regional)|mon#1/9 Labour Day|(9/30 National Day for Truth and Reconciliation|(mon#2/10 Thanksgiving Day|(10/31 Halloween|(11/11 Remembrance Day|12/25 Christmas Day|12/26 Boxing Day"
  ],
  GB: [
    'gb',
    "1/1 New Year's Day|e-2 Good Friday|(e Easter Sunday|e+1 Easter Monday|mon#1/5 Early May Bank Holiday|mon#-1/5 Spring Bank Holiday|mon#-1/8 Summer Bank Holiday|(11/5 Guy Fawkes Day|(12/24 Christmas Eve|12/25 Christmas Day|12/26 Boxing Day|(12/31 New Year's Eve"
  ],
  IE: [
    'none',
    "1/1 New Year's Day|mon>2/1 St. Brigid's Day|3/17 St. Patrick's Day|(e-2 Good Friday|e+1 Easter Monday|mon#1/5 May Day|mon#1/6 June Bank Holiday|mon#1/8 August Bank Holiday|mon#-1/10 October Bank Holiday|12/25 Christmas Day|12/26 St. Stephen's Day"
  ],
  AU: [
    'gb',
    "1/1 New Year's Day|1/26 Australia Day|e-2 Good Friday|(e Easter Sunday|e+1 Easter Monday|4/25 Anzac Day|(mon#2/6 King's Birthday (regional)|12/25 Christmas Day|12/26 Boxing Day"
  ],
  NZ: [
    'gb',
    "1/1 New Year's Day|1/2 Day after New Year's Day|2/6 Waitangi Day|e-2 Good Friday|e+1 Easter Monday|4/25 Anzac Day|mon#1/6 King's Birthday|on:2024-06-28,2025-06-20,2026-07-10,2027-06-25,2028-07-14,2029-07-06,2030-06-21 Matariki|mon#4/10 Labour Day|12/25 Christmas Day|12/26 Boxing Day"
  ],
  DE: [
    'none',
    `1/1 New Year's Day|e-2 Good Friday|(e Easter Sunday|e+1 Easter Monday|5/1 Labor Day|e+39 Ascension Day|(e+49 Whit Sunday|e+50 Whit Monday|10/3 Day of German Unity|(10/31 Reformation Day (regional)|(11/1 All Saints' Day (regional)|(12/24 Christmas Eve|12/25 Christmas Day|12/26 Second Day of Christmas|(12/31 New Year's Eve`
  ],
  AT: [
    'none',
    "1/1 New Year's Day|1/6 Epiphany|e+1 Easter Monday|5/1 National Holiday|e+39 Ascension Day|e+50 Whit Monday|e+60 Corpus Christi|8/15 Assumption of Mary|10/26 National Day|11/1 All Saints' Day|12/8 Immaculate Conception|12/25 Christmas Day|12/26 St. Stephen's Day"
  ],
  CH: [
    'none',
    "1/1 New Year's Day|(1/2 Berchtold's Day (regional)|(e-2 Good Friday|(e+1 Easter Monday|e+39 Ascension Day|(e+50 Whit Monday|8/1 National Day|12/25 Christmas Day|(12/26 St. Stephen's Day"
  ],
  FR: [
    'none',
    "1/1 New Year's Day|e+1 Easter Monday|5/1 Labor Day|5/8 WWII Victory Day|e+39 Ascension Day|e+50 Whit Monday|7/14 Bastille Day|8/15 Assumption of Mary|11/1 All Saints' Day|11/11 Armistice Day|12/25 Christmas Day"
  ],
  ES: [
    'none',
    "1/1 New Year's Day|1/6 Epiphany|e-2 Good Friday|(e+1 Easter Monday (regional)|5/1 Labor Day|8/15 Assumption of Mary|10/12 Hispanic Day|11/1 All Saints' Day|12/6 Constitution Day|12/8 Immaculate Conception|12/25 Christmas Day"
  ],
  IT: [
    'none',
    "1/1 New Year's Day|1/6 Epiphany|(e Easter Sunday|e+1 Easter Monday|4/25 Liberation Day|5/1 Labor Day|6/2 Republic Day|8/15 Assumption of Mary|11/1 All Saints' Day|12/8 Immaculate Conception|12/25 Christmas Day|12/26 St. Stephen's Day"
  ],
  PT: [
    'none',
    "1/1 New Year's Day|e-2 Good Friday|e Easter Sunday|4/25 Freedom Day|5/1 Labor Day|e+60 Corpus Christi|6/10 Portugal Day|8/15 Assumption of Mary|10/5 Republic Day|11/1 All Saints' Day|12/1 Restoration of Independence|12/8 Immaculate Conception|12/25 Christmas Day"
  ],
  NL: [
    'none',
    `1/1 New Year's Day|(e-2 Good Friday|e Easter Sunday|e+1 Easter Monday|4/27 King's Day|(5/5 Liberation Day|e+39 Ascension Day|e+49 Whit Sunday|e+50 Whit Monday|(12/5 Sinterklaas|12/25 Christmas Day|12/26 Second Day of Christmas`
  ],
  BE: [
    'none',
    "1/1 New Year's Day|e+1 Easter Monday|5/1 Labor Day|e+39 Ascension Day|e+50 Whit Monday|7/21 Belgian National Day|8/15 Assumption of Mary|11/1 All Saints' Day|11/11 Armistice Day|12/25 Christmas Day"
  ],
  SE: [
    'none',
    `1/1 New Year's Day|1/6 Epiphany|e-2 Good Friday|e Easter Sunday|e+1 Easter Monday|5/1 May Day|e+39 Ascension Day|e+49 Whit Sunday|6/6 National Day|(fri>6/19 Midsummer Eve|sat>6/20 Midsummer Day|sat>10/31 All Saints' Day|(12/24 Christmas Eve|12/25 Christmas Day|12/26 Second Day of Christmas`
  ],
  NO: [
    'none',
    `1/1 New Year's Day|e-3 Maundy Thursday|e-2 Good Friday|e Easter Sunday|e+1 Easter Monday|5/1 Labor Day|5/17 Constitution Day|e+39 Ascension Day|e+49 Whit Sunday|e+50 Whit Monday|12/25 Christmas Day|12/26 Second Day of Christmas`
  ],
  DK: [
    'none',
    `1/1 New Year's Day|e-3 Maundy Thursday|e-2 Good Friday|e Easter Sunday|e+1 Easter Monday|e+39 Ascension Day|(6/5 Constitution Day|e+49 Whit Sunday|e+50 Whit Monday|12/25 Christmas Day|12/26 Second Day of Christmas`
  ],
  FI: [
    'none',
    `1/1 New Year's Day|1/6 Epiphany|e-2 Good Friday|e Easter Sunday|e+1 Easter Monday|5/1 May Day|e+39 Ascension Day|e+49 Whit Sunday|sat>6/20 Midsummer Day|sat>10/31 All Saints' Day|12/6 Independence Day|12/25 Christmas Day|12/26 St. Stephen's Day`
  ],
  PL: [
    'none',
    "1/1 New Year's Day|1/6 Epiphany|e Easter Sunday|e+1 Easter Monday|5/1 Labor Day|5/3 Constitution Day|e+49 Whit Sunday|e+60 Corpus Christi|8/15 Assumption of Mary|11/1 All Saints' Day|11/11 Independence Day|12/24 Christmas Eve|12/25 Christmas Day|12/26 Second Day of Christmas"
  ],
  CZ: [
    'none',
    "1/1 New Year's Day|e-2 Good Friday|e+1 Easter Monday|5/1 Labor Day|5/8 Liberation Day|7/5 Saints Cyril and Methodius Day|7/6 Jan Hus Day|9/28 Statehood Day|10/28 Independence Day|11/17 Freedom and Democracy Day|12/24 Christmas Eve|12/25 Christmas Day|12/26 St. Stephen's Day"
  ],
  HU: [
    'none',
    "1/1 New Year's Day|3/15 Revolution Day|e-2 Good Friday|e+1 Easter Monday|5/1 Labor Day|e+50 Whit Monday|8/20 St. Stephen's Day|10/23 Republic Day|11/1 All Saints' Day|12/25 Christmas Day|12/26 Second Day of Christmas"
  ],
  RO: [
    'none',
    "1/1 New Year's Day|1/2 Second Day of New Year|1/24 Unification Day|o-2 Orthodox Good Friday|o Orthodox Easter|o+1 Orthodox Easter Monday|5/1 Labor Day|6/1 Children's Day|o+50 Orthodox Whit Monday|8/15 Dormition of the Mother of God|11/30 St. Andrew's Day|12/1 Great Union Day|12/25 Christmas Day|12/26 Second Day of Christmas"
  ],
  GR: [
    'none',
    "1/1 New Year's Day|1/6 Epiphany|o-48 Clean Monday|3/25 Independence Day|o-2 Orthodox Good Friday|o Orthodox Easter|o+1 Orthodox Easter Monday|5/1 Labor Day|o+50 Whit Monday|8/15 Assumption of Mary|10/28 Ohi Day|12/25 Christmas Day|12/26 Synaxis of the Mother of God"
  ],
  UA: [
    'none',
    "1/1 New Year's Day|3/8 International Women's Day|o Orthodox Easter|5/1 Labor Day|5/8 Day of Remembrance and Victory|6/28 Constitution Day|7/15 Statehood Day|8/24 Independence Day|10/1 Defenders Day|12/25 Christmas Day"
  ],
  TR: [
    'none',
    `1/1 New Year's Day|4/23 National Sovereignty and Children's Day|5/1 Labor Day|5/19 Youth and Sports Day|7/15 Democracy and National Unity Day|8/30 Victory Day|10/29 Republic Day|${EID}`
  ],
  BR: [
    'none',
    "1/1 New Year's Day|(e-47 Carnival Tuesday|e-2 Good Friday|(e Easter Sunday|4/21 Tiradentes Day|5/1 Labor Day|e+60 Corpus Christi|9/7 Independence Day|10/12 Our Lady of Aparecida|11/2 All Souls' Day|11/15 Republic Day|11/20 Black Consciousness Day|12/25 Christmas Day"
  ],
  MX: [
    'none',
    "1/1 New Year's Day|mon#1/2 Constitution Day|mon#3/3 Benito Juarez's Birthday|(e-2 Good Friday|5/1 Labor Day|(5/5 Battle of Puebla|9/16 Independence Day|(11/2 Day of the Dead|mon#3/11 Revolution Day|(12/12 Day of the Virgin of Guadalupe|12/25 Christmas Day"
  ],
  AR: [
    'none',
    "1/1 New Year's Day|e-48 Carnival Monday|e-47 Carnival Tuesday|3/24 Memorial Day|4/2 Malvinas Day|e-2 Good Friday|5/1 Labor Day|5/25 May Revolution|6/20 Flag Day|7/9 Independence Day|12/8 Immaculate Conception|12/25 Christmas Day"
  ],
  CL: [
    'none',
    "1/1 New Year's Day|e-2 Good Friday|e-1 Holy Saturday|5/1 Labor Day|5/21 Navy Day|7/16 Our Lady of Mount Carmel|8/15 Assumption of Mary|9/18 Independence Day|9/19 Army Day|11/1 All Saints' Day|12/8 Immaculate Conception|12/25 Christmas Day"
  ],
  CO: [
    'none',
    "1/1 New Year's Day|mon>1/6 Epiphany|mon>3/19 St. Joseph's Day|e-3 Maundy Thursday|e-2 Good Friday|5/1 Labor Day|e+43 Ascension Day|e+64 Corpus Christi|7/20 Independence Day|8/7 Battle of Boyaca|mon>8/15 Assumption of Mary|mon>10/12 Columbus Day|mon>11/1 All Saints' Day|mon>11/11 Independence of Cartagena|12/8 Immaculate Conception|12/25 Christmas Day"
  ],
  JP: [
    'jp',
    "1/1 New Year's Day|mon#2/1 Coming of Age Day|2/11 National Foundation Day|2/23 Emperor's Birthday|spring Vernal Equinox Day|4/29 Showa Day|5/3 Constitution Memorial Day|5/4 Greenery Day|5/5 Children's Day|mon#3/7 Marine Day|8/11 Mountain Day|mon#3/9 Respect for the Aged Day|autumn Autumnal Equinox Day|mon#2/10 Sports Day|11/3 Culture Day|11/23 Labor Thanksgiving Day"
  ],
  KR: [
    'none',
    "1/1 New Year's Day|chi:1/1-1 Lunar New Year's Eve|chi:1/1 Lunar New Year|chi:1/2 Lunar New Year Holiday|3/1 Independence Movement Day|5/5 Children's Day|chi:4/8 Buddha's Birthday|6/6 Memorial Day|8/15 Liberation Day|chi:8/14 Chuseok Holiday|chi:8/15 Chuseok|chi:8/16 Chuseok Holiday|10/3 National Foundation Day|10/9 Hangeul Day|12/25 Christmas Day"
  ],
  CN: [
    'none',
    "1/1 New Year's Day|chi:1/1-1 Spring Festival Eve|chi:1/1 Spring Festival|chi:1/2 Spring Festival Golden Week|chi:1/3 Spring Festival Golden Week|(chi:1/15 Lantern Festival|4/5 Qingming Festival|5/1 Labor Day|chi:5/5 Dragon Boat Festival|(chi:7/7 Qixi Festival|chi:8/15 Mid-Autumn Festival|10/1 National Day|10/2 National Day Golden Week|10/3 National Day Golden Week"
  ],
  TW: [
    'none',
    "1/1 Republic Day|chi:1/1-1 Lunar New Year's Eve|chi:1/1 Lunar New Year's Day|chi:1/2 Lunar New Year Holiday|chi:1/3 Lunar New Year Holiday|2/28 Peace Memorial Day|4/4 Children's Day|4/5 Tomb Sweeping Day|chi:5/5 Dragon Boat Festival|chi:8/15 Mid-Autumn Festival|10/10 National Day"
  ],
  HK: [
    'none',
    "1/1 New Year's Day|chi:1/1 Lunar New Year's Day|chi:1/2 Second Day of Lunar New Year|chi:1/3 Third Day of Lunar New Year|e-2 Good Friday|e+1 Easter Monday|4/5 Tomb Sweeping Day|5/1 Labor Day|chi:4/8 Buddha's Birthday|chi:5/5 Dragon Boat Festival|7/1 HKSAR Establishment Day|chi:8/16 Day after Mid-Autumn Festival|10/1 National Day|chi:9/9 Chung Yeung Festival|12/25 Christmas Day|12/26 Boxing Day"
  ],
  VN: [
    'none',
    "1/1 New Year's Day|chi:1/1-1 Vietnamese New Year's Eve|chi:1/1 Vietnamese New Year|chi:1/2 Tet Holiday|chi:3/10 Hung Kings Festival|4/30 Liberation Day|5/1 Labor Day|9/2 Independence Day"
  ],
  IN: [
    'none',
    `(1/1 New Year's Day|1/26 Republic Day|on:2024-03-25,2025-03-14,2026-03-04,2027-03-22,2028-03-11,2029-03-01,2030-03-20 Holi|(e-2 Good Friday|(5/1 Labor Day|8/15 Independence Day|10/2 Mahatma Gandhi Jayanti|${DIWALI}|12/25 Christmas Day|${EID}`
  ],
  SG: [
    'none',
    `1/1 New Year's Day|chi:1/1 Chinese New Year|chi:1/2 Second Day of Chinese New Year|e-2 Good Friday|5/1 Labour Day|8/9 National Day|${DIWALI}|12/25 Christmas Day|${EID}`
  ],
  MY: [
    'none',
    `1/1 New Year's Day|chi:1/1 Chinese New Year|chi:1/2 Second Day of Chinese New Year|5/1 Labour Day|8/31 Malaysia's National Day|9/16 Malaysia Day|${DIWALI}|12/25 Christmas Day|${EID}`
  ],
  ID: [
    'none',
    `1/1 New Year's Day|chi:1/1 Chinese New Year|e-2 Good Friday|5/1 Labor Day|e+39 Ascension Day|6/1 Pancasila Day|8/17 Independence Day|12/25 Christmas Day|isl:1/1 Muharram (tentative)|${EID}`
  ],
  PH: [
    'none',
    `1/1 New Year's Day|e-3 Maundy Thursday|e-2 Good Friday|4/9 Day of Valor|5/1 Labor Day|6/12 Independence Day|(8/21 Ninoy Aquino Day|mon#-1/8 National Heroes Day|11/1 All Saints' Day|11/30 Bonifacio Day|12/25 Christmas Day|12/30 Rizal Day|${EID}`
  ],
  TH: [
    'none',
    "1/1 New Year's Day|4/6 Chakri Day|4/13 Songkran|4/14 Songkran|4/15 Songkran|5/1 Labor Day|5/4 Coronation Day|6/3 Queen Suthida's Birthday|7/28 King Vajiralongkorn's Birthday|8/12 The Queen Mother's Birthday|10/13 Anniversary of the Death of King Bhumibol|10/23 Chulalongkorn Day|12/5 King Bhumibol's Birthday|12/10 Constitution Day|12/31 New Year's Eve"
  ],
  PK: [
    'none',
    `2/5 Kashmir Day|3/23 Pakistan Day|5/1 Labour Day|8/14 Independence Day|11/9 Iqbal Day|12/25 Quaid-e-Azam Day|${EID}`
  ],
  BD: [
    'none',
    `2/21 Language Martyrs' Day|3/26 Independence Day|4/14 Bengali New Year|5/1 May Day|12/16 Victory Day|12/25 Christmas Day|${EID}`
  ],
  SA: ['none', `2/22 Founding Day|9/23 Saudi National Day|${EID}`],
  AE: [
    'none',
    `1/1 New Year's Day|isl:1/1 Islamic New Year (tentative)|isl:3/12 The Prophet's Birthday (tentative)|12/2 National Day|12/3 National Day Holiday|${EID}`
  ],
  QA: ['none', `tue#2/2 National Sports Day|12/18 Qatar National Day|${EID}`],
  EG: [
    'none',
    `1/7 Coptic Christmas Day|1/25 Revolution Day|o+1 Sham El Nessim|4/25 Sinai Liberation Day|5/1 Labor Day|7/23 Revolution Day|10/6 Armed Forces Day|${EID}`
  ],
  ZA: [
    'gb',
    "1/1 New Year's Day|3/21 Human Rights Day|e-2 Good Friday|e+1 Family Day|4/27 Freedom Day|5/1 Workers' Day|6/16 Youth Day|8/9 National Women's Day|9/24 Heritage Day|12/16 Day of Reconciliation|12/25 Christmas Day|12/26 Day of Goodwill"
  ],
  NG: [
    'none',
    `1/1 New Year's Day|e-2 Good Friday|e+1 Easter Monday|5/1 Workers' Day|6/12 Democracy Day|10/1 Independence Day|12/25 Christmas Day|12/26 Boxing Day|${EID}`
  ],
  KE: [
    'none',
    `1/1 New Year's Day|e-2 Good Friday|e+1 Easter Monday|5/1 Labour Day|6/1 Madaraka Day|10/20 Mashujaa Day|12/12 Jamhuri Day|12/25 Christmas Day|12/26 Boxing Day|isl:10/1 Eid al-Fitr (tentative)`
  ],
  GH: [
    'none',
    `1/1 New Year's Day|3/6 Independence Day|e-2 Good Friday|e+1 Easter Monday|5/1 Workers' Day|12/25 Christmas Day|12/26 Boxing Day|${EID}`
  ]
};

const NAMES =
  typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
export const countryName = (code: string): string => {
  try {
    return NAMES?.of(code) ?? code;
  } catch {
    return code;
  }
};

/** Whether the days are known, or only those most of the world shares. */
export const knowsHolidays = (country: string): boolean => country in RULES;
export const HOLIDAY_COUNTRIES = Object.keys(RULES);

const years = new Map<string, Holiday[]>();

export function holidaysIn(country: string, year: number): Holiday[] {
  const key = `${country}:${year}`;
  const known = years.get(key);
  if (known) return known;
  const [observed, text] = RULES[country] ?? (['none', `${EU}|(12/31 New Year's Eve`] as const);
  const found: Holiday[] = [];
  for (const item of text.split('|')) {
    const off = !item.startsWith('(');
    const [, rule, name] = /^\(?(\S+) (.+)$/.exec(item) ?? [];
    for (const day of daysFor(rule, year)) found.push({ day, name, public: off });
  }
  found.sort((a, b) => a.day.localeCompare(b.day));
  const off = new Set(found.filter((h) => h.public).map((h) => h.day));
  for (const holiday of found.filter((h) => h.public)) {
    const instead = substitute(holiday.day, observed, off);
    if (!instead) continue;
    off.add(instead);
    found.push({
      day: instead,
      name:
        observed === 'jp'
          ? 'Substitute Holiday'
          : `${holiday.name} (${observed === 'us' ? 'observed' : 'substitute day'})`,
      public: true
    });
  }
  found.sort((a, b) => a.day.localeCompare(b.day));
  years.set(key, found);
  return found;
}

function substitute(day: Day, observed: Observed, off: Set<Day>): Day | null {
  const weekday = weekdayOf(day);
  if (observed === 'us') return weekday === 6 ? addDays(day, -1) : weekday === 0 ? addDays(day, 1) : null;
  if (observed === 'jp' ? weekday !== 0 : observed !== 'gb' || (weekday !== 0 && weekday !== 6)) return null;
  // Easter Sunday is always a Sunday; dates of Easter have their own Monday.
  let next = day;
  do next = addDays(next, 1);
  while (weekdayOf(next) === 0 || weekdayOf(next) === 6 || off.has(next));
  return next;
}

export const holidaysBetween = (country: string, from: Day, to: Day): Holiday[] => {
  const found: Holiday[] = [];
  for (let [year] = partsOfDay(from); year <= partsOfDay(to)[0]; year++)
    found.push(...holidaysIn(country, year).filter(({ day }) => day >= from && day <= to));
  return found;
};
