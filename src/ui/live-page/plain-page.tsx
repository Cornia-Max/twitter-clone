import { useMemo } from 'react';
import { Markdown } from '@/ui/markdown';
import { fullDate } from '@/ui/format';
import { useMediaUrl } from '@/ui/media-url';
import { mirror } from '@/mirror';
import { getActor } from '@/world/actors';
import { placeOf } from '@/world/sites';
import type { CSSProperties } from 'react';
import type { SiteImage, SiteLook, SitePage } from '@/contracts/sites';

const BLANK: SiteLook = {
  background: '#ffffff',
  text: '#111111',
  accent: '#111111',
  accentText: '#ffffff',
  font: 'system-ui, sans-serif',
  headingFont: 'system-ui, sans-serif',
  radius: '6px'
};

function PartnerMark({ url, alt }: SiteImage): React.JSX.Element | null {
  const source = useMediaUrl(url);
  return source ? <img src={source} alt={alt} className='h-16 max-w-64 object-contain' /> : null;
}

/** An announcement in the colours and type of its site, for when none of its real pages can lend its layout. */
export function PlainPage({
  page,
  onNavigate
}: {
  page: SitePage;
  onNavigate: (url: string) => void;
}): React.JSX.Element {
  const look = { ...BLANK, ...page.look };
  const name = getActor(page.byId)?.name ?? placeOf(page.url).host;
  const home = new URL('/', page.url).href;
  const style = useMemo(
    (): CSSProperties =>
      ({
        background: look.background,
        color: look.text,
        fontFamily: look.font,
        '--accent': look.accent
      }) as CSSProperties,
    [look.background, look.text, look.font, look.accent]
  );
  return (
    <div className='h-full overflow-y-auto' style={style}>
      <header className='flex h-16 items-center px-5 @3xl:px-10'>
        <button type='button' className='flex items-center gap-2.5' onClick={() => onNavigate(home)}>
          {look.logoUrl ? (
            <img
              src={look.logoUrl}
              alt={name}
              className='h-6 max-w-40 object-contain'
              referrerPolicy='no-referrer'
            />
          ) : (
            <>
              <img
                src={mirror.faviconUrl(placeOf(page.url).host, 128)}
                alt=''
                className='size-7 rounded-md'
              />
              <span className='text-lg font-semibold' style={{ fontFamily: look.headingFont }}>
                {name}
              </span>
            </>
          )}
        </button>
      </header>
      <article className='mx-auto max-w-[720px] px-5 pt-10 pb-24 @3xl:pt-20'>
        <p className='text-sm opacity-60'>{fullDate(page.publishedAt).replace(/,? (at )?\d+:\d\d.*$/, '')}</p>
        <h1
          className='mt-3 mb-8 text-[32px] leading-[1.15] font-semibold text-balance @3xl:text-[46px]'
          style={{ fontFamily: look.headingFont }}
        >
          {page.title}
        </h1>
        {!!page.logos?.length && (
          <div className='mb-9 flex flex-wrap items-center gap-x-8 gap-y-4'>
            {page.logos.map((logo) => (
              <PartnerMark key={logo.url} {...logo} />
            ))}
          </div>
        )}
        <Markdown
          text={page.body}
          onLink={(url) => onNavigate(new URL(url, page.url).href)}
          className='!bg-transparent !font-[inherit] !text-[17px] !leading-[1.65] !text-inherit [&_a]:!text-inherit [&_a]:!underline [&_h1]:!border-0 [&_h2]:!border-0'
        />
      </article>
    </div>
  );
}
