// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { bareTitle, readArticle } from './article';
import { complete, hasDoctype, openDocument } from './dom';
import { facesIn } from './fonts';
import { plain, plainValue } from './text';
import { parseMeta } from './meta';
import {
  absoluteCss,
  absoluteSrcset,
  englishEdition,
  errorPage,
  isShell,
  metaRefresh,
  mirrorHtml,
  securityPolicy
} from './page';

const URL_ = 'https://site.example/blog/post?x=1#part';
const mirrored = (body: string, head = ''): string =>
  mirrorHtml(
    `<!doctype html><html><head><title>Post</title>${head}</head><body>${body}</body></html>`,
    URL_,
    'N'
  );

describe('mirrored pages', () => {
  it('keeps no way of running the page’s own code', () => {
    const html = mirrored(
      `<script>evil()</script><script src="/a.js"></script><p onclick="evil()" ONMOUSEOVER="evil()">text</p>
       <a href="javascript:evil()">a</a><a href=" java&#10;script:evil()">b</a><a href="data:text/html,x">c</a>
       <object data="x"></object><embed src="x"><iframe src="https://ads.example/"></iframe>
       <iframe srcdoc="<script>evil()</script>"></iframe><svg><a xlink:href="javascript:evil()"><text>s</text></a></svg>
       <form action="javascript:evil()"><button formaction="javascript:evil()">go</button></form>
       <img src="x" onerror="evil()">`,
      '<base href="https://cdn.example/"><meta http-equiv="Content-Security-Policy" content="x"><link rel="preload" href="/a.js" as="script">'
    );
    expect(html).not.toContain('evil');
    expect(html).not.toMatch(/<(object|embed|iframe|base)|http-equiv/i);
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).toContain('<script nonce="N"');
  });

  it('cannot be broken out of through title, text fields or address', () => {
    const html = mirrorHtml(
      '<title>"&gt;&lt;/title&gt;&lt;script&gt;evil()&lt;/script&gt;</title><textarea>&lt;/textarea&gt;&lt;img src=x&gt;</textarea><style>a{content:"&lt;/style&gt;"}</style><p>x</p>',
      'https://site.example/?q="><img src=x onerror=evil()>',
      'N'
    );
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).not.toContain('<img');
  });

  it('puts back the tags HTML allows authors to omit', () => {
    const tidy = (html: string) => complete(html).replace(/\s+/g, ' ');
    expect(tidy('<!doctype html><title>T</title><meta name=a><p>hi')).toBe(
      '<html><head><title>T</title><meta name=a></head><body><p>hi</body></html>'
    );
    expect(tidy('<html lang=en><head><title>T</title></head><p>hi</html>')).toBe(
      '<html lang=en><head><title>T</title></head><body><p>hi</body></html>'
    );
    expect(tidy('<title>T</title><body class=a>hi</body>')).toBe(
      '<html><head><title>T</title></head><body class=a>hi</body></html>'
    );
    expect(mirrorHtml('<!doctype html><title>T</title><p>hello', URL_, 'N')).toMatch(
      /^<!DOCTYPE html><html><head><meta charset="utf-8">[^]*<title>T<\/title><\/head><body><p>hello<\/p><\/body>/
    );
  });

  it('reads attributes written in capitals like a browser does', () => {
    const html = mirrored(
      `<INPUT TYPE="PASSWORD"><A HREF="javascript:evil()" href="/b">x</A>
       <IFRAME SRC="https://www.youtube.com/embed/dQw4w9WgXcQ"></IFRAME>
       <svg viewBox="0 0 1 1"><foreignObject><META HTTP-EQUIV="Refresh" CONTENT="10;url=/svg"></foreignObject></svg>
       <noscript>&lt;p&gt;<b>1</b>&lt;META HTTP-EQUIV="Refresh" CONTENT="10;url=/n"&gt;</noscript>
       <noscript>&lt;p&gt;&lt;META HTTP-EQUIV="Refresh" CONTENT="10;url=/m"&gt;</noscript>`,
      '<META HTTP-EQUIV="Refresh" CONTENT="10;url=https://evil.example/"><LINK REL="SHORTCUT ICON" HREF="/i.png">'
    );
    expect(html).not.toMatch(/<[^>]*http-equiv|evil|type="password"/i);
    expect(html).toContain('href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"');
    expect(html).toContain('https://site.example/i.png');
    expect(openDocument('<p TITLE="a" title="b">').querySelector('p')?.getAttribute('title')).toBe('a');
  });

  it('cleans what is inside declarative shadow roots and drops inert templates', () => {
    const html = mirrored(
      `<x-a><template shadowrootmode="open"><a href="/deep">d</a><input type="password">
       <x-b><template shadowrootmode="open"><p onclick="evil()"><img src="in.png"></p></template></x-b></template></x-a>
       <template><p>inert</p></template>`
    );
    expect(html.match(/<template shadowrootmode="open">/g)).toHaveLength(2);
    expect(html.match(/<\/template>/g)).toHaveLength(2);
    expect(html).toContain('href="https://site.example/deep"');
    expect(html).toContain('src="https://site.example/blog/in.png"');
    expect(html).not.toMatch(/evil|inert|type="password"|mirror-shadow/);
  });

  it('knows a doctype behind comments', () => {
    expect(hasDoctype(' <!-- a > b --> <!--c--><!DOCTYPE html><html>')).toBe(true);
    expect(hasDoctype('<!-- <!doctype html> --><html>')).toBe(false);
    expect(hasDoctype('<!-- never closed <!doctype html>')).toBe(false);
  });

  it.each<[string, string, (text: string) => unknown]>([
    ['comments', '<!--a-->', (text) => [complete(`${text}<html>`), hasDoctype(`${text}<html>`)]],
    ['html tags', '<html ', complete],
    ['head tags', '<head ', complete],
    ['body tags', '<body ', complete],
    ['meta tags', '<meta ', (text) => parseMeta(text, URL_)],
    ['title tags', '<title ', (text) => parseMeta(text, URL_)],
    ['scripts in a title', '<script', (text) => parseMeta(`<meta name="og:title" content="${text}">`, URL_)],
    ['refreshes', '<meta http-equiv=refresh', (text) => metaRefresh(text, URL_)],
    ['languages', '<html lang=de><link hreflang=', (text) => englishEdition(text, 'https://site.example/')],
    ['addresses in CSS', 'url(', (text) => [absoluteCss(text, URL_), absoluteCss(`${text})`, URL_)]],
    ['spaces in CSS', ' ', (text) => absoluteCss(`url(${text}`, URL_)],
    ['font rules', '@font-face{', facesIn],
    ['addresses in font rules', 'url( ', (text) => facesIn(`@font-face{font-family:a;src:${text}}`)]
  ])('reads a hostile number of %s once', (_, piece, read) => {
    const started = performance.now();
    read(piece.repeat(Math.ceil(400_000 / piece.length)));
    expect(performance.now() - started).toBeLessThan(1500);
  });

  it('only lets its own script run', () => {
    const policy = securityPolicy('abc');
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'nonce-abc'");
    expect(policy).toMatch(/sandbox allow-scripts$/);
    expect(policy).not.toContain('allow-same-origin');
    expect(policy).not.toContain('connect-src');
  });

  it('points everything at the real site', () => {
    const html = mirrored(
      `<a href="../about">about</a><a href="#part">jump</a><img src="/a.png" srcset="/a.png 1x, b.png 2x">
       <img src="data:image/gif;base64,R0" data-src="/lazy.jpg"><div style="background:url('bg.png')"></div>`,
      '<style>@import "x.css"; body{background:url(/b.png)}</style>'
    );
    expect(html).toContain('href="https://site.example/about"');
    expect(html).toContain('href="#part"');
    expect(html).toContain('srcset="https://site.example/a.png 1x, https://site.example/blog/b.png 2x"');
    expect(html).toContain('src="https://site.example/lazy.jpg"');
    expect(html).toContain('https://site.example/blog/bg.png');
    expect(html).toContain('@import "https://site.example/blog/x.css"');
    expect(html).toContain('url(https://site.example/b.png)');
  });

  it('turns password fields into a note and embedded videos into links', () => {
    const html = mirrored(
      '<form><input type="PASSWORD" name="p"></form><iframe width="560" src="https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0"></iframe><iframe src="//player.vimeo.com/video/76979871"></iframe>'
    );
    expect(html).toContain('Sign-in is not available on mirrored pages.');
    expect(html).not.toMatch(/type="password"/i);
    expect(html).toContain('href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"');
    expect(html).toContain('href="https://vimeo.com/76979871"');
    expect(html).not.toContain('<iframe');
  });

  it('rewrites CSS and srcset without breaking data URLs', () => {
    expect(absoluteCss('a{background:url("data:image/png;base64,AA==")}', URL_)).toContain('data:image/png');
    expect(absoluteCss('a{width:expression(evil())}', URL_)).not.toMatch(/expression/);
    expect(absoluteCss('a{background:url(javascript:evil())}', URL_)).not.toContain('javascript');
    expect(absoluteCss(`a{background:url( "/a(1).png" ) url('/it"s.png') url( /b.png )}`, URL_)).toBe(
      `a{background:url("https://site.example/a(1).png") url('https://site.example/it%22s.png') url(https://site.example/b.png)}`
    );
    expect(absoluteSrcset('/w_1,h_2/a.jpg 640w, /b.jpg 1280w', URL_)).toBe(
      'https://site.example/w_1,h_2/a.jpg 640w, https://site.example/b.jpg 1280w'
    );
  });

  it('follows quick refreshes only', () => {
    const tag = (content: string) => `<meta http-equiv="refresh" content="${content}">`;
    expect(metaRefresh(tag('0; url=/next'), URL_)).toBe('https://site.example/next');
    expect(metaRefresh(tag('0;URL=&#39;https://b.example/&#39;'), URL_)).toBe('https://b.example/');
    expect(metaRefresh(tag('300; url=/next'), URL_)).toBeUndefined();
    expect(metaRefresh(tag('0; url=javascript:evil()'), URL_)).toBeUndefined();
    expect(metaRefresh(tag('0'), URL_)).toBeUndefined();
  });

  it('recognises pages that are only a shell', () => {
    expect(isShell('<body><div id="root"></div><script src="/app.js"></script></body>')).toBe(true);
    expect(isShell('<body><h1>Example</h1><p>Short, but complete.</p></body>')).toBe(false);
    expect(isShell('<body><form><input name="acct"></form><script></script></body>')).toBe(false);
    expect(isShell(`<body><p>${'word '.repeat(80)}</p><script></script></body>`)).toBe(false);
  });

  it('explains errors without trusting the address', () => {
    const { html, nonce } = errorPage('https://a.example/<script>evil()</script>', 'dns', 'dark');
    expect(html).toContain('DNS_PROBE_FINISHED_NXDOMAIN');
    expect(html).toContain('<strong>a.example</strong>');
    expect(html).not.toContain('<script>evil');
    expect(html).toContain(nonce);
    expect(errorPage('<img src=x onerror=evil()>', 'something new').html).not.toContain('<img');
  });
});

