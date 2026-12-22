import { mail } from '@/world/comms';
import { googleAccounts } from '../engine/state';
import type { Email } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Id } from '@/contracts/common';

export const useDraft = (id: Id): Email | undefined =>
  mail.use((s) => s.items.find((item) => item.id === id));
export const getDraftAccount = (draft: Email): SimAccount | undefined =>
  googleAccounts().find(({ id }) => id === draft.accountId);
