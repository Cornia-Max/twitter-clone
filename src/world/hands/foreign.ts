import { createSlice } from '@/kernel/slice';
import { notify } from '../comms';
import { openDoor, strangeKeys } from './doors';
import type { Unsubscribe } from '@/contracts/common';
import type { Key } from '@/contracts/hands';

/*
 * Keys of services that nobody can be let into here. They can only be real ones, pasted by mistake: they are kept from
 * Claude, given to nobody, sent nowhere, and the player is told once.
 */

const SHAPES: { service: string; pattern: RegExp }[] = [
  { service: 'anthropic', pattern: /\bsk-ant-[\w-]{20,}/g },
  { service: 'openrouter', pattern: /\bsk-or-v1-[a-f0-9]{40,}\b/g },
  // Every key of OpenAI has this in the middle. Keys that the player's own programs hand out begin with "sk-" as well.
  { service: 'openai', pattern: /\bsk-(?!ant-)[\w-]{16,}T3BlbkFJ[\w-]{16,}/g },
  { service: 'aws', pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { service: 'google', pattern: /\bAIza[\w-]{35}(?![\w-])/g },
  { service: 'slack', pattern: /\bxox[abprs]-[A-Za-z0-9-]{20,}/g },
  { service: 'discord', pattern: /\b[MN][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,38}(?![\w-])/g },
  { service: 'gitlab', pattern: /\bglpat-[\w-]{20,}/g },
  { service: 'npm', pattern: /\bnpm_[A-Za-z0-9]{36}\b/g }
];

export const startForeignKeys = (): Unsubscribe[] =>
  SHAPES.map(({ service, pattern }) =>
    openDoor({
      service,
      keysIn: (text): Key[] =>
        [...new Set(text.match(pattern) ?? [])].map((secret) => ({
          secret,
          shown: `${/^[a-z]+[-_](?:[a-z]+[-_])?/i.exec(secret)?.[0] ?? secret.slice(0, 4)}…${secret.slice(-4)}`,
          what: `a key for ${service}`,
          works: false,
          unknown: true
        })),
      rights: () => []
    })
  );

/** Where a real key can be taken back. */
const REAL: Record<string, string> = {
  huggingface: 'huggingface.co',
  github: 'github.com',
  vercel: 'vercel.com',
  stripe: 'dashboard.stripe.com',
  anthropic: 'console.anthropic.com',
  openrouter: 'openrouter.ai',
  openai: 'platform.openai.com',
  aws: 'console.aws.amazon.com',
  google: 'console.cloud.google.com',
  slack: 'api.slack.com',
  discord: 'discord.com/developers',
  gitlab: 'gitlab.com',
  npm: 'npmjs.com'
};
export const realHome = (service: string): string => REAL[service] ?? 'the website it is from';

/** Only the short form is kept, to say it once. */
const told = createSlice('hands.warned', () => ({ keys: [] as string[] }));
/** For everything the player sends to anybody. Discord says it in the channel itself. */
export function warnOfKeys(text: string): void {
  for (const { shown, service } of strangeKeys(text)) {
    if (told.get().keys.includes(shown)) continue;
    told.set((s) => void (s.keys = [...s.keys, shown].slice(-50)));
    notify({
      appId: 'settings',
      title: 'This key is not from the game',
      body: `${shown} opens nothing here. If it is a real one, delete it on ${realHome(service)} now. The game does not use it and sends it nowhere.`
    });
  }
}
