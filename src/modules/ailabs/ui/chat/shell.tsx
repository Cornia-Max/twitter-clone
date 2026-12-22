import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { onBack } from '@/os/api';
import { useRules } from '../../engine/chat/rules';
import { startChat } from '../../engine/chat/send';
import { editDesk, live } from '../../engine/chat/store';
import { useInApp } from '../../engine/inside/features';
import { AddedPage } from './added';
import { AppProvider, useApp, useFolded } from './app';
import { ArtifactPanel } from './artifact';
import { Conversation } from './conversation';
import { Artifacts, Images, Recents } from './lists';
import { Main } from './kit';
import { Login } from './login';
import { Plans } from './plans';
import { Empty, Page, ProjectPage, Projects } from './projects';
import { SearchDialog } from './search';
import { SettingsDialog } from './settings';
import { ShareDialog, SharedChat } from './share';
import { Paused, Suspended } from './suspended';
import { openArtifact, useWorks, view } from './view';
import { useVoice, VoiceGlow, VoiceSession } from './voice';
import type { RefObject } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { ProductId } from '../../engine/chat/products';
import type { Skin } from './app';
import type { Work } from './view';

function Drawer(): React.JSX.Element | null {
  const { drawer, setDrawer, skin } = useApp();
  useEffect(() => {
    if (!drawer) return;
    return onBack(() => {
      setDrawer(false);
      return true;
    });
  }, [drawer, setDrawer]);
  if (!drawer) return null;
  return (
    <div
      className='absolute inset-0 z-30 @3xl/app:hidden'
      onKeyDown={(event) => event.key === 'Escape' && setDrawer(false)}
    >
      <button
        type='button'
        aria-label='Close menu'
        className='absolute inset-0 bg-black/35'
        onClick={() => setDrawer(false)}
      />
      <div
        role='dialog'
        aria-label='Menu'
        className='absolute inset-y-0 left-0 flex w-[min(320px,86%)] flex-col bg-(--side) shadow-2xl'
      >
        <skin.Side />
      </div>
    </div>
  );
}

function Content(): React.JSX.Element {
  const { place, chat, skin, go, product } = useApp();
  const added = useInApp(product.labId);
  const feature = place.page === 'added' ? added.find(({ id }) => id === place.id) : undefined;
  switch (place.page) {
    case 'chat':
      return chat ? (
        <Conversation />
      ) : (
        <Page title=''>
          <Empty title='This chat does not exist' text='It was deleted, or it belongs to another account.'>
            <Main onClick={() => go('home')}>{skin.words.newChat}</Main>
          </Empty>
        </Page>
      );
    case 'project':
      return <ProjectPage key={place.id} id={place.id} />;
    case 'projects':
      return <Projects />;
    case 'recents':
      return <Recents />;
    case 'artifacts':
      return <Artifacts />;
    case 'added':
      return feature?.html ? (
        <AddedPage key={feature.id} feature={feature} />
      ) : (
        <Page title=''>
          <Empty title='This page is gone' text={`${product.name} no longer has it.`}>
            <Main onClick={() => go('home')}>{skin.words.newChat}</Main>
          </Empty>
        </Page>
      );
    case 'images':
      return product.drawsPictures ? <Images /> : <skin.Home />;
    default:
      return <skin.Home />;
  }
}

