import { useEffect, useState } from 'react';
import { mirror } from '@/mirror';
import { hostOf } from '../../engine/address';
import { currentEntry, library } from '../../engine/browser';
import { languageOf } from '../../engine/language';
import { usePage } from './page-state';
import type { Tab } from '../../engine/browser';

/** Another language than the player's browser: offers a translation, once per site. */
export function useLanguageOffer(tab: Tab): string | undefined {
  const { url } = currentEntry(tab);
  const { kind, reader, loading } = usePage(tab.id);
  const { never } = library.use((s) => ({ never: s.neverTranslate }));
  const [found, setFound] = useState<{ url: string; language?: string }>({ url: '' });
  const ready = kind === 'external' && !loading && !reader;
  useEffect(() => {
    if (!ready) return;
    let current = true;
    const timer = setTimeout(async () => {
      const article = await mirror.article(url).catch(() => null);
      const language = article ? languageOf(article.text) : undefined;
      if (current) setFound({ url, language });
    }, 1200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [ready, url]);
  const home = typeof navigator === 'undefined' ? 'en' : navigator.language.slice(0, 2);
  const { language } = found;
  return ready &&
    found.url === url &&
    language &&
    language !== home &&
    language !== 'en' &&
    !never.includes(hostOf(url))
    ? language
    : undefined;
}
