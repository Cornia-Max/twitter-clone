import cn from 'clsx';
import { Folder, FolderPlus, Images, Library, PanelLeft, Search, SquarePen } from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { AccountMenu } from '../chat/account-menu';
import { toggleFolded, useApp, useFolded } from '../chat/app';
import { IconButton, Main, Outline, RING } from '../chat/kit';
import { usePlan } from '../chat/money';
import { History, SideRow } from '../chat/side';
import { OpenAiMark } from '../marks';

const ROW = 'h-9 gap-2 rounded-[10px] px-2.5 text-[14px]';
const HEADING = 'px-2.5 pt-3 pb-1.5 text-[14px] text-(--faint)';

export function Side(): React.JSX.Element {
  const { go, open, place, account, drawer, desk, product } = useApp();
  const { plan } = usePlan();
  const folded = useFolded('chatgpt') && !drawer;
  const toggle = (): void => toggleFolded('chatgpt');
  const icon = { size: 18, strokeWidth: 1.6 };
  const rows = [
    { name: 'New chat', Icon: SquarePen, run: () => go('home'), active: false },
    { name: 'Search chats', Icon: Search, run: () => open({ kind: 'search' }), active: false },
    ...(product.drawsPictures
      ? [{ name: 'Images', Icon: Images, run: () => go('images'), active: place.page === 'images' }]
      : []),
    { name: 'Library', Icon: Library, run: () => go('artifacts'), active: place.page === 'artifacts' }
  ];
  const projects = Object.values(desk.projects)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 6);
  return (
    <>
      <div
        className={cn(
          'flex h-13 shrink-0 items-center',
          folded ? 'justify-center' : 'justify-between pr-2 pl-4'
        )}
      >
        {!folded && <OpenAiMark size={24} />}
        {!drawer && (
          <IconButton label={folded ? 'Open sidebar' : 'Close sidebar'} className='size-9!' onClick={toggle}>
            <PanelLeft {...icon} />
          </IconButton>
        )}
      </div>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-1.5'>
        <nav aria-label='ChatGPT'>
          {rows.map(({ name, Icon, run, active }) =>
            folded ? (
              <IconButton
                key={name}
                label={name}
                onClick={run}
                className={cn('mx-auto size-9! text-(--ink)!', active && 'bg-(--select)')}
              >
                <Icon {...icon} />
              </IconButton>
            ) : (
              <SideRow key={name} icon={<Icon {...icon} />} active={active} onClick={run} className={ROW}>
                {name}
              </SideRow>
            )
          )}
        </nav>
        {!folded && (
          <>
            {account && (
              <section>
                <h2 className={HEADING}>Projects</h2>
                {projects.map((project) => (
                  <SideRow
                    key={project.id}
                    icon={<Folder {...icon} />}
                    active={place.page === 'project' && place.id === project.id}
                    onClick={() => go('project', project.id)}
                    className={ROW}
                  >
                    {project.name}
                  </SideRow>
                ))}
                <SideRow
                  icon={<FolderPlus {...icon} />}
                  active={place.page === 'projects'}
                  onClick={() => go('projects')}
                  className={ROW}
                >
                  {projects.length ? 'All projects' : 'New project'}
                </SideRow>
              </section>
            )}
            <History row='h-9 rounded-[10px] px-2.5 text-[14px]' heading={HEADING} />
          </>
        )}
      </div>
      {account ? (
        <div className={cn('flex shrink-0 items-center gap-2', folded ? 'justify-center py-2.5' : 'p-1.5')}>
          <AccountMenu
            trigger={
              <button
                type='button'
                aria-label='Account'
                className={cn(
                  'flex min-w-0 cursor-pointer items-center gap-2.5 rounded-[10px] text-left hover:bg-(--hover)',
                  RING,
                  folded ? 'p-1' : 'flex-1 p-2'
                )}
              >
                <Avatar name={account.displayName} src={account.avatarUrl} size={26} />
                {!folded && (
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate leading-4.5'>{account.displayName}</span>
                    <span className='block text-xs text-(--soft)'>{plan.name}</span>
                  </span>
                )}
              </button>
            }
          />
          {!folded && plan.monthlyCents === 0 && (
            <Outline
              className='h-8! rounded-full! bg-(--box)! px-3! text-[13px]!'
              onClick={() => go('upgrade')}
            >
              Upgrade
            </Outline>
          )}
        </div>
      ) : (
        !folded && (
          <div className='grid gap-3 border-t border-(--line) p-4'>
            <p className='text-[13px] leading-5 text-(--soft)'>
              Log in to keep your chats, use projects and get higher limits.
            </p>
            <Main className='rounded-full!' onClick={() => go('login')}>
              Log in
            </Main>
          </div>
        )
      )}
    </>
  );
}