/** Something new is written next to the chat, where there is room for both. Closed once, it stays closed. */
function useOpenWhileWritten(
  chatId: string | undefined,
  works: Work[],
  box: RefObject<HTMLDivElement | null>
): void {
  const writing = live.use((s) => (chatId ? s.byChat[chatId]?.messageId : undefined));
  const waitingFor = useRef<string>(undefined);
  const shown = useRef<string>(undefined);
  const newest = works.map(({ versions }) => versions.at(-1)?.messageId).join();
  useEffect(() => {
    if (writing && shown.current !== writing) waitingFor.current = writing;
    const work = works.findLast(
      ({ versions }) => versions.at(-1)?.messageId === waitingFor.current && waitingFor.current
    );
    if (!work || !chatId) return;
    shown.current = waitingFor.current;
    waitingFor.current = undefined;
    if ((box.current?.clientWidth ?? 0) >= 1000) openArtifact(chatId, work.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `newest` says when `works` has something new
  }, [writing, newest, chatId]);
}

function Shell(): React.JSX.Element {
  const app = useApp();
  const { account, skin, place, product, desk, chat, panel, open, go } = app;
  const works = useWorks(chat);
  const opened = view.use((s) => s.open);
  const work = opened?.chatId === chat?.id ? works.find(({ id }) => id === opened?.artifactId) : undefined;
  const folded = useFolded(product.id);
  const talking = useVoice();
  const locked = !account && !skin.guests;
  const { page } = place;
  const rules = useRules(product.id);
  const currentId = chat?.id;
  const asked = useRef('');
  const box = useRef<HTMLDivElement>(null);
  useOpenWhileWritten(chat?.id, works, box);

  // Temporary chats are gone as soon as something else is on the screen.
  useEffect(() => {
    const over = Object.values(desk.chats).filter((entry) => entry.temporary && entry.id !== currentId);
    if (over.length) editDesk(desk.key, ({ chats }) => over.forEach(({ id }) => delete chats[id]));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another chat comes up
  }, [currentId, page]);

  // A question in the address is asked at once; Claude only writes it into the box.
  const query = place.page === 'home' && !locked ? place.query : undefined;
  useEffect(() => {
    if (!query || product.id === 'claude' || asked.current === query) return;
    asked.current = query;
    go('chat', startChat(product.id, { text: query, files: [] }), { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per question
  }, [query]);

  if (place.page === 'share') return <SharedChat id={place.id} />;
  if (account?.restriction) return <Suspended />;
  if (rules.paused) return <Paused text={rules.paused.text} />;
  if (locked || (page === 'login' && !account)) return <Login />;
  if (page === 'upgrade') return <Plans />;
  const tab = panel?.kind === 'settings' ? panel.tab : place.page === 'settings' ? place.tab : null;
  return (
    <div
      ref={box}
      className='flex h-full min-w-0 flex-1'
      onKeyDown={(event) => {
        if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        open({ kind: 'search' });
      }}
    >
      <aside
        className={cn(
          'hidden shrink-0 flex-col border-r border-(--line) bg-(--side) @3xl/app:flex',
          folded ? 'w-13' : 'w-[272px]'
        )}
      >
        <skin.Side />
      </aside>
      <Drawer />
      <main className='relative flex min-w-0 flex-1 flex-col'>
        {talking && (
          <>
            <VoiceGlow />
            <VoiceSession />
          </>
        )}
        {rules.banner && (
          <p className='shrink-0 border-b border-(--line) bg-(--hover) px-4 py-2 text-center text-[13px] leading-5 text-balance'>
            {rules.banner}
          </p>
        )}
        {/* On the phone the bar floats over the content, so both begin below the line of the maker. */}
        <div className='relative flex min-h-0 flex-1 flex-col'>
          <skin.Head />
          <Content />
        </div>
      </main>
      {work && <ArtifactPanel key={`${work.chatId}${work.id}`} work={work} />}
      {tab && (
        <SettingsDialog
          tab={tab}
          onClose={() => {
            open(null);
            if (page === 'settings') go('home', '', { replace: true });
          }}
        />
      )}
      {panel?.kind === 'search' && <SearchDialog onClose={() => open(null)} />}
      {panel?.kind === 'share' && <ShareDialog chatId={panel.chatId} onClose={() => open(null)} />}
    </div>
  );
}

export const ChatApp = ({
  productId,
  skin,
  ...surface
}: SurfaceProps & { productId: ProductId; skin: Skin }): React.JSX.Element => (
  <AppProvider productId={productId} skin={skin} surface={surface}>
    <Shell />
  </AppProvider>
);
