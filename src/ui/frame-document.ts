import { newToken } from '@/kernel/ids';
import { sandboxDate } from '@/kernel/sandbox-date';

const escapeAttribute = (text: string): string => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** Runs inside the frame. Reports the height and hands links to the app instead of navigating. */
const snippet = (token: string, autoHeight: boolean): string => `(() => {
  const send = (data) => parent.postMessage({ mirrorworld: '${token}', ...data }, '*');
  addEventListener('click', (event) => {
    const link = event.target.closest && event.target.closest('a[href], area[href]');
    if (!link || event.defaultPrevented) return;
    const raw = link.getAttribute('href') || '';
    if (raw.startsWith('#')) {
      event.preventDefault();
      const target = document.getElementById(decodeURIComponent(raw.slice(1))) || document.getElementsByName(raw.slice(1))[0];
      if (target) target.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (/^javascript:/i.test(raw)) return;
    event.preventDefault();
    send({ type: 'link', href: link.href.baseVal || link.href });
  });
  ${
    autoHeight
      ? `const report = () => {
    const root = document.documentElement, body = document.body;
    if (!body) return;
    const box = getComputedStyle(body);
    send({ type: 'height', height: Math.ceil(Math.max(root.getBoundingClientRect().height, body.scrollHeight + parseFloat(box.marginTop) + parseFloat(box.marginBottom))) });
  };
  new ResizeObserver(report).observe(document.documentElement);
  addEventListener('load', report, true);
  addEventListener('DOMContentLoaded', () => { new ResizeObserver(report).observe(document.body); report(); });`
      : ''
  }
})();`;

export function frameDocument(input: {
  html: string;
  scripts?: boolean;
  baseUrl?: string;
  connect?: string;
  css?: string;
  autoHeight?: boolean;
}): { srcDoc: string; token: string } {
  const token = newToken('f', 16);
  const policy = [
    "default-src 'none'",
    input.scripts
      ? "script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https: data: blob:"
      : `script-src 'nonce-${token}'`,
    "style-src 'unsafe-inline' https: data:",
    'img-src https: http: data: blob:',
    'media-src https: data: blob:',
    'font-src https: data:',
    `connect-src ${input.connect ?? "'none'"}`,
    `worker-src ${input.scripts ? 'blob: data:' : "'none'"}`,
    "form-action 'none'",
    "frame-src 'none'",
    "object-src 'none'"
  ].join('; ');
  const date = input.scripts ? sandboxDate() : '';
  const head = [
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(policy)}">`,
    '<meta name="referrer" content="no-referrer">',
    input.baseUrl ? `<base href="${escapeAttribute(input.baseUrl)}">` : '',
    input.autoHeight
      ? '<style>html{height:auto!important;overflow-y:hidden}body{height:auto!important}</style>'
      : '',
    `<script nonce="${token}">${snippet(token, Boolean(input.autoHeight))}</script>`,
    date && `<script>${date}</script>`
  ].join('');

  // A refresh meta would navigate the frame to a real site, which the sandbox alone does not prevent.
  let html = input.html.replace(/<meta[^>]+http-equiv\s*=\s*["']?\s*refresh[^>]*>/gi, '');
  // The policy is what stops scripts; removing the obvious ones only keeps its complaints out of the console.
  if (!input.scripts) html = html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  const isDocument = /^\s*(<!--[\s\S]*?-->\s*)*(<!doctype|<html|<head)/i.test(html);
  const tail = input.css ? `<style>${input.css.replace(/<\/style/gi, '')}</style>` : '';
  const doctype = isDocument && !/^\s*(<!--[\s\S]*?-->\s*)*<!doctype/i.test(html) ? '' : '<!DOCTYPE html>';
  // Tags before <html> are hoisted into the head by the parser, so our policy always comes first.
  const rest = html.replace(/^\s*(<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i, '');
  return { token, srcDoc: `${doctype}${head}${rest}${tail}` };
}
