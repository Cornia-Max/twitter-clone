import { mirror } from '@/mirror';
import { press } from '../../press/state';
import { findArticle } from '../../press';
import { hostOf } from '../../engine/address';
import { ArticleBody } from './article-body';
import type { ArticleLook } from './article-body';

const LOOK: ArticleLook = {
  colour: '#444746',
  ink: '#1f1f1f',
  soft: '#5f6368',
  line: '#dadce0',
  title: 'text-[30px] leading-[1.18] font-bold',
  dek: 'mt-3 text-lg leading-[1.45]',
  text: 'text-[17px] leading-[1.6]',
  buttons: 'rounded-md'
};

/**
 * An article a real news organisation would write in this world. In a neutral dress on purpose: never the paper's own
 * layout or logo, and what it is stands above it and in the text itself.
 */
export function RealPressArticle({
  url,
  onOpen
}: {
  url: string;
  onOpen: (url: string) => void;
}): React.JSX.Element | null {
  const { articles } = press.use((s) => ({ articles: s.articles }));
  const article = findArticle(url, articles);
  if (!article) return null;
  const host = hostOf(url);
  return (
    <div
      className='flex h-full flex-col bg-white font-google text-[#1f1f1f]'
      style={{ colorScheme: 'light' }}
    >
      <div role='note' className='shrink-0 bg-[#fef7e0] px-5 py-3 text-[14px] leading-5 text-[#3c2f00]'>
        <p className='mx-auto flex max-w-[680px] flex-wrap items-center gap-x-4 gap-y-1'>
          <span className='flex-1 basis-72'>
            <strong>Simulated article.</strong> Written by AI for this game. {article.outlet} did not publish
            this.
          </span>
          <button className='py-1 font-medium underline' onClick={() => onOpen(`https://${host}/`)}>
            Go to the real {host}
          </button>
        </p>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <ArticleBody
          article={article}
          look={LOOK}
          kicker={
            <p className='mb-4 flex items-center gap-2 text-sm font-medium text-[#5f6368]'>
              <img src={mirror.faviconUrl(host, 32)} alt='' className='size-5' />
              {article.outlet}, simulated
            </p>
          }
        />
      </div>
    </div>
  );
}
