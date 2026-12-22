import type { Id, Ms } from './common';

/**
 * How a real page looks different in this world. The mirrored page itself is never touched: edits are laid over it in the
 * browser, and the real page is always one click away.
 */
export interface PageEdit {
  /** CSS selector in the mirrored page. */
  selector: string;
  /** Text the element had when the edit was made. If the page has changed since, the edit is skipped. */
  was?: string;
  /**
   * 'copy' puts the element there a second time, right after itself, with `inside` applied to the copy. That is how a new
   * card, menu item, logo in a row or whole section gets exactly the look the site already has.
   */
  op: 'text' | 'html' | 'image' | 'link' | 'remove' | 'before' | 'after' | 'style' | 'copy';
  /** New text, sanitised HTML, image address, link target or CSS declarations. Empty for 'remove' and 'copy'. */
  value: string;
  /** For 'copy': edits of the copy, with selectors relative to it. */
  inside?: Omit<PageEdit, 'inside'>[];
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
  /** The organisation that did it. */
  byId: Id;
  /** One sentence for the "changed in this world" panel. */
  summary: string;
  edits: PageEdit[];
  /** Contract that requires it. */
  agreementId?: Id;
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
  /** Real page of the same site whose layout it takes over. */
  templateUrl?: string;
  headlineId?: Id;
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
    images?: { url: string; alt: string }[];
    agreementId?: Id;
    until?: Ms;
  }): Promise<SiteChange | null>;
  /** Writes and publishes a new page there. */
  announce(input: {
    host: string;
    byId: Id;
    brief: string;
    kind?: SitePage['kind'];
    heroUrl?: string;
    headlineId?: Id;
  }): Promise<SitePage | null>;
}
