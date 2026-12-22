import { frameAgent } from '@/world/hands/eyes/agent';
import { EDIT_SCRIPT } from './edit-script';

/**
 * The only script that runs inside a mirrored page. Written as a string because it is delivered under a nonce, in an
 * opaque origin, next to a stranger's markup. Protocol: PageMessage and PageCommand in src/contracts/mirror.ts.
 */
export const PAGE_SCRIPT = `(() => {
  ${EDIT_SCRIPT}
  const info = JSON.parse(document.currentScript.dataset.info);
  const editor = pageEditor(document);
  // What the owner changed in this world arrives with the frame itself, as its name, so nobody sees the page without it.
  let given = [];
  try { given = JSON.parse(name).mirrorEdits || []; } catch {}
  const root = document.documentElement;
  const show = () => root.style.removeProperty('visibility');
  if (given.length) { root.style.setProperty('visibility', 'hidden'); setTimeout(show, 700); }
  const lay = (edits) => {
    const results = editor.edit(edits);
    settle();
    send({ type: 'mirror:edited', results: results.map((ok, i) => ({ group: String(edits[i].group || ''), ok })) });
  };
  // A style sheet or a picture that got lost on the way is asked for again.
  addEventListener('error', ({ target }) => {
    if (!target || !(target.localName === 'img' || (target.localName === 'link' && target.rel === 'stylesheet'))) return;
    const tries = Number(target.dataset.mirrorTry || 0) + 1;
    if (tries > 3) return;
    target.dataset.mirrorTry = String(tries);
    const again = () => { if (target.localName === 'img') target.src = target.src; else target.replaceWith(target.cloneNode()); };
    setTimeout(again, tries * 250);
  }, true);
  const send = (message) => parent.postMessage(message, '*');
  const loaded = () => send({ type: 'mirror:loaded', url: info.url, title: document.title || info.title || '',
    icon: info.icon, themeColor: info.themeColor, error: info.error });
  const go = (url, newTab) => send({ type: 'mirror:navigate', url, newTab: !!newTab });
  const reveal = (hash) => {
    let id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch {}
    const target = id ? document.getElementById(id) || document.getElementsByName(id)[0] : document.documentElement;
    if (target) target.scrollIntoView();
    return !!target;
  };
  const samePage = (url) => url.hash && url.href.split('#')[0] === info.url.split('#')[0];

  const closest = (event, selector) =>
    event.composedPath().find((node) => node.matches && node.matches(selector));

  // The sandbox forbids forms, so browsers never fire 'submit' here: clicks and the Enter key stand in for it.
  let sending = null;
  const submit = (form, button) => {
    if (info.forms) {
      if (!form.reportValidity()) return;
      sending = form;
      const fields = [];
      for (const [key, value] of new FormData(form)) if (typeof value === 'string' && value.trim()) fields.push([key, value]);
      return send({ type: 'mirror:form', url: info.url, fields });
    }
    // A box for one mail address and nothing else is how newsletters are ordered, whatever the page's own code does with it.
    const typed = [...form.elements].filter((node) => node.localName === 'input' && /^(text|email|tel|search|url|password)$/i.test(node.type) && node.getClientRects().length);
    const mail = typed.length < 3 && typed.find((node) => node.type === 'email' || /e-?mail/i.test(node.name + node.placeholder));
    const wants = (form.innerText + ' ' + (form.getAttribute('action') || '') + ' ' + form.id + ' ' + form.className).toLowerCase();
    if (mail && /subscri|newsletter|updates|inbox|mailing|sign ?up|join/.test(wants) && !/log ?in|sign ?in|password/.test(wants)) {
      if (!mail.value.trim() || !mail.checkValidity()) return void (mail.reportValidity(), mail.focus());
      sending = form;
      const site = document.querySelector('meta[property="og:site_name"]');
      return send({ type: 'mirror:subscribe', email: mail.value.trim(), name: (site && site.content) || '' });
    }
    // Somebody writes to the people behind the site: that is a letter, wherever the form would have gone.
    const secret = form.querySelector('[data-mirror-password]');
    const letter = !secret && [...form.querySelectorAll('textarea')].find((node) => node.getClientRects().length);
    if (letter) {
      if (!form.reportValidity()) return;
      if (!letter.value.trim()) return void letter.focus();
      sending = form;
      const fields = [];
      for (const field of form.elements) {
        if (!field.getClientRects().length || !/^(input|textarea|select)$/.test(field.localName) || /^(submit|button|image|file|password|reset)$/.test(field.type)) continue;
        if (/^(checkbox|radio)$/.test(field.type) && !field.checked) continue;
        const named = (field.labels && field.labels[0] && field.labels[0].innerText) || field.getAttribute('aria-label') || field.placeholder || field.name || 'Field';
        const value = field.localName === 'select' && field.selectedOptions[0] ? field.selectedOptions[0].text : field.value;
        if (value && value.trim()) fields.push([named.replace(/[*:\\s]+$/, '').slice(0, 80), value]);
      }
      return send({ type: 'mirror:form', url: info.url, fields });
    }
    const read = (own, shared) => (button && button.getAttribute(own)) || form.getAttribute(shared) || '';
    if ((read('formmethod', 'method') || 'get').toLowerCase() !== 'get' || secret)
      return send({ type: 'mirror:blocked', reason: secret ? 'sign-in' : 'post-form' });
    let url;
    try { url = new URL(read('formaction', 'action') || info.url, info.url); } catch { return; }
    if (!/^https?:$/.test(url.protocol)) return;
    const query = new URLSearchParams();
    for (const [name, value] of new FormData(form)) if (typeof value === 'string') query.append(name, value);
    if (button && button.name) query.append(button.name, button.value);
    url.search = query;
    go(url.href, form.target === '_blank');
  };
  const SUBMIT = 'button:not([type]), button[type="submit" i], input[type="submit" i], input[type="image" i]';

  const follow = (event) => {
    if (closest(event, '[data-mirror-reload]')) { event.preventDefault(); return go(info.url, false); }
    const button = event.button === 0 && closest(event, SUBMIT);
    if (button && button.form) { event.preventDefault(); return submit(button.form, button); }
    const link = closest(event, 'a[href], area[href]');
    if (!link) return;
    event.preventDefault();
    const raw = typeof link.href === 'object' ? link.href.baseVal : link.getAttribute('href');
    let url;
    try { url = new URL(raw, info.url); } catch { return; }
    if (/^(mailto|tel|sms):$/.test(url.protocol)) return go(url.href, false);
    if (!/^https?:$/.test(url.protocol)) return;
    const newTab = event.button === 1 || event.ctrlKey || event.metaKey || link.target === '_blank';
    if (!newTab && samePage(url)) return void reveal(url.hash);
    if (link.hasAttribute('download')) return send({ type: 'mirror:blocked', reason: 'download', url: url.href });
    go(url.href, newTab);
  };
  addEventListener('click', follow, true);
  addEventListener('auxclick', (event) => { if (event.button === 1) follow(event); }, true);
  addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    const field = closest(event, 'input:not([type="button" i]):not([type="checkbox" i]):not([type="radio" i])');
    if (!field || !field.form || field.matches(SUBMIT)) return;
    event.preventDefault();
    submit(field.form, [...field.form.elements].find((node) => node.matches(SUBMIT)));
  }, true);
  addEventListener('submit', (event) => { event.preventDefault(); submit(event.target, event.submitter); }, true);

  let waiting = false;
  const report = () => {
    if (waiting) return;
    waiting = true;
    setTimeout(() => {
      waiting = false;
      const root = document.scrollingElement || document.documentElement;
      send({ type: 'mirror:scroll', y: Math.round(root.scrollTop), max: Math.round(root.scrollHeight - innerHeight) });
    }, 100);
  };
  addEventListener('scroll', report, { passive: true, capture: true });

  const formDone = (text) => {
    if (!sending) return;
    const thanks = sending.querySelector('[data-sent]') || document.createElement('p');
    if (!thanks.parentNode) thanks.textContent = String(text || '');
    thanks.hidden = false;
    thanks.setAttribute('role', 'status');
    sending.replaceChildren(thanks);
    sending = null;
  };

  // A page that is still being written: what stands already stays as it is, also what somebody is typing into it.
  const match = (old, fresh) => {
    const nodes = [...fresh.childNodes];
    nodes.forEach((node, i) => {
      const there = old.childNodes[i];
      if (!there) old.append(node);
      else if (there.isEqualNode(node)) return;
      else if (there.nodeType === 1 && there.cloneNode().isEqualNode(node.cloneNode())) match(there, node);
      else there.replaceWith(node);
    });
    while (old.childNodes.length > nodes.length) old.lastChild.remove();
  };
  const grow = ({ main, footer, css }) => {
    const fresh = new DOMParser().parseFromString(String(main) + String(footer), 'text/html').body;
    let more = document.querySelector('style[data-mirror-more]');
    if (!more) { more = document.createElement('style'); more.dataset.mirrorMore = ''; document.head.append(more); }
    if (more.textContent !== css) more.textContent = String(css);
    for (const name of ['main', 'footer']) {
      const next = fresh.querySelector(':scope > ' + name);
      const there = document.querySelector('body > ' + name);
      if (!next) continue;
      if (there) match(there, next);
      else document.body.append(next);
    }
    report();
  };
  addEventListener('message', (event) => {
    if (event.source !== parent || !event.data) return;
    const { type, y, text, backwards } = event.data;
    if (type === 'mirror:edit' && Array.isArray(event.data.edits)) lay(event.data.edits);
    if (type === 'mirror:inspect') send({ type: 'mirror:inspected', ...editor.inspect() });
    if (type === 'mirror:formDone') formDone(text);
    if (type === 'mirror:scrollTo') scrollTo(0, Number(y) || 0);
    if (type === 'mirror:grow') grow(event.data);
    if (type === 'mirror:find') {
      const wanted = String(text || '');
      if (!wanted) return void getSelection().removeAllRanges();
      const body = (document.body ? document.body.innerText : '').toLowerCase();
      const count = body.split(wanted.toLowerCase()).length - 1;
      if (count) find(wanted, false, !!backwards, true);
      send({ type: 'mirror:found', text: wanted, count });
    }
  });

  // Entrance animations start from invisible and wait for the page's own code. Show what they would have shown, but
  // leave menus, dialogs and tooltips closed.
  const settle = () => {
    const root = document.querySelector('main') || document.body;
    if (!root || info.error) return;
    for (let node = root; node && node !== document.documentElement; node = node.parentElement)
      if (Number(getComputedStyle(node).opacity) < 0.05) node.style.setProperty('opacity', '1', 'important');
    const closed = (node) => {
      const aside = node.closest('[aria-hidden="true"],nav,dialog,[role="dialog"],[role="menu"],[role="tooltip"]');
      // A headline that is animated letter by letter is hidden from screen readers, which get a plain copy.
      if (aside && !(aside === node && /^(h1|h2|p)$/.test(node.localName))) return true;
      // The bar of the site folds things away in its header; the head of an article does not.
      const header = node.closest('header');
      return !!header && !header.parentElement.closest('main,article');
    };
    const parts = 'h1,h2,h3,h4,p,header,section,article,div,span,a,ul,ol,li,img,picture,figure,time,blockquote';
    for (const node of [...root.querySelectorAll(parts)].slice(0, 6000)) {
      const inline = node.style;
      if (inline.visibility === 'hidden' && !closed(node)) inline.visibility = 'visible';
      const style = getComputedStyle(node);
      const flows = style.position !== 'absolute' && style.position !== 'fixed';
      if (style.visibility === 'hidden') {
        // Keeps its place in the text and shows nothing there: that waits for a script, too.
        if (flows && node.offsetHeight > 40 && node.offsetWidth > 160 && !closed(node) && node.textContent.trim())
          inline.setProperty('visibility', 'visible', 'important');
        else continue;
      }
      if (Number(style.opacity) > 0.05 || style.pointerEvents === 'none') continue;
      if (!flows || closed(node)) continue;
      inline.setProperty('opacity', '1', 'important');
      inline.setProperty('transform', 'none', 'important');
    }
  };
  // An empty sheet over the whole window waits for a script to take it away.
  const uncover = () => {
    if (info.error || !document.body) return;
    for (const node of [...document.body.querySelectorAll('div,section,aside,span')].slice(0, 6000)) {
      if (node.childElementCount > 3 || node.textContent.trim()) continue;
      const style = getComputedStyle(node);
      if (style.position !== 'fixed' || style.display === 'none' || Number(style.zIndex) < 1) continue;
      const box = node.getBoundingClientRect();
      if (box.width < innerWidth * 0.95 || box.height < innerHeight * 0.95 || node.querySelector('img,video,canvas,svg,input')) continue;
      if (style.backgroundImage === 'none') node.style.setProperty('display', 'none', 'important');
    }
  };
  addEventListener('load', () => { settle(); uncover(); });

  const start = () => {
    if (given.length) { lay(given); show(); } else settle();
    uncover();
    if (location.hash || info.hash) reveal(info.hash || location.hash);
    loaded();
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start);
  else start();
})();
// Somebody else in this world looks at the page, too, and takes a picture of it.
${frameAgent()}`;
