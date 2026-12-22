import type { Id } from '@/contracts/common';

/** Apps that answer slash commands with real data. */
export interface DiscordApp {
  id: Id;
  name: string;
  color: string;
  iconUrl: string;
  description: string;
  commands: {
    name: string;
    description: string;
    option?: { name: string; description: string; required?: boolean };
  }[];
}

const icon = (background: string, art: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="${background}"/><g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${art}</g></svg>`
  )}`;

export const CLYDE = 'app:clyde';

const list: DiscordApp[] = [
  {
    id: CLYDE,
    name: 'Clyde',
    color: '#5865f2',
    iconUrl: icon(
      '#5865f2',
      '<path d="M24 32c10-6 22-6 32 0l5 20c-5 5-9 6-12 6l-3-5H34l-3 5c-3 0-7-1-12-6z"/><path d="M33 44v1M47 44v1"/>'
    ),
    description: '',
    commands: []
  },
  {
    id: 'app:news',
    name: 'Newswire',
    color: '#c7493a',
    iconUrl: icon(
      '#c7493a',
      '<path d="M20 24h32v34H26a6 6 0 0 1-6-6zM52 34h8v18a6 6 0 0 1-6 6M28 33h16M28 42h16M28 50h9"/>'
    ),
    description: 'Today’s real headlines, on any topic.',
    commands: [
      {
        name: 'news',
        description: 'Latest headlines about something',
        option: { name: 'topic', description: 'What to look for. Leave empty for the top stories.' }
      }
    ]
  },
  {
    id: 'app:wiki',
    name: 'WikiBot',
    color: '#54595d',
    iconUrl: icon('#54595d', '<path d="M18 26l11 30 11-24 11 24 11-30M13 26h10M57 26h10M35 26h10"/>'),
    description: 'Looks things up on Wikipedia.',
    commands: [
      {
        name: 'wiki',
        description: 'Summary of a Wikipedia article',
        option: { name: 'term', description: 'What to look up', required: true }
      }
    ]
  },
  {
    id: 'app:weather',
    name: 'Forecast',
    color: '#2f80c4',
    iconUrl: icon('#2f80c4', '<path d="M27 54h27a10 10 0 0 0 1-20 15 15 0 0 0-29-1 11 11 0 0 0 1 21z"/>'),
    description: 'Current weather anywhere.',
    commands: [
      {
        name: 'weather',
        description: 'Weather right now',
        option: { name: 'place', description: 'City. Leave empty for where you are.' }
      }
    ]
  },
  {
    id: 'app:watchtower',
    name: 'Watchtower',
    color: '#2c8f94',
    iconUrl: icon(
      '#2c8f94',
      '<path d="M40 18l20 8v14c0 12-9 19-20 23-11-4-20-11-20-23V26z"/><path d="M31 40l7 7 12-13"/>'
    ),
    description: 'Watches your servers and sites and says when one goes down.',
    commands: [{ name: 'status', description: 'State of your machines and sites' }]
  }
];

export const APPS: Record<Id, DiscordApp> = Object.fromEntries(list.map((app) => [app.id, app]));
/** What can be added to a server. */
export const DIRECTORY = list.filter(({ commands }) => commands.length);
