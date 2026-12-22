import compute from '@/modules/compute/module';
import google from '@/modules/google/module';
import huggingface from '@/modules/huggingface/module';
import notebooks from '@/modules/notebooks/module';
import runtime from '@/modules/runtime/module';
import web from '@/modules/web/module';
import { confirmEmail, signUp } from '@/modules/huggingface/engine/account';
import { createToken } from '@/modules/huggingface/engine/tokens';
import { secrets } from '@/modules/notebooks/colab/engine/store';
import { setRunSource } from '@/modules/notebooks/wandb/engine/runs';
import { Bench, devHandle } from '@/os/bench';
import { accountsOf, createAccount, currentAccount } from '@/world/accounts';

/** ?hub: a Hugging Face account too, with its token among the secrets of Colab. */
async function hub(): Promise<void> {
  const account = await signUp({
    email: 'alex.rivera.sim@gmail.com',
    password: 'bench-2026',
    username: 'alexrivera',
    fullName: 'Alex Rivera'
  });
  confirmEmail(String(accountsOf('huggingface').find(({ id }) => id === account.id)?.data?.confirmToken));
  const { token } = createToken({ owner: 'alexrivera', name: 'colab', role: 'write' });
  secrets.set((s) => void s.items.push({ name: 'HF_TOKEN', value: token }));
}

/** ?seed=new nobody is signed in · otherwise a person with a Google Account and nothing else. */
async function seed(): Promise<void> {
  // Lets a script lay its own runs into the W&B pages, to look at them.
  Object.assign(devHandle, { setRunSource });
  const params = new URLSearchParams(location.search);
  if (params.get('seed') === 'new') return;
  if (!currentAccount('google'))
    await createAccount({
      service: 'google',
      displayName: 'Alex Rivera',
      username: 'alex.rivera.sim',
      email: 'alex.rivera.sim@gmail.com'
    });
  if (params.has('hub') && !currentAccount('huggingface')) await hub();
}

const Page = (): React.JSX.Element => (
  <Bench modules={[runtime, web, google, compute, huggingface, notebooks]} seed={seed} />
);
export default Page;
