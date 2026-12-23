const ASKS = /^(what|why|how|is|who|when|where|can|does|are|did|will|should) /;
const HELPERS = /^(is|are|was|were|can|could|will|would|has|have|does|did|should)$/;

/** 'makes' is 'make' after 'does'. */
const plainVerb = (verb: string): string =>
  verb === 'has'
    ? 'have'
    : verb
        .replace(/ies$/, 'y')
        .replace(/(ss|sh|ch|x|z|o)es$/, '$1')
        .replace(/([^s])s$/, '$1');

/**
 * What people type is seldom a sentence: "how anthropic makes money". Google shows it as the question it stands for.
 * Null for word lists that are none.
 */
export function asQuestion(typed: string, about: string): string | null {
  const said = typed.trim().toLowerCase().replace(/\?+$/, '');
  const topic = about.trim().toLowerCase();
  if (!ASKS.test(said) || said.split(' ').length < 4) return null;
  // The words put together, which nobody ever asked like that.
  if (said.endsWith(` ${topic}`) && said.split(' ').length < topic.split(' ').length + 3) return null;
  const [ask, ...rest] = said.split(' ');
  const after = rest.join(' ');
  if (!/^(what|why|how|when|where)$/.test(ask) || !after.startsWith(`${topic} `)) return `${said}?`;
  const words = after.slice(topic.length + 1).split(' ');
  const helper = words.findIndex((word) => HELPERS.test(word));
  // "why anthropic stock is down" is "why is anthropic stock down".
  if (helper >= 0 && helper < 3 && !(words[helper] === 'does' && helper === 0 && words.length > 1)) {
    const end = words.slice(helper + 1);
    if (!end.length) return null;
    return `${[ask, words[helper], topic, ...words.slice(0, helper), ...end].join(' ')}?`;
  }
  const [verb, ...end] = words;
  if (!/[a-z]{2}s$/.test(verb) || !end.length || /(ss|us|is|news|jobs|models|products)$/.test(verb))
    return null;
  return `${[ask, 'does', topic, plainVerb(verb), ...end].join(' ')}?`;
}

/** Names as the pages that were found write them: 'anthropic' is Anthropic there, 'openai' is OpenAI. */
export function spelled(question: string, titles: string[]): string {
  const found = new Map<string, Map<string, number>>();
  for (const title of titles)
    for (const word of title.match(/[\p{L}\p{N}][\p{L}\p{N}.'’-]*/gu) ?? []) {
      const by = found.get(word.toLowerCase()) ?? new Map<string, number>();
      by.set(word, (by.get(word) ?? 0) + 1);
      found.set(word.toLowerCase(), by);
    }
  const words = question.split(' ').map((word, i) => {
    const [, plain, end] = /^(.*?)([?,.]*)$/.exec(word)!;
    const [best] = [...(found.get(plain) ?? [])].sort(([, a], [, b]) => b - a);
    // Titles capitalise everything; small everyday words stay small in a sentence.
    const name = best && best[0] !== plain && !EVERYDAY.has(plain) ? best[0] : plain;
    return (i ? name : plain[0].toUpperCase() + plain.slice(1)) + end;
  });
  return words.join(' ');
}
const EVERYDAY = new Set(
  'a an and are as at be best better buy by can code company cost day did do does down for free from get good has have how in invest investor investors is it job jobs know like login make mean money more much my name names new news no of on open or owner own pay people price public review safe same should so stock stocks than that the their there this to today trade up use used value was well were what when where which who why will with work worth you your'.split(
    ' '
  )
);
