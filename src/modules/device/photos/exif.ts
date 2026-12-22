/** The part of EXIF that Photos shows and Camera writes. Pure functions on the bytes of a JPEG. */
export interface PhotoInfo {
  /** Wall-clock time of the camera, as local time. */
  takenAt?: number;
  lat?: number;
  lon?: number;
  make?: string;
  model?: string;
  exposure?: number;
  fNumber?: number;
  iso?: number;
  focalMm?: number;
}

const two = (n: number): string => String(n).padStart(2, '0');
export const exifDate = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}:${two(d.getMonth() + 1)}:${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};
export function parseExifDate(text: string): number | undefined {
  const match = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(text);
  if (!match) return undefined;
  const [y, mo, d, h, mi, s] = match.slice(1).map(Number);
  const at = new Date(y, mo - 1, d, h, mi, s).getTime();
  return y > 1900 && Number.isFinite(at) ? at : undefined;
}

/** Offset of the TIFF header inside a JPEG, or -1. */
function tiffStart(view: DataView): number {
  if (view.byteLength < 12 || view.getUint16(0) !== 0xffd8) return -1;
  let at = 2;
  while (at + 10 < view.byteLength) {
    if (view.getUint8(at) !== 0xff) return -1;
    const marker = view.getUint8(at + 1);
    if (marker === 0xda) return -1;
    const size = view.getUint16(at + 2);
    if (marker === 0xe1 && view.getUint32(at + 4) === 0x45786966) return at + 10;
    at += 2 + size;
  }
  return -1;
}

export function readExif(data: Uint8Array): PhotoInfo {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: PhotoInfo = {};
  try {
    const base = tiffStart(view);
    if (base < 0) return out;
    const little = view.getUint16(base) === 0x4949;
    const u16 = (at: number): number => view.getUint16(base + at, little);
    const u32 = (at: number): number => view.getUint32(base + at, little);
    const text = (entry: number): string => {
      const count = u32(entry + 4);
      const at = count > 4 ? u32(entry + 8) : entry + 8;
      let value = '';
      for (let i = 0; i < Math.min(count, 128); i++)
        value += String.fromCharCode(view.getUint8(base + at + i));
      return value.replace(/\0.*$/s, '').trim();
    };
    const ratios = (entry: number): number[] =>
      Array.from({ length: Math.min(u32(entry + 4), 3) }, (_, i) => {
        const at = u32(entry + 8) + i * 8;
        return u32(at) / (u32(at + 4) || 1);
      });
    const each = (ifd: number, visit: (tag: number, entry: number) => void): void => {
      for (let i = 0, n = Math.min(u16(ifd), 200); i < n; i++) visit(u16(ifd + 2 + i * 12), ifd + 2 + i * 12);
    };
    const degrees = (entry: number): number => {
      const [d = 0, m = 0, s = 0] = ratios(entry);
      return d + m / 60 + s / 3600;
    };
    let lat: number | undefined;
    let lon: number | undefined;
    let [south, west] = [false, false];
    each(u32(4), (tag, entry) => {
      if (tag === 0x10f) out.make = text(entry);
      else if (tag === 0x110) out.model = text(entry);
      else if (tag === 0x132) out.takenAt ??= parseExifDate(text(entry));
      else if (tag === 0x8769)
        each(u32(entry + 8), (sub, at) => {
          if (sub === 0x9003) out.takenAt = parseExifDate(text(at)) ?? out.takenAt;
          else if (sub === 0x829a) out.exposure = ratios(at)[0];
          else if (sub === 0x829d) out.fNumber = ratios(at)[0];
          else if (sub === 0x8827) out.iso = u16(at + 8);
          else if (sub === 0x920a) out.focalMm = ratios(at)[0];
        });
      else if (tag === 0x8825)
        each(u32(entry + 8), (sub, at) => {
          if (sub === 1) south = text(at) === 'S';
          else if (sub === 2) lat = degrees(at);
          else if (sub === 3) west = text(at) === 'W';
          else if (sub === 4) lon = degrees(at);
        });
    });
    if (lat !== undefined && lon !== undefined && (lat || lon)) {
      out.lat = south ? -lat : lat;
      out.lon = west ? -lon : lon;
    }
  } catch {
    // A cut-off or odd header: whatever was read so far is still true.
  }
  return out;
}

