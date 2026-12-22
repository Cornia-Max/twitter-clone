import { hash } from '@/kernel/rng';
import { canvasOf, dataUrlOf, imageOf } from '@/world/pictures/files';
import { currentAccount } from '@/world/accounts';
import { getPlayer } from '@/world/player';
import { homeAddress, ownersOf } from './facts';
import type { Company } from '@/contracts/company';
import type { Picture } from './print';

/** Pictures on papers. Only a browser can make them; without one a paper is just words. */

let draws: boolean | undefined;
const canDraw = (): boolean =>
  (draws ??= typeof document !== 'undefined' && typeof createImageBitmap === 'function');

function jpegOf(canvas: HTMLCanvasElement, quality = 0.9): Picture {
  const [, data = ''] = canvas.toDataURL('image/jpeg', quality).split(',');
  return {
    jpeg: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
    width: canvas.width,
    height: canvas.height
  };
}

async function picture(url: string | undefined): Promise<HTMLImageElement | null> {
  if (!url || !canDraw()) return null;
  try {
    const data = await dataUrlOf(url);
    return data ? await imageOf(data) : null;
  } catch {
    return null;
  }
}

export async function logoFor(company: Company): Promise<Picture | undefined> {
  const image = await picture(company.logoUrl);
  if (!image) return undefined;
  const { canvas, context } = canvasOf(256, 256);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 256, 256);
  context.drawImage(image, 0, 0, 256, 256);
  return jpegOf(canvas);
}

const W = 1040;
const H = 656;
/** Hills of this world and a number of its own: nobody's real card looks like that. */
function card(
  context: CanvasRenderingContext2D,
  top: number,
  person: { name: string; born: string; address: string; number: string },
  photo: HTMLImageElement | null
): void {
  const c = context;
  c.save();
  c.translate(0, top);
  c.beginPath();
  c.roundRect(0, 0, W, H, 40);
  c.clip();
  c.fillStyle = '#f3efe4';
  c.fillRect(0, 0, W, H);
  for (let i = 0; i < 9; i++) {
    c.beginPath();
    c.moveTo(0, 330 + i * 38);
    for (let x = 0; x <= W; x += 20)
      c.lineTo(x, 330 + i * 38 + Math.sin(x / (120 + i * 14) + i * 1.7 + (hash(person.name) % 7)) * 26);
    c.lineTo(W, H);
    c.lineTo(0, H);
    c.fillStyle = `rgba(${70 - i * 4}, ${132 - i * 5}, ${118 + i * 4}, .07)`;
    c.fill();
  }
  c.fillStyle = '#17443e';
  c.fillRect(0, 0, W, 104);
  c.fillStyle = '#f3efe4';
  c.font = '700 44px Georgia, serif';
  c.fillText('Mirrorworld', 44, 68);
  c.font = '500 26px system-ui, sans-serif';
  c.textAlign = 'right';
  c.fillText('Card of a person of this world', W - 44, 64);
  c.textAlign = 'left';

  c.save();
  c.beginPath();
  c.roundRect(44, 144, 288, 360, 22);
  c.clip();
  if (photo) {
    const scale = Math.max(288 / photo.width, 360 / photo.height);
    c.drawImage(
      photo,
      44 + (288 - photo.width * scale) / 2,
      144 + (360 - photo.height * scale) / 2,
      photo.width * scale,
      photo.height * scale
    );
  } else {
    // A drawn head and shoulders in tones that belong to the name.
    const tone = hash(`skin:${person.name}`) % 4;
    c.fillStyle = '#cfdcd4';
    c.fillRect(44, 144, 288, 360);
    c.fillStyle = '#2f5d57';
    c.beginPath();
    c.ellipse(188, 520, 150, 120, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = ['#e9c3a0', '#c98f63', '#8d5a3b', '#f1d3bb'][tone];
    c.fillRect(162, 360, 52, 60);
    c.beginPath();
    c.ellipse(188, 306, 72, 88, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = ['#3b2a20', '#1d1714', '#120f0e', '#6b4a2f'][(tone + (hash(person.name) % 2)) % 4];
    c.beginPath();
    c.ellipse(188, 262, 80, 60, 0, Math.PI, 0);
    c.fill();
    c.fillStyle = '#22201e';
    for (const x of [162, 214]) {
      c.beginPath();
      c.ellipse(x, 304, 6, 7, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.strokeStyle = '#7c4334';
    c.lineWidth = 5;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(188, 334, 24, 0.3, Math.PI - 0.3);
    c.stroke();
  }
  c.restore();

  const field = (label: string, value: string, y: number, size = 40): void => {
    c.fillStyle = '#5d6b66';
    c.font = '500 23px system-ui, sans-serif';
    c.fillText(label, 376, y);
    c.fillStyle = '#16211e';
    let fit = size;
    do c.font = `600 ${fit}px system-ui, sans-serif`;
    while (c.measureText(value).width > W - 376 - 44 && --fit > 18);
    c.fillText(value, 376, y + 42);
  };
  field('Name', person.name, 172, 46);
  field('Date of birth', person.born, 268);
  // Two lines are enough for any address.
  const parts = person.address.split(', ');
  const half = Math.ceil(parts.length / 2);
  field('Address', parts.slice(0, half).join(', '), 364, 34);
  c.fillText(parts.slice(half).join(', '), 376, 446);
  field('Card number', person.number, 490, 34);
  c.fillStyle = '#17443e';
  c.fillRect(0, H - 78, W, 78);
  c.fillStyle = '#f3efe4';
  c.font = '600 27px system-ui, sans-serif';
  c.fillText('Not an identity document. Valid only inside the game Mirrorworld.', 44, H - 30);
  c.restore();
}

/** One card per owner, below one another, with the words that stand on them. */
export async function idCards(company: Company): Promise<Picture & { words: string }> {
  const me = getPlayer();
  const people = ownersOf(company)
    .slice(0, 3)
    .map((o) => ({
      name: o.name,
      born: o.born ?? '',
      address: o.address || (o.isPlayer ? homeAddress() : ''),
      number: `MW-${String(hash(`card:${o.name}:${o.born}`) % 1e8).padStart(8, '0')}`,
      isPlayer: o.isPlayer
    }));
  const words = people
    .map(
      (p) =>
        `Scan in colour, front of a plastic identity card, sharp, all four corners visible\nOn the card, left: photo of the holder, face from the front, clearly visible\nPrinted on the card:\nName: ${p.name}\nDate of birth: ${p.born}\nAddress: ${p.address}\nCard number: ${p.number}`
    )
    .join('\n');
  if (!canDraw()) return { jpeg: new Uint8Array(), width: W, height: H, words };
  const { canvas, context } = canvasOf(W, people.length * H + (people.length - 1) * 40);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const photo = await picture(
    me?.avatarUrl ?? currentAccount('google')?.avatarUrl ?? currentAccount('x')?.avatarUrl
  );
  people.forEach((person, i) => card(context, i * (H + 40), person, person.isPlayer ? photo : null));
  return { ...jpegOf(canvas), words };
}
