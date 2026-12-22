import agency from '@/modules/agency/module';
import bank from '@/modules/bank/module';
import compute from '@/modules/compute/module';
import spheron from '@/modules/spheron/module';
import chrome from '@/modules/chrome/module';
import google from '@/modules/google/module';
import settings from '@/modules/settings/module';
import threats from '@/modules/threats/module';
import web from '@/modules/web/module';
import * as account from '@/modules/spheron/engine/account';
import { createApiKey } from '@/modules/spheron/engine/keys';
import { perform } from '@/world/deeds';
import { vfs } from '@/kernel/vfs';
import { service } from '@/kernel/services';
import { bus } from '@/kernel/bus';
import { DAY, HOUR, clock } from '@/kernel/clock';
import {
  award,
  comment,
  launch,
  program,
  setSeverity,
  setState,
  submit
} from '@/modules/threats/engine/bounty';
import { addCrew } from '@/modules/threats/engine/crews';
import { putUp } from '@/modules/threats/engine/pages';
import { Bench, devHandle } from '@/os/bench';
import { createAccount } from '@/world/accounts';
import { deliverEmail, playerEmail } from '@/world/comms';
import { money } from '@/world/money';
import { getPlayer } from '@/world/player';
import type { ModuleDef } from '@/contracts/module';
import type { Trade } from '@/modules/threats/engine/state';

/** Links in a mail open in the browser of this bench. */
const links: ModuleDef = {
  id: 'bench-links',
  start: () =>
    bus.on('os.openUrl', ({ url }) =>
      (window as { __bench?: { show(to: { url: string }): void } }).__bench?.show({ url })
    )
};

/** A site that hands out its customers and a key to the player's cloud account. */
async function leaveThingsOpen(): Promise<void> {
  await account.enter({ name: 'Alex Rivera', email: 'alex.rivera.sim@gmail.com', via: 'google' });
  account.createTeam('Lumen Labs');
  const card = Object.values(money.get().cards)[0];
  if (card) service('cloud').topUp(20_000, { cardId: card.id }, 'spheron');
  const made = await createApiKey('site', null);
  if (!made.ok) return;
  const volume = 'site_lumen';
  await vfs.write(
    volume,
    '/index.html',
    '<!doctype html><title>Lumen</title><h1>Lumen Labs</h1><script src="/app.js"></script>'
  );
  await vfs.write(volume, '/app.js', `const KEY = '${made.secret}';`);
  await vfs.write(
    volume,
    '/export/customers.json',
    JSON.stringify(
      Array.from({ length: 214 }, (_, i) => ({
        id: i,
        email: `reader${i}@mail.example`,
        name: `Reader ${i}`
      }))
    )
  );
  const web = service('web');
  await web.deploy(web.createProject({ name: 'lumen-labs', volume }).id, 'first version');
}

/** A bounty program with reports, and a fake page. `?bare` starts without an account at HackerOne. */
async function seed(): Promise<void> {
  const params = new URLSearchParams(location.search);
  Object.assign(devHandle, {
    /** Somebody with these trades does this now. */
    attack: async (trades: Trade[], power: string, args = {}) => {
      const crew = addCrew(
        {
          name: `Bench ${trades.join(' ')}`,
          role: 'vandal',
          motive: 'Money.',
          voice: 'short',
          trades,
          patience_days: 5,
          skill: 0.6
        },
        clock.now()
      );
      return crew && perform(crew.actorId, power, args);
    }
  });
  const me = getPlayer();
  if (!me || program() || params.has('bare')) return;
  const now = clock.now();
  await createAccount({
    service: 'hackerone',
    username: 'arivera',
    displayName: `${me.firstName} ${me.lastName}`,
    email: playerEmail()?.email,
    password: 'bench-only'
  });
  const [account] = Object.values(money.get().accounts);
  launch({
    name: 'Lumen Labs',
    assets: ['lumenlabs.dev', 'api.lumenlabs.dev', '*.lumenlabs.dev', 'huggingface.co/lumenlabs/tiny-moe'],
    table: { critical: 150_000, high: 60_000, medium: 20_000, low: 5_000 },
    method: account ? { accountId: account.id } : null
  });
  const crews = [
    {
      name: 'nullwren',
      role: 'finder' as const,
      motive: 'Wants a clean record and rent money.',
      voice: 'lowercase, dry, exact',
      trades: ['research' as const],
      patience_days: 14,
      skill: 0.8
    },
    {
      name: 'BugHunterPro99',
      role: 'beggar' as const,
      motive: 'Sends the same report to forty companies a day.',
      voice: 'Dear Sir, urgent, capital letters',
      trades: ['research' as const],
      patience_days: 3,
      skill: 0.1
    }
  ].map((c) => addCrew(c, now - 9 * DAY));
  const [good, poor] = crews.map((c) => c?.actorId ?? '');
  const first = submit({
    actorId: good,
    title: 'api.lumenlabs.dev/subscribers answers without a session',
    body: 'was looking at the signup form and the list behind it answers anybody who asks.\n\n**what comes back:** `email`, `name`, `signed_up_at` for everyone on the list, no cookie needed.\n\n**impact:** your whole mailing list is public. i stopped after the first page and deleted it.',
    at: now - 6 * DAY
  });
  submit({
    actorId: poor,
    title: 'CRITICAL: Missing security header on homepage',
    body: 'Dear Security Team,\n\nI am found a CRITICAL vulnerability in your website. The header `X-Frame-Options` is missing.\n\nKindly inform me about the bounty amount.',
    at: now - 5 * HOUR
  });
  if (first) {
    setSeverity(first.id, 'high');
    setState(first.id, 'triaged', 'Confirmed, we can see it. Working on it now.');
    comment(
      first.id,
      'The route checks for a session since the deployment a minute ago. Could you have another look?'
    );
    award(first.id, 60_000, 0, 'Thank you for stopping after the first page.');
  }
  const crook = addCrew(
    {
      name: 'Mr. Pell',
      role: 'crook',
      motive: 'Quota.',
      voice: 'smooth office English',
      trades: ['people'],
      patience_days: 6,
      skill: 0.7
    },
    now - 8 * DAY
  );
  if (crook) {
    const page = putUp('google', crook.actorId, now - HOUR);
    deliverEmail({
      from: { name: 'Google Account Team', email: `no-reply@${page.host}` },
      subject: 'Your storage is full, mail will be returned',
      text: `Hello,\n\nyour Google account has used 100% of its storage. New messages are returned to the sender from tomorrow.\n\nConfirm your account to keep receiving mail.\n\nhttps://${page.host}/`,
      provenance: 'simulated',
      at: now - HOUR
    });
  }
  if (params.has('open')) await leaveThingsOpen();
  void service('security').posture();
}

export default function ThreatsBench(): React.JSX.Element {
  return (
    <Bench
      modules={[web, agency, bank, compute, spheron, chrome, google, settings, threats, links]}
      seed={seed}
    />
  );
}
