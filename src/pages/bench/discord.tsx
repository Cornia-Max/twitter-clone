import { newId } from '@/kernel/ids';
import { clock, DAY } from '@/kernel/clock';
import { Bench } from '@/os/bench';
import discord from '@/modules/discord/module';
import { setMe } from '@/modules/discord/engine/state';
import google from '@/modules/google/module';
import { accountsOf, createAccount, restrictAccount } from '@/world/accounts';
import { rememberActor } from '@/world/actors';
import { currentCompany, employ, saveCompany } from '@/world/company';
import { secrets } from '@/world/settings';
import { persona } from '@/world/personas';
import type { Restriction } from '@/contracts/identity';

const modules = [discord, google];

/**
 * `&as=player`: already signed in. `&as=founder`: also has a company with four people.
 * `&friends`: the four are friends as well. `&key=none`: without a Claude key. `&restricted=limited|suspended|banned`: Discord has acted against the account.
 */
async function seed(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const as = params.get('as');
  if (params.get('key') === 'none') secrets.set((s) => void (s.anthropicKey = ''));
  if (!as || accountsOf('discord').length) return;
  await createAccount({
    service: 'discord',
    displayName: 'Alex',
    username: 'alexrivera',
    email: 'alex.rivera.sim@gmail.com',
    password: 'correct-horse'
  });
  const restricted = params.get('restricted') as Restriction['kind'] | null;
  if (restricted)
    restrictAccount(accountsOf('discord')[0].id, {
      kind: restricted,
      reason: 'Sending unsolicited bulk messages to people you do not know.',
      until: restricted === 'suspended' ? clock.now() + 7 * DAY : undefined,
      label: 'Discord'
    });
  if (as !== 'founder') return;
  const now = clock.now();
  if (!currentCompany())
    saveCompany({
      id: newId('co'),
      name: 'Tidepool',
      legalName: 'Tidepool Labs, Inc.',
      type: 'C Corporation',
      state: 'DE',
      status: 'active',
      sector: 'Developer tools',
      description: 'Finds the slow query before your users do.',
      filedAt: now - 60 * DAY,
      sharesAuthorized: 10_000_000,
      holders: [{ name: 'Alex Rivera', shares: 8_000_000, class: 'common' }]
    });
  const team = [
    ['Founding engineer', 'Engineering', 'backend'],
    ['Product designer', 'Design', 'design'],
    ['Data engineer', 'Research', 'data'],
    ['Growth lead', 'Marketing', 'marketing']
  ];
  team.forEach(([title, department, skill], i) => {
    const actor = rememberActor(persona(`bench-employee:${i + 3}`));
    employ({
      id: newId('emp'),
      actorId: actor.id,
      title,
      department,
      skills: { [skill]: 0.8 },
      salaryCents: 14_000_000,
      equityBps: 50,
      hiredAt: now,
      startsAt: now,
      status: 'active',
      morale: 0.8
    });
    if (params.has('friends')) setMe((me) => void (me.relations[actor.id] = { kind: 'friend', at: now }));
  });
}

export default function Page(): React.JSX.Element {
  return <Bench modules={modules} seed={seed} />;
}
