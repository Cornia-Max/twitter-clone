import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import type { Token, Tokens } from 'marked';

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const slug = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');

/** YAML between leading `---` lines: model cards and blog posts carry their metadata there. */
export function splitFrontmatter(text: string): { frontmatter: string | null; body: string } {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return match && /^[\w-]+\s*:/m.test(match[1])
    ? { frontmatter: match[1], body: text.slice(match[0].length) }
    : { frontmatter: null, body: text };
}

/** Everything a document adds to the parser, kept per call so documents cannot affect each other. */
function createParser(): Marked {
  const notes = new Map<string, Tokens.Generic>();
  const cited: string[] = [];
  const seen = new Map<string, number>();
  const parser = new Marked({ gfm: true });
  parser.use({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        const base = slug(
          this.parser.parseInline(tokens, this.parser.textRenderer).replace(/&[a-z]+;|&#\d+;/g, '')
        );
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        return `<h${depth} id="${base}${n ? `-${n}` : ''}">${html}</h${depth}>\n`;
      },
      blockquote({ tokens }) {
        const first = tokens[0] as Tokens.Paragraph | undefined;
        const alert = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i.exec(first?.text ?? '');
        if (!alert || !first) return `<blockquote>\n${this.parser.parse(tokens)}</blockquote>\n`;
        // The marker is the start of the paragraph's first text token (or tokens, up to the line break).
        let left = alert[0].length;
        const inline = first.tokens.flatMap((token: Token): Token[] => {
          if (!left) return [token];
          const raw = token.raw;
          if (raw.length <= left) {
            left -= raw.length;
            return [];
          }
          const rest = raw.slice(left);
          left = 0;
          return [{ ...token, raw: rest, text: rest } as Token];
        });
        const body = inline.length ? `<p>${this.parser.parseInline(inline)}</p>\n` : '';
        return `<div data-alert="${alert[1].toLowerCase()}">${body}${this.parser.parse(tokens.slice(1))}</div>\n`;
      }
    },
    extensions: [
      {
        // Lines of a formula may begin like a list or a heading.
        name: 'formula',
        level: 'block',
        start: (src) => /\n {0,3}(?:\$\$|\\\\?\[)/.exec(src)?.index,
        tokenizer(src) {
          const match = /^ {0,3}(\$\$(?:[^$]|\$(?!\$))+\$\$|\\\\?\[[^]+?\\\\?\])[ \t]*(?:\n|$)/.exec(src);
          return match ? { type: 'formula', raw: match[0], text: match[1] } : undefined;
        },
        renderer: (token) => `<p><span data-math>${escapeHtml(String(token.text))}</span></p>\n`
      },
      {
        name: 'math',
        level: 'inline',
        start: (src) => /\$|\\\\?[([]/.exec(src)?.index,
        tokenizer(src) {
          const match =
            /^\$\$[\s\S]+?\$\$/.exec(src) ??
            /^\$(?=[^$\n]*[\\_^{=])(?!\s)[^$\n]*[^\s$]\$(?!\d)/.exec(src) ??
            /^\$[a-zA-Z]\$(?!\w)/.exec(src) ??
            // A bracket alone is only escaped. With a formula in it, it is one.
            /^\\\\?\((?=[^\n]*?(?:\\[a-zA-Z]|[_^=]))[^\n]+?\\\\?\)/.exec(src) ??
            /^\\\\?\[(?=[^\]]*?(?:\\[a-zA-Z]|[_^=]))[^]+?\\\\?\](?!\()/.exec(src);
          if (!match) return undefined;
          // A full stop never begins a line on its own.
          const end = /^[.,;:!?)]+/.exec(src.slice(match[0].length))?.[0] ?? '';
          return { type: 'math', raw: match[0] + end, text: match[0], end };
        },
        renderer(token) {
          const formula = `<span data-math>${escapeHtml(String(token.text))}</span>`;
          return token.end ? `<span style="white-space: nowrap">${formula}${token.end}</span>` : formula;
        }
      },
      {
        name: 'footnote',
        level: 'block',
        start: (src) => /^\[\^[^\]\s]+\]:/m.exec(src)?.index,
        tokenizer(src) {
          const match =
            /^\[\^([^\]\s]+)\]:[ \t]*((?:[^\n]+(?:\n(?!\n|\[\^)[^\n]+)*)(?:\n{1,2}(?: {4}|\t)[^\n]*)*)(?:\n|$)/.exec(
              src
            );
          if (!match) return undefined;
          const text = match[2].replace(/\n(?: {4}|\t)/g, '\n');
          const token = {
            type: 'footnote',
            raw: match[0],
            id: match[1],
            tokens: this.lexer.blockTokens(text, [])
          };
          notes.set(match[1], token);
          return token;
        },
        renderer: () => ''
      },
      {
        name: 'footnoteRef',
        level: 'inline',
        start: (src) => src.indexOf('[^'),
        tokenizer(src) {
          const match = /^\[\^([^\]\s]+)\]/.exec(src);
          return match ? { type: 'footnoteRef', raw: match[0], id: match[1] } : undefined;
        },
        renderer(token) {
          const id = String(token.id);
          if (!notes.has(id)) return escapeHtml(token.raw);
          if (!cited.includes(id)) cited.push(id);
          const n = cited.indexOf(id) + 1;
          return `<sup><a href="#fn-${n}" id="fnref-${n}">${n}</a></sup>`;
        }
      }
    ],
    hooks: {
      postprocess(html) {
        if (!cited.length) return html;
        const list = cited
          .map((id, i) => {
            const body = parser.parser(notes.get(id)?.tokens ?? []);
            const back = ` <a href="#fnref-${i + 1}">↩</a>`;
            const end = body.lastIndexOf('</p>');
            const at = end < 0 ? body.length : end;
            return `<li id="fn-${i + 1}">${body.slice(0, at)}${back}${body.slice(at)}</li>`;
          })
          .join('\n');
        cited.length = 0;
        return `${html}<section data-footnotes><ol>${list}</ol></section>`;
      }
    }
  });
  return parser;
}

