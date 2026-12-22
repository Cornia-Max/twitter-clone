import { Bench } from '@/os/bench';
import { accountsOf, createAccount } from '@/world/accounts';
import { secrets } from '@/world/settings';
import * as engine from '@/modules/x/engine';
import x from '@/modules/x/module';
import type { ModuleDef } from '@/contracts/module';

const modules: ModuleDef[] = [x];

/** `?guest` leaves X without an account, `?nokey` leaves the world without a Claude key. */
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
  Object.assign(window, { __x: engine });
}

export default function XBench(): React.JSX.Element {
  return <Bench modules={modules} seed={seed} />;
}
