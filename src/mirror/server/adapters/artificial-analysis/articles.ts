import type { Flight, Props } from '../flight';
import { recordsIn, textAt } from './sources';

/** What the page's script needs to search the articles. */
export interface Articles {
  /** What each is about beyond its title: '/articles/kimi-k3-2-flash' → 'Kimi K3.2 Flash scores level with …'. */
  subtitles: Record<string, string>;
  /** As the site has them: '{total, plural, one {# article} other {# articles}}'. */
  words: Record<'articleCount' | 'closeMatches' | 'noResults' | 'noResultsHint' | 'clearSearch', string>;
}

/** The page starts with a dozen articles and adds the others while one scrolls. All of them are in its data. */
export function fillArticles(document: Document, flight: Flight): Articles | undefined {
  const component = flight.components().find(({ name }) => name === 'ArticleList');
  const grid = document.querySelector('a[href^="/articles/"] h3')?.closest('.grid');
  const form = document.querySelector('form[role=search]');
  if (!component || !grid || !form) return undefined;
  const { articles, messages } = flight.read(component.props) as Props;
  const all = recordsIn(articles).map((article) => ({
    path: `/articles/${textAt(article, 'slug')}`,
    title: textAt(article, 'title'),
    subtitle: textAt(article, 'subtitle'),
    cover: textAt(article, 'cover'),
    date: textAt(article, 'date')
  }));

  grid.setAttribute('data-aa-articles', '');
  const pattern = grid.firstElementChild!;
  for (const { path, title, cover, date } of all.slice(grid.children.length)) {
    const card = pattern.cloneNode(true) as Element;
    card.setAttribute('href', path);
    card.querySelector('h3')!.textContent = title;
    card.querySelector('p')!.textContent = date;
    const picture = card.querySelector('img');
    if (cover) picture?.setAttribute('src', cover);
    else picture?.remove();
    grid.append(card);
  }

  // It answers while one types; there is nothing to send.
  const box = document.createElement('div');
  for (const { name, value } of form.attributes) box.setAttribute(name, value);
  box.append(...form.childNodes);
  form.replaceWith(box);

  const word = (key: string): string => textAt(messages, `list.${key}`);
  return {
    subtitles: Object.fromEntries(all.map(({ path, subtitle }) => [path, subtitle])),
    words: {
      articleCount: word('articleCount'),
      closeMatches: word('closeMatches'),
      noResults: word('noResults'),
      noResultsHint: word('noResultsHint'),
      clearSearch: word('clearSearch')
    }
  };
}
