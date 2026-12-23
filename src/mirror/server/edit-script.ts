/**
 * Lays PageEdits (src/contracts/sites.ts) over a page. Runs inside the frame next to PAGE_SCRIPT, which is why it is a
 * string: `const { edit, inspect } = pageEditor(document)`. Everything it needs from outside is the document.
 *
 * Selectors describe the page as its server sent it, so all of them are looked up before the first edit moves anything.
 * Only edits of elements that an earlier change inserted (marked data-mw) are looked up when their turn comes.
 */
export const EDIT_SCRIPT = String.raw`
const pageEditor = (doc) => {
  const view = doc.defaultView;
  const flat = (text) => String(text || '').replace(/\s+/g, ' ').trim();
  const NOT_TEXT = /^(script|style|noscript|template)$/i;
  const DROPPED = 'script,style,iframe,frame,object,embed,applet,base,meta,link,form,portal,noscript,template,frameset';
  const STYLES = /^(--[\w-]+|color|background(-color|-image|-size|-position|-repeat)?|border(-(top|right|bottom|left))?(-(color|width|style))?|border(-\w+-\w+)?-radius|box-shadow|opacity|filter|font(-(size|weight|style|family))?|line-height|letter-spacing|text-(align|decoration|transform|wrap)|white-space|display|gap|row-gap|column-gap|flex(-\w+)?|order|grid(-[\w-]+)?|align-(items|self|content)|justify-(content|items|self)|place-(items|content|self)|(min-|max-)?(width|height)|margin(-\w+)?|padding(-\w+)?|object-(fit|position)|aspect-ratio|vertical-align|list-style(-\w+)?|overflow(-[xy])?|visibility)$/;

  /* What of a page is still as it came. Survives edits, because nodes keep their identity. */
  let order = new WeakMap();
  let pristine = null;
  let counted = false;
  const count = () => {
    counted = true;
    order = new WeakMap();
    let n = 0;
    for (const node of doc.querySelectorAll('body *')) order.set(node, n++);
  };

  const textNodes = (root) => {
    const found = [];
    const walk = (node) => {
      for (const child of node.childNodes)
        if (child.nodeType === 3) { if (flat(child.data)) found.push(child); }
        else if (child.nodeType === 1 && !NOT_TEXT.test(child.localName) && child.localName !== 'svg') walk(child);
    };
    walk(root);
    return found;
  };
  const isPicture = (node) => /^(img|svg|picture|video)$/.test(node.localName);
  const label = (node) => {
    if (node.localName === 'img') return flat(node.getAttribute('alt'));
    if (node.localName === 'svg') return flat(node.getAttribute('aria-label'));
    if (node.localName === 'picture') { const img = node.querySelector('img'); return img ? label(img) : ''; }
    return flat(textNodes(node).map((text) => text.data).join(' '));
  };

  const query = (root, selector) => {
    try {
      if (selector === ':scope') return [root];
      return [...root.querySelectorAll(selector)];
    } catch { return []; }
  };
  const tagOf = (selector) => (/(?:^|[\s>+~])([a-z][\w-]*)[^\s>+~]*$/i.exec(selector) || [])[1];
  const matchesWas = (node, was) => {
    const now = label(node);
    return now === was || (was.length >= 160 && now.startsWith(was));
  };

  /** The element an edit means, or null when it is gone or says something else by now. */
  const locate = (edit) => {
    const matches = query(doc, edit.selector);
    const was = edit.was ? flat(edit.was) : '';
    if (!was) return matches[0] || null;
    const same = matches.find((node) => matchesWas(node, was));
    if (same) return same;
    // A picture without its old description, or a card that is only used as a pattern, is still the right one.
    if (edit.op === 'copy' && matches.length === 1) return matches[0];
    const tag = tagOf(edit.selector);
    if (!tag) return null;
    // The page was rearranged: the same words in the same kind of element, if there is only one.
    const moved = [...doc.querySelectorAll(tag)].filter((node) => matchesWas(node, was));
    return moved.length === 1 ? moved[0] : null;
  };

  const address = (value) => {
    const trimmed = String(value || '').trim();
    if (/^(#|\/(?!\/))/.test(trimmed)) return trimmed;
    try {
      const url = new URL(trimmed);
      return /^(https?:|mailto:|tel:)$/.test(url.protocol) ? url.href : null;
    } catch { return null; }
  };
  const picture = (value) => /^(https:\/\/|data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,])/i.test(String(value || '').trim());
  const safeValue = (value) => !/url\(\s*['"]?\s*(?!https:|data:image\/)|expression|javascript:|@import|[{}<>]/i.test(value);

  const applyStyle = (node, css) => {
    let done = 0;
    for (const part of String(css || '').split(/;(?![^(]*\))/)) {
      const at = part.indexOf(':');
      const name = part.slice(0, at).trim().toLowerCase();
      const value = part.slice(at + 1).replace(/!important/i, '').trim();
      if (at < 1 || !value || !STYLES.test(name) || !safeValue(value)) continue;
      if (name === 'opacity' && Number(value) < 0.2) continue;
      if (name === 'display' && value === 'none') continue;
      node.style.setProperty(name, value, /!important/i.test(part) ? 'important' : '');
      done++;
    }
    return done;
  };

  /**
   * A look that was asked for has to be seen: it wins against the page's own rules, reaches the words inside, and a size
   * in per cent means of what it is now, on this screen, so that one order fits the phone and the wide window.
   */
  const restyle = (node, css) => {
    const parts = String(css || '').split(/;(?![^(]*\))/);
    const size = parts.map((part) => /^\s*font-size\s*:\s*(\d+(?:\.\d+)?)%/i.exec(part)).find(Boolean);
    const ink = parts.find((part) => /^\s*color\s*:/i.test(part));
    const words = [node, ...node.querySelectorAll('*')].filter((one) => !one.closest('svg') && textNodes(one).length);
    if (size && view && view.getComputedStyle) {
      const now = words.map((one) => parseFloat(view.getComputedStyle(one).fontSize) || 16);
      words.forEach((one, i) => {
        one.style.setProperty('font-size', Math.max(10, Math.min(160, now[i] * Math.min(3, Number(size[1]) / 100))) + 'px', 'important');
        one.style.setProperty('line-height', now[i] > 24 ? '1.12' : '1.4', 'important');
      });
    }
    if (ink) for (const one of words) applyStyle(one, ink + ' !important');
    const rest = parts.filter((part) => part.trim() && part !== ink && !(size && /^\s*font-size/i.test(part)));
    return applyStyle(node, rest.map((part) => part.replace(/!important/i, '') + ' !important').join(';')) + (size ? 1 : 0) + (ink ? 1 : 0);
  };

  const clean = (html) => {
    const holder = doc.implementation.createHTMLDocument('').createElement('div');
    holder.innerHTML = String(html || '');
    for (const node of [...holder.querySelectorAll(DROPPED)]) node.remove();
    for (const node of holder.querySelectorAll('*')) {
      for (const { name, value } of [...node.attributes]) {
        const key = name.toLowerCase();
        const bad = key.startsWith('on') || /^(srcdoc|formaction|ping|action|srcset|http-.*|autofocus|nonce|contenteditable)$/.test(key)
          || (/(^|:)href$/.test(key) && !address(value))
          || (/^(src|poster|background)$/.test(key) && !picture(value));
        if (bad) node.removeAttribute(name);
      }
      const css = node.getAttribute('style');
      if (css !== null) { node.removeAttribute('style'); applyStyle(node, css); }
    }
    const fragment = doc.createDocumentFragment();
    for (const node of [...holder.childNodes]) fragment.appendChild(doc.importNode(node, true));
    return fragment;
  };

  const setText = (node, value) => {
    const text = String(value || '');
    if (node.localName === 'img') { node.setAttribute('alt', text); return true; }
    if (/^(input|textarea)$/.test(node.localName)) { node.setAttribute('placeholder', text); return true; }
    const all = textNodes(node);
    // "(opens in a new window)" and the like are only there for screen readers, and stay.
    const seen = all.filter((n) => {
      const box = n.parentElement.getBoundingClientRect();
      return box.width > 1 && box.height > 1;
    });
    const nodes = seen.length ? seen : all;
    if (!nodes.length) { node.appendChild(doc.createTextNode(text)); return true; }
    // Rolling buttons hold the same words twice; both halves have to change.
    const words = nodes.map((n) => flat(n.data));
    if (nodes.length > 1 && words.every((w) => w === words[0])) { for (const n of nodes) n.data = text; return true; }
    const main = nodes.reduce((best, n) => (flat(n.data).length > flat(best.data).length ? n : best));
    for (const n of nodes) if (n !== main) n.data = '';
    main.data = (/^\s/.test(main.data) && node.localName !== 'a' ? ' ' : '') + text;
    // Words set one by one leave empty boxes behind that would still take up room.
    for (const n of nodes) {
      let box = n.parentElement;
      while (n !== main && box && box !== node && !label(box) && !box.querySelector('img,svg,video,picture') && !box.contains(main)) {
        const up = box.parentElement;
        box.remove();
        box = up;
      }
    }
    return true;
  };

  const setImage = (node, edit) => {
    const value = String(edit.value || '').trim();
    if (!picture(value)) return false;
    let target = isPicture(node) ? node : null;
    if (!target) {
      const inside = [...node.querySelectorAll('img, svg, video')].filter((n) => !n.closest('svg svg'));
      const big = inside.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
      if (big) target = big;
    }
    if (!target) {
      node.style.setProperty('background-image', 'url("' + value.replace(/"/g, '%22') + '")');
      return true;
    }
    if (target.localName === 'picture') target = target.querySelector('img') || target;
    const frame = target.closest('picture');
    if (frame) for (const source of [...frame.querySelectorAll('source')]) source.remove();
    if (target.localName !== 'img') {
      const img = doc.createElement('img');
      for (const { name, value: v } of [...target.attributes])
        if (/^(class|style|id|width|height)$/.test(name) || name.startsWith('data-mw')) img.setAttribute(name, v);
      target.replaceWith(img);
      target = img;
    }
    for (const name of ['srcset', 'sizes', 'data-src', 'data-srcset', 'loading', 'decoding', 'fetchpriority']) target.removeAttribute(name);
    if (edit.alt !== undefined) target.setAttribute('alt', String(edit.alt));
    if (Array.isArray(edit.size)) {
      target.setAttribute('width', String(Math.round(Number(edit.size[0])) || 1));
      target.setAttribute('height', String(Math.round(Number(edit.size[1])) || 1));
      target.style.setProperty('object-fit', 'contain');
      if (edit.fit === 'logo') {
        target.style.setProperty('width', target.getAttribute('width') + 'px', 'important');
        target.style.setProperty('height', target.getAttribute('height') + 'px', 'important');
        target.style.setProperty('max-width', '100%');
      }
      if (edit.fit === 'cover') target.style.setProperty('object-fit', 'cover');
    }
    target.setAttribute('src', value);
    return true;
  };

  const setLink = (node, value) => {
    const url = address(value);
    const link = node.localName === 'a' ? node : node.closest('a') || node.querySelector('a');
    if (!url || !link) return false;
    link.setAttribute('href', url);
    return true;
  };

  const mark = (node, edit, n) => { if (edit.group !== undefined) node.setAttribute('data-mw', edit.group + '.' + n); };
  const insert = (node, edit, n, where) => {
    const fragment = clean(edit.value);
    const items = [...fragment.children];
    if (!fragment.childNodes.length) return false;
    items.forEach((item, i) => mark(item, edit, i ? n + '-' + i : n));
    if (where === 'before') node.before(fragment); else node.after(fragment);
    return true;
  };

  const simple = (node, edit, n) => {
    switch (edit.op) {
      case 'text': return setText(node, edit.value);
      case 'html': node.replaceChildren(clean(edit.value)); return true;
      case 'image': return setImage(node, edit);
      case 'link': return setLink(node, edit.value);
      case 'style': return (edit.force ? restyle(node, edit.value) : applyStyle(node, edit.value)) > 0;
      case 'remove':
        if (/^(html|head|body|main)$/.test(node.localName)) return false;
        node.remove();
        return true;
      case 'before': case 'after': return insert(node, edit, n, edit.op);
    }
    return false;
  };

  let tails = new Map();
  const copy = (node, edit, n) => {
    if (/^(html|head|body|main|header)$/.test(node.localName) || !node.parentNode) return false;
    const twin = node.cloneNode(true);
    for (const part of [twin, ...twin.querySelectorAll('*')]) if (!part.closest('svg')) part.removeAttribute('id');
    // Look all parts up first: removing one must not renumber the others.
    const parts = (edit.inside || []).map((inner) => {
      const matches = query(twin, inner.selector);
      const was = inner.was ? flat(inner.was) : '';
      return { inner, target: (was && matches.find((m) => matchesWas(m, was))) || matches[0] };
    });
    if (parts.some(({ target }) => !target)) return false;
    twin.removeAttribute('data-mw');
    mark(twin, edit, n);
    if (edit.place === 'before') node.before(twin);
    else {
      const last = tails.get(node);
      (last && last.parentNode === node.parentNode ? last : node).after(twin);
      tails.set(node, twin);
    }
    let ok = true;
    for (const { inner, target } of parts)
      if (target === twin && inner.op === 'remove') ok = false;
      else if (!simple(target, { ...inner, group: undefined }, n)) ok = false;
    if (!ok) { twin.remove(); if (tails.get(node) === twin) tails.delete(node); }
    return ok;
  };

  /* A table with one more model in it has one more cell in every row. Whoever changes a page thinks of those that say
     something; without the others all that follows moves over, and old numbers stand under a new name. */
  const gridOf = (table) => {
    const grid = [];
    [...table.rows].forEach((row, r) => {
      const line = (grid[r] = grid[r] || []);
      let c = 0;
      for (const cell of row.cells) {
        while (line[c]) c++;
        const down = Math.min(cell.rowSpan || 1, table.rows.length - r);
        for (let y = 0; y < down; y++)
          for (let x = 0; x < (cell.colSpan || 1); x++) (grid[r + y] = grid[r + y] || [])[c + x] = cell;
        c += cell.colSpan || 1;
      }
    });
    return grid;
  };
  let columns = new Map();
  /* Asked before anything moves: where in its table a cell stands that is about to get a neighbour. */
  const placeInTable = (node, place) => {
    const table = /^t[dh]$/.test(node.localName) && node.closest('table');
    if (!table || !table.rows) return;
    const known = columns.get(table) || { rows: [...table.rows], grid: gridOf(table), added: [] };
    columns.set(table, known);
    const r = known.rows.indexOf(node.parentNode);
    const c = r < 0 ? -1 : known.grid[r].indexOf(node);
    return c < 0 ? undefined : { known, r, at: place === 'before' ? c : c + (node.colSpan || 1) };
  };
  const square = () => {
    for (const { rows, grid, added } of columns.values())
      for (const at of new Set(added.map((one) => one.at)).values()) {
        const here = added.filter((one) => one.at === at);
        const filled = new Set(here.map(({ r }) => r));
        if (filled.size < 2 && !filled.has(0)) continue;
        const times = Math.max(...[...filled].map((r) => here.filter((one) => one.r === r).length));
        const { edit, n } = here[0];
        const widened = new Set();
        rows.forEach((row, r) => {
          const cell = (grid[r] || [])[at];
          const left = (grid[r] || [])[at - 1];
          let missing = times - here.filter((one) => one.r === r).length;
          if (missing <= 0 || (!cell && !left) || !row.isConnected) return;
          const wide = cell && cell === left ? cell : cell && cell.colSpan > 1 ? cell : left && left.colSpan > 1 && !cell ? left : null;
          // What holds for all models holds for the new one too. A number was only said of those it stands under.
          if (wide && (wide === left && wide === cell || !/\d/.test(textNodes(wide).map((text) => text.data).join('')))) {
            if (!widened.has(wide)) { widened.add(wide); wide.colSpan += missing; }
            return;
          }
          const pattern = cell || left;
          const next = [...row.cells].find((one) => !one.hasAttribute('data-mw') && (grid[r] || []).indexOf(one) >= at) || null;
          for (; missing > 0; missing--) {
            const blank = pattern.cloneNode(false);
            for (const name of ['id', 'colspan', 'rowspan', 'data-mw']) blank.removeAttribute(name);
            blank.textContent = '\u2013';
            mark(blank, edit, n);
            row.insertBefore(blank, next);
          }
        });
      }
  };

  /* A strip above everything. Headers that are fixed to the top of the window make room until it is scrolled away. */
  let release = null;
  const bar = (edit, n) => {
    const fragment = clean(edit.value);
    const strip = fragment.firstElementChild;
    if (!strip) return false;
    mark(strip, edit, n);
    strip.setAttribute('data-mw-bar', '');
    doc.body.prepend(strip);
    return true;
  };
  const makeRoom = () => {
    if (release) release();
    release = null;
    const strips = [...doc.querySelectorAll('[data-mw-bar]')];
    if (!strips.length || !view || !view.getComputedStyle) return;
    const height = () => strips.reduce((sum, strip) => sum + strip.getBoundingClientRect().height, 0);
    const fixed = [...doc.querySelectorAll('body *')].filter((node) => {
      if (strips.some((strip) => strip.contains(node))) return false;
      const style = view.getComputedStyle(node);
      if (style.position !== 'fixed' && style.position !== 'absolute') return false;
      if (style.position === 'absolute' && node.offsetParent && node.offsetParent !== doc.body) return false;
      const box = node.getBoundingClientRect();
      return box.top <= 4 && box.top > -4 && box.width > view.innerWidth * 0.6 && box.height > 20 && box.height < 260;
    }).filter((node, _, all) => !all.some((other) => other !== node && other.contains(node)));
    if (!fixed.length) return;
    const before = fixed.map((node) => [node, node.style.getPropertyValue('top'), node.style.getPropertyPriority('top'), view.getComputedStyle(node).position]);
    const place = () => {
      const scrolled = (doc.scrollingElement || doc.documentElement).scrollTop;
      for (const [node, , , position] of before)
        node.style.setProperty('top', (position === 'fixed' ? Math.max(0, height() - scrolled) : height()) + 'px', 'important');
    };
    place();
    view.addEventListener('scroll', place, { passive: true });
    view.addEventListener('resize', place);
    release = () => {
      view.removeEventListener('scroll', place);
      view.removeEventListener('resize', place);
      for (const [node, top, priority] of before) node.style.setProperty('top', top, priority);
    };
  };

  /** Puts the page back as it was, then applies these. Returns for each edit whether it could be done. */
  const edit = (edits) => {
    const list = Array.isArray(edits) ? edits.filter((e) => e && typeof e.selector === 'string') : [];
    if (pristine) {
      const scroller = doc.scrollingElement || doc.documentElement;
      const y = scroller.scrollTop;
      if (release) { release(); release = null; }
      const fresh = pristine.cloneNode(true);
      doc.body.replaceWith(fresh);
      scroller.scrollTop = y;
    } else if (list.length) pristine = doc.body.cloneNode(true);
    count();
    tails = new Map();
    const inserted = (selector) => selector.includes('data-mw');
    const targets = list.map((e) => (e.op === 'bar' || inserted(e.selector) ? null : locate(e)));
    columns = new Map();
    const spots = list.map((e, i) => (e.op === 'copy' && targets[i] ? placeInTable(targets[i], e.place) : undefined));
    const counters = new Map();
    const results = list.map((e, i) => {
      const n = counters.get(e.group) || 0;
      counters.set(e.group, n + 1);
      try {
        if (e.op === 'bar') return bar(e, n);
        const node = inserted(e.selector) ? locate(e) : targets[i];
        if (!node || (!node.isConnected && e.op !== 'copy')) return false;
        if (e.op !== 'copy') return simple(node, e, n);
        const done = copy(node, e, n);
        if (done && spots[i]) spots[i].known.added.push({ ...spots[i], edit: e, n });
        return done;
      } catch { return false; }
    });
    square();
    makeRoom();
    return results;
  };

  /* ---- what a web team sees ---- */

  /**
   * The page as it stands, for src/modules/sites: its markup with every element numbered (data-mw-i), and for element n
   * [x, y, width, height, visible, font size]. data-mw-p is the number the element had in the page as it came.
   */
  const inspect = () => {
    if (!counted) count();
    const nodes = [...doc.querySelectorAll('body *')];
    const scroller = doc.scrollingElement || doc.documentElement;
    const top = scroller.scrollTop;
    const width = doc.documentElement.clientWidth;
    const hidden = new WeakMap();
    const boxes = nodes.map((node) => {
      const style = view.getComputedStyle(node);
      const box = node.getBoundingClientRect();
      const off = style.display === 'none' || Number(style.opacity) < 0.05 || (node.parentElement && hidden.get(node.parentElement));
      if (off) hidden.set(node, true);
      const clipped = box.width <= 1 || box.height <= 1 || style.clip === 'rect(0px, 0px, 0px, 0px)';
      const seen = !off && style.visibility !== 'hidden' && !clipped && box.right > 0 && box.left < width;
      return [Math.round(box.left), Math.round(box.top + top), Math.round(box.width), Math.round(box.height), seen ? 1 : 0, Math.round(parseFloat(style.fontSize)) || 0];
    });
    nodes.forEach((node, i) => {
      node.setAttribute('data-mw-i', String(i));
      const first = order.get(node);
      if (first !== undefined && !node.closest('[data-mw]')) node.setAttribute('data-mw-p', String(first));
    });
    const html = doc.body.outerHTML;
    const fills = [];
    nodes.forEach((node, i) => {
      const { backgroundColor } = view.getComputedStyle(node);
      if (solid(backgroundColor)) fills.push([i, backgroundColor]);
    });
    for (const node of nodes) { node.removeAttribute('data-mw-i'); node.removeAttribute('data-mw-p'); }
    return { html, boxes, fills, look: lookOf(nodes, boxes), width, height: scroller.scrollHeight, overflow: scroller.scrollWidth - width };
  };

  const solid = (color) => {
    const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/.exec(color || '');
    return m && (m[4] === undefined || Number(m[4]) > 0.5) ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const vivid = (color) => { const c = solid(color); return c ? Math.max(...c) - Math.min(...c) : -1; };
  const light = (color) => { const c = solid(color); return c ? (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000 : 255; };

  const lookOf = (nodes, boxes) => {
    const root = view.getComputedStyle(doc.documentElement);
    const body = view.getComputedStyle(doc.body);
    const seen = (node) => { const box = boxes[nodes.indexOf(node)]; return box && box[4] && box[2] > 0; };
    const buttons = [...doc.querySelectorAll('a, button')].filter((node) => {
      const style = view.getComputedStyle(node);
      return solid(style.backgroundColor) && flat(node.textContent).length < 40 && flat(node.textContent) && seen(node)
        && node.getBoundingClientRect().height >= 24 && node.getBoundingClientRect().height < 80;
    }).slice(0, 40).map((node) => view.getComputedStyle(node));
    const main = buttons.slice().sort((a, b) => vivid(b.backgroundColor) - vivid(a.backgroundColor))[0];
    const page = solid(body.backgroundColor) ? body.backgroundColor : solid(root.backgroundColor) ? root.backgroundColor : 'rgb(255, 255, 255)';
    const heading = [...doc.querySelectorAll('h1, h2')].find(seen);
    const logo = [...doc.querySelectorAll('header img, nav img')].find(seen);
    const accent = main && (vivid(main.backgroundColor) > 30 || Math.abs(light(main.backgroundColor) - light(page)) > 90) ? main.backgroundColor : body.color;
    return {
      background: page, text: body.color, accent,
      accentText: main && accent === main.backgroundColor ? main.color : light(accent) > 140 ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)',
      font: body.fontFamily, headingFont: heading ? view.getComputedStyle(heading).fontFamily : body.fontFamily,
      radius: main ? main.borderTopLeftRadius : '0px', logoUrl: logo && logo.src || undefined
    };
  };

  return { edit, inspect };
};`;
