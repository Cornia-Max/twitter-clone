import { ChatApp } from '../chat/shell';
import css from '../chat/look.module.css';
import { GrokMark } from '../marks';
import { Composer } from './composer';
import { Head } from './head';
import { Home } from './home';
import { Side } from './side';
import type { SurfaceProps } from '@/contracts/module';
import type { Skin } from '../chat/app';

const Waiting = (): React.JSX.Element => (
  <span className={`${css.pulse} inline-grid`}>
    <GrokMark size={22} />
  </span>
);

const skin: Skin = {
  Side,
  Home,
  Head,
  Composer,
  Waiting,
  Mark: GrokMark,
  guests: true,
  column: 'max-w-[764px]',
  answerText: 'text-[16px] leading-[26px]',
  bubble: 'rounded-[20px] border border-(--line) bg-(--bubble) px-4 py-2.5 text-(--bubble-ink)',
  words: { newChat: 'New chat', recents: 'History', newProject: 'New project' },
  menu: 'rounded-2xl!',
  menuItem: 'rounded-xl!'
};

const Grok = (props: SurfaceProps): React.JSX.Element => <ChatApp {...props} productId='grok' skin={skin} />;
export default Grok;
