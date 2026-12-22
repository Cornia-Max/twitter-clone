import { clock } from '@/kernel/clock';
import { newId, newToken } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { currentAccount } from '@/world/accounts';
import { playerName } from '@/world/player';
import type { Id, Ms } from '@/contracts/common';

export type Access = 'all' | 'restricted' | 'read';
export interface ApiKey {
  id: Id;
  name: string;
  /** Kept whole, so a leaked key can be recognised; the console shows it once and masks it ever after. */
  token: string;
  access: Access;
  enabled: boolean;
  createdAt: Ms;
  lastUsedAt?: Ms;
}
export interface AuditEntry {
  id: Id;
  at: Ms;
  actor: string;
  resource: 'Pod' | 'Template' | 'Network Volume' | 'API Key' | 'SSH Key' | 'Billing' | 'User';
  action: string;
  target: string;
}

export const consoleState = createSlice(
  'compute_console',
  () => ({
    keys: [] as ApiKey[],
    audit: [] as AuditEntry[],
    /** Incidents and notices the player closed. */
    dismissed: [] as Id[],
    /** Pods whose web terminal is switched on. */
    terminals: {} as Record<Id, Ms>
  }),
  { compact: (s) => ({ ...s, audit: s.audit.slice(0, 500), dismissed: s.dismissed.slice(-200) }) }
);

export function audit(
  resource: AuditEntry['resource'],
  action: string,
  target: string,
  actor = currentAccount('runpod')?.email ?? playerName()
): void {
  const entry: AuditEntry = { id: newId('log'), at: clock.now(), actor, resource, action, target };
  consoleState.set((s) => void (s.audit = [entry, ...s.audit].slice(0, 500)));
}

export function createApiKey(name: string, access: Access): ApiKey {
  const key: ApiKey = {
    id: newId('rpk'),
    name: name.trim() || 'Untitled key',
    token: `rpa_${newToken('', 46).toUpperCase()}`,
    access,
    enabled: true,
    createdAt: clock.now()
  };
  consoleState.set((s) => void s.keys.unshift(key));
  audit('API Key', 'Create API Key', key.name);
  return key;
}

export function updateApiKey(id: Id, patch: Partial<Pick<ApiKey, 'enabled' | 'access' | 'name'>>): void {
  const key = consoleState.get().keys.find((k) => k.id === id);
  if (!key) return;
  consoleState.set((s) => {
    const target = s.keys.find((k) => k.id === id);
    if (target) Object.assign(target, patch);
  });
  const action = patch.enabled === undefined ? 'Update' : patch.enabled ? 'Enable' : 'Disable';
  audit('API Key', `${action} API Key`, key.name);
}

export function removeApiKey(id: Id): void {
  const key = consoleState.get().keys.find((k) => k.id === id);
  consoleState.set((s) => void (s.keys = s.keys.filter((k) => k.id !== id)));
  if (key) audit('API Key', 'Delete API Key', key.name);
}

export const maskKey = (token: string): string => `${token.slice(0, 6)}${'*'.repeat(12)}${token.slice(-4)}`;

export const dismiss = (id: Id): void => consoleState.set((s) => void s.dismissed.push(id));
