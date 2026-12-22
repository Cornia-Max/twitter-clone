import dynamic from 'next/dynamic';
import { loadModules } from '@/modules';
import device from '@/modules/device/module';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { Bench } from '@/os/bench';
import { photos, rememberPlace } from '@/modules/device/photos/library';
import { exifDate, writeExif } from '@/modules/device/photos/exif';
import { getPlayer } from '@/world/player';

const SUBJECTS = [
  'Baker Beach San Francisco',
  'Muir Woods path',
  'Golden Gate Bridge fog',
  'Lombard Street',
  'Yosemite valley',
  'espresso cup',
  'sea lion pier 39',
  'Lake Tahoe shore',
  'cable car San Francisco',
  'cat on sofa',
  'Point Reyes lighthouse',
  'server rack'
];

/** A landscape nobody would mistake for a photo, for when the network is not there. */
async function drawn(seed: string): Promise<Uint8Array> {
  const r = rng(seed);
  const canvas = new OffscreenCanvas(1200, 900);
  const c = canvas.getContext('2d')!;
  const hue = r.int(0, 359);
  const sky = c.createLinearGradient(0, 0, 0, 900);
  sky.addColorStop(0, `hsl(${hue} 60% 40%)`);
  sky.addColorStop(1, `hsl(${(hue + 50) % 360} 80% 82%)`);
  c.fillStyle = sky;
  c.fillRect(0, 0, 1200, 900);
  for (let layer = 0; layer < 4; layer++) {
    c.fillStyle = `hsl(${(hue + 160) % 360} ${40 - layer * 6}% ${46 - layer * 11}%)`;
    c.beginPath();
    c.moveTo(0, 900);
    for (let x = 0; x <= 1200; x += 60)
      c.lineTo(x, 420 + layer * 110 + Math.sin(x / (90 + layer * 40) + r.next()) * 60);
    c.lineTo(1200, 900);
    c.fill();
  }
  return new Uint8Array(
    await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 })).arrayBuffer()
  );
}

async function real(subject: string): Promise<Uint8Array | null> {
  const [found] = (await mirror.images(subject, 6)).filter(
    (image) => image.width > image.height && /\.jpe?g/i.test(image.thumbUrl)
  );
  const answer = found && (await mirror.raw(found.thumbUrl, { base64: true }));
  if (answer?.status !== 200 || answer.encoding !== 'base64') return null;
  return Uint8Array.from(atob(answer.body), (char) => char.charCodeAt(0));
}

async function seed(): Promise<void> {
  const params = new URLSearchParams(location.search);
  if (params.has('empty') || (await vfs.exists('phone', '/DCIM/Camera'))) return;
  const now = clock.now();
  const home = getPlayer()?.home;
  if (home) rememberPlace(home.lat, home.lon, home.city);
  const ages = [
    2 * HOUR,
    2.2 * HOUR,
    3 * HOUR,
    3.1 * HOUR,
    DAY + HOUR,
    DAY + 2 * HOUR,
    4 * DAY,
    4.05 * DAY,
    4.1 * DAY,
    41 * DAY,
    41.1 * DAY,
    41.2 * DAY
  ];
  await Promise.all(
    SUBJECTS.map(async (subject, i) => {
      const takenAt = now - ages[i];
      const jpeg =
        (params.has('real') ? await real(subject).catch(() => null) : null) ?? (await drawn(subject));
      const name = `PXL_${exifDate(takenAt).replace(/:/g, '').replace(' ', '_')}${100 + i}.jpg`;
      await vfs.write(
        'phone',
        `/DCIM/Camera/${name}`,
        writeExif(jpeg, { takenAt, ...(home && i < 9 && { lat: home.lat, lon: home.lon }) })
      );
      if (i === 2 || i === 4 || i === 7) photos.set((s) => void s.favourites.push(`/DCIM/Camera/${name}`));
    })
  );
  await vfs.write(
    'phone',
    '/Download/run-15-metrics.csv',
    `step,loss\n${Array.from({ length: 200 }, (_, i) => `${i * 10},${(3.2 * Math.exp(-i / 60) + 1.8).toFixed(4)}`).join('\n')}\n`
  );
  await vfs.write(
    'phone',
    '/Download/train.py',
    'import torch\n\nmodel = torch.nn.Linear(8, 1)\nprint(model)\n'
  );
  await vfs.write(
    'phone',
    '/Documents/eval-notes.md',
    '# Run 15\n\n- lower warmup\n- 2 epochs\n- loss 1.84\n'
  );
  const { zipSync, strToU8 } = await import('fflate');
  await vfs.write(
    'phone',
    '/Download/landing-page.zip',
    zipSync({
      'landing/index.html': strToU8('<h1>Hello</h1>'),
      'landing/style.css': strToU8('h1 { color: teal }')
    })
  );
  await vfs.write('drive', '/Budget 2027.csv', 'month,compute,rent\nJanuary,420,1800\nFebruary,510,1800\n');
  await vfs.write(
    'drive',
    '/Colab Notebooks/first-steps.ipynb',
    '{"nbformat":4,"nbformat_minor":5,"metadata":{},"cells":[]}'
  );
  await vfs.write(
    'drive',
    '/Research/reading-list.md',
    '# Reading list\n\n1. Attention Is All You Need\n2. LoRA\n'
  );
}

/** Options besides those of every bench: `real` seeds photographs from Wikimedia Commons, `empty` seeds nothing. */
export default dynamic(
  async () => {
    // The store needs something to sell: the apps of the others, without what they do in the background.
    const others = (await loadModules()).filter(({ id }) => id !== 'device');
    const modules = [device, ...others.map(({ id, apps, sites }) => ({ id, apps, sites }))];
    return function DeviceBench(): React.JSX.Element {
      return <Bench modules={modules} seed={seed} />;
    };
  },
  { ssr: false }
);
