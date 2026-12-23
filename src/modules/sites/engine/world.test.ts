import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { service } from '@/kernel/services';
import { actors, getActor, rememberActor } from '@/world/actors';
import { headlines } from '@/world/headlines';
import { holdings, setHolding } from '@/world/holdings';
import { findOrg, orgActor } from '@/world/orgs';
import { persona } from '@/world/personas';
import { powersOf } from '@/world/powers';
import {
  changesOn,
  existsHere,
  inventedOwner,
  inventedSite,
  inventedWeb,
  mayChange,
  noteForward,
  pageAt,
  pagesOn,
  placeOf,
  publishPage,
  saveSiteChange,
  siteOf,
  sites,
  siteSays,
  versionsOf
} from '@/world/sites';
import { announcePage } from './announce';
import { changeSite } from './change';
import { localCss, takeApart } from './invented/shell';
import { familiesIn } from './invented/typefaces';
import { start } from './start';
import { missingAt } from './there';
import type { Agreement } from '@/contracts/agreements';
import type { LabModel } from '@/contracts/race';
import type { PageDraft, SiteChange } from '@/contracts/sites';

const { json, text } = vi.hoisted(() => ({ json: vi.fn(), text: vi.fn() }));
vi.mock('@/brain', () => ({
  brain: { json, text },
  brainAvailable: () => true,
  BrainError: class extends Error {
    constructor(
      readonly problem: string,
      message: string
    ) {
      super(message);
    }
  }
}));
vi.mock('@/mirror', () => ({
  mirror: {
    raw: () => Promise.resolve(null),
    webSearch: async () => [],
    wikiSummary: () => Promise.resolve(null),
    faviconUrl: () => '',
    domain: (name: string) => Promise.resolve({ name, registered: name.endsWith('.com') }),
    pageUrl: (url: string) => url
  }
}));
vi.mock('./change', () => ({ changeSite: vi.fn() }));
vi.mock('./announce', () => ({ announcePage: vi.fn() }));
vi.mock('./there', () => ({ missingAt: vi.fn(async () => false) }));

const stops = start();
afterAll(() => stops.forEach((stop) => stop()));

const org = (domain: string) => orgActor(findOrg(domain)!);
const invented = (host: string, id = 'org:tallow') =>
  rememberActor({
    ...persona(id),
    id,
    kind: 'org',
    name: 'Tallow & Finch',
    website: `https://${host}`,
    handles: { email: `hello@${host}` },
    avatarUrl: undefined
  });
const put = (host: string, more: Partial<SiteChange> = {}): SiteChange =>
  saveSiteChange({ host, path: '/', byId: org(host).id, summary: 'Changed', edits: [], ...more });

beforeEach(() => {
  for (const slice of [actors, sites, inventedWeb, holdings, headlines]) slice.reset();
  vi.mocked(changeSite).mockReset();
  vi.mocked(announcePage).mockReset();
  json.mockReset();
  text.mockReset();
});

describe('who may change what', () => {
  it('lets organisations change their own site and nobody else', () => {
    expect(mayChange(org('deepseek.com').id, 'www.deepseek.com')).toBe(true);
    expect(mayChange(org('deepseek.com').id, 'deepseek.com', '/pricing')).toBe(true);
    expect(mayChange(org('x.ai').id, 'openai.com')).not.toBe(true);
    expect(mayChange('player', 'openai.com')).not.toBe(true);
    expect(() => put('openai.com', { byId: org('x.ai').id })).toThrow(/belongs to somebody else/);
  });

  it('never touches newspapers, works of reference, authorities, finished articles and what others wrote', () => {
    for (const host of ['nytimes.com', 'bbc.co.uk', 'en.wikipedia.org', 'irs.gov', 'ec.europa.eu'])
      expect(mayChange(`org:${host}`, host)).not.toBe(true);
    expect(mayChange(org('openai.com').id, 'openai.com', '/index/some-real-article')).not.toBe(true);
    expect(mayChange(org('huggingface.co').id, 'huggingface.co', '/meta-llama')).not.toBe(true);
    expect(mayChange(org('huggingface.co').id, 'huggingface.co', '/pricing')).toBe(true);
  });

  it('gives the player the sites of companies they control', () => {
    const { id, name } = org('runpod.io');
    setHolding({ companyId: id, name, share: 0.6, costCents: 1, since: clock.now(), control: true });
    expect(mayChange('player', 'runpod.io')).toBe(true);
    setHolding({ companyId: id, name, share: 0, costCents: 1, since: clock.now(), control: false });
    expect(mayChange('player', 'runpod.io')).not.toBe(true);
  });
});

