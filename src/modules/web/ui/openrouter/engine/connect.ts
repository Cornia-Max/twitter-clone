import { tryService } from '@/kernel/services';
import { openUrl } from '@/os/api';
import { currentAccount } from '@/world/accounts';
import { offerConnection } from '@/world/connect';
import { openDoor } from '@/world/hands';
import { createKey, deleteKey, openrouter, SERVICE } from './state';
import type { ApiKey } from './state';
import type { Connector, Site } from '@/contracts/connect';
import type { Unsubscribe } from '@/contracts/common';

const SHAPE = /\bsk-or-v1-[0-9a-f]{64}\b/g;
const KEYS_PAGE = 'https://openrouter.ai/settings/keys';

/** Only a key's hash is kept. What can be compared at once is the label: its first and last three letters. */
const keyLike = (secret: string): ApiKey | undefined =>
  Object.values(openrouter.get().keys).find(
    ({ label }) => label === `${secret.slice(0, 12)}...${secret.slice(-3)}`
  );

const isKey = (name: string): boolean => /OPEN_?ROUTER.*(KEY|TOKEN)/.test(name);
const nameIn = (site: Site): string => site.names.find(isKey) ?? 'OPENROUTER_API_KEY';

const connector: Connector = {
  id: SERVICE,
  name: 'OpenRouter',
  brand: 'openrouter',
  what: 'Answers of AI models',
  order: 30,
  reads: isKey,
  wanted: ({ names }) => names.some(isKey),
  keys: (site) => [
    { name: nameIn(site), label: 'API key', example: 'sk-or-v1-…', secret: true, where: KEYS_PAGE }
  ],
  problem: (_name, value) =>
    new RegExp(`^${SHAPE.source}$`).test(value)
      ? keyLike(value)
        ? null
        : 'OpenRouter does not know this key.'
      : 'A key begins with sk-or-v1- and is 73 characters long.',
  account() {
    const account = currentAccount(SERVICE);
    return account && { name: account.displayName, why: 'your OpenRouter account' };
  },
  open: {
    text: 'You have no OpenRouter account yet.',
    label: 'Open an OpenRouter account',
    run: () => openUrl('https://openrouter.ai/sign-up?next=%2Fsettings%2Fkeys', { preferApp: true })
  },
  async attach(site, earlier) {
    const name = nameIn(site);
    const known = earlier && openrouter.get().keys[earlier.refs.key];
    if (known && !known.disabled && site.env[name])
      return { env: { [name]: site.env[name] }, detail: '', refs: earlier.refs };
    const account = currentAccount(SERVICE);
    if (!account) throw new Error(connector.open.text);
    // The key itself is never kept, so one that is gone from the project is replaced, not found again.
    if (known) deleteKey(known.id);
    const secret = await createKey(account.id, { name: site.name, limitUsd: null, reset: null });
    return { env: { [name]: secret }, detail: '', refs: { key: keyLike(secret)!.id } };
  },
  async check(site) {
    const answered = await tryService('net')?.fetch({
      url: 'https://openrouter.ai/api/v1/key',
      method: 'GET',
      headers: { authorization: `Bearer ${site.env[nameIn(site)] ?? ''}` },
      body: null,
      origin: 'app'
    });
    if (answered?.status !== 200)
      throw new Error(
        (JSON.parse(answered?.body || '{}') as { error?: { message?: string } }).error?.message ??
          'OpenRouter did not answer.'
      );
    return 'the key works';
  },
  detach: ({ refs }) => deleteKey(refs.key)
};

export const startConnect = (): Unsubscribe[] => [
  offerConnection(connector),
  openDoor({
    service: SERVICE,
    keysIn: (text) =>
      text.includes('sk-or-')
        ? [...new Set(text.match(SHAPE) ?? [])].map((secret) => {
            const known = keyLike(secret);
            return {
              secret,
              shown: `sk-or-v1-…${secret.slice(-4)}`,
              works: !!known && !known.disabled,
              what: known ? `the OpenRouter key ${known.name}` : 'a key OpenRouter does not know',
              ...(!known && { unknown: true })
            };
          })
        : [],
    rights: (_actor, keys) => keys.map(({ shown }) => `${shown}, a key for AI models at OpenRouter`),
    env: ([key]): Record<string, string> => (key ? { OPENROUTER_API_KEY: key.secret } : {})
  })
];
