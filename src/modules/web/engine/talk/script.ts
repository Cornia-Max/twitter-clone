/**
 * The comment box of a site, as its pages load it: one script, no library, no look of its own. Type, colours and
 * corners come from the page around it. Plain JavaScript on purpose: it is served as a file.
 */
export const BOX_PATH = '/_comments/';

export const SMILEYS = [
  '\u{1F44D}',
  '\u2764\uFE0F',
  '\u{1F389}',
  '\u{1F602}',
  '\u{1F914}',
  '\u{1F44E}'
] as const;

export const BOX_SCRIPT = String.raw`(() => {
const me = document.currentScript;
const api = '/_comments/';
const CSS = ':host{display:block;font:inherit;color:inherit;margin:1.5em 0;text-align:left}*{box-sizing:border-box}.box{font-size:max(15px,1em);line-height:1.5}button,textarea{font:inherit;color:inherit}button{background:none;border:0;padding:0;cursor:pointer;min-height:36px;-webkit-tap-highlight-color:transparent}button:focus-visible,textarea:focus-visible{outline:2px solid var(--c-accent);outline-offset:2px}h3{font:inherit;font-weight:650;font-size:1.1em;margin:0}.row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:18px 0 10px}.chip{border:1px solid var(--c-line);border-radius:999px;padding:0 12px;min-height:38px;display:inline-flex;gap:6px;align-items:center;font-variant-numeric:tabular-nums}.chip[aria-pressed=true]{border-color:var(--c-accent);background:var(--c-soft)}.quiet{opacity:.66;font-size:.87em}.link{font-size:.87em;opacity:.72;padding:0 2px}.link:hover{opacity:1;text-decoration:underline}form{margin:0 0 6px}textarea{display:block;width:100%;min-height:76px;padding:11px 13px;border:1px solid var(--c-line);border-radius:var(--c-round);background:var(--c-field);resize:vertical;font-size:max(16px,1em)}.go{background:var(--c-accent);color:var(--c-on);border-radius:var(--c-round);padding:0 18px;min-height:42px;font-weight:600}.go:disabled{opacity:.45;cursor:default}.end{display:flex;justify-content:flex-end;gap:14px;align-items:center;margin-top:8px}ul{list-style:none;margin:0;padding:0}li{margin:0;padding:14px 0;border-top:1px solid var(--c-line)}li ul{margin:6px 0 -14px 18px;padding-left:14px;border-left:2px solid var(--c-line)}li li{border-top:0;padding:8px 0}.who{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:baseline}.who b{font-weight:650}.badge{font-size:.76em;font-weight:600;border:1px solid var(--c-accent);border-radius:4px;padding:0 5px}.text{white-space:pre-wrap;overflow-wrap:anywhere;margin:3px 0 2px}.dim{opacity:.5}.new{animation:in .5s ease-out}.lit{background:var(--c-soft);box-shadow:0 0 0 8px var(--c-soft)}.small{min-height:32px;font-size:.87em;padding:0 9px}.err{color:#c0341d}@keyframes in{from{opacity:0;transform:translateY(6px)}}@media (prefers-reduced-motion:reduce){.new{animation:none}}';
const h = (tag, props = {}, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v === true) el.setAttribute(k, ''); else if (v !== false && v != null) el.setAttribute(k, v); el.append(...kids.flat().filter((x) => x != null && x !== false)); return el; };
const ask = async (what, body) => { const r = await fetch(api + what, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'That did not work. Try again.'); return r.json(); };
const ago = (now, at) => { const m = Math.max(0, Math.round((now - at) / 60000)); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; if (m < 1440) return Math.round(m / 60) + ' h ago'; if (m < 43200) { const d = Math.round(m / 1440); return d === 1 ? 'yesterday' : d + ' days ago'; } return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
const solid = (c) => c && c !== 'transparent' && !/rgba\([^)]*, ?0\)/.test(c);
const around = (el) => { for (const scope of [el.closest('article,[data-update],section,li'), el.closest('main'), document.body]) { const text = scope && read(scope); if (text && text.length > 40) return { text, scope }; } return { text: document.title, scope: document.body }; };
const read = (scope) => { const copy = []; const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement.closest('script,style,noscript,[data-comments]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }); let last; while (walk.nextNode()) { const t = walk.currentNode.data.replace(/\s+/g, ' ').trim(); if (!t) continue; const block = walk.currentNode.parentElement.closest('p,h1,h2,h3,h4,h5,li,div,td,blockquote,time'); copy.push(last === block ? ' ' : '\n', t); last = block; } return copy.join('').replace(/\n{2,}/g, '\n').trim().slice(0, 3000); };

function mount(place) {
  if (place.shadowRoot) return;
  const root = place.attachShadow({ mode: 'open' });
  const style = h('style'); style.textContent = CSS;
  const box = h('div', { class: 'box' });
  const css = getComputedStyle(place); const own = (n) => css.getPropertyValue(n).trim();
  let ground = 'canvas'; for (let el = place; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; if (solid(c)) { ground = c; break; } }
  const set = (n, v) => box.style.setProperty(n, v);
  set('--c-line', 'color-mix(in srgb, currentColor 18%, transparent)'); set('--c-soft', 'color-mix(in srgb, currentColor 7%, transparent)'); set('--c-field', 'color-mix(in srgb, currentColor 3%, transparent)');
  const accent = own('--primary') || own('--accent-color') || own('--accent') || own('--brand');
  const paint = accent && CSS_OK(accent) ? accent : ''; set('--c-accent', paint || 'currentColor'); set('--c-round', own('--radius') || '8px');
  root.append(style, box);
  const probe = h('span'); probe.style.color = paint || css.color; root.append(probe); const rgb = (getComputedStyle(probe).color.match(/[\d.]+/g) || [0, 0, 0]).map(Number); probe.remove();
  if (!paint) { set('--c-accent', css.color); }
  set('--c-on', own('--primary') && own('--primary-foreground') ? own('--primary-foreground') : paint ? (rgb[0] * .3 + rgb[1] * .59 + rgb[2] * .11 > 150 ? '#111' : '#fff') : ground);
  const name = place.dataset.comments || 'page'; const { text: about, scope } = around(place);
  const title = place.dataset.about || scope.querySelector('h1,h2,h3,h4')?.innerText?.trim() || document.title;
  const id = { path: location.pathname, name, title: title.slice(0, 160), about };
  let state; let draft = ''; let reply = null; let replyDraft = ''; let menu = null; let names = false; let error = ''; let busy = false; const known = new Set(); let first = true;
  const send = async (what, body) => { if (busy) return false; busy = true; error = ''; try { take(await ask(what, { ...id, ...body })); return true; } catch (e) { error = e.message; draw(); return false; } finally { busy = false; } };
  const field = (value, label, change, done, cancel) => { const go = h('button', { class: 'go', type: 'submit', disabled: !value.trim() }, cancel ? 'Reply' : 'Comment'); const input = h('textarea', { 'aria-label': label, placeholder: label, maxlength: '2000', oninput: (e) => { change(e.target.value); go.disabled = !e.target.value.trim(); } }); input.value = value; return h('form', { onsubmit: (e) => { e.preventDefault(); done(); } }, input, h('div', { class: 'end' }, cancel && h('button', { type: 'button', class: 'link', onclick: cancel }, 'Cancel'), go)); };
  const smiles = (all, on, small) => state.smileys.map((s) => { const who = all[s] || []; if (small && !who.length) return null; return h('button', { type: 'button', class: small ? 'chip small' : 'chip', 'aria-pressed': String(who.some((w) => w.id === 'owner')), 'aria-label': s + ' ' + who.length, title: who.slice(0, 12).map((w) => w.name).join(', '), onclick: () => send('smile', { smiley: s, on }) }, s, who.length ? h('span', {}, String(who.length)) : null); });
  const item = (c, under) => {
    const mine = state.owner; const kids = under ? [] : state.comments.filter((k) => k.to && top(k) === c.id);
    const act = (label, change) => h('button', { type: 'button', class: 'link', onclick: () => { menu = null; void send('moderate', { on: c.id, change }); } }, label);
    const el = h('li', { id: 'comment-' + c.id, class: first || known.has(c.id) ? '' : 'new' },
      h('div', { class: c.hidden ? 'dim' : '' }, h('div', { class: 'who' }, h('b', {}, c.name), c.owner && h('span', { class: 'badge' }, 'Author'), c.pinned && h('span', { class: 'badge' }, 'Pinned'), c.hidden && h('span', { class: 'badge' }, 'Hidden'), h('span', { class: 'quiet' }, ago(state.now, c.at))), h('p', { class: 'text' }, c.text)),
      h('div', { class: 'row' }, smiles(c.smiles, c.id, true), !(c.smiles['\u{1F44D}'] || []).length && h('button', { type: 'button', class: 'link', onclick: () => send('smile', { smiley: '\u{1F44D}', on: c.id }) }, 'Like'), h('button', { type: 'button', class: 'link', onclick: () => { reply = reply === c.id ? null : c.id; replyDraft = ''; draw(); if (reply) root.querySelector('li textarea')?.focus(); } }, 'Reply'), mine && h('button', { type: 'button', class: 'link', 'aria-label': 'More', 'aria-expanded': String(menu === c.id), onclick: () => { menu = menu === c.id ? null : c.id; draw(); } }, '\u2022\u2022\u2022')),
      menu === c.id && h('div', { class: 'row' }, !c.to && act(c.pinned ? 'Unpin' : 'Pin', c.pinned ? 'unpin' : 'pin'), !c.owner && act(c.hidden ? 'Show again' : 'Hide', c.hidden ? 'show' : 'hide'), act('Delete', 'delete'), !c.owner && act('Ban ' + c.name.split(' ')[0], 'ban')),
      reply === c.id && field(replyDraft, 'Reply to ' + c.name, (v) => (replyDraft = v), async () => { const text = replyDraft; if (await send('say', { text, to: c.id })) { reply = null; draw(); } }, () => { reply = null; draw(); }),
      kids.length ? h('ul', {}, kids.map((k) => item(k, true))) : null);
    return el;
  };
  const top = (c) => { let at = c; for (let i = 0; i < 20 && at.to; i++) { const up = state.comments.find((k) => k.id === at.to); if (!up) break; at = up; } return at.id; };
  function draw() {
    if (!state) return; const active = root.activeElement; const at = active?.tagName === 'TEXTAREA' ? [active.getAttribute('aria-label'), active.selectionStart, active.selectionEnd] : null;
    if (state.off && !state.owner) return box.replaceChildren();
    if (state.off) return box.replaceChildren(h('div', { class: 'head' }, h('span', { class: 'quiet' }, 'Comments are off. Visitors do not see this.'), h('button', { type: 'button', class: 'link', onclick: () => send('moderate', { change: 'on' }) }, 'Turn on')));
    const everyone = Object.values(state.smiles).flat(); const shown = state.comments.filter((c) => !c.hidden).length; const roots = state.comments.filter((c) => !c.to || top(c) === c.id).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.at - a.at);
    box.replaceChildren(h('div', { class: 'row', role: 'group', 'aria-label': 'Reactions' }, smiles(state.smiles)), everyone.length ? h('button', { type: 'button', class: 'link', 'aria-expanded': String(names), onclick: () => { names = !names; draw(); } }, names ? everyone.map((w) => w.name).join(', ') : everyone[0].name + (everyone.length > 1 ? ' and ' + (everyone.length - 1) + (everyone.length > 2 ? ' others' : ' other') : '')) : '',
      h('div', { class: 'head' }, h('h3', {}, shown === 0 ? 'Comments' : shown === 1 ? '1 comment' : shown + ' comments'), state.owner && h('button', { type: 'button', class: 'link', onclick: () => send('moderate', { change: 'off' }) }, 'Turn off')),
      field(draft, 'Write a comment', (v) => (draft = v), async () => { const text = draft; draft = ''; if (!(await send('say', { text }))) { draft = text; draw(); } }), error && h('p', { class: 'err', role: 'alert' }, error), h('ul', {}, roots.map((c) => item(c, false))));
    for (const c of state.comments) known.add(c.id); first = false;
    if (at) { const same = [...root.querySelectorAll('textarea')].find((t) => t.getAttribute('aria-label') === at[0]); if (same) { same.focus({ preventScroll: true }); same.setSelectionRange(at[1], at[2]); } }
  }
  function take(next) { const changed = !state || state.rev !== next.rev || state.off !== next.off; const start = first; state = next; if (changed) draw(); if (start && location.hash.startsWith('#comment-')) { const el = root.getElementById(location.hash.slice(1)); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('lit'); setTimeout(() => el.classList.remove('lit'), 2600); } } }
  const look = async () => { try { take(await ask('thread', id)); } catch { /* the next look may work */ } };
  const again = () => setTimeout(async () => { if (!place.isConnected) return; if (document.visibilityState !== 'hidden' && !busy) await look(); again(); }, 5000);
  void look().then(again);
}
function CSS_OK(v) { return CSS_API.supports('color', v); }
const CSS_API = window.CSS;
const scan = () => { const all = document.querySelectorAll('[data-comments]'); all.forEach(mount); return all.length; };
if (!scan() && !window.__siteComments) { const place = document.createElement('div'); place.dataset.comments = me?.dataset.thread || 'page'; if (me?.parentElement && !me.closest('head')) me.after(place); else (document.querySelector('main') ?? document.body).append(place); mount(place); }
window.__siteComments = true;
})();`;