describe('time', () => {
  it('ends changes by themselves and keeps them as history', () => {
    put('deepseek.com', { until: clock.now() + DAY });
    expect(changesOn('https://deepseek.com/')).toHaveLength(1);
    clock.advance(2 * DAY);
    expect(changesOn('https://deepseek.com/')).toHaveLength(0);
    expect(versionsOf('deepseek.com')).toMatchObject([{ live: false }]);
    expect(changesOn('https://deepseek.com/', undefined, clock.now() - 1.5 * DAY)).toHaveLength(1);
  });

  it('takes down what a contract had put up when the contract ends, and only that', () => {
    put('deepseek.com', { agreementId: 'agr_1' });
    put('deepseek.com', { summary: 'Other' });
    bus.emit('agreement.changed', {
      agreement: { id: 'agr_1', status: 'signed', log: [] } as unknown as Agreement,
      event: 'signed'
    });
    expect(changesOn('https://deepseek.com/')).toHaveLength(2);
    bus.emit('agreement.changed', {
      agreement: { id: 'agr_1', status: 'terminated', log: [] } as unknown as Agreement,
      event: 'terminated'
    });
    expect(changesOn('https://deepseek.com/').map(({ summary }) => summary)).toEqual(['Other']);
  });
});

describe('addresses', () => {
  it('sees through www, english editions and forwarding of a home page, not of a short link', () => {
    org('x.ai');
    noteForward('https://x.ai/', 'https://spacexsi.com/');
    expect(placeOf('https://spacexsi.com/news').host).toBe('x.ai');
    noteForward('https://bit.ly/abc', 'https://unknown-paper.com/story');
    expect(placeOf('https://unknown-paper.com/').host).toBe('unknown-paper.com');
    expect(placeOf('https://www.deepseek.com/en/')).toEqual({ host: 'deepseek.com', path: '/' });
  });
});

describe('a site that was taken down', () => {
  it('shows the page of whoever hosts it, without asking Claude', async () => {
    const owner = invented('tallowfinch.com');
    publishPage({
      url: 'https://tallowfinch.com/',
      kind: 'notice',
      title: 'Account Suspended',
      body: 'This account has been suspended.\n\nContact your hosting provider.',
      byId: owner.id
    });
    const page = await service('sites').visit('https://tallowfinch.com/');
    expect(page).toMatchObject({ title: 'Account Suspended', status: 'missing' });
    expect(page?.html).toContain('<p>Contact your hosting provider.</p>');
    expect(json).not.toHaveBeenCalled();
    expect(text).not.toHaveBeenCalled();
  });
});