describe('link previews', () => {
  it('reads the head of a page', () => {
    expect(
      parseMeta(
        `<title>Fallback</title><meta content="/i.png" property="og:image"><meta property='og:title' content='Tom &amp; "Jerry"'>`,
        'https://a.example/x'
      )
    ).toEqual({ title: 'Tom & "Jerry"', description: undefined, imageUrl: 'https://a.example/i.png' });
    expect(parseMeta('<title> Only a title </title>', 'https://a.example/')).toMatchObject({
      title: 'Only a title'
    });
  });
});

describe('text', () => {
  it('knows accented letters and signs by name', () => {
    expect(
      plain('Caf&eacute; &Eacute;t&eacute; &uuml;ber &pound;5 &bull; &copy; &AMP; &frac12; &made;')
    ).toBe('Café Été über £5 • © & ½ &made;');
  });

  it('tells a tag somebody writes about from formatting', () => {
    expect(plainValue('The &lt;dialog&gt; element')).toBe('The <dialog> element');
    expect(plainValue('&lt;em&gt;Dune&lt;/em&gt;, reviewed &amp;amp; rated')).toBe('Dune, reviewed & rated');
    const head = '<meta property="og:title" content="Caf&eacute; &lt;dialog&gt;"><title>x</title>';
    expect(parseMeta(head, URL_).title).toBe('Café <dialog>');
    expect(parseMeta('<title>The &lt;dialog&gt; element</title>', URL_).title).toBe('The <dialog> element');
  });
});

