import { openDesk } from '@/world/desks';
import { tryService } from '@/kernel/services';
import { entityOf, SERVICE, wandb, wandbKeys } from './state';
import type { Unsubscribe } from '@/contracts/common';

/** Support of Weights & Biases: people who can look at the account but sell nothing. */
export const startDesk = (): Unsubscribe =>
  openDesk({
    id: 'wandb.support',
    org: 'Weights & Biases',
    addresses: ['support@wandb.com', 'wandb.com', 'wandb.ai'],
    service: SERVICE,
    role: 'customer support of an experiment tracking product. Friendly engineers who answer within a day, ask for a run link or a code snippet, and point to docs.wandb.ai.',
    facts: (account) =>
      account
        ? [
            `user ${entityOf(account)} (${account.email ?? 'no email'}), free personal plan`,
            `projects created on the site: ${
              wandb
                .get()
                .projects.map(({ name }) => name)
                .join(', ') || 'none'
            }`,
            `API keys: ${wandbKeys.get().items.length}`,
            `newest runs: ${
              (tryService('wandb')?.runs(entityOf(account)) ?? [])
                .slice(-6)
                .map((run) => `${run.project}/${run.name} (id ${run.id}, ${run.state})`)
                .join(', ') || 'none'
            }`
          ].join('; ')
        : 'no account under this address'
  });
