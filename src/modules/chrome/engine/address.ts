/** Country codes that are top-level domains, so 'train.py' is an address (Paraguay) and 'node.js' is a search. */
const COUNTRIES = new Set(
  'ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw'.split(
    ' '
  )
);
const GENERIC = new Set(
  'com org net edu gov mil int info biz name pro app dev ai xyz online site store shop tech blog cloud page web news media studio design agency digital world life live space website email systems solutions software network company group team global works tools codes engineering computer science institute academy school university education foundation health care clinic bank finance capital ventures fund money credit loans cash market exchange trade games game play fun art gallery photo photos video film music band audio radio tv show wiki social chat community forum events tickets travel holiday hotel restaurant cafe bar pizza food recipes kitchen fitness yoga run bike golf football soccer fashion style beauty hair jewelry shoes clothing house homes estate properties realty land farm garden energy solar green eco earth city town london berlin nyc paris tokyo amsterdam wien bayern hamburg koeln africa asia lat google youtube gmail apple microsoft amazon aws one top vip club win bid best cool guru expert ninja rocks lol wtf sucks plus zone center services support help repair consulting management marketing press report review reviews directory guide link links click download zip mov foo zone law legal lawyer tax accountants insurance jobs careers social dating love family kids baby pet dog horse vet parts auto car cars taxi limo lease rent express delivery supply equipment tools industries construction build builders contractors plumbing lighting glass museum theater gratis free gift gifts deals sale discount promo coupons blackfriday christmas party wedding church faith bible charity ngo ong aero coop jobs mobi tel travel xxx cat post asia arpa test example localhost softbank ink id quest hosting domains'.split(
    ' '
  )
);

export const isTopLevel = (label: string): boolean =>
  COUNTRIES.has(label) || GENERIC.has(label) || /^xn--[a-z0-9-]+$/.test(label);

export type Intent = { kind: 'url'; url: string } | { kind: 'search'; query: string };

export const NEW_TAB = 'chrome://newtab';
const INTERNAL = ['newtab', 'history', 'bookmarks', 'downloads', 'settings', 'dino'] as const;
export type InternalPage = (typeof INTERNAL)[number];

export const internalPage = (url: string): InternalPage | null => {
  const name = /^chrome:\/\/([a-z]+)/i.exec(url)?.[1].toLowerCase();
  return INTERNAL.find((page) => page === name) ?? null;
};

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;

/** What Chrome does with what was typed into the address bar: go there, or search for it. */
export function parseInput(text: string): Intent | null {
  const typed = text.trim();
  if (!typed) return null;
  const search: Intent = { kind: 'search', query: typed };

  if (/^(chrome|about):/i.test(typed)) {
    const page = /^about:/i.test(typed) ? 'newtab' : internalPage(typed);
    return page ? { kind: 'url', url: `chrome://${page}` } : search;
  }
  if (/^https?:\/\//i.test(typed)) {
    const url = toUrl(typed.replace(/\s/g, '%20'));
    return url ? { kind: 'url', url } : search;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) || /\s/.test(typed)) return search;

  const [, host = '', port, rest = ''] = /^([^/?#:]+)(?::(\d{1,5}))?([/?#].*)?$/.exec(typed) ?? [];
  if (!host || host.includes('@')) return search;
  const labels = host.toLowerCase().split('.');
  const wellFormed = labels.every((label) => /^[\p{L}\p{N}_](?:[\p{L}\p{N}_-]*[\p{L}\p{N}_])?$/u.test(label));
  if (!wellFormed) return search;
  const local = labels.length === 1 && (labels[0] === 'localhost' || !!port);
  const address = IPV4.test(host) && labels.every((n) => Number(n) < 256);
  const last = labels[labels.length - 1];
  const named = labels.length > 1 && (isTopLevel(last) || (/^[a-z]{2,}$/.test(last) && rest.startsWith('/')));
  if (!local && !address && !named) return search;
  const scheme = local || address ? 'http' : 'https';
  const url = toUrl(`${scheme}://${typed}`);
  return url ? { kind: 'url', url } : search;
}

export function toUrl(text: string): string | null {
  try {
    return new URL(text).href;
  } catch {
    return null;
  }
}

export const searchUrl = (query: string, extra = ''): string =>
  `https://www.google.com/search?q=${encodeURIComponent(query).replace(/%20/g, '+')}${extra}`;

/** Where the address bar leads for what was typed. */
export function destination(text: string): string | null {
  const intent = parseInput(text);
  if (!intent) return null;
  return intent.kind === 'url' ? intent.url : searchUrl(intent.query);
}

export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** The words of a Google search, for a tab that shows one. */
export function queryOf(url: string): string | null {
  try {
    const { hostname, pathname, searchParams } = new URL(url);
    return /^(www\.)?google\.com$/.test(hostname) && pathname === '/search' ? searchParams.get('q') : null;
  } catch {
    return null;
  }
}

/** As the address bar shows it: without scheme and 'www.', readable characters, host and the rest apart. */
export function shownAddress(url: string): { host: string; rest: string } {
  if (internalPage(url) === 'newtab') return { host: '', rest: '' };
  if (url.startsWith('chrome:')) return { host: url, rest: '' };
  try {
    const { host, pathname, search, hash } = new URL(url);
    const tail = `${pathname}${search}${hash}`;
    return { host: host.replace(/^www\./, ''), rest: tail === '/' ? '' : readable(tail) };
  } catch {
    return { host: url, rest: '' };
  }
}

function readable(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

const FILES =
  /\.(zip|gz|tgz|tar|7z|rar|dmg|exe|msi|deb|rpm|apk|iso|whl|safetensors|gguf|bin|parquet|csv|tsv|xlsx?|docx?|pptx?|pdf|epub|mp3|wav|mp4|mov|ttf|otf)$/i;

/** Links that start a download instead of opening a page. */
export function isDownload(url: string): boolean {
  try {
    return FILES.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/** 'https://a.com/x/report%20final.pdf' → 'report final.pdf' */
export function fileNameOf(url: string, title = ''): string {
  let last = '';
  try {
    last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '');
  } catch {
    last = '';
  }
  const name = /\.(?=\d*[a-z])[a-z0-9]{1,8}$/i.test(last)
    ? last
    : `${title || last || hostOf(url) || 'page'}.html`;
  return name
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}
