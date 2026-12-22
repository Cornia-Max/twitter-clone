import { oneLine } from '@/brain/quote';
import type { LabModel } from '@/contracts/race';

/** Every source writes names in its own way: 'Claude Opus 5.6 (Max)', 'GPT-6.2 Astra', 'claude-opus-5-6'. */
export const nameKey = (name: string): string =>
  name
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\b(preview|instruct|it)\b/g, '')
    .replace(/[^a-z0-9]/g, '');

/** 'Claude Opus 5.6' → 'claude-opus-5.6' */
export const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/^-|-$/g, '');

/** What a request to the maker's API calls it. Anthropic writes versions with a dash, everybody else with a dot. */
export const apiId = ({ id }: { id: string }): string => {
  const [vendor, slug = vendor] = id.split('/');
  return vendor === 'anthropic' ? slug.replace(/\./g, '-') : slug;
};

/** Not something to talk to, or a second listing of the same model. */
export const isSideline = (id: string, name: string): boolean =>
  /:free$|:batch$/.test(id) ||
  /\b(image|banana|omni|guard|safeguard|audio|voxtral|embed|rerank|custom tools|chat latest|legal|cyber|ultraspeed|mopd|hy-mt\S*|ocr)\b/i.test(
    name
  );

/** Splits a name into its line and its version: 'Claude Opus 5.6' → ['claude opus', 5.6]. */
export function lineOf(name: string): { line: string; version: number } {
  const version = /(?:^|[\s\-a-z])(\d{1,2}(?:\.\d{1,2})?)(?=[\s\-]|$)/i.exec(name);
  return {
    line: name
      .toLowerCase()
      .replace(/(\d{1,2}(?:\.\d{1,2})?)(?=[\s\-]|$)/, '')
      .replace(/[^a-z]+/g, ' ')
      .trim(),
    version: version ? Number(version[1]) : 0
  };
}

/** Some listings are newer than the model: 'Pixtral Large 2502' is from February 2025. */
export const bornAt = (name: string, listedAt: number): number => {
  const stamp = /(?:^|[\s-])(2[2-9])(0[1-9]|1[0-2])(?=$|[\s-])/.exec(name);
  return stamp ? Math.min(listedAt, Date.UTC(2000 + Number(stamp[1]), Number(stamp[2]) - 1, 28)) : listedAt;
};

/** 'Claude Opus 5.6: what they say' → the model, and the rest. */
export function namedModel(text: string, among: LabModel[]): { model: LabModel; words: string } | null {
  const [head, ...rest] = text.split(':');
  const wanted = nameKey(head);
  const model =
    among.find(({ name, id }) => nameKey(name) === wanted || nameKey(id.split('/')[1] ?? '') === wanted) ??
    among.find(({ name }) => nameKey(text).includes(nameKey(name)));
  return model ? { model, words: oneLine(rest.join(':')) } : null;
}
