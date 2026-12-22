import chrome from '@/modules/chrome/module';
import compute from '@/modules/compute/module';
import google from '@/modules/google/module';
import runtime from '@/modules/runtime/module';
import spheron from '@/modules/spheron/module';
import termux from '@/modules/termux/module';
import web from '@/modules/web/module';
import * as account from '@/modules/spheron/engine/account';
import { loadOffers } from '@/modules/spheron/engine/catalog';
import { deploy } from '@/modules/spheron/engine/deploy';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { fastForward } from '@/kernel/world';
import { Bench, devHandle } from '@/os/bench';
import { restrictAccount } from '@/world/accounts';
import { money } from '@/world/money';

const PUBLIC_KEY =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f alex@phone';

async function customer(): Promise<void> {
  await account.enter({ name: 'Alex Rivera', email: 'alex.rivera.sim@gmail.com', via: 'google' });
  account.createTeam('Rivera Labs');
}

function fund(cents: number): void {
  const card = Object.values(money.get().cards)[0];
  if (card) service('cloud').topUp(cents, { cardId: card.id }, 'spheron');
}

/** Credits, a key, one instance that has ended and one that runs. */
async function instances(): Promise<void> {
  const cloud = service('cloud');
  fund(10_000);
  const key = cloud.addSshKey({ name: 'phone', publicKey: PUBLIC_KEY }, 'spheron');
  const offers = await loadOffers();
  const cheap = offers.filter((o) => o.available > 0 && o.vm.operator !== 'data-crunch');
  const rent = async (gpu: string, name: string): Promise<string | undefined> => {
    for (const offer of cheap.filter((o) => o.vm.gpuType.startsWith(gpu) && o.tier !== 'spot').slice(0, 4)) {
      const result = await deploy({
        offer,
        name,
        os: offer.vm.osOptions[0],
        sshKeyId: key.ok ? key.key.id : undefined
      });
      if (result.ok) return result.machine.id;
    }
    return undefined;
  };
  const first = await rent('L40S', 'dataset-prep');
  await fastForward(2 * HOUR);
  if (first) service('compute').terminate(first);
  await rent('H100', 'finetune-7b');
  await rent('RTX', 'notebook');
  await fastForward(35 * MINUTE);
}

/**
 * ?seed=new somebody without an account · ?seed=customer an empty account · ?seed=instances credits and machines.
 * World time is real time again after a reload, so what a seed has skipped is skipped once more.
 */
async function seed(): Promise<void> {
  Object.assign(devHandle, {
    spheron: { ...account, loadOffers, deploy },
    fund,
    suspend: () => {
      const me = account.me();
      if (me)
        restrictAccount(me.id, {
          kind: 'suspended',
          reason: 'A card payment of this account is disputed.',
          label: 'Spheron'
        });
    }
  });
  const wanted = new URLSearchParams(location.search).get('seed') ?? 'instances';
  const skipped = Number(sessionStorage.getItem('bench-spheron-skipped'));
  if (skipped) clock.advance(skipped);
  if (wanted === 'new' || sessionStorage.getItem('bench-spheron') === wanted) return;
  sessionStorage.setItem('bench-spheron', wanted);
  await customer();
  if (wanted === 'instances') await instances();
  sessionStorage.setItem('bench-spheron-skipped', String(clock.now() - Date.now()));
}

const Page = (): React.JSX.Element => (
  <Bench modules={[runtime, web, google, chrome, compute, termux, spheron]} seed={seed} />
);
export default Page;
