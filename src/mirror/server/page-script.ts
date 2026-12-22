/**
 * The only script that runs inside a mirrored page. Written as a string because it is delivered under a nonce, in an
 * opaque origin, next to a stranger's markup. Protocol: PageMessage and PageCommand in src/contracts/mirror.ts.
 */
export const PAGE_SCRIPT = `(() => {
  const info = JSON.parse(document.currentScript.dataset.info);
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
  const submit = (form, button) => {
    const read = (own, shared) => (button && button.getAttribute(own)) || form.getAttribute(shared) || '';
    if ((read('formmethod', 'method') || 'get').toLowerCase() !== 'get' || form.querySelector('[data-mirror-password]'))
      return send({ type: 'mirror:blocked', reason: form.querySelector('[data-mirror-password]') ? 'sign-in' : 'post-form' });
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
    if (!/^https?:$/.test(url.protocol)) return;
    const newTab = event.button === 1 || event.ctrlKey || event.metaKey || link.target === '_blank';
    if (!newTab && samePage(url)) return void reveal(url.hash);
    if (link.hasAttribute('download')) return send({ type: 'mirror:blocked', reason: 'download' });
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

  addEventListener('message', (event) => {
    if (event.source !== parent || !event.data) return;
    const { type, y, text, backwards } = event.data;
    if (type === 'mirror:scrollTo') scrollTo(0, Number(y) || 0);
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
    for (const node of [...root.querySelectorAll('h1,h2,h3,p,section,article,div,span,a,ul,li,img,picture,figure')].slice(0, 6000)) {
      const inline = node.style;
      if (inline.visibility === 'hidden' && !node.closest('[aria-hidden="true"],nav,header,dialog,[role="dialog"],[role="menu"]'))
        inline.visibility = 'visible';
      const style = getComputedStyle(node);
      if (Number(style.opacity) > 0.05 || style.pointerEvents === 'none' || style.visibility === 'hidden') continue;
      if (style.position === 'absolute' || style.position === 'fixed') continue;
      if (node.closest('[aria-hidden="true"],nav,header,dialog,[role="dialog"],[role="menu"],[role="tooltip"]')) continue;
      inline.setProperty('opacity', '1', 'important');
      inline.setProperty('transform', 'none', 'important');
    }
  };
  addEventListener('load', settle);

  const start = () => { if (location.hash || info.hash) reveal(info.hash || location.hash); settle(); loaded(); };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start);
  else start();
})();`;
