import cn from 'clsx';
import { os, isOnline } from '@/os/api';
import { HtmlFrame } from '@/ui/html-frame';
import { LivePage } from '@/ui/live-page';
import { gradientOf, stageOf } from '../cards';
import { A, btn, Icon, line, link, Notice, useFollow, Waiting, wrap } from '../kit';
import { useStaticSite } from './static-site';
import type { ReactNode } from 'react';
import type { RepoView } from './view';

/** The app itself fills the page below the thin header. */
export function SpacePage({ repo }: { repo: RepoView }): React.JSX.Element {
  return repo.record ? <OwnSpace repo={repo} /> : <RealSpace repo={repo} />;
}

function OwnSpace({ repo }: { repo: RepoView }): React.JSX.Element {
  const record = repo.record;
  const sdk = repo.meta.sdk;
  const site = useStaticSite(sdk === 'static' ? record : undefined);
  const follow = useFollow();
  const app = record?.files.some(
    ({ path }) => path === (repo.meta.appFile ?? (sdk === 'docker' ? 'Dockerfile' : 'app.py'))
  );
  if (sdk === 'static') {
    if (site.loading) return <Waiting rows={3} className={cn(wrap, 'flex-1 pt-10')} />;
    if (site.html)
      return (
        <div className='min-h-[480px] flex-1'>
          <HtmlFrame
            html={site.html}
            title={repo.name}
            scripts
            className='h-full min-h-[480px] w-full bg-white'
            onMessage={(data) => {
              const message = data as { type?: string; href?: string } | null;
              if (message?.type !== 'link' || !message.href) return false;
              follow(message.href);
              return true;
            }}
          />
        </div>
      );
    return (
      <Stage repo={repo} title='No application file'>
        <p>This Space has no {repo.meta.appFile ?? 'index.html'}.</p>
      </Stage>
    );
  }
  if (!app)
    return (
      <Stage repo={repo} title='No application file'>
        <p>
          {sdk === 'docker'
            ? 'This Space has no Dockerfile.'
            : `This Space has no ${repo.meta.appFile ?? 'app.py'}.`}
        </p>
        {repo.mine && sdk !== 'docker' && (
          <p>
            <A
              to={`${repo.path}/new/main?file=${encodeURIComponent(repo.meta.appFile ?? 'app.py')}`}
              className={cn(btn, 'mt-3')}
            >
              Create it in your browser
            </A>
          </p>
        )}
      </Stage>
    );
  return (
    <Stage repo={repo} title={`${sdk === 'docker' ? 'Docker' : 'Gradio'} Spaces are not started here`}>
      <p>
        {`The files are published and everybody can read them, but this world has no servers for ${sdk === 'docker' ? 'containers' : 'Python apps'} on the Hub. To see it run, start it on a machine you rent; for a Space that runs right here, use the static SDK.`}
      </p>
      <p>
        <A to={`${repo.path}/tree/main`} className={cn(btn, 'mt-3')}>
          See the files
        </A>
      </p>
    </Stage>
  );
}

function RealSpace({ repo }: { repo: RepoView }): React.JSX.Element {
  const theme = os.use((s) => s.theme);
  const follow = useFollow();
  const sdk = repo.info?.sdk ?? repo.meta.sdk;
  const stage = repo.info?.runtime?.stage;
  if (sdk === 'static' && isOnline())
    return (
      <div className='min-h-[480px] flex-1'>
        <LivePage
          url={`https://${repo.id.toLowerCase().replace(/[/._]/g, '-')}.static.hf.space/index.html`}
          theme={theme}
          className='h-full min-h-[480px] w-full'
          onMessage={(message) => {
            if (message.type === 'mirror:navigate') follow(message.url);
          }}
        />
      </div>
    );
  return (
    <section className={cn(wrap, 'max-w-4xl! flex-1 py-8')}>
      <figure className={cn('overflow-hidden rounded-xl border', line)}>
        <img
          src={`https://cdn-thumbnails.huggingface.co/social-thumbnails/spaces/${repo.id}.png`}
          alt={repo.meta.title ?? repo.name}
          referrerPolicy='no-referrer'
          className='w-full'
        />
      </figure>
      <Notice className='mt-6'>
        {`This is a real ${sdk === 'gradio' ? 'Gradio' : sdk === 'docker' ? 'Docker' : ''} app${stage ? ` (${stageOf(stage).toLowerCase() || stage.toLowerCase()} right now)` : ''}. It computes on Hugging Face's servers for its real visitors, so this mirror shows it but does not send anything to it. Its `}
        <A to={`${repo.path}/tree/main`} className={link}>
          source code
        </A>
        {' is readable as usual.'}
      </Notice>
      {(repo.info?.cardData?.short_description || repo.meta.short) && (
        <p className='mt-4 text-gray-600 dark:text-gray-400'>{repo.meta.short}</p>
      )}
    </section>
  );
}

const Stage = ({
  repo,
  title,
  children
}: {
  repo: RepoView;
  title: string;
  children: ReactNode;
}): React.JSX.Element => (
  <section className='flex flex-1 flex-col items-center justify-center px-4 py-16 text-center'>
    <span
      className='flex size-20 items-center justify-center rounded-2xl text-4xl'
      style={{ background: gradientOf([repo.meta.colorFrom ?? 'gray', repo.meta.colorTo ?? 'gray']) }}
    >
      {repo.meta.emoji ?? <Icon name='spaces' className='text-white' />}
    </span>
    <h1 className='mt-6 text-2xl font-semibold'>{title}</h1>
    <div className='mt-2 max-w-lg text-gray-500'>{children}</div>
  </section>
);
