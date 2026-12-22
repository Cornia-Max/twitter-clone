const COMMON: Record<string, string[]> = {
  en: ['the', 'and', 'of', 'to', 'is', 'that', 'with', 'for'],
  de: ['der', 'die', 'und', 'das', 'ist', 'nicht', 'mit', 'ein'],
  es: ['el', 'los', 'que', 'una', 'por', 'con', 'para', 'las'],
  fr: ['les', 'des', 'est', 'une', 'dans', 'pour', 'que', 'qui'],
  it: ['il', 'che', 'di', 'per', 'una', 'sono', 'con', 'della'],
  pt: ['não', 'uma', 'para', 'com', 'que', 'os', 'em', 'do'],
  nl: ['het', 'een', 'van', 'en', 'niet', 'dat', 'zijn', 'voor'],
  pl: ['nie', 'się', 'jest', 'że', 'na', 'do', 'to', 'w'],
  tr: ['bir', 've', 'bu', 'için', 'ile', 'da', 'de', 'çok']
};
const SCRIPTS: [string, RegExp][] = [
  ['ja', /[\u3040-\u30ff]/g],
  ['ko', /[\uac00-\ud7af]/g],
  ['zh', /[\u4e00-\u9fff]/g],
  ['ru', /[\u0400-\u04ff]/g],
  ['ar', /[\u0600-\u06ff]/g],
  ['hi', /[\u0900-\u097f]/g]
];

/** The language of a text, by its letters or its most common words. */
export function languageOf(text: string): string | undefined {
  const sample = text.slice(0, 4000);
  if (sample.length < 200) return undefined;
  for (const [language, letters] of SCRIPTS)
    if ((sample.match(letters)?.length ?? 0) > sample.length * 0.12) return language;
  const list = sample.toLowerCase().split(/[^\p{L}]+/u);
  const scores = Object.entries(COMMON).map(([language, common]) => ({
    language,
    score: list.filter((word) => common.includes(word)).length
  }));
  const [best, second] = scores.sort((a, b) => b.score - a.score);
  return best.score > list.length * 0.06 && best.score > second.score * 1.2 ? best.language : undefined;
}
