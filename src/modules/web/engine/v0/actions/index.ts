import { addressActions } from './address';
import { codeActions } from './code';
import { domainActions } from './domains';
import { serviceActions } from './services';
import { siteActions } from './site';
import type { Action } from './types';

/** Everything v0 can do besides writing code. What it is told about itself is written from this list. */
export const ACTIONS: Action[] = [
  ...siteActions,
  ...domainActions,
  ...serviceActions,
  ...addressActions,
  ...codeActions
];

export const actionNamed = (name: string): Action | undefined => ACTIONS.find((one) => one.name === name);

export const actionsText = ACTIONS.map(
  ({ name, args, about }) => `<do action="${name}"${args ? ` ${args}` : ''}/> ${about}`
).join('\n');
