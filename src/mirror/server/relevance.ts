export interface WebResult {
  title: string;
  url: string;
  snippet: string;
  site: string;
}

export const STOP = new Set(
  'a an the of to in on for and or is are was be as at by with from it how what why when where who which do does can i my me you your best vs'.split(
    ' '
  )
);

const tokens = (text: string): string[] =>
  (
    text
      .toLowerCase()
      .normalize('NFKD')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((word) => word.length > 1);
/** "tuning", "tuned" and "tune" are the same word to somebody searching. */
const stem = (word: string): string =>
  word.length > 4 ? word.replace(/(ings?|ed|es|s|e)$/, '').replace(/(.)\1$/, '$1') : word.replace(/s$/, '');

/** Share of the meaningful words of the query that a result mentions, 0..1. */
export function coverage(query: string, result: WebResult): number {
  const wanted = [
    ...new Set(
      tokens(query)
        .filter((word) => !STOP.has(word))
        .map(stem)
    )
  ];
  if (!wanted.length) return 1;
  const present = new Set(tokens(`${result.title} ${result.snippet} ${result.url}`).map(stem));
  const compact = `${result.title}${result.url}`.toLowerCase().replace(/[^a-z\d]/g, '');
  return wanted.filter((word) => present.has(word) || compact.includes(word)).length / wanted.length;
}

/** Interleaves sources by relevance, best first, one entry per address and at most three per site. */
export function rank(
  query: string,
  sources: { weight: number; results: WebResult[] }[],
  limit = 10
): WebResult[] {
  const seen = new Set<string>();
  const perSite = new Map<string, number>();
  return sources
    .flatMap(({ weight, results }) =>
      results.map((result, position) => ({
        result,
        score: coverage(query, result) ** 2 * weight - position * 0.02
      }))
    )
    .sort((a, b) => b.score - a.score)
    .filter(({ result, score }) => {
      const key = result.url
        .replace(/^https?:\/\/(www\.|m\.)?/, '')
        .replace(/[/#?].*$/, (rest) => rest.replace(/[/#]+$/, ''));
      const count = perSite.get(result.site) ?? 0;
      if (seen.has(key) || count >= 3 || score < 0.12) return false;
      seen.add(key);
      perSite.set(result.site, count + 1);
      return true;
    })
    .slice(0, limit)
    .map(({ result }) => result);
}

/** '1 comment', '2 comments' */
export const count = (n: number, one: string): string =>
  `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

export interface StackAnswer {
  items?: { title?: string; link?: string; answer_count?: number; score?: number }[];
}

/** Questions of Stack Overflow as results. */
export const questionsOf = (answer: StackAnswer): WebResult[] =>
  (answer.items ?? []).flatMap((item) =>
    item.link && item.title
      ? [
          {
            title: item.title
              .replace(/&#39;/g, "'")
              .replace(/&quot;/g, '"')
              .replace(/&amp;/g, '&'),
            url: item.link,
            snippet: `${count(item.answer_count ?? 0, 'answer')} · score ${item.score ?? 0} · Stack Overflow`,
            site: 'stackoverflow.com'
          }
        ]
      : []
  );
