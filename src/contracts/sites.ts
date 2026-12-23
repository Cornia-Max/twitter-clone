import type { Id, Ms } from './common';

/**
 * How a real page looks different in this world. The mirrored page itself is never touched: edits are laid over it in the
 * browser, and the real page is always one click away.
 */
export interface PageEdit {
  /** CSS selector in the mirrored page as it came from its server. */
  selector: string;
  /** Text the element had when the edit was made (`alt` for pictures). If the page has changed since, the edit is skipped. */
  was?: string;
  /**
   * 'copy' puts the element there a second time, next to itself, with `inside` applied to the copy. That is how a new
   * card, menu item, logo in a row or whole section gets exactly the look the site already has. 'bar' puts `value` as a
   * strip across the very top of the page and moves a fixed header down.
   */
  op: 'text' | 'html' | 'image' | 'link' | 'remove' | 'before' | 'after' | 'style' | 'copy' | 'bar';
  /** New text, sanitised HTML, image address, link target or CSS declarations. Empty for 'remove' and 'copy'. */
  value: string;
  /** For 'copy': edits of the copy, with selectors relative to it (':scope' is the copy itself). */
  inside?: Omit<PageEdit, 'inside'>[];
  /** For 'copy': which side of the original. Default 'after'; several copies of one element keep their order. */
  place?: 'before' | 'after';
  /** For 'style': wins against the page's own rules, and 'font-size: 130%' is of the size it has now. */
  force?: boolean;
  /** For 'image'. */
  alt?: string;
  /** For 'image': width and height in CSS pixels, so a logo gets the size of its neighbours before it has loaded. */
  size?: [width: number, height: number];
  /** For 'image': 'logo' keeps exactly `size`; 'cover' fills the place the old picture had. */
  fit?: 'logo' | 'cover';
  /**
   * Edits that were designed together. What an edit inserts is marked data-mw="<group>.<n>", and later groups may point
   * at it. Filled in by `editsOf`.
   */
  group?: string;
}

/** Something an organisation changed on its own website: a partner's logo, a price, a product, a takeover notice. */
export interface SiteChange {
  id: Id;
  /** 'deepseek.com' */
  host: string;
  /** '/' for the home page, '/pricing', or '*' for every page of the site. */
  path: string;
  at: Ms;
  /** Gone again by then. */
  until?: Ms;
  /** Taken down. Kept for the site's history. */
  endedAt?: Ms;
  /** The organisation that did it. */
  byId: Id;
  /** One sentence for the "changed in this world" panel. */
  summary: string;
  edits: PageEdit[];
  /** Contract that requires it. */
  agreementId?: Id;
  /** What the web team was asked to do, so that they can do it again when the real page was rebuilt. */
  brief?: string;
  images?: SiteImage[];
  /** Page that exists only in this world and that this change leads to or stands for. */
  pageUrl?: string;
  /** For front pages that an app of this phone draws itself: a line above them, with the picture it is about. */
  banner?: { text: string; url: string; image?: SiteImage };
}

/** A picture handed to a web team: a partner's logo, a product shot. `vfs:`, `data:`, `blob:` or https address. */
export interface SiteImage {
  url: string;
  alt: string;
}

/** A page on an organisation's site that exists only in this world: an announcement, a model card, a notice. */
export interface SitePage {
  /** 'https://www.deepseek.com/news/…'. Never the address of a real page. */
  url: string;
  title: string;
  kind: 'announcement' | 'product' | 'legal' | 'notice' | 'page';
  byId: Id;
  publishedAt: Ms;
  /** Markdown */
  body: string;
  heroUrl?: string;
  /** Marks of the partners it is about, shown on the page. */
  logos?: SiteImage[];
  /** Real page of the same site whose layout it takes over. */
  templateUrl?: string;
  /** What turns the real page at `templateUrl` into this one. */
  edits?: PageEdit[];
  /** Colours and type of the site, for when the template cannot be loaded. */
  look?: SiteLook;
  headlineId?: Id;
}

