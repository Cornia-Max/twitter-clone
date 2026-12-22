import DOMPurify from 'dompurify';
import { nameOf, showAddress } from './addresses';
import type { Email } from '@/contracts/comms';
import type { Ms } from '@/contracts/common';

export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Plain text as the HTML Gmail's editor would have written. */
export const textToHtml = (text: string): string =>
  text
    .split('\n')
    .map((line) => (line.trim() ? `<div>${linkify(escapeHtml(line))}</div>` : '<div><br></div>'))
    .join('');
const linkify = (escaped: string): string =>
  escaped.replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)'"\]]/g, (url) => `<a href="${url}">${url}</a>`);

/** For the editor and for quoting: formatting stays, everything active or page-breaking goes. */
export const cleanHtml = (html: string): string =>
  DOMPurify.sanitize(html, {
    FORBID_TAGS: [
      'style',
      'script',
      'form',
      'input',
      'button',
      'textarea',
      'select',
      'iframe',
      'object',
      'link',
      'meta',
      'svg'
    ],
    FORBID_ATTR: ['id', 'onerror'],
    ALLOW_DATA_ATTR: false
  });

const BLOCK = /^(DIV|P|LI|TR|H[1-6]|BLOCKQUOTE|PRE|TABLE|UL|OL|SECTION|ARTICLE|HEADER|FOOTER)$/;

export function htmlToText(html: string): string {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  let out = '';
  const breakLine = (): void => {
    if (out && !out.endsWith('\n')) out += '\n';
  };
  const walk = (node: Node, depth: number): void => {
    if (node.nodeType === 3) {
      const text = (node.textContent ?? '').replace(/[\s\u00a0]+/g, ' ');
      out += out.endsWith('\n') || !out ? text.trimStart() : text;
      return;
    }
    if (!(node instanceof HTMLElement) || /^(STYLE|SCRIPT|HEAD|TITLE)$/.test(node.tagName)) return;
    if (node.tagName === 'BR') {
      out += '\n';
      return;
    }
    if (node.tagName === 'BLOCKQUOTE') {
      const inner = htmlToText(node.innerHTML);
      breakLine();
      out += `${inner
        .split('\n')
        .map((line) => (line.startsWith('>') || !line ? `>${line}` : `> ${line}`))
        .join('\n')}\n`;
      return;
    }
    const block = BLOCK.test(node.tagName);
    // An empty line in the editor is <div><br></div>: one break, not two.
    if (block && node.childNodes.length === 1 && node.firstChild?.nodeName === 'BR') {
      breakLine();
      out += '\n';
      return;
    }
    if (block) breakLine();
    if (node.tagName === 'LI')
      out +=
        node.parentElement?.tagName === 'OL'
          ? `${[...node.parentElement.children].indexOf(node) + 1}. `
          : '- ';
    node.childNodes.forEach((child) => walk(child, depth + 1));
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') ?? '';
      if (/^https?:/.test(href) && !(node.textContent ?? '').includes(href.replace(/^https?:\/\/|\/$/g, '')))
        out += ` <${href}>`;
    }
    if (node.tagName === 'TD' || node.tagName === 'TH') out += ' ';
    if (block) breakLine();
  };
  body.childNodes.forEach((child) => walk(child, 0));
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const when = (at: Ms): string => {
  const date = new Date(at);
  const day = date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
  const time = date
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    .replace(/\u202f/g, ' ');
  return `${day} at ${time}`;
};

export const attribution = (mail: Email): string =>
  `On ${when(mail.at)}, ${nameOf(mail.from)} <${mail.from.email}> wrote:`;

export const quoteText = (mail: Email): string =>
  `${attribution(mail)}\n\n${mail.text
    .split('\n')
    .map((line) => (line.startsWith('>') ? `>${line}` : `> ${line}`))
    .join('\n')}`;

const bodyHtml = (mail: Email): string => {
  if (!mail.html) return textToHtml(mail.text);
  const { body } = new DOMParser().parseFromString(mail.html, 'text/html');
  return cleanHtml(body.innerHTML);
};

export const quoteHtml = (mail: Email): string =>
  `<div class="gmail_quote"><div class="gmail_attr">${escapeHtml(attribution(mail)).replace(
    escapeHtml(mail.from.email),
    `<a href="mailto:${escapeHtml(mail.from.email)}">${escapeHtml(mail.from.email)}</a>`
  )}<br></div><blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex">${bodyHtml(mail)}</blockquote></div>`;

export function forwardText(mail: Email): string {
  return [
    '---------- Forwarded message ---------',
    `From: ${showAddress(mail.from)}`,
    `Date: ${when(mail.at)}`,
    `Subject: ${mail.subject}`,
    `To: ${mail.to.map(showAddress).join(', ')}`,
    ...(mail.cc?.length ? [`Cc: ${mail.cc.map(showAddress).join(', ')}`] : []),
    '',
    '',
    mail.text
  ].join('\n');
}
export const forwardHtml = (mail: Email): string =>
  `<div class="gmail_quote gmail_forward">${forwardText({ ...mail, text: '' })
    .trimEnd()
    .split('\n')
    .map((line) => `<div>${escapeHtml(line)}</div>`)
    .join('')}<br><br>${bodyHtml(mail)}</div>`;

/** Splits off the quoted conversation at the end of a plain-text mail, which Gmail hides behind three dots. */
export function splitText(text: string): { body: string; quote: string } {
  const match =
    /(?:^|\n)(On [^\n]{6,160}(?:\n[^\n]{0,120})?wrote:\s*\n(?:\s*\n)*(?:>[^\n]*(?:\n|$)\s*)+)\s*$/.exec(
      text
    ) ?? /(?:^|\n)((?:>[^\n]*(?:\n|$)){3,})\s*$/.exec(text);
  return match && match.index > 0
    ? { body: text.slice(0, match.index).trimEnd(), quote: match[1].trim() }
    : { body: text, quote: '' };
}

/** Same for HTML written by a mail program. */
export function splitHtml(html: string): { body: string; quote: string } {
  if (!html.includes('gmail_quote')) return { body: html, quote: '' };
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const quotes = [...body.querySelectorAll('div.gmail_quote:not(.gmail_forward)')].filter(
    (el) => !el.parentElement?.closest('.gmail_quote')
  );
  const quote = quotes.map((el) => el.outerHTML).join('');
  quotes.forEach((el) => el.remove());
  return { body: body.innerHTML.replace(/(<br>|<div><br><\/div>|\s)+$/, ''), quote };
}

/** First line of the list: the message without its quoted history. */
export const snippetOf = (mail: Email): string =>
  splitText(mail.text)
    .body.replace(/<https?:[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);

export const baseSubject = (subject: string): string =>
  subject.replace(/^((re|fwd?|aw|wg|sv)(\[\d+\])?:\s*)+/i, '').trim();
export const replySubject = (subject: string): string =>
  /^re:/i.test(subject.trim()) ? subject.trim() : `Re: ${subject.trim()}`.trim();
export const forwardSubject = (subject: string): string =>
  /^fwd?:/i.test(subject.trim()) ? subject.trim() : `Fwd: ${subject.trim()}`.trim();
/** Gmail starts a new conversation when somebody changes the subject. */
export const sameConversation = (a: string, b: string): boolean =>
  baseSubject(a).toLowerCase() === baseSubject(b).toLowerCase();