describe('orders', () => {
  it('tell it on a page of its own when the real page cannot be changed', async () => {
    const { id } = org('perplexity.ai');
    vi.mocked(changeSite).mockResolvedValue({ error: 'forbidden' });
    vi.mocked(announcePage).mockImplementation(({ host, byId }) =>
      Promise.resolve({
        teaser: 'Perplexity works with Northwind.',
        page: publishPage({
          url: `https://${host}/news/northwind`,
          title: 'Northwind',
          kind: 'announcement',
          byId,
          body: 'x'
        })
      })
    );
    const done = await service('sites').change({ host: 'perplexity.ai', byId: id, brief: 'partner' });
    expect(done).toMatchObject({ path: '/', edits: [], pageUrl: 'https://perplexity.ai/news/northwind' });
    vi.mocked(changeSite).mockResolvedValue({ error: 'nothing changed' });
    expect(await service('sites').change({ host: 'perplexity.ai', byId: id, brief: 'partner' })).toBeNull();
  });

  it('leave alone a front page that an app of this phone draws', async () => {
    vi.mocked(announcePage).mockResolvedValue({ error: 'nothing' });
    await service('sites').change({
      host: 'huggingface.co',
      byId: org('huggingface.co').id,
      brief: 'partner'
    });
    expect(changeSite).not.toHaveBeenCalled();
    expect(announcePage).toHaveBeenCalled();
  });

  it('work on one site one after the other', async () => {
    let busy = 0;
    let most = 0;
    vi.mocked(changeSite).mockImplementation(async () => {
      most = Math.max(most, ++busy);
      await new Promise((done) => setTimeout(done, 5));
      busy--;
      return { error: 'nothing changed' };
    });
    const { id } = org('deepseek.com');
    await Promise.all(
      [1, 2, 3].map(() => service('sites').change({ host: 'deepseek.com', byId: id, brief: 'a' }))
    );
    expect(most).toBe(1);
    expect(changeSite).toHaveBeenCalledTimes(3);
  });

  it('put a new page on the front afterwards', async () => {
    const { id } = org('deepseek.com');
    vi.mocked(announcePage).mockImplementation(({ byId }) =>
      Promise.resolve({
        teaser: 't',
        page: publishPage({
          url: 'https://deepseek.com/news/a',
          title: 'A',
          kind: 'announcement',
          byId,
          body: 'x'
        })
      })
    );
    const page = await service('sites').announce({ host: 'deepseek.com', byId: id, brief: 'x' });
    expect(pageAt(page!.url)).toBe(page);
    expect(pagesOn('deepseek.com')).toHaveLength(1);
    expect(pendingTasks('sites.front').some(({ payload }) => payload.url === page!.url)).toBe(true);
  });
});

describe('powers', () => {
  const ids = (id: string): string[] => powersOf(getActor(id)!).map((power) => power.id);
  it('belong to organisations with a site of their own', () => {
    expect(ids(org('deepseek.com').id)).toEqual(expect.arrayContaining(['change_website', 'publish_page']));
    expect(ids(org('nytimes.com')?.id ?? org('deepseek.com').id)).toBeDefined();
    const person = rememberActor(persona('somebody'));
    expect(ids(person.id)).not.toContain('change_website');
    expect(ids(invented('tallowfinch.io').id)).toContain('change_website');
  });

  it('are used twice a day at most, contracts not counted', async () => {
    const { id } = org('deepseek.com');
    const change = powersOf(getActor(id)!).find((power) => power.id === 'change_website')!;
    expect(change.allow?.({ text: 'x' })).not.toBe(true);
    vi.mocked(changeSite).mockImplementation(({ host, brief }) =>
      Promise.resolve({ change: put(host, { summary: brief }), attention: 0 })
    );
    expect(await change.run({ text: '/pricing: cut the price of V4 by half' })).toContain(
      'DeepSeek changed deepseek.com'
    );
    expect(vi.mocked(changeSite).mock.calls[0][0].path).toBe('/pricing');
    put('deepseek.com', { agreementId: 'agr_2' });
    expect(change.allow?.({ text: 'something else entirely' })).toBe(true);
    put('deepseek.com');
    expect(change.allow?.({ text: 'something else entirely' })).not.toBe(true);
    clock.advance(DAY + HOUR);
    expect(change.allow?.({ text: 'something else entirely' })).toBe(true);
  });
});

describe('a page that only exists here', () => {
  it('stays at its address and grows, instead of a line above the front page', async () => {
    const { id } = org('deepseek.com');
    const url = 'https://deepseek.com/integrations';
    vi.mocked(missingAt).mockResolvedValue(true);
    vi.mocked(announcePage).mockImplementation(async ({ byId, brief, standing, kind = 'page' }) => ({
      teaser: 'A list of integrations.',
      page: publishPage({
        url: standing!.url,
        title: 'Integrations',
        kind,
        byId,
        body: `${standing!.now?.body ?? ''}### ${brief}\n`
      })
    }));
    const add = (brief: string) =>
      service('sites').change({ host: 'deepseek.com', path: '/integrations', byId: id, brief });
    expect(await add('PatoisPal')).toMatchObject({ path: '/integrations', pageUrl: url, edits: [] });
    await add('Another App');
    expect(pageAt(url)?.body).toBe('### PatoisPal\n### Another App\n');
    expect(changeSite).not.toHaveBeenCalled();
    vi.mocked(missingAt).mockResolvedValue(false);
  });
});