const PURIFY = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: [
    'style',
    'form',
    'button',
    'select',
    'textarea',
    'dialog',
    'template',
    'map',
    'area',
    'marquee'
  ],
  FORBID_ATTR: ['contenteditable', 'tabindex', 'accesskey', 'autofocus', 'popover'],
  ADD_TAGS: ['picture', 'source'],
  // <source srcset> is read, not rendered; see the picture rule in markdown.tsx.
  ADD_ATTR: ['srcset', 'media', 'align', 'valign'],
  RETURN_DOM: true as const
};

// DOMPurify allows inline images in `src` but not in `srcset`. The value only ever becomes an <img src>.
if (DOMPurify.isSupported)
  DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
    if (data.attrName === 'srcset' && node.localName === 'source' && /^\s*data:image\//i.test(data.attrValue))
      data.forceKeepAttr = true;
  });

/** Markdown with embedded HTML → a sanitised, inert DOM tree. */
export function parseMarkdown(text: string): HTMLElement {
  const html = createParser().parse(splitFrontmatter(text).body, { async: false });
  return DOMPurify.sanitize(html, PURIFY) as HTMLElement;
}

const STYLE_OK =
  /^(text-align|vertical-align|display|flex(-\w+)?|gap|(row|column)-gap|justify-content|align-items|grid-template-columns|float|clear|(max-|min-)?(width|height)|margin(-\w+)?|padding(-\w+)?|border(-\w+)*|color|background(-color)?|font-(size|weight|style)|line-height|opacity|object-fit|overflow(-x)?|white-space|list-style(-type)?)$/;

/** Inline styles READMEs lay badges and galleries out with, minus anything that could leave its box or load a URL. */
export function safeStyle(css: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const rule of css.split(';')) {
    const colon = rule.indexOf(':');
    const name = rule.slice(0, colon).trim().toLowerCase();
    const value = rule
      .slice(colon + 1)
      .replace(/!important/i, '')
      .trim();
    if (colon < 0 || !value || !STYLE_OK.test(name)) continue;
    if (/url\(|expression|image-set|var\(/i.test(value) || (/^margin/.test(name) && value.includes('-')))
      continue;
    out[name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())] = value;
  }
  return Object.keys(out).length ? out : undefined;
}
