import type { Vendor } from '../../engine/dev/orgs';

export type Page =
  | 'home'
  | 'playground'
  | 'keys'
  | 'projects'
  | 'logs'
  | 'usage'
  | 'billing'
  | 'limits'
  | 'settings'
  | 'status';

/** What the three consoles call their pages and where they keep them. Older addresses lead there as well. */
export const PATHS: Record<Vendor, Partial<Record<Page, string[]>>> = {
  anthropic: {
    home: ['/dashboard', '/'],
    playground: ['/playground', '/workbench'],
    logs: ['/logs'],
    keys: ['/settings/keys', '/api-keys', '/keys'],
    projects: ['/settings/workspaces'],
    usage: ['/usage', '/spending/usage', '/spending', '/cost'],
    billing: ['/settings/billing', '/billing', '/spending/billing'],
    limits: ['/spending/rate-limits', '/spending/spend-limits', '/settings/limits', '/limits'],
    settings: ['/settings/organization', '/settings']
  },
  openai: {
    home: ['/home', '/'],
    playground: ['/chat', '/playground', '/chat/edit'],
    logs: ['/logs'],
    keys: ['/api-keys', '/settings/organization/api-keys', '/account/api-keys'],
    projects: ['/settings/organization/projects'],
    usage: ['/usage'],
    billing: [
      '/settings/organization/billing',
      '/settings/organization/billing/overview',
      '/account/billing'
    ],
    limits: ['/settings/organization/limits', '/account/limits'],
    settings: ['/settings/organization/general', '/settings/organization', '/settings']
  },
  google: {
    playground: ['/prompts/new_chat', '/', '/app/prompts/new_chat', '/live'],
    keys: ['/api-keys', '/apikey', '/app/apikey', '/app/api-keys'],
    projects: ['/projects', '/app/projects'],
    logs: ['/logs', '/app/logs'],
    usage: ['/usage', '/app/usage'],
    billing: ['/billing', '/app/billing', '/plan_information'],
    limits: ['/rate-limit', '/app/rate-limit'],
    status: ['/status', '/app/status'],
    settings: ['/settings']
  }
};
export const NAMES: Record<Vendor, Record<Page, string>> = {
  anthropic: {
    home: 'Dashboard',
    playground: 'Playground',
    logs: 'Logs',
    keys: 'API keys',
    projects: 'Workspaces',
    usage: 'Usage',
    billing: 'Billing',
    limits: 'Rate limits',
    settings: 'Organization',
    status: 'Status'
  },
  openai: {
    home: 'Home',
    playground: 'Chat',
    logs: 'Logs',
    keys: 'API keys',
    projects: 'Projects',
    usage: 'Usage',
    billing: 'Billing',
    limits: 'Limits',
    settings: 'General',
    status: 'Status'
  },
  google: {
    home: 'Home',
    playground: 'Playground',
    logs: 'Logs',
    keys: 'API keys',
    projects: 'Projects',
    usage: 'Usage',
    billing: 'Billing',
    limits: 'Rate limits',
    settings: 'Settings',
    status: 'Status'
  }
};
/** The side bar, group by group. */
export const GROUPS: Record<Vendor, [string, Page[]][]> = {
  anthropic: [
    ['', ['home']],
    ['Build', ['playground', 'logs']],
    ['Organization', ['keys', 'projects', 'usage', 'billing', 'limits', 'settings']]
  ],
  openai: [
    ['', ['home']],
    ['Create', ['playground']],
    ['Manage', ['usage', 'keys', 'logs']],
    ['Organization', ['settings', 'projects', 'billing', 'limits']]
  ],
  google: [
    ['', ['playground']],
    ['Dashboard', ['keys', 'projects', 'usage', 'limits', 'billing', 'logs', 'status']],
    ['Account', ['settings']]
  ]
};
export const DOCS: Record<Vendor, { home: string; keys: string; pricing: string; limits: string }> = {
  anthropic: {
    home: 'https://platform.claude.com/docs/en/home',
    keys: 'https://platform.claude.com/docs/en/api/overview',
    pricing: 'https://platform.claude.com/docs/en/about-claude/pricing',
    limits: 'https://platform.claude.com/docs/en/api/rate-limits'
  },
  openai: {
    home: 'https://developers.openai.com/api/docs',
    keys: 'https://developers.openai.com/api/docs/quickstart',
    pricing: 'https://developers.openai.com/api/docs/pricing',
    limits: 'https://developers.openai.com/api/docs/guides/rate-limits'
  },
  google: {
    home: 'https://ai.google.dev/gemini-api/docs',
    keys: 'https://ai.google.dev/gemini-api/docs/api-key',
    pricing: 'https://ai.google.dev/gemini-api/docs/pricing',
    limits: 'https://ai.google.dev/gemini-api/docs/rate-limits'
  }
};
export const STATUS: Record<Vendor, string> = {
  anthropic: 'https://status.claude.com/',
  openai: 'https://status.openai.com/',
  google: 'https://aistudio.google.com/status'
};
export const HELP: Record<Vendor, string> = {
  anthropic: 'support@anthropic.com',
  openai: 'support@openai.com',
  google: 'gemini-support@google.com'
};

export function pageOf(vendor: Vendor, path: string): Page {
  const wanted = path.split(/[?#]/)[0].replace(/\/$/, '') || '/';
  const found = (Object.entries(PATHS[vendor]) as [Page, string[]][]).find(([, paths]) =>
    paths.includes(wanted)
  );
  return found?.[0] ?? (vendor === 'google' ? 'playground' : 'home');
}
export const pathTo = (vendor: Vendor, page: Page): string => PATHS[vendor][page]?.[0] ?? '/';
