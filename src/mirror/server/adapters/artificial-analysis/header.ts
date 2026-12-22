import type { Flight, Props } from '../flight';
import { escape } from './html';
import type { Icon } from './icons';
import { MENUS, SUGGESTED, type GroupPlan } from './menus';
import { at, numberAt, recordsIn, slug, textAt } from './sources';

/*
 * Until the scripts of the site know who is visiting, its header shows a grey dot where two of its buttons will be, and
 * has nothing behind the others. The two are put in here; the menus go to the page's script as data.
 */

/** One line of a menu. `picture` is the name of an icon or the address of a logo. */
export interface Link {
  name: string;
  href: string;
  picture?: string;
  badge?: string;
  /** White on dark: the way to all of them. */
  dark?: boolean;
  /** What the search says about it. */
  note?: string;
}
export interface Group {
  title?: string;
  links: Link[];
  /** Every model of the page as well, with this behind its address and this said about it. */
  models?: { behind: string; note: string };
}
export interface Topic {
  name: string;
  href?: string;
  badge?: string;
  /** What its search field says, and what stands there when nothing is found. */
  search?: [placeholder: string, none: string];
  /** The heading the global search shows its lines under, with this word and this icon beside them. */
  section: string;
  tag?: string;
  icon?: Icon;
  groups: Group[];
}
export interface Header {
  /** A plain one has a single topic and shows nothing but its lines. */
  menus: { name: string; topics: Topic[]; plain?: boolean }[];
  models: [name: string, slug: string, logo: string][];
  /** Addresses the search shows before anything is typed. */
  suggested: string[];
  words: Record<
    | 'home'
    | 'logIn'
    | 'trends'
    | 'search'
    | 'suggested'
    | 'none'
    | 'result'
    | 'results'
    | 'navigate'
    | 'select'
    | 'exit',
    string
  >;
}

const BUTTON =
  'inline-flex h-9 w-fit flex-none items-center justify-center whitespace-nowrap rounded-lg px-3 text-sm text-white transition-colors';
const PREMIUM = `${BUTTON} bg-brand-purple-dark shadow-sm hover:bg-brand-purple-dark/90 active:bg-brand-purple-dark/75`;
const LOG_IN = `${BUTTON} bg-black leading-none hover:bg-neutral-700`;
const LOGO = '/img/logo-icon.svg';
const CAPABILITY_ICONS: Record<string, Icon> = {
  financeAndAccounting: 'landmark',
  strategyAndOps: 'briefcase',
  legal: 'scale',
  healthcareAndMedical: 'heart-pulse',
  engineering: 'wrench',
  economics: 'trending-up'
};

/** The models of the page, the best of every lab together and the best lab first. */
function modelsOf(records: Props[]): Header['models'] {
  const index = (record: Props): number => numberAt(record, 'intelligenceIndex') ?? 0;
  const labOf = (record: Props): string =>
    textAt(record, 'creator.name') || textAt(record, 'modelCreatorName');
  const sorted = [...records].sort((a, b) => index(b) - index(a));
  const labs = [...new Set(sorted.map(labOf))];
  const models = new Map(
    labs
      .flatMap((lab) => sorted.filter((record) => labOf(record) === lab))
      .map((record): [string, Header['models'][number]] => {
        const slug = textAt(record, 'release.slug') || textAt(record, 'slug');
        const name = textAt(record, 'release.name') || textAt(record, 'shortName') || textAt(record, 'name');
        return [slug, [name, slug, textAt(record, 'creator.logo') || textAt(record, 'modelCreatorLogo')]];
      })
  );
  return [...models.values()];
}

