import chrome from '@/modules/chrome/module';
import deals from '@/modules/deals/module';
import google from '@/modules/google/module';
import law from '@/modules/law/module';
import outside from '@/modules/outside/module';
import { HOUR, clock } from '@/kernel/clock';
import { service } from '@/kernel/services';
import {
  openMarket,
  proposeEngagement,
  signEngagement,
  addDraft,
  writeToLawyer
} from '@/modules/law/engine/counsel';
import { law as state } from '@/modules/law/engine/state';
import { makeOffer } from '@/modules/law/engine/settle';
import { Bench } from '@/os/bench';
import { createAccount } from '@/world/accounts';
import { rememberActor } from '@/world/actors';
import { playerEmail } from '@/world/comms';
import { money, openAccount } from '@/world/money';
import { persona } from '@/world/personas';
import { getPlayer, player } from '@/world/player';

const HOMES = {
  GB: {
    city: 'London',
    region: 'England',
    country: 'United Kingdom',
    countryCode: 'GB',
    lat: 51.51,
    lon: -0.13,
    timezone: 'Europe/London'
  },
  JM: {
    city: 'Kingston',
    region: 'Kingston',
    country: 'Jamaica',
    countryCode: 'JM',
    lat: 17.98,
    lon: -76.79,
    timezone: 'America/Jamaica'
  },
  DE: {
    city: 'Berlin',
    region: 'Berlin',
    country: 'Germany',
    countryCode: 'DE',
    lat: 52.52,
    lon: 13.4,
    timezone: 'Europe/Berlin'
  }
};

/** Two suits and a lawyer. `?bare` leaves all of that out, `?engaged` signs the lawyer up, `?home=GB` moves the player. */
async function seed(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const home = HOMES[params.get('home') as keyof typeof HOMES];
  if (home) player.set((s) => void (s.me && Object.assign(s.me.home, home)));
  const me = getPlayer();
  if (!me || Object.keys(state.get().cases).length) return;
  openAccount({ institution: 'Chase', name: 'Checking', kind: 'checking', balanceCents: 4_000_000 });
  if (params.has('bare')) return;
  const name = `${me.firstName} ${me.lastName}`;
  await createAccount({ service: 'pacer', username: 'arivera', displayName: name, password: 'bench-only' });
  await createAccount({ service: 'clio', displayName: name, email: playerEmail()?.email });
  const now = clock.now();
  const ann = rememberActor({
    ...persona('law-bench-ann'),
    id: 'p_bench_ann',
    name: 'Ann Lee',
    handles: { email: 'ann.lee@leeworks.example' }
  });
  const studio = rememberActor({
    ...persona('law-bench-studio'),
    id: 'org:harborlane.example',
    kind: 'org',
    name: 'Harbor Lane Studio LLC',
    handles: { email: 'office@harborlane.example' }
  });
  const court = service('law');
  court.open({
    kind: 'ip',
    cause: 'copyright infringement',
    facts: `${name} published a dataset on Hugging Face that contains 412 photographs by Harbor Lane Studio LLC. The studio asked for removal twice.`,
    demandCents: 9_000_000,
    relief: 'Removal of the photographs from the dataset',
    playerIs: 'defendant',
    actorId: studio.id,
    immediately: true,
    at: now - 20 * HOUR
  });
  court.open({
    kind: 'small_claims',
    cause: 'unpaid invoice',
    facts: `Ann Lee designed a logo for ${name}. The invoice of $2,400 was not paid.`,
    demandCents: 240_000,
    playerIs: 'defendant',
    actorId: ann.id,
    immediately: true,
    at: now - 30 * HOUR
  });
  await openMarket().catch(() => undefined);
  const [lawyer] = Object.values(state.get().lawyers).sort((a, b) => b.skill - a.skill);
  const file = court.cases().find(({ kind }) => kind === 'ip');
  if (!lawyer || !file) return;
  const engagement = proposeEngagement(lawyer.id, {
    about: 'Defence against the claim of Harbor Lane Studio LLC',
    retainerCents: 250_000,
    caseId: file.id,
    at: now - 6 * HOUR
  });
  if (!engagement || !params.has('engaged')) return;
  const [account] = Object.values(money.get().accounts);
  signEngagement(engagement.id, name, { accountId: account.id });
  addDraft(
    engagement.id,
    {
      type: 'answer',
      title: 'Answer to Complaint',
      text: 'Defendant admits that the dataset was published and denies the remaining allegations.\n\nFirst defence: the photographs were licensed under terms that permit redistribution.\n\nDefendant asks that the complaint be dismissed.'
    },
    now
  );
  makeOffer(file.id, 'plaintiff', {
    amountCents: 1_800_000,
    terms: 'The photographs are removed within three days.',
    at: now
  });
  writeToLawyer(engagement.id, 'The license file is in the repository. I never saw their first message.');
}

export default function LawBench(): React.JSX.Element {
  return <Bench modules={[chrome, google, deals, outside, law]} seed={seed} />;
}
