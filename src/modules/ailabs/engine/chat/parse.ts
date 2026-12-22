/** What an assistant can put into its answer besides words. */
export type ArtifactKind = 'html' | 'svg' | 'code' | 'markdown';
export interface Artifact {
  id: string;
  kind: ArtifactKind;
  language: string;
  title: string;
  body: string;
  /** Still being written. */
  open: boolean;
}
export type Part = { type: 'text'; text: string } | { type: 'artifact'; artifact: Artifact };

const OPENING = /<artifact\b([^>]*)>\r?\n?/;
const attribute = (source: string, name: string): string =>
  new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`).exec(source)?.slice(1).find(Boolean) ?? '';
const KINDS: ArtifactKind[] = ['html', 'svg', 'code', 'markdown'];

/** Cuts off a tag that has only begun to arrive, so that it never flashes on the screen. */
export const withoutHalfTag = (text: string): string =>
  text.replace(
    /<\/?(?:a(?:r(?:t(?:i(?:f(?:a(?:c(?:t[^>]*)?)?)?)?)?)?)?|t(?:i(?:t(?:l(?:e)?)?)?)?|s(?:e(?:a(?:r(?:c(?:h)?)?)?)?)?|p(?:i(?:c(?:t(?:u(?:r(?:e[^>]*)?)?)?)?)?)?)?$/,
    ''
  );

/** An answer as the pieces a reader sees: words, and documents that open next to them. */
export function partsOf(text: string): Part[] {
  const parts: Part[] = [];
  let rest = text;
  while (rest) {
    const opening = OPENING.exec(rest);
    if (!opening) {
      if (rest.trim()) parts.push({ type: 'text', text: rest.trim() });
      break;
    }
    const before = rest.slice(0, opening.index).trim();
    if (before) parts.push({ type: 'text', text: before });
    const inside = rest.slice(opening.index + opening[0].length);
    const end = inside.indexOf('</artifact>');
    const [, head] = opening;
    const kind = KINDS.find((entry) => entry === attribute(head, 'type')) ?? 'code';
    const title = attribute(head, 'title') || 'Untitled';
    parts.push({
      type: 'artifact',
      artifact: {
        id: attribute(head, 'id') || title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        kind,
        language: attribute(head, 'language') || (kind === 'svg' ? 'xml' : kind === 'code' ? 'text' : kind),
        title,
        body: (end < 0 ? inside : inside.slice(0, end)).replace(/\s+$/, ''),
        open: end < 0
      }
    });
    rest = end < 0 ? '' : inside.slice(end + '</artifact>'.length);
  }
  return parts;
}

/** The title of a new chat, the search it wants to make or the picture it wants to draw come first, on their own. */
export function splitOrders(raw: string): {
  title?: string;
  search?: string;
  picture?: string;
  text: string;
} {
  let text = raw.replace(/^\s+/, '');
  const take = (tag: string): string | undefined => {
    const found = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>\\s*`).exec(text);
    if (!found) return undefined;
    text = text.slice(0, found.index) + text.slice(found.index + found[0].length);
    return found[1].trim() || undefined;
  };
  const title = take('title');
  const search = take('search');
  const picture = take('picture');
  return { title, search, picture, text };
}

/** What may be shown while the answer is still arriving. */
export const visible = (raw: string): string =>
  withoutHalfTag(splitOrders(raw).text.replace(/<(title|search|picture)>[\s\S]*$/, ''));

export const extensionOf = ({ kind, language }: Artifact): string =>
  kind === 'html'
    ? 'html'
    : kind === 'svg'
      ? 'svg'
      : kind === 'markdown'
        ? 'md'
        : ({
            python: 'py',
            javascript: 'js',
            typescript: 'ts',
            tsx: 'tsx',
            jsx: 'jsx',
            bash: 'sh',
            shell: 'sh',
            rust: 'rs',
            go: 'go',
            java: 'java',
            cpp: 'cpp',
            c: 'c',
            css: 'css',
            json: 'json',
            sql: 'sql',
            yaml: 'yaml'
          }[language.toLowerCase()] ?? 'txt');
export const fileNameOf = (artifact: Artifact): string =>
  `${
    artifact.title
      .toLowerCase()
      .replace(/\.[a-z0-9]{1,5}$/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'artifact'
  }.${extensionOf(artifact)}`;
