import { MINUTE } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';
import type { Place } from '@/contracts/outside';

/** Where one is received: `ISO|house|address|city|country|lat|lon|time zone`. Public buildings everybody knows. */
const SEATS = `
US|The White House|1600 Pennsylvania Avenue NW|Washington|United States|38.8977|-77.0365|America/New_York
EU|Berlaymont, European Commission|Rue de la Loi 200|Brussels|Belgium|50.8438|4.3826|Europe/Brussels
GB|10 Downing Street||London|United Kingdom|51.5034|-0.1276|Europe/London
FR|Palais de l’Élysée|55 rue du Faubourg Saint-Honoré|Paris|France|48.8704|2.3167|Europe/Paris
DE|Bundeskanzleramt|Willy-Brandt-Straße 1|Berlin|Germany|52.5202|13.3692|Europe/Berlin
IT|Palazzo Chigi|Piazza Colonna 370|Rome|Italy|41.9012|12.4799|Europe/Rome
JM|Jamaica House, Office of the Prime Minister|1 Devon Road|Kingston|Jamaica|18.0205|-76.7795|America/Jamaica
CA|Office of the Prime Minister|80 Wellington Street|Ottawa|Canada|45.4222|-75.6977|America/Toronto
MX|Palacio Nacional|Plaza de la Constitución|Mexico City|Mexico|19.4326|-99.1311|America/Mexico_City
BR|Palácio do Planalto|Praça dos Três Poderes|Brasília|Brazil|-15.7989|-47.8608|America/Sao_Paulo
UA|Office of the President|Bankova Street 11|Kyiv|Ukraine|50.4455|30.529|Europe/Kyiv
IL|Prime Minister’s Office|3 Kaplan Street|Jerusalem|Israel|31.7797|35.204|Asia/Jerusalem
SA|Al-Yamamah Palace||Riyadh|Saudi Arabia|24.6686|46.6239|Asia/Riyadh
AE|Qasr Al Watan||Abu Dhabi|United Arab Emirates|24.4622|54.3052|Asia/Dubai
IN|Prime Minister’s Office|South Block, Raisina Hill|New Delhi|India|28.6139|77.206|Asia/Kolkata
JP|Prime Minister’s Office of Japan|2-3-1 Nagatacho|Tokyo|Japan|35.6732|139.7428|Asia/Tokyo
KR|Cheong Wa Dae|1 Cheongwadae-ro|Seoul|South Korea|37.5866|126.9748|Asia/Seoul
CN|Ministry of Foreign Affairs|2 Chaoyangmen Nandajie|Beijing|China|39.9222|116.434|Asia/Shanghai
NG|Aso Rock Presidential Villa||Abuja|Nigeria|9.0936|7.5226|Africa/Lagos
KE|State House|State House Road|Nairobi|Kenya|-1.28|36.805|Africa/Nairobi
ZA|Union Buildings|Government Avenue|Pretoria|South Africa|-25.7405|28.212|Africa/Johannesburg
AR|Casa Rosada|Balcarce 50|Buenos Aires|Argentina|-34.6081|-58.3703|America/Argentina/Buenos_Aires
TR|Presidential Complex|Beştepe|Ankara|Türkiye|39.9308|32.7989|Europe/Istanbul
ES|Palacio de la Moncloa|Avenida Puerta de Hierro|Madrid|Spain|40.443|-3.735|Europe/Madrid
PL|Chancellery of the Prime Minister|Aleje Ujazdowskie 1/3|Warsaw|Poland|52.2147|21.0257|Europe/Warsaw
AU|Parliament House|Parliament Drive|Canberra|Australia|-35.3082|149.1244|Australia/Sydney
UN|United Nations Headquarters|405 East 42nd Street|New York|United States|40.7489|-73.968|America/New_York`;

/** Where somebody is heard in public, when it is not the seat of the government. */
const HEARINGS = `
US|Rayburn House Office Building|45 Independence Avenue SW|Washington|United States|38.8868|-77.0107|America/New_York
EU|European Parliament|Rue Wiertz 60|Brussels|Belgium|50.8387|4.3757|Europe/Brussels
GB|Palace of Westminster|Parliament Square|London|United Kingdom|51.4995|-0.1248|Europe/London
JM|Gordon House|81 Duke Street|Kingston|Jamaica|17.9723|-76.7903|America/Jamaica
FR|Assemblée nationale|126 rue de l’Université|Paris|France|48.8617|2.3186|Europe/Paris
DE|Deutscher Bundestag|Platz der Republik 1|Berlin|Germany|52.5186|13.3763|Europe/Berlin
CA|West Block, Parliament Hill|111 Wellington Street|Ottawa|Canada|45.4242|-75.7006|America/Toronto`;

