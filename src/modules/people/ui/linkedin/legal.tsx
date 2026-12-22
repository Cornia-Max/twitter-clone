import { ChevronLeft } from 'lucide-react';
import { mirror, useMirror } from '@/mirror';
import { Markdown } from '@/ui/markdown';
import { asMarkdown } from '../../engine/boards';
import { Wordmark } from './icons';
import { Bones, RoundButton, Trouble, useDark, useNav } from './kit';

/** The real agreements, as linkedin.com publishes them. */
export function Legal({ path }: { path: string }): React.JSX.Element {
  const { back } = useNav();
  const dark = useDark();
  const slug = /^\/legal\/([\w-]+)/.exec(path)?.[1] ?? 'user-agreement';
  const { data, failed, reload } = useMirror(
    () => mirror.article(`https://www.linkedin.com/legal/${slug}`),
    [slug]
  );
  return (
    <div className='flex h-full flex-col bg-(--li-card)'>
      <header className='flex h-14 shrink-0 items-center gap-1 border-b border-(--li-line) px-2'>
        <RoundButton aria-label='Back' onClick={back}>
          <ChevronLeft size={26} />
        </RoundButton>
        <Wordmark height={26} dark={dark} />
      </header>
      <article className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[760px] px-5 py-6 text-[15px] leading-6'>
          {data ? (
            <>
              <h1 className='mb-4 text-[32px] leading-10 font-light'>{data.title}</h1>
              <Markdown text={asMarkdown(data.html)} />
            </>
          ) : failed ? (
            <Trouble text='This page cannot be loaded right now.' onRetry={reload} />
          ) : (
            <Bones rows={6} />
          )}
        </div>
      </article>
    </div>
  );
}
