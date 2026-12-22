import type { Unsubscribe } from '@/contracts/common';

/*
 * A phone runs on the time of the place it is used in. The player may live somewhere else than the computer this page
 * runs on, and hundreds of screens write local times. So the page itself changes over: every local reading of a Date and
 * every formatter that names no time zone answers for the zone of the phone. When both zones agree nothing is touched.
 */

const Native = Date;
const NativeFormat = Intl.DateTimeFormat;
const proto = Date.prototype;
const native = Object.fromEntries(
  Object.getOwnPropertyNames(proto).map((name) => [name, proto[name as keyof Date]])
) as Record<string, (this: Date, ...args: unknown[]) => unknown>;

/*
 * Formatters that name no zone but were made before the phone had this one, as a file's constants are, get a twin that
 * reads for them.
 */
const READERS = ['formatToParts', 'formatRange', 'formatRangeToParts', 'resolvedOptions'] as const;
const nativeFormat = Object.getOwnPropertyDescriptor(NativeFormat.prototype, 'format')!;
const readers = Object.fromEntries(
  READERS.map((name) => [name, NativeFormat.prototype[name] as (...args: unknown[]) => unknown])
);
/** Whether a formatter made since then named its zone. */
const named = new WeakMap<Intl.DateTimeFormat, boolean>();
let twins = new WeakMap<Intl.DateTimeFormat, Intl.DateTimeFormat>();

const optionsOf = (one: Intl.DateTimeFormat): Intl.ResolvedDateTimeFormatOptions =>
  readers.resolvedOptions.call(one) as Intl.ResolvedDateTimeFormatOptions;

/** A formatter for exactly the zone it is told. */
function inZone(
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
  locale = 'en-US'
): Intl.DateTimeFormat {
  const made = new NativeFormat(locale, { ...options, timeZone });
  named.set(made, true);
  return made;
}

function twinOf(one: Intl.DateTimeFormat): Intl.DateTimeFormat {
  if (!zone || named.get(one)) return one;
  let twin = twins.get(one);
  if (!twin) {
    const options = optionsOf(one);
    const follows = named.has(one) || options.timeZone === computerZone();
    twin =
      follows && options.timeZone !== zone
        ? inZone(zone, options as Intl.DateTimeFormatOptions, options.locale)
        : one;
    twins.set(one, twin);
  }
  return twin;
}

let zone: string | null = null;
let fields: Intl.DateTimeFormat | undefined;
const QUARTER = 15 * 60_000;
const known = new Map<number, number>();

/** Milliseconds the zone is ahead of UTC at `at`. Offsets only ever change on a quarter of an hour. */
function ahead(at: number): number {
  const slot = Math.floor(at / QUARTER);
  const hit = known.get(slot);
  if (hit !== undefined) return hit;
  const parts: Record<string, number> = {};
  for (const { type, value } of fields?.formatToParts(slot * QUARTER) ?? []) parts[type] = Number(value);
  const wall = Native.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const offset = wall - slot * QUARTER;
  if (known.size > 5000) known.clear();
  known.set(slot, offset);
  return offset;
}

/** The moment at which clocks in the zone read `wall` (a UTC timestamp made of the local fields). */
function momentAt(wall: number): number {
  if (Number.isNaN(wall)) return NaN;
  const before = ahead(wall - 86_400_000);
  const after = ahead(wall + 86_400_000);
  const early = wall - before;
  const late = wall - after;
  // An hour that is skipped in spring is read on the old time, one that comes twice in autumn is the first of the two.
  return ahead(early) !== before && ahead(late) === after ? late : early;
}

const GETTERS = ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds'] as const;
const SETTERS = ['FullYear', 'Month', 'Date', 'Hours', 'Minutes', 'Seconds', 'Milliseconds'] as const;
const TWO = (n: number): string => String(Math.abs(n)).padStart(2, '0');

/** '2026-12-22T10:00' and 'Dec 22, 2026' mean local time; '2026-12-22' and anything with a zone do not. */
const isLocal = (text: string): boolean =>
  !/^\s*[+-]?\d{4,6}(-\d\d(-\d\d)?)?\s*$/.test(text) &&
  !/(z|gmt|utc|[+-]\d\d:?\d\d)\s*(\(.*\))?\s*$/i.test(text);

function parse(text: string): number {
  const at = Native.parse(text);
  if (Number.isNaN(at) || !isLocal(text)) return at;
  // What the computer understood, field by field, read in the other zone.
  return momentAt(at - (native.getTimezoneOffset.call(new Native(at)) as number) * 60_000);
}

const define = (target: object, name: string, value: unknown): void =>
  void Object.defineProperty(target, name, { value, writable: true, configurable: true });