const read = (table: string, use: string): Map<string, Place> =>
  new Map(
    table
      .trim()
      .split('\n')
      .map((row) => {
        const [code, name, address, city, country, lat, lon, timezone] = row.split('|');
        return [
          code,
          {
            id: `${use}:${code}`,
            name,
            kind: 'government',
            category: use === 'seat' ? 'Seat of government' : 'Parliament',
            ...(address && { address }),
            city,
            region: '',
            country,
            countryCode: code === 'EU' ? 'BE' : code === 'UN' ? 'US' : code,
            lat: Number(lat),
            lon: Number(lon),
            timezone
          }
        ] as const;
      })
  );
const seats = read(SEATS, 'seat');
const chambers = read(HEARINGS, 'hearing');

/** Undefined for a country whose house nobody has looked up. */
export const seatOf = (country: string): Place | undefined => seats.get(country);
export const chamberOf = (country: string): Place | undefined => chambers.get(country) ?? seats.get(country);

/* ------------------------------------------------- a day and an hour ----------------------------------------------- */

const partsAt = (at: Ms, timezone: string): { asUtc: Ms; weekday: number } => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23'
  }).formatToParts(at);
  const of = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(of('year'), of('month') - 1, of('day'), of('hour'), of('minute'));
  return { asUtc, weekday: new Date(asUtc).getUTCDay() };
};

/** What the clocks of a time zone show, to a moment. */
const fromLocal = (asUtc: Ms, timezone: string): Ms => {
  const ahead = (at: Ms): Ms => partsAt(at, timezone).asUtc - Math.floor(at / MINUTE) * MINUTE;
  // Which offset holds is only known at that moment: look twice.
  return asUtc - ahead(asUtc - ahead(asUtc));
};

/** '2026-12-29T11:00' as the clocks show it there. */
export function atThere(text: string, timezone: string): Ms | null {
  const [, y, mo, d, h, mi] = /(\d{4})-(\d{1,2})-(\d{1,2})[T ]+(\d{1,2}):(\d{2})/.exec(text) ?? [];
  if (!y || Number(mo) > 12 || Number(d) > 31 || Number(h) > 23) return null;
  return fromLocal(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)), timezone);
}

/** The other way round, for a prompt. */
export const isoThere = (at: Ms, timezone: string): string =>
  new Date(partsAt(at, timezone).asUtc).toISOString().slice(0, 16);

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const COUNT = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');
const DAY_NAMED =
  /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|tomorrow|tonight|today|in (\d+|one|two|three|four|five) (days?|weeks?)|next week)\b/i;
const HOUR_NAMED = new RegExp(
  `\\b(?:at |by |around )?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.|o['’]clock|sharp)|\\bat (\\d{1,2})(?::(\\d{2}))?\\b|\\b(\\d{1,2}):(\\d{2})\\b|\\b(${COUNT.join('|')}) (?:o['’]clock|sharp|am|pm|in the (?:morning|afternoon))|\\bat (${COUNT.join('|')})\\b|\\b(noon|midday)\\b`,
  'i'
);

export const namesDay = (text: string): boolean => DAY_NAMED.test(text);

/**
 * The day and the hour two people have named, the newest words first. Null without a day. Without an hour it is eleven in
 * the morning, or three when they said afternoon.
 */
export function whenNamed(lines: string[], now: Ms, timezone: string): Ms | null {
  const day = lines.map((line) => DAY_NAMED.exec(line)).find(Boolean);
  if (!day) return null;
  const { asUtc, weekday } = partsAt(now, timezone);
  const word = day[1].toLowerCase();
  const count = Number(day[2]) || COUNT.indexOf(day[2]?.toLowerCase() ?? '') + 1;
  const index = DAYS.indexOf(word.slice(0, 3));
  const ahead = /^(today|tonight)$/.test(word)
    ? 0
    : word === 'tomorrow'
      ? 1
      : word === 'next week'
        ? ((8 - weekday) % 7 || 7) + 1
        : count
          ? count * (/week/.test(day[3]) ? 7 : 1)
          : (index - weekday + 7) % 7 || 7;
  const hour = lines.map((line) => HOUR_NAMED.exec(line)).find(Boolean);
  const said = lines.join(' ');
  let h = /afternoon/i.test(said) ? 15 : /tonight|evening/i.test(said) ? 18 : 11;
  let m = 0;
  if (hour) {
    const [, a, am, half, b, bm, c, cm, w1, w2, noon] = hour;
    const spoken = (w1 ?? w2)?.toLowerCase();
    h = noon ? 12 : spoken ? COUNT.indexOf(spoken) + 1 : Number(a ?? b ?? c);
    m = Number(am ?? bm ?? cm ?? 0);
    // Nobody receives a guest at three in the night.
    if (/^p/i.test(half ?? '') || /\bpm\b|afternoon/i.test(hour[0])) h = (h % 12) + 12;
    else if (!/^a/i.test(half ?? '') && h < 7) h += 12;
  }
  if (h > 23 || m > 59) return null;
  const midnight = asUtc - (asUtc % (24 * 60 * MINUTE));
  const at = fromLocal(midnight + ahead * 24 * 60 * MINUTE + (h * 60 + m) * MINUTE, timezone);
  return at > now + 20 * MINUTE ? at : at + 7 * 24 * 60 * MINUTE;
}
