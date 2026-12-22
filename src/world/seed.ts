import { accountsOf, createAccount } from './accounts';
import { issueCard, money, openAccount } from './money';
import { player } from './player';
import { secrets, settings } from './settings';
import { DEFAULT_MODEL, priceOf } from '@/brain/models';
import { clock, DAY } from '@/kernel/clock';
import { os, allApps, osUi } from '@/os/api';

/** A ready-made life for development and tests, so nobody has to click through setup. Never used in a normal boot. */
export async function seedDemoWorld(): Promise<void> {
  if (!player.get().me)
    player.set((s) => {
      s.me = {
        firstName: 'Alex',
        lastName: 'Rivera',
        birthday: '1998-04-12',
        phone: '+1 (415) 555-0142',
        carrier: 'Mirror Mobile',
        home: {
          lat: 37.77,
          lon: -122.42,
          city: 'San Francisco',
          region: 'California',
          country: 'United States',
          countryCode: 'US',
          timezone: 'America/Los_Angeles'
        },
        startingCapitalCents: 100_000_000,
        createdAt: clock.now() - 3 * DAY,
        setupComplete: true
      };
    });
  if (!accountsOf('google').length)
    await createAccount({
      service: 'google',
      displayName: 'Alex Rivera',
      email: 'alex.rivera.sim@gmail.com',
      password: 'demo-password',
      phone: '+1 (415) 555-0142'
    });
  if (!Object.keys(money.get().accounts).length) {
    const checking = openAccount({
      kind: 'checking',
      institution: 'chase',
      name: 'Total Checking',
      balanceCents: 100_000_000
    });
    issueCard({ accountId: checking.id, kind: 'debit', label: 'Chase Debit' });
    const card = openAccount({
      kind: 'credit',
      institution: 'chase',
      name: 'Freedom Unlimited',
      creditLimitCents: 2_500_000,
      aprBps: 2249
    });
    issueCard({ accountId: card.id, kind: 'credit', label: 'Freedom Unlimited' });
  }
  if (process.env.NEXT_PUBLIC_CLAUDE_BASE_URL && !secrets.get().anthropicKey) {
    secrets.set((s) => void (s.anthropicKey = 'sk-ant-mock'));
    settings.set(
      (s) =>
        void (s.model = {
          id: DEFAULT_MODEL,
          name: 'Claude Haiku 5.5',
          price: priceOf(DEFAULT_MODEL),
          supportsEffort: true
        })
    );
  }
  os.set((s) => {
    for (const { id } of allApps()) if (!s.installed.includes(id)) s.installed.push(id);
  });
  osUi.set((s) => void (s.locked = false));
}