describe('articles', () => {
  const paragraph =
    'The council approved the plan on Tuesday after a long debate about its costs and benefits. ';
  const html = `<html><head><title>Plan approved | The Daily Example</title>
    <meta property="og:site_name" content="Daily Example"><meta property="og:title" content="Plan approved | The Daily Example">
    <meta property="og:image" content="/hero-1200x630.jpg"><meta name="author" content="By Ann Lee">
    <script type="application/ld+json">{"@type":"NewsArticle","datePublished":"2026-03-04T05:06:07Z"}</script></head>
    <body><nav><a href="/">Home</a></nav><article><h1>Plan approved</h1><img src="/hero-600x315.jpg">
    ${`<p>${paragraph.repeat(3)}</p>`.repeat(4)}<p onclick="evil()"><a href="/more">More</a> <a href="javascript:evil()">bad</a></p>
    <script>evil()</script><iframe src="https://ads.example"></iframe><img src="/chart.png" onerror="evil()"></article></body></html>`;

  it('extracts the story and nothing that could run', () => {
    const article = readArticle(html, 'https://daily.example/a')!;
    expect(article).toMatchObject({
      title: 'Plan approved',
      byline: 'Ann Lee',
      publishedAt: Date.UTC(2026, 2, 4, 5, 6, 7),
      heroImage: 'https://daily.example/hero-1200x630.jpg'
    });
    expect(article.html).not.toMatch(/evil|<script|<iframe|onclick|onerror|javascript:/);
    expect(article.html).toContain('https://daily.example/more');
    expect(article.html).toContain('https://daily.example/chart.png');
    expect(article.html).not.toContain('hero-600x315');
    expect(article.text).toContain('The council approved the plan');
  });

  it('keeps no script address in capitals', () => {
    const story = `<p>${'The council approved the plan after a long debate in the town hall. '.repeat(8)}</p>`;
    const html = readArticle(
      `<html><body><article>${story}<p>See <A HREF="javascript:evil()">this</A> and <A HREF="/more">more</A>.</p>${story}</article></body></html>`,
      'https://daily.example/a'
    )?.html;
    expect(html).toContain('https://daily.example/more');
    expect(html).not.toContain('evil');
  });

  it('returns nothing for pages without a story', () =>
    expect(
      readArticle('<html><body><p>Subscribe to read.</p></body></html>', 'https://a.example/')
    ).toBeNull());

  it('takes the site out of the title only when it is the site', () => {
    expect(bareTitle('LoRa - Wikipedia', ['en', 'wikipedia', 'org'])).toEqual({
      title: 'LoRa',
      site: 'Wikipedia'
    });
    expect(bareTitle('Spider-Man - Far From Home', ['Example']).title).toBe('Spider-Man - Far From Home');
  });
});