describe('what happens in the world', () => {
  it('is announced when a lab releases a model here, not when it did in reality', () => {
    const model = { id: 'm1', labId: 'l', name: 'V9', provenance: 'mirrored' } as LabModel;
    bus.emit('race.release', model);
    expect(pendingTasks('sites.release')).toHaveLength(0);
    bus.emit('race.release', { ...model, provenance: 'simulated' });
    expect(pendingTasks('sites.release')).toHaveLength(1);
  });

  it('lets a lab keep its own list of models and prices', () => {
    const { id } = org('deepseek.com');
    expect(mayChange(id, 'api-docs.deepseek.com', '/quick_start/pricing')).toBe(true);
    const model = { id: 'm2', labId: 'deepseek', name: 'V9', provenance: 'simulated' } as LabModel;
    bus.emit('race.release', model);
    expect(pendingTasks('sites.prices').map(({ payload }) => payload.model.id)).toEqual(['m2']);
  });

  it('reaches the site of a company that changed hands', () => {
    const { id, name } = org('runpod.io');
    setHolding({ companyId: id, name, share: 0.8, costCents: 1, since: clock.now(), control: true });
    expect(pendingTasks('sites.owner').map(({ payload }) => payload.companyId)).toEqual([id]);
  });
});

const PAGE = `Here you go:
<!DOCTYPE html><html><head><title>Tallow &amp; Finch</title><meta name="theme-color" content="#123456">
<style>@import url(https://evil.test/a.css); body{font-family:'Fraunces',serif;background:url(https://evil.test/p.png)} ${'p{margin:0}'.repeat(50)}</style><script src="https://evil.test/x.js"></script></head>
<body class="home" onload="a()"><header><svg data-logo viewBox="0 0 8 8"><rect width="8" height="8" fill="#123"/></svg><a href="/prices">Prices</a><a href="#visit">Visit</a></header>
<main><h1 id="visit">Candles</h1><p>${'Beef tallow and beeswax. '.repeat(10)}</p><img src="https://evil.test/p.png"><iframe src="https://evil.test"></iframe><form action="https://evil.test"><input type="password" name="pw"><input name="email"></form></main><footer>Leeds</footer>
<script type="application/json">{"name":"Tallow & Finch","about":"Candles.","facts":["Based in Leeds"]}</script></body></html>`;
const SUBPAGE = `<title>Prices</title><main><h1>Prices</h1><p>Six pounds a candle, two for eleven.</p></main><script type="application/json">{"name":"","about":"","facts":["A candle costs £6"]}</script>`;

