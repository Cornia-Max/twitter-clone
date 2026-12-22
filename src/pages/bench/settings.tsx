import settings from '@/modules/settings/module';
import { usage } from '@/brain';
import { priceOf } from '@/brain/models';
import { callLog, notificationHistory } from '@/modules/settings/engine/state';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { slices } from '@/kernel/slice';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { Bench, devHandle } from '@/os/bench';
import { createAccount, restrictAccount } from '@/world/accounts';
import { notify } from '@/world/comms';
import { player } from '@/world/player';
import { secrets, settings as worldSettings } from '@/world/settings';
import type { ModuleDef, SurfaceProps } from '@/contracts/module';

const Blank = ({ host, path }: SurfaceProps): React.JSX.Element => (
  <div className='h-full bg-black p-6 text-white' data-landed>
    {host}
    {path}
  </div>
);
const store = (
  developer: string,
  sizeMb: number
): NonNullable<NonNullable<ModuleDef['apps']>[0]['store']> => ({
  developer,
  sizeMb,
  category: 'Social',
  rating: 4.2,
  reviews: '1M',
  downloads: '1B+',
  summary: '',
  description: ''
});
const others: ModuleDef = {
  id: 'bench-apps',
  apps: [
    { id: 'x', name: 'X', brand: 'x', component: Blank, preinstalled: true, store: store('X Corp.', 78) },
    {
      id: 'gmail',
      name: 'Gmail',
      brand: 'gmail',
      component: Blank,
      preinstalled: true,
      store: store('Google LLC', 92)
    },
    { id: 'files', name: 'Files', brand: 'files', component: Blank, preinstalled: true },
    { id: 'play', name: 'Play Store', brand: 'play', component: Blank, preinstalled: true },
    {
      id: 'discord',
      name: 'Discord',
      brand: 'discord',
      component: Blank,
      preinstalled: true,
      store: store('Discord Inc.', 104)
    }
  ]
};

const MODELS = [
  ['claude-haiku-5-5', 'Claude Haiku 5.5'],
  ['claude-sonnet-5', 'Claude Sonnet 5'],
  ['claude-opus-5-6', 'Claude Opus 5.6']
].map(([id, name]) => ({ id, name, price: priceOf(id), supportsEffort: true }));
const DAILY_USD = [0.12, 0.31, 0.08, 0.44, 0.52, 0.19, 0, 0.27, 0.61, 0.38, 0.23, 0.72, 0.4, 0.34];

/** ?empty=1 leaves the world without a history · ?nokey=1 without a key · ?google=1 with a pretend Google sign-in */
async function seed(): Promise<void> {
  const params = new URLSearchParams(location.search);
  Object.assign(devHandle, { player, secrets, settings: worldSettings, usage, callLog, notificationHistory });
  if (params.has('google'))
    provide('googleSignIn', async () => {
      const account = await createAccount({
        service: 'google',
        displayName: 'Second Self',
        email: 'second.self.sim@gmail.com',
        password: 'bench'
      });
      return { id: account.id, name: account.displayName, email: account.email ?? '' };
    });
  if (params.has('nokey')) secrets.set((s) => void (s.anthropicKey = ''));
  if (sessionStorage.getItem('bench-settings')) return;
  sessionStorage.setItem('bench-settings', '1');
  if (params.has('empty')) return;

  const now = clock.now();
  worldSettings.set((s) => {
    s.availableModels = MODELS;
    s.model = MODELS[0];
  });
  usage.set((s) => {
    DAILY_USD.forEach((usd, i) => {
      const key = new Date(now - (DAILY_USD.length - 1 - i) * DAY).toLocaleDateString('en-CA');
      const part = (share: number): { usd: number; calls: number } => ({
        usd: usd * share,
        calls: Math.round((usd * share) / 0.0012)
      });
      const byTask = {
        'x.ambient': part(0.46),
        'x.replies': part(0.24),
        'mail.reply': part(0.14),
        'discord.channel': part(0.1),
        'spheron.support': part(0.06)
      };
      const calls = Object.values(byTask).reduce((sum, t) => sum + t.calls, 0);
      if (usd) s.days[key] = { usd, calls, tokensIn: calls * 4100, tokensOut: calls * 620, byTask };
    });
    s.totalUsd = DAILY_USD.reduce((a, b) => a + b, 0);
  });
  callLog.set((s) => {
    s.calls = [
      'x.replies',
      'x.ambient',
      'mail.reply',
      'x.ambient',
      'discord.channel',
      'spheron.support',
      'x.replies'
    ].map((task, i) => ({
      id: `bench-${i}`,
      at: now - (i * i + 1) * 3 * MINUTE,
      task,
      model: MODELS[0].name,
      usd: 0.0009 + i * 0.0003,
      tokensIn: 3900 + i * 420,
      tokensOut: 480 + i * 90
    }));
    s.problems = [{ at: now - 5 * HOUR, kind: 'rate_limited', message: '' }];
  });
  notify({
    appId: 'x',
    title: 'Mina Park',
    body: 'replied: that table is missing the baseline',
    path: '/notifications',
    silent: true
  });
  notify({ appId: 'gmail', title: 'Spheron Support', body: 'Your node is back online', silent: true });
  await createAccount({
    service: 'x',
    displayName: 'Alex Rivera',
    username: 'alexrivera',
    password: 'demo-password'
  });
  const discord = await createAccount({
    service: 'discord',
    displayName: 'alex',
    email: 'alex.rivera.sim@gmail.com',
    password: 'demo-password'
  });
  restrictAccount(discord.id, {
    kind: 'limited',
    reason: 'Too many friend requests in an hour.',
    label: 'Discord'
  });
  await vfs.write('phone', '/Download/loss-curve.png', new Uint8Array(842_113));
  await vfs.write('phone', '/Documents/budget.csv', 'month,usd\n2026-12,420\n');
  await vfs.write('drive', '/Colab Notebooks/first-try.ipynb', '{"cells":[]}');
  await vfs.write('pod_h100', '/workspace/checkpoints/step-2000.safetensors', new Uint8Array(6_300_000));
  await vfs.write('pod_h100', '/workspace/train.py', 'print("hello")\n');
  await vfs.write('site_portfolio', '/index.html', '<h1>Alex</h1>');
  await slices.flushAll();
}

const Page = (): React.JSX.Element => <Bench modules={[settings, others]} seed={seed} />;
export default Page;
