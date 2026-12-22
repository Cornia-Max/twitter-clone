import { ChatApp } from '../chat/shell';
import { ClaudeMark } from '../marks';
import css from '../chat/look.module.css';
import { Composer } from './composer';
import { Head } from './head';
import { Home } from './home';
import { Side } from './side';
import type { SurfaceProps } from '@/contracts/module';
import type { Skin } from '../chat/app';

const Waiting = (): React.JSX.Element => (
  <span className={`${css.spin} inline-grid`}>
    <ClaudeMark size={26} />
  </span>
);

const skin: Skin = {
  Side,
  Home,
  Head,
  Composer,
  Waiting,
  Mark: ClaudeMark,
  guests: false,
  column: 'max-w-[740px]',
  answerText: 'text-[16px] leading-[26px] [&_li]:my-1',
  bubble: 'rounded-xl bg-(--bubble) px-4 py-2.5 text-(--bubble-ink)',
  words: { newChat: 'New chat', recents: 'Recents', newProject: 'New project' },
  menu: 'rounded-xl!',
  menuItem: 'rounded-lg!'
};

const Claude = (props: SurfaceProps): React.JSX.Element => (
  <ChatApp {...props} productId='claude' skin={skin} />
);
export default Claude;
