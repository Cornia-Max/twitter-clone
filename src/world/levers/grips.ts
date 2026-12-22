import type { Grip, GripId } from './types';

/* What there is to hold, and how hard one can press. The effect itself is with the app that shows it. */

const grip = (
  id: GripId,
  name: string,
  about: string,
  ...modes: [id: string, what: string, force: 1 | 2 | 3][]
): Grip => ({
  id,
  name,
  about,
  modes: modes.map(([key, what, force]) => ({ id: key, what, force }))
});

const ALL: Grip[] = [
  grip(
    'sign_in',
    'Continue with Google',
    'The button half the web lets people in with.',
    ['slow', 'only a few new accounts a day get through, everybody else is told to try again later', 1],
    ['new', 'nobody can open a new account with it, existing accounts still get in', 2],
    ['off', 'nobody gets in with it, old or new', 3]
  ),
  grip(
    'apple_sign_in',
    'Sign in with Apple',
    'The button every iPhone app with a login has to offer.',
    ['new', 'nobody can open a new account with it', 2],
    ['off', 'nobody gets in with it', 3]
  ),
  grip(
    'store_app',
    'Google Play',
    'The store on nearly every Android phone.',
    ['review', 'updates stay in review, the app itself stays', 1],
    ['country', 'not available in some countries', 2],
    ['removed', 'gone from the store, phones that have it keep it without updates', 3]
  ),
  grip(
    'ios_app',
    'App Store',
    'The only store most iPhones have.',
    ['review', 'updates stay in review', 1],
    ['removed', 'gone from the store', 3]
  ),
  grip(
    'search',
    'Google Search',
    'Where people look for everything.',
    ['down', 'pages of the site stand far below others', 1],
    ['gone', 'a manual action: the site is not in the results any more', 3]
  ),
  grip('safe_browsing', 'Chrome’s warning page', 'The red page that stands in front of a site.', [
    'warn',
    'whoever opens the site sees the red page first and has to go on by hand',
    3
  ]),
  grip(
    'mail',
    'Gmail delivery',
    'Whether mail of a domain reaches people.',
    ['spam', 'everything lands in the spam folder', 1],
    ['bounce', 'Gmail sends everything back', 3]
  ),
  grip('video', 'YouTube channel', 'Where the company shows its videos.', [
    'gone',
    'the channel is terminated',
    3
  ]),
  grip(
    'cloud',
    'Cloud account',
    'The rented computers and data everything runs on.',
    ['limit', 'no more capacity than today, requests for more are not answered', 1],
    ['price', 'the discount ends at renewal', 2],
    ['off', 'the account is suspended after the notice in the contract', 3]
  ),
  grip(
    'model',
    'Access to the AI models',
    'Who may build on them.',
    ['limit', 'held at a lower limit, new models come later', 1],
    ['terms', 'only with a new contract', 2],
    ['off', 'cut off', 3]
  ),
  grip(
    'x_account',
    'Account on X',
    'Where a company talks to everybody.',
    ['limited', 'it can be read, but it cannot post, answer or follow', 2],
    ['suspended', 'suspended', 3]
  ),
  grip('x_links', 'Links on X', 'Whether a link to a site leads there.', [
    'off',
    'X warns in front of the link',
    3
  ]),
  grip(
    'payouts',
    'Payments',
    'The money customers pay by card.',
    ['held', 'payouts are held back', 2],
    ['closed', 'the account is closed', 3]
  ),
  grip('repo', 'Organisation and repositories', 'Where the code and the models lie.', [
    'locked',
    'locked, nobody can change or download anything',
    3
  ]),
  grip('server', 'Discord server', 'Where the community talks.', ['locked', 'the server is disabled', 3]),
  grip(
    'site',
    'Website hosting',
    'What makes the site come up.',
    ['limit', 'slower, and no new versions go online', 1],
    ['off', 'the site does not come up any more', 3]
  ),
  grip('domain', 'Domain name', 'The address itself.', [
    'hold',
    'the name is put on hold, nothing under it can be reached',
    3
  ]),
  grip(
    'machine',
    'Rented machines',
    'The servers and GPUs.',
    ['limit', 'nothing new can be rented', 1],
    ['off', 'the machines are stopped', 3]
  ),
  grip(
    'supply',
    'Deliveries',
    'Chips, servers and reserved capacity.',
    ['later', 'deliveries move to the back of the line', 2],
    ['price', 'a higher price at renewal', 1],
    ['off', 'no new orders are taken', 3]
  ),
  grip(
    'workspace',
    'Workspace',
    'Where the staff of the company write to each other.',
    ['limit', 'apps and exports are switched off', 1],
    ['off', 'the workspace is closed', 3]
  ),
  grip('data', 'Data and content', 'What is licensed or read by machines.', [
    'off',
    'the feed is cut off',
    3
  ]),
  grip(
    'orders',
    'What is bought there',
    'The money a large customer brings.',
    ['paused', 'no new orders for now', 2],
    ['moved', 'the orders go to somebody else', 3]
  ),
  grip('contract', 'What we deliver to them', 'A contract the company has signed.', [
    'paused',
    'we stop delivering',
    3
  ])
];

const byId = new Map(ALL.map((one) => [one.id, one]));
export const gripOf = (id: GripId): Grip => byId.get(id)!;
export const modeOf = (id: GripId, mode: string): Grip['modes'][number] =>
  gripOf(id).modes.find((one) => one.id === mode) ?? gripOf(id).modes[0];
