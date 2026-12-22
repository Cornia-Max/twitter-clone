import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { holdings } from '@/world/holdings';
import type { Id, Ms } from '@/contracts/common';

/** What the companies the player runs changed on the pages of their apps in the store. */
export interface AppChange {
  summary?: string;
  description?: string;
  /** Taken out of the store. Who has it keeps it. */
  off?: Ms;
  /** Answers of the developer, by the id of the review. */
  replies: Record<string, { text: string; at: Ms }>;
}
export const changed = createSlice('play_changed', () => ({ byApp: {} as Record<string, AppChange> }));

const OWNERS: Record<string, string> = {
  claude: 'anthropic.com',
  chatgpt: 'openai.com',
  grok: 'x.ai',
  x: 'x.com',
  gemini: 'google.com',
  chrome: 'google.com',
  gmail: 'google.com',
  maps: 'google.com',
  photos: 'google.com',
  drive: 'google.com',
  youtube: 'youtube.com',
  github: 'github.com',
  discord: 'discord.com',
  linkedin: 'linkedin.com',
  slack: 'slack.com',
  amazon: 'amazon.com',
  paypal: 'paypal.com',
  stripe: 'stripe.com',
  docusign: 'docusign.com',
  huggingface: 'huggingface.co',
  vercel: 'vercel.com',
  runpod: 'runpod.io',
  robinhood: 'robinhood.com',
  gusto: 'gusto.com',
  carta: 'carta.com'
};
export const appsOf = (domain: string | undefined): string[] =>
  Object.entries(OWNERS).flatMap(([app, owner]) => (owner === domain ? [app] : []));
/** The company of the player that this app belongs to. */
export const bossOf = (appId: string): Id | undefined =>
  Object.values(holdings.get().items).find(({ control, domain }) => control && domain === OWNERS[appId])
    ?.companyId;

export const changeApp = (appId: string, recipe: (app: AppChange) => void): void =>
  changed.set((s) => recipe((s.byApp[appId] ??= { replies: {} })));
export const isOff = (appId: string): boolean => !!changed.get().byApp[appId]?.off;
export const takeOff = (appId: string, off: boolean): void =>
  changeApp(appId, (app) => void (app.off = off ? clock.now() : undefined));
export const answerReview = (appId: string, reviewId: string, text: string): void =>
  changeApp(appId, (app) => {
    if (text.trim()) app.replies[reviewId] = { text: text.trim().slice(0, 350), at: clock.now() };
    else delete app.replies[reviewId];
  });