/** The same picture with a fresh EXIF block; an old one is dropped. Other formats are returned as they are. */
export function writeExif(
  jpeg: Uint8Array,
  info: Pick<PhotoInfo, 'takenAt' | 'lat' | 'lon' | 'make' | 'model'>
): Uint8Array {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg;
  type Field = [tag: number, type: 2 | 4 | 5, value: string | number | number[]];
  const fields = (list: (Field | false | '' | undefined)[]): Field[] => list.filter((f) => !!f);
  const date = info.takenAt !== undefined && exifDate(info.takenAt);
  const parts = (value: number): number[] => {
    const seconds = Math.round(Math.abs(value) * 3600 * 100);
    return [Math.floor(seconds / 360_000), 1, Math.floor(seconds / 6000) % 60, 1, seconds % 6000, 100];
  };
  const sub = fields([date && [0x9003, 2, date]]);
  const gps =
    info.lat !== undefined && info.lon !== undefined
      ? fields([
          [1, 2, info.lat < 0 ? 'S' : 'N'],
          [2, 5, parts(info.lat)],
          [3, 2, info.lon < 0 ? 'W' : 'E'],
          [4, 5, parts(info.lon)]
        ])
      : [];
  const main = fields([
    info.make && [0x10f, 2, info.make],
    info.model && [0x110, 2, info.model],
    date && [0x132, 2, date],
    sub.length > 0 && [0x8769, 4, 0],
    gps.length > 0 && [0x8825, 4, 0]
  ]);
  const sizeOf = (list: Field[]): number =>
    2 +
    list.length * 12 +
    4 +
    list.reduce((sum, [, type, value]) => {
      const bytes =
        type === 2 ? (value as string).length + 1 : type === 5 ? (value as number[]).length * 4 : 0;
      return sum + (bytes > 4 ? bytes + (bytes % 2) : 0);
    }, 0);
  const subAt = 8 + sizeOf(main);
  const gpsAt = subAt + (sub.length ? sizeOf(sub) : 0);
  const tiff = new Uint8Array(gpsAt + (gps.length ? sizeOf(gps) : 0));
  const view = new DataView(tiff.buffer);
  view.setUint16(0, 0x4d4d);
  view.setUint16(2, 42);
  view.setUint32(4, 8);
  const put = (at: number, list: Field[]): void => {
    let far = at + 2 + list.length * 12 + 4;
    view.setUint16(at, list.length);
    list.forEach(([tag, type, value], i) => {
      const entry = at + 2 + i * 12;
      view.setUint16(entry, tag);
      view.setUint16(entry + 2, type);
      if (type === 2) {
        const text = value as string;
        view.setUint32(entry + 4, text.length + 1);
        const start = text.length + 1 > 4 ? far : entry + 8;
        for (let c = 0; c < text.length; c++) tiff[start + c] = text.charCodeAt(c) & 0x7f;
        if (start === far) {
          view.setUint32(entry + 8, far);
          far += text.length + 1 + ((text.length + 1) % 2);
        }
      } else if (type === 5) {
        const numbers = value as number[];
        view.setUint32(entry + 4, numbers.length / 2);
        view.setUint32(entry + 8, far);
        numbers.forEach((n, j) => view.setUint32(far + j * 4, n));
        far += numbers.length * 4;
      } else {
        view.setUint32(entry + 4, 1);
        view.setUint32(entry + 8, tag === 0x8769 ? subAt : gpsAt);
      }
    });
  };
  put(8, main);
  if (sub.length) put(subAt, sub);
  if (gps.length) put(gpsAt, gps);

  const chunks: Uint8Array[] = [];
  const old = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength);
  let at = 2;
  while (at + 4 < jpeg.length && jpeg[at] === 0xff && jpeg[at + 1] !== 0xda) {
    const size = 2 + old.getUint16(at + 2);
    if (!(jpeg[at + 1] === 0xe1 && old.getUint32(at + 4) === 0x45786966))
      chunks.push(jpeg.subarray(at, at + size));
    at += size;
  }
  chunks.push(jpeg.subarray(at));
  const head = new Uint8Array(12);
  const headView = new DataView(head.buffer);
  headView.setUint16(0, 0xffd8);
  headView.setUint16(2, 0xffe1);
  headView.setUint16(4, tiff.length + 8);
  headView.setUint32(6, 0x45786966);
  const all = [head, tiff, ...chunks];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let to = 0;
  for (const part of all) {
    out.set(part, to);
    to += part.length;
  }
  return out;
}
