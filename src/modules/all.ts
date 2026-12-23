import type { ModuleDef } from '@/contracts/module';

/* eslint-disable @typescript-eslint/no-require-imports -- `import` would run all of them in one go, see below */

/** Everything the world is made of. Engines first: `start()` runs in this order. */
const PARTS: (() => { default: ModuleDef })[] = [
  () => require('./compute/module'),
  () => require('./runtime/module'),
  () => require('./ml/module'),
  // Before the modules whose sites it adds pages to.
  () => require('./takedowns/module'),
  () => require('./web/module'),
  () => require('./x/module'),
  () => require('./google/module'),
  () => require('./chrome/module'),
  () => require('./discord/module'),
  () => require('./spheron/module'),
  () => require('./termux/module'),
  () => require('./huggingface/module'),
  () => require('./notebooks/module'),
  () => require('./code/module'),
  () => require('./bank/module'),
  () => require('./stripe/module'),
  () => require('./company/module'),
  () => require('./shopping/module'),
  () => require('./people/module'),
  () => require('./deals/module'),
  // Real companies on X; their contracts are made by the one above.
  () => require('./brands/module'),
  () => require('./outside/module'),
  () => require('./ailabs/module'),
  () => require('./sites/module'),
  () => require('./market/module'),
  () => require('./hq/module'),
  () => require('./slack/module'),
  () => require('./law/module'),
  () => require('./local/module'),
  () => require('./property/module'),
  () => require('./threats/module'),
  // Before everybody who asks what is held against whom.
  () => require('./watch/module'),
  () => require('./agency/module'),
  // After those whose accounts it works in.
  () => require('./customers/module'),
  // After everybody it asks what is true, and before the phone that asks it who picks up.
  () => require('./justice/module'),
  // After those it calls on: the courts, the companies, the world outside.
  () => require('./government/module'),
  // After those who can do something about it: people, newsrooms and governments.
  () => require('./story/module'),
  () => require('./emergency/module'),
  () => require('./crime/module'),
  () => require('./basics/module'),
  () => require('./device/module'),
  () => require('./settings/module')
];

/**
 * One at a time: on a slow phone this takes a second or two, during which the screen has to follow the finger.
 */
export async function unpack(): Promise<ModuleDef[]> {
  const modules: ModuleDef[] = [];
  for (const part of PARTS) {
    modules.push(part().default);
    // Nobody looks at a tab in the background, and its timers wait a second each.
    if (!document.hidden) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return modules;
}
