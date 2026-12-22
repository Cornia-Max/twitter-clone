import google from '@/modules/google/module';
import localModule from '@/modules/local/module';
import { clock } from '@/kernel/clock';
import { Bench } from '@/os/bench';
import { createAccount } from '@/world/accounts';
import { mail, sms } from '@/world/comms';
import { agreements, payObligation, signAgreement } from '@/world/agreements';
import { playerName } from '@/world/player';
import * as civic from '@/modules/local/engine/civic';
import * as insurance from '@/modules/local/engine/insurance';
import { chats } from '@/modules/local/engine/desk';
import * as billing from '@/modules/local/engine/billing';
import { settleIn } from '@/modules/local/engine/dwelling';
import { billDocument } from '@/modules/local/bill';
import * as property from '@/modules/local/engine/property';
import * as state from '@/modules/local/engine/state';
import * as town from '@/modules/local/engine/town';
import { mirror } from '@/mirror';
import { player } from '@/world/player';

/** Options: `town=<city>` moves the demo player there first, `login=<provider id>` signs in to that customer area. */
async function seed(): Promise<void> {
  Object.assign(window, {
    __local: {
      ...state,
      ...billing,
      ...property,
      ...town,
      ...civic,
      ...insurance,
      billDocument,
      clock,
      mail,
      sms,
      chats,
      agreements,
      payObligation,
      signAgreement
    }
  });
  const params = new URLSearchParams(location.search);
  const wanted = params.get('town');
  await settleIn();
  while (!state.local.get().dwelling) await new Promise((resolve) => setTimeout(resolve, 200));
  const [place] = wanted ? await mirror.searchPlace(wanted) : [];
  if (place && state.local.get().dwelling?.place.city !== place.city) {
    state.local.set((s) => {
      s.dwelling = null;
      s.accounts = {};
      s.bills = [];
    });
    player.set((s) => {
      if (s.me) s.me.home = place;
    });
    while (!state.local.get().dwelling) await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const login = params.get('login');
  if (login)
    await createAccount({
      service: `local-${login}`,
      displayName: playerName(),
      email: 'alex.rivera.sim@gmail.com',
      password: 'practice'
    });
}

export default function LocalBench(): React.JSX.Element {
  return <Bench modules={[localModule, google]} seed={seed} />;
}