function install(): void {
  for (const field of GETTERS)
    define(proto, `get${field}`, function (this: Date) {
      const at = this.getTime();
      return Number.isNaN(at) ? NaN : native[`getUTC${field}`].call(new Native(at + ahead(at)));
    });
  for (const field of SETTERS)
    define(proto, `set${field}`, function (this: Date, ...args: unknown[]) {
      const at = this.getTime();
      const wall = new Native(Number.isNaN(at) ? 0 : at + ahead(at));
      return this.setTime(momentAt(native[`setUTC${field}`].apply(wall, args) as number));
    });
  define(proto, 'getTimezoneOffset', function (this: Date) {
    const at = this.getTime();
    return Number.isNaN(at) ? NaN : -ahead(at) / 60_000;
  });
  const day = (at: number): string =>
    (native.toUTCString.call(new Native(at + ahead(at))) as string).replace(
      /^(\w+), (\d+) (\w+) (\d+).*/,
      '$1 $3 $2 $4'
    );
  const time = (at: number): string => {
    const offset = ahead(at) / 60_000;
    const clock = (native.toISOString.call(new Native(at + ahead(at))) as string).slice(11, 19);
    return `${clock} GMT${offset < 0 ? '-' : '+'}${TWO(Math.trunc(offset / 60))}${TWO(offset % 60)}`;
  };
  const text = (write: (at: number) => string) =>
    function (this: Date): string {
      const at = this.getTime();
      return Number.isNaN(at) ? 'Invalid Date' : write(at);
    };
  define(proto, 'toDateString', text(day));
  define(proto, 'toTimeString', text(time));
  define(
    proto,
    'toString',
    text((at) => `${day(at)} ${time(at)}`)
  );
  for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'])
    define(proto, name, function (this: Date, locales?: unknown, options?: Intl.DateTimeFormatOptions) {
      return native[name].call(this, locales, { ...options, timeZone: options?.timeZone ?? zone });
    });

  const PhoneDate = new Proxy(Native, {
    construct(target, args: unknown[], caller) {
      let given = args;
      if (args.length > 1) given = [momentAt(Native.UTC(...(args as [number, number])))];
      else if (typeof args[0] === 'string') given = [parse(args[0])];
      return Reflect.construct(target, given, caller) as Date;
    },
    apply: () => new Native().toString(),
    get: (target, key, receiver) =>
      key === 'parse' ? parse : (Reflect.get(target, key, receiver) as unknown)
  });
  const withZone = ([locales, options]: unknown[]): unknown[] => {
    const wanted = options as Intl.DateTimeFormatOptions | undefined;
    return [locales, { ...wanted, timeZone: wanted?.timeZone ?? zone }];
  };
  const noted = (args: unknown[], one: Intl.DateTimeFormat): Intl.DateTimeFormat => {
    named.set(one, !!(args[1] as Intl.DateTimeFormatOptions | undefined)?.timeZone);
    return one;
  };
  const PhoneFormat = new Proxy(NativeFormat, {
    construct: (target, args, caller) =>
      noted(args, Reflect.construct(target, withZone(args), caller) as Intl.DateTimeFormat),
    apply: (target, self, args) =>
      noted(args, Reflect.apply(target, self, withZone(args)) as Intl.DateTimeFormat)
  });
  Object.defineProperty(NativeFormat.prototype, 'format', {
    ...nativeFormat,
    get(this: Intl.DateTimeFormat) {
      return nativeFormat.get!.call(twinOf(this)) as Intl.DateTimeFormat['format'];
    }
  });
  for (const name of READERS)
    define(NativeFormat.prototype, name, function (this: Intl.DateTimeFormat, ...args: unknown[]) {
      return readers[name].apply(twinOf(this), args);
    });
  define(proto, 'constructor', PhoneDate);
  define(globalThis, 'Date', PhoneDate);
  define(Intl, 'DateTimeFormat', PhoneFormat);
}

function restore(): void {
  for (const [name, value] of Object.entries(native)) define(proto, name, value);
  define(globalThis, 'Date', Native);
  define(Intl, 'DateTimeFormat', NativeFormat);
  Object.defineProperty(NativeFormat.prototype, 'format', nativeFormat);
  for (const name of READERS) define(NativeFormat.prototype, name, readers[name]);
}

/** The same clock all year round, whatever the zones are called. */
function agree(a: string, b: string): boolean {
  if (a === b) return true;
  const year = new Native().getUTCFullYear();
  const read = (name: string): string[] => {
    const format = inZone(name, { dateStyle: 'short', timeStyle: 'short' });
    return Array.from({ length: 24 }, (_, i) => format.format(Native.UTC(year, i, 15)));
  };
  return read(a).join() === read(b).join();
}

/** The zone of the computer or phone this page runs on. */
export const computerZone = (): string => optionsOf(new NativeFormat()).timeZone;

/** Puts the page on the time of `next`. */
export function setPhoneZone(next: string | undefined): void {
  let wanted: string | null = null;
  try {
    if (next && !agree(next, computerZone())) wanted = optionsOf(inZone(next, {})).timeZone;
  } catch {
    // A zone this browser has never heard of: the phone keeps the time of the computer.
  }
  if (wanted === zone) return;
  if (zone) restore();
  known.clear();
  twins = new WeakMap();
  zone = wanted;
  if (!zone) return;
  fields = inZone(zone, {
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric'
  });
  install();
}

/** Keeps the page on the time of the place the player lives in, from the first moment that is known. */
export function followHome(
  home: () => string | undefined,
  subscribe: (listener: () => void) => Unsubscribe
): Unsubscribe {
  let last: string | undefined;
  const look = (): void => {
    if (home() === last) return;
    last = home();
    setPhoneZone(last);
  };
  look();
  return subscribe(look);
}
