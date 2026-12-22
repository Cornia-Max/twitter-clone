/** Publisher feeds by topic. A feed that fails is skipped; every one of them is a plain public RSS or Atom file. */
export type Topic =
  | 'top'
  | 'world'
  | 'nation'
  | 'business'
  | 'technology'
  | 'ai'
  | 'science'
  | 'health'
  | 'sports'
  | 'entertainment';

export const PUBLISHERS: Record<Topic, [source: string, url: string][]> = {
  top: [
    ['BBC News', 'https://feeds.bbci.co.uk/news/rss.xml'],
    ['The New York Times', 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml'],
    ['NPR', 'https://feeds.npr.org/1001/rss.xml'],
    ['CNBC', 'https://www.cnbc.com/id/100003114/device/rss/rss.html'],
    ['The Guardian', 'https://www.theguardian.com/international/rss'],
    ['Al Jazeera', 'https://www.aljazeera.com/xml/rss/all.xml'],
    ['ABC News', 'https://abcnews.go.com/abcnews/topstories']
  ],
  world: [
    ['BBC News', 'https://feeds.bbci.co.uk/news/world/rss.xml'],
    ['The New York Times', 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml'],
    ['The Guardian', 'https://www.theguardian.com/world/rss'],
    ['Al Jazeera', 'https://www.aljazeera.com/xml/rss/all.xml'],
    ['DW', 'https://rss.dw.com/rdf/rss-en-world'],
    ['France 24', 'https://www.france24.com/en/rss']
  ],
  nation: [
    ['NPR', 'https://feeds.npr.org/1003/rss.xml'],
    ['The New York Times', 'https://rss.nytimes.com/services/xml/rss/nyt/US.xml'],
    ['CBS News', 'https://www.cbsnews.com/latest/rss/us'],
    ['Politico', 'https://rss.politico.com/politics-news.xml']
  ],
  business: [
    ['CNBC', 'https://www.cnbc.com/id/10001147/device/rss/rss.html'],
    ['BBC News', 'https://feeds.bbci.co.uk/news/business/rss.xml'],
    ['The New York Times', 'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml'],
    ['MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_topstories'],
    ['The Guardian', 'https://www.theguardian.com/uk/business/rss'],
    ['Fortune', 'https://fortune.com/feed/']
  ],
  technology: [
    ['TechCrunch', 'https://techcrunch.com/feed/'],
    ['The Verge', 'https://www.theverge.com/rss/index.xml'],
    ['Ars Technica', 'https://feeds.arstechnica.com/arstechnica/index'],
    ['Wired', 'https://www.wired.com/feed/rss'],
    ['Engadget', 'https://www.engadget.com/rss.xml'],
    ['CNBC', 'https://www.cnbc.com/id/19854910/device/rss/rss.html'],
    ['Hacker News', 'https://hnrss.org/frontpage?points=150'],
    ['9to5Google', 'https://9to5google.com/feed/']
  ],
  ai: [
    ['TechCrunch', 'https://techcrunch.com/category/artificial-intelligence/feed/'],
    ['The Verge', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml'],
    ['Ars Technica', 'https://arstechnica.com/ai/feed/'],
    ['Wired', 'https://www.wired.com/feed/tag/ai/latest/rss'],
    ['MIT Technology Review', 'https://www.technologyreview.com/topic/artificial-intelligence/feed'],
    ['OpenAI', 'https://openai.com/news/rss.xml'],
    ['Google DeepMind', 'https://deepmind.google/blog/rss.xml'],
    ['Hugging Face', 'https://huggingface.co/blog/feed.xml'],
    ['The Decoder', 'https://the-decoder.com/feed/']
  ],
  science: [
    ['BBC News', 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml'],
    ['The New York Times', 'https://rss.nytimes.com/services/xml/rss/nyt/Science.xml'],
    ['NASA', 'https://www.nasa.gov/news-release/feed/'],
    ['ScienceDaily', 'https://www.sciencedaily.com/rss/top/science.xml'],
    ['Phys.org', 'https://phys.org/rss-feed/']
  ],
  health: [
    ['BBC News', 'https://feeds.bbci.co.uk/news/health/rss.xml'],
    ['NPR', 'https://feeds.npr.org/1128/rss.xml'],
    ['The New York Times', 'https://rss.nytimes.com/services/xml/rss/nyt/Health.xml'],
    ['STAT', 'https://www.statnews.com/feed/']
  ],
  sports: [
    ['ESPN', 'https://www.espn.com/espn/rss/news'],
    ['BBC Sport', 'https://feeds.bbci.co.uk/sport/rss.xml'],
    ['The Guardian', 'https://www.theguardian.com/sport/rss'],
    ['CBS Sports', 'https://www.cbssports.com/rss/headlines/']
  ],
  entertainment: [
    ['Variety', 'https://variety.com/feed/'],
    ['The Hollywood Reporter', 'https://www.hollywoodreporter.com/feed/'],
    ['Rolling Stone', 'https://www.rollingstone.com/feed/'],
    ['BBC News', 'https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml'],
    ['Polygon', 'https://www.polygon.com/feed/']
  ]
};

/** Google's own section ids. 'ai' has none and becomes a search. */
export const GOOGLE_TOPIC: Partial<Record<Topic, string>> = {
  world: 'WORLD',
  nation: 'NATION',
  business: 'BUSINESS',
  technology: 'TECHNOLOGY',
  science: 'SCIENCE',
  health: 'HEALTH',
  sports: 'SPORTS',
  entertainment: 'ENTERTAINMENT'
};

const ALIASES: Record<string, Topic> = {
  tech: 'technology',
  'artificial intelligence': 'ai',
  politics: 'nation',
  us: 'nation',
  local: 'nation',
  sport: 'sports',
  money: 'business',
  finance: 'business',
  headlines: 'top',
  home: 'top',
  general: 'top'
};

/** Known topic, or null for free text (which is then searched for). */
export function topicOf(value: string | undefined): Topic | null {
  const key = (value ?? 'top').trim().toLowerCase();
  if (!key) return 'top';
  return key in PUBLISHERS ? (key as Topic) : (ALIASES[key] ?? null);
}