/** What makes a site look like itself, read from the rendered page. CSS values. */
export interface SiteLook {
  background: string;
  text: string;
  accent: string;
  accentText: string;
  font: string;
  headingFont: string;
  radius: string;
  /** Address of the logo in the header, when it is a picture. */
  logoUrl?: string;
}

/**
 * A front page put together from what is publicly known about an organisation (name, mark, colours, its own words), for
 * a real site that no other browser may show or that is empty without its programs. Changes are laid over it.
 */
export interface SiteFront {
  title: string;
  css: string;
  header: string;
  main: string;
  footer: string;
  icon?: string;
  themeColor?: string;
  at: Ms;
}

/** What has to be visible on the changed page, or the change does not go online. */
export interface SiteProof {
  /** One of the supplied pictures. */
  picture: boolean;
  /** Enough when no picture was asked for. */
  name: string;
}

/** The website of a person or company that exists only in this world, designed by Claude on the first visit. */
export interface InventedSite {
  host: string;
  ownerId: Id;
  createdAt: Ms;
  name: string;
  /** What the site has said about its owner so far. Later pages and conversations stick to it. */
  facts: string[];
  /** Paths that have been written. */
  pages: Record<string, { title: string; at: Ms; missing?: boolean; excerpt?: string }>;
  themeColor?: string;
}

/** A page of an invented site, ready for the sandbox. */
export interface InventedPage {
  url: string;
  title: string;
  html: string;
  /** What `html` is made of, to finish a draft with. */
  main: string;
  footer: string;
  css: string;
  /** 'missing' is the site's own 404 page. */
  status: 'ok' | 'missing';
  iconUrl?: string;
  themeColor?: string;
}

/** A page of an invented site while it is being written: a document to start with and what has been added since. */
export interface PageDraft {
  html: string;
  main: string;
  footer: string;
  css: string;
}

/** The web teams of the world. Only organisations change only their own sites, never news articles or private pages. */
export interface SitesService {
  /** Lets their web team do it: reads the real page, designs the change, puts it live. Null when it could not be done. */
  change(input: {
    host: string;
    path?: string;
    byId: Id;
    /** What should be different, as one would brief a designer. */
    brief: string;
    images?: SiteImage[];
    agreementId?: Id;
    until?: Ms;
    at?: Ms;
    /** The player waits in front of the screen for it: it comes before what everybody else has to say. */
    lane?: 'live';
    /** Without this the change counts as done when anything changed. */
    proof?: SiteProof;
  }): Promise<SiteChange | null>;
  /** The front page that stands in for a real one which cannot be shown, as a document. Null when nobody made one. */
  standIn(host: string): string | null;
  /** Colours, type and logo of the front page, read off the rendered page. Null when it cannot be shown. */
  look(host: string): Promise<SiteLook | null>;
  /** Writes and publishes a new page there. */
  announce(input: {
    host: string;
    byId: Id;
    brief: string;
    kind?: SitePage['kind'];
    heroUrl?: string;
    headlineId?: Id;
    /** Marks set above the text. */
    logos?: SiteImage[];
    /** Where it belongs when it is no news: '/partners/'. It is then not shown among the news either. */
    under?: string;
    lane?: 'live';
    /** When it went online, when that lies in the past. */
    at?: Ms;
  }): Promise<SitePage | null>;
  /**
   * A page of an invented site, written on the first visit and kept for good. Null when nobody in this world owns the
   * host. Throws a BrainError when it has to be written first and Claude is not available. `onDraft` hears of the page as
   * far as it is written.
   */
  visit(url: string, onDraft?: (draft: PageDraft) => void): Promise<InventedPage | null>;
  /**
   * Sends what the player filled into a form to whoever runs the site: a mail inside this world, also for a real site.
   * False without a mail address.
   */
  submitForm(url: string, fields: [name: string, value: string][]): boolean;
  /**
   * Mark of an invented organisation or person, drawn by Claude once and stored as their avatar. Null for real ones and
   * when Claude is not available.
   */
  drawLogo(actorId: Id): Promise<string | null>;
  /** Gives an invented actor a website with an address no real site uses. Returns the host. */
  openSite(actorId: Id): Promise<string | null>;
}
