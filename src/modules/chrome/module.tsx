import { lazy } from 'react';
import { startEyes } from '@/world/hands/eyes';
import { startChrome } from './engine/start';
import { openHackerNews } from './hn/engine';
import { startPageTalk } from './page-talk';
import { openNewsrooms } from './press';
import { outlets } from './press/outlets';
import type { ModuleDef, SiteManifest } from '@/contracts/module';

const ChromeApp = lazy(() => import('./ui/browser/chrome-app'));
const GoogleSite = lazy(() => import('./ui/search/google-site'));
const NewsApp = lazy(() => import('./ui/news/news-app'));
const HackerNews = lazy(() => import('./ui/hn/hn-site'));
const OutletSite = lazy(() => import('./ui/press/outlet-site'));

/** The browser of the phone, Google's search and news, Hacker News, and the newspapers that exist only here. */
const definition: ModuleDef = {
  id: 'chrome',
  apps: [
    {
      id: 'chrome',
      name: 'Chrome',
      brand: 'chrome',
      component: ChromeApp,
      preinstalled: true,
      dock: true,
      store: {
        developer: 'Google LLC',
        category: 'Communication',
        rating: 4.1,
        reviews: '47M reviews',
        downloads: '10B+',
        sizeMb: 212,
        summary: 'Fast, simple browser with your tabs, bookmarks and Google Search built in',
        description:
          'Open any website, search from the address bar and keep as many tabs as you like.\n\n\u2022 Tabs, tab groups and Incognito\n\u2022 Bookmarks, history and downloads\n\u2022 Reading mode and translation for real articles\n\u2022 Discover: news on every new tab\n\nReal websites open as a read-only copy.',
        contentRating: 'Everyone'
      }
    },
    {
      id: 'news',
      name: 'News',
      brand: 'news',
      component: NewsApp,
      store: {
        developer: 'Google LLC',
        category: 'News & Magazines',
        rating: 4.2,
        reviews: '1.9M reviews',
        downloads: '5B+',
        sizeMb: 41,
        summary: 'Headlines from around the world, by topic and place',
        description:
          'The day’s real stories, from many sources, with full coverage of each.\n\n\u2022 Your briefing, updated all day\n\u2022 Follow topics, places and sources\n\u2022 Search the news\n\u2022 "From this world": what invented papers write about you, kept apart from real news',
        contentRating: 'Teen'
      }
    }
  ],
  sites: [
    { hosts: ['google.com', 'www.google.com'], title: 'Google', brand: 'google', component: GoogleSite },
    { hosts: ['news.google.com'], title: 'Google News', brand: 'news', component: NewsApp, appId: 'news' },
    { hosts: ['news.ycombinator.com'], title: 'Hacker News', brand: 'hackernews', component: HackerNews },
    // Depends on where the player lives, which is not known before the world has been loaded.
    ...outlets().map((outlet, i): SiteManifest => ({
      get hosts() {
        return [outlets()[i].domain, `www.${outlets()[i].domain}`];
      },
      get title() {
        return outlets()[i].name;
      },
      component: OutletSite
    }))
  ],
  // Others look at pages with the same browser: `startEyes`.
  start: () => [...startChrome(), ...startPageTalk(), openNewsrooms(), openHackerNews(), startEyes()]
};

export default definition;
