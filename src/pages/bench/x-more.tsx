import { Bench } from '@/os/bench';
import { accountsOf, createAccount } from '@/world/accounts';
import { offerAgreement, signAgreement } from '@/world/agreements';
import { saveCompany } from '@/world/company';
import { secrets } from '@/world/settings';
import * as engine from '@/modules/x/engine';
import * as state from '@/modules/x/engine/state';
import * as partners from '@/modules/x/more/engine/partners';
import * as premium from '@/modules/x/more/engine/premium';
import * as communities from '@/modules/x/more/engine/communities';
import bank from '@/modules/bank/module';
import deals from '@/modules/deals/module';
import google from '@/modules/google/module';
import x from '@/modules/x/module';
import type { ModuleDef } from '@/contracts/module';

const modules: ModuleDef[] = [x, deals, bank, google];

/** `?guest` leaves X without an account, `?nokey` the world without a Claude key, `?big` gives the account an audience. */
async function seed(): Promise<void> {
  const options = new URLSearchParams(location.search);
  if (options.has('nokey')) secrets.set((s) => void (s.anthropicKey = ''));
  if (!options.has('guest') && !accountsOf('x').length)
    await createAccount({
      service: 'x',
      displayName: 'Alex Rivera',
      username: 'alexrivera_sim',
      email: 'alex.rivera.sim@gmail.com',
      password: 'bench-only-password',
      data: {
        bio: 'Building things with small models. Notes on what worked and what did not.',
        location: 'Austin, TX'
      }
    });
  Object.assign(window, {
    __x: {
      ...engine,
      ...state,
      ...partners,
      ...communities,
      ...premium,
      offerAgreement,
      signAgreement,
      saveCompany,
      createAccount
    }
  });
}

export default function XMoreBench(): React.JSX.Element {
  return <Bench modules={modules} seed={seed} />;
}