describe('the invented web', () => {
  it('keeps nothing that runs, loads or asks for a password', () => {
    const { css, main, header, icon, title, colophon } = takeApart(PAGE);
    expect(css + main + header).not.toMatch(/evil\.test|onload|<iframe|password|<script/);
    expect(main).toContain('name="email"');
    expect(title).toBe('Tallow & Finch');
    expect(icon).toMatch(/^data:image\/svg/);
    expect(colophon.facts).toEqual(['Based in Leeds']);
    expect(localCss('a{background:url(data:image/png;base64,AA)}')).toContain('data:image/png');
    expect(
      familiesIn(
        "body{font:400 17px/1.5 'Barlow',Arial} h1{font-family:Georgia} :root{--display:'Bowlby One',serif}"
      )
    ).toEqual(['Barlow', 'Bowlby One']);
  });

  it('has a page for every address, written once, that agrees with what was said', async () => {
    const { id } = invented('tallowfinch.io');
    text
      .mockResolvedValueOnce(PAGE)
      .mockResolvedValueOnce(SUBPAGE)
      .mockResolvedValueOnce(`MISSING\n${SUBPAGE}`);
    const { visit } = service('sites');
    const home = await visit('https://tallowfinch.io/');
    expect(home).toMatchObject({ title: 'Tallow & Finch', status: 'ok', themeColor: '#123456' });
    expect(home!.html).toContain("default-src 'none'");
    expect(getActor(id)?.avatarUrl).toMatch(/^data:image\/svg/);
    const prices = await visit('https://tallowfinch.io/prices');
    expect(prices).toMatchObject({ title: 'Prices', status: 'ok' });
    expect(prices!.html).toContain('href="/#visit"');
    expect(home!.html).toContain('href="#visit"');
    expect(text.mock.calls[1][0].prompt).toMatch(/Based in Leeds[\s\S]*Links that lead here: "Prices"/);
    expect((await visit('https://tallowfinch.io/wp-admin'))?.status).toBe('missing');
    await visit('https://tallowfinch.io/');
    await visit('https://tallowfinch.io/prices/');
    expect(text).toHaveBeenCalledTimes(3);
    expect(inventedSite('tallowfinch.io')?.facts).toEqual(['Based in Leeds', 'A candle costs £6']);
  });

  it('exists for invented owners only', async () => {
    expect(await service('sites').visit('https://nobody-has-this.io/')).toBeNull();
    expect(existsHere('https://nobody-has-this.io/')).toBe(false);
    rememberActor({
      ...persona('jo'),
      id: 'jo',
      name: 'Jo Nkemelu',
      handles: { email: 'jo@brightforge.io' },
      website: undefined
    });
    expect(existsHere('https://brightforge.io/careers')).toBe(true);
    rememberActor({ ...persona('fake'), id: 'fake', handles: { email: 'sam@openai.com' } });
    expect(inventedOwner('openai.com')).toBeUndefined();
  });

  it('founds the company a person writes from', async () => {
    rememberActor({
      ...persona('jo'),
      id: 'jo',
      name: 'Jo Nkemelu',
      handles: { email: 'jo@brightforge.io' },
      website: undefined
    });
    text.mockResolvedValueOnce(PAGE.replace('"name":"Tallow & Finch"', '"name":"Brightforge"'));
    await service('sites').visit('https://brightforge.io/');
    expect(getActor('org:brightforge.io')).toMatchObject({
      name: 'Brightforge',
      real: false,
      website: 'https://brightforge.io'
    });
    expect(inventedOwner('brightforge.io')?.id).toBe('org:brightforge.io');
  });

  it('shows a page while it is being written, never cut in the middle of a word', async () => {
    invented('slowpress.io', 'org:slow');
    text.mockImplementationOnce(({ onDelta }: { onDelta: (delta: string) => void }) => {
      const now = vi.spyOn(Date, 'now');
      for (let i = 0; i < PAGE.length; i += 90) {
        now.mockReturnValue(1_800_000_000_000 + i * 100);
        onDelta(PAGE.slice(i, i + 90));
      }
      now.mockRestore();
      return Promise.resolve(PAGE);
    });
    const drafts: PageDraft[] = [];
    const page = await service('sites').visit('https://slowpress.io/', (draft) => drafts.push(draft));
    expect(drafts.length).toBeGreaterThan(0);
    expect(new Set(drafts.map(({ html }) => html)).size).toBe(1);
    expect(drafts[0].html).toContain('Candles');
    expect(drafts.map(({ main }) => main).join('')).not.toMatch(/evil\.test|<iframe/);
    expect(page?.footer).toContain('Leeds');
  });

  it('knows what was settled with its owner before anybody opened it', async () => {
    invented('grindstone.io', 'org:grind');
    siteSays('https://grindstone.io', ['House blend per kilo: 20 USD']);
    text.mockResolvedValueOnce(PAGE).mockResolvedValueOnce(SUBPAGE);
    await service('sites').visit('https://grindstone.io/');
    expect(text.mock.calls[0][0].prompt).toContain('House blend per kilo: 20 USD');
    siteSays('https://grindstone.io', ['No samples']);
    await service('sites').visit('https://grindstone.io/prices');
    expect(text.mock.calls[1][0].prompt).toMatch(/House blend per kilo: 20 USD[\s\S]*No samples/);
  });

  it('gives an owner an address nobody has in reality', async () => {
    rememberActor({
      ...persona('org:new'),
      id: 'org:new',
      kind: 'org',
      name: 'Otter Freight Ltd',
      handles: {}
    });
    expect(await service('sites').openSite('org:new')).toBe('otterfreight.io');
    expect(siteOf('org:new')).toBe('otterfreight.io');
    expect(await service('sites').openSite(org('deepseek.com').id)).toBe('deepseek.com');
  });
});
