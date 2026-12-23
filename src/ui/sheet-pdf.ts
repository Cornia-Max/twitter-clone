import type { EmailAttachment } from '@/contracts/comms';

/** A drawn sheet of paper, such as a bill: a picture of a page for the screen, a PDF for everybody who gets it. */
const isSheet = ({ mime, url }: EmailAttachment): boolean =>
  mime === 'image/svg+xml' && url.startsWith('data:') && url.slice(0, 600).includes('foreignObject');

/** Bills of older worlds were called .svg, which nobody ever got from a power company. */
export const asPdf = (file: EmailAttachment): EmailAttachment =>
  isSheet(file) ? { ...file, name: file.name.replace(/\.svg$/i, '.pdf') } : file;

const SCALE = 2;

/** One page of US Letter width that holds one picture. */
export function pageWith(jpeg: Uint8Array, width: number, height: number): Uint8Array<ArrayBuffer> {
  const [w, h] = [612, Math.round((612 * height) / width)];
  const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  const text = new TextEncoder();
  const parts: Uint8Array[] = [];
  const places: number[] = [];
  let size = 0;
  const put = (part: string | Uint8Array): void => {
    const data = typeof part === 'string' ? text.encode(part) : part;
    parts.push(data);
    size += data.length;
  };
  const object = (body: string, data?: Uint8Array): void => {
    places.push(size);
    put(`${places.length} 0 obj\n${body}\n`);
    if (data) {
      put('stream\n');
      put(data);
      put('\nendstream\n');
    }
    put('endobj\n');
  };
  put('%PDF-1.4\n');
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`
  );
  object(
    `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`,
    jpeg
  );
  object(`<< /Length ${draw.length} >>`, text.encode(draw));
  const table = size;
  put(
    `xref\n0 ${places.length + 1}\n0000000000 65535 f \n${places.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${places.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  );
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** The sheet as a real PDF; null where the browser does not let a page read what it drew (Safari). */
export async function printed(file: EmailAttachment): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!isSheet(file)) return null;
  try {
    const image = new Image();
    image.src = file.url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth * SCALE;
    canvas.height = image.naturalHeight * SCALE;
    const paint = canvas.getContext('2d')!;
    paint.fillStyle = '#ffffff';
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
    return blob && pageWith(new Uint8Array(await blob.arrayBuffer()), canvas.width, canvas.height);
  } catch {
    return null;
  }
}