/** `path` is where the page is within the site. */
export function fillHeader(document: Document, flight: Flight, path: string): Header | undefined {
  const components = flight.components();
  const given = components.find(({ name }) => name === 'Nav');
  if (!given) return undefined;
  const nav = flight.read(given.props) as Props;
  const listOf = (component: string, prop: string): Props[] =>
    components
      .filter(({ name }) => name === component)
      .flatMap(({ props }) => recordsIn(flight.read(props[prop])));

  const say = (words: string, about = ''): string =>
    (
      textAt(nav, `messages.nav.config.${words}`) ||
      textAt(nav, `messages.nav.${words}`) ||
      textAt(nav, words) ||
      words
    ).replace(/\{\w+\}/, about);

  for (const dot of [...document.querySelectorAll('a[aria-label="Loading"][href="/login"]')])
    dot.outerHTML = `<a class="${PREMIUM}" href="/pricing?source=nav&amp;from=${encodeURIComponent(path)}">${escape(say('actions.premium'))}</a><a class="${LOG_IN}" href="/login">${escape(say('actions.logIn'))}</a>`;

  const badgeOf = (record: Props): string | undefined => {
    const type = textAt(record, 'change.type');
    return type ? say(`changeIndicator.${type}`) : undefined;
  };
  const evaluation = (record: Props): Link => ({
    name: textAt(record, 'shortName'),
    href: textAt(record, 'href'),
    picture: textAt(record, 'logo') || undefined,
    badge: badgeOf(record),
    note: say('languageModels.evaluations.evaluationItemDescription', textAt(record, 'name'))
  });
  const evaluations = (list: string): Props[] => recordsIn(at(nav, `evaluations.${list}`));
  const indexOf = (name: string): Link => ({
    ...evaluation(at(nav, `evaluations.${name}`) as Props),
    picture: LOGO
  });

  const lists: Record<string, () => Link[]> = {
    evaluations: () =>
      evaluations('generalEvaluations')
        .filter((e) => !e.deprecated)
        .map(evaluation),
    olderEvaluations: () =>
      evaluations('generalEvaluations')
        .filter((e) => e.deprecated)
        .map(evaluation),
    cyberAndSafety: () => [indexOf('cyberIndex'), indexOf('safetyIndex')],
    cyberEvaluations: () => evaluations('cyberIndexEvaluations').map(evaluation),
    safetyEvaluations: () => evaluations('safetyIndexEvaluations').map(evaluation),
    decisionIndex: () => [indexOf('decisionIndex')],
    decisionEvaluations: () => evaluations('decisionEvaluations').map(evaluation),
    indexes: () =>
      evaluations('headlineIndexes').map((record) => {
        const words = textAt(record, 'index').replace(/[A-Z]/g, (letter) => ` ${letter}`);
        const about = textAt(record, 'evaluationName');
        return {
          name: `${words.charAt(0).toUpperCase()}${words.slice(1)} Index`,
          href: textAt(record, 'href'),
          picture: LOGO,
          badge: badgeOf(record),
          note: about && say('languageModels.evaluations.evaluationItemDescription', about)
        };
      }),
    capabilities: () =>
      evaluations('capabilityIndexes').map((record) => {
        const name = textAt(record, 'name');
        return {
          name,
          href: `/indexes/${slug(name.replace(/ Index$/, ''))}`,
          picture: CAPABILITY_ICONS[textAt(record, 'capability')],
          badge: badgeOf(record),
          note: say('search.descriptions.compareCapabilities', name)
        };
      }),
    agents: () => {
      const agents = new Map(
        listOf('HomeCodingAgentsContextProvider', 'benchmarkRows').map((record): [string, Link] => {
          const name = textAt(record, 'display.agent') || textAt(record, 'agentName');
          const href = `/agents/coding-agents/${textAt(record, 'agentSlug')}`;
          const picture = textAt(record, 'agentCreator.logo');
          return [href, { name, href, picture, note: say('search.descriptions.codingAgentResults', name) }];
        })
      );
      return [...agents.values()].sort((a, b) => a.name.localeCompare(b.name));
    }
  };

  const models = modelsOf([
    ...listOf('HomeModelContextProvider', 'initialData'),
    ...listOf('LanguageModelContextProvider', 'initialModels'),
    ...listOf('ModelLeaderboard', 'initialModels')
  ]);
  const groupOf = ({ title, rows = [], list }: GroupPlan): Group => ({
    title: title && say(title),
    links: [
      ...rows.map(([words, href, picture, look]): Link => {
        const dark = look === 'dark' || undefined;
        const note = (dark && textAt(nav, `messages.nav.config.${words}Description`)) || undefined;
        return { name: say(words), href, picture, dark, note };
      }),
      ...(list && list in lists ? lists[list]() : [])
    ],
    models:
      models.length && list === 'models'
        ? { behind: '', note: say('search.descriptions.performanceAndAnalysis', '{name}') }
        : models.length && list === 'providers'
          ? { behind: '/providers', note: say('search.descriptions.compareProviders', '{name}') }
          : undefined
  });

  const [, result = '', results = ''] =
    /one \{(.*?)\} other \{(.*?)\}/.exec(textAt(nav, 'messages.nav.search.results')) ?? [];
  return {
    menus: MENUS.map((menu) => {
      const name = say(menu.words);
      if (!('topics' in menu)) {
        const { section, tag, icon, rows } = menu;
        const groups = [groupOf({ rows })];
        return {
          name,
          topics: [{ name, section: say(`search.categories.${section}`), tag, icon, groups }],
          plain: true
        };
      }
      const topics = menu.topics.map(({ words, href, section, tag, groups }): Topic => {
        const field = `messages.nav.config.${words.replace(/label$/, 'searchPlaceholder')}`;
        return {
          name: say(words),
          href,
          badge: words.includes('cyber') ? indexOf('safetyIndex').badge : undefined,
          search:
            models.length &&
            textAt(nav, field) &&
            groups.some(({ list }) => list === 'models' || list === 'providers')
              ? [textAt(nav, field), say(words.replace(/label$/, 'emptyState'))]
              : undefined,
          section: say(`search.categories.${section}`),
          tag,
          groups: groups.map(groupOf).filter((group) => group.links.length || group.models)
        };
      });
      return { name, topics: topics.filter(({ groups }) => groups.length) };
    }),
    models,
    suggested: SUGGESTED,
    words: {
      home: say('actions.home'),
      logIn: say('actions.logIn'),
      trends: say('trends'),
      search: say('search.placeholder'),
      suggested: say('search.categories.suggested'),
      none: textAt(nav, 'messages.nav.search.noResults'),
      result,
      results,
      navigate: say('search.hotkeys.navigate'),
      select: say('search.hotkeys.select'),
      exit: say('search.hotkeys.exit')
    }
  };
}
