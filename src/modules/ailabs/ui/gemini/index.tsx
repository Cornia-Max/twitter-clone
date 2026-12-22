import { ChatApp } from '../chat/shell';
import css from '../chat/look.module.css';
import { GeminiMark } from '../marks';
import { Composer } from './composer';
import { Head } from './head';
import { Home } from './home';
import { Side } from './side';
import type { SurfaceProps } from '@/contracts/module';
import type { Skin } from '../chat/app';

const Waiting = (): React.JSX.Element => (
  <span className={`${css.spin} inline-grid`}>
    <GeminiMark size={24} />
  </span>
);

const skin: Skin = {
  Side,
  Home,
  Head,
  Composer,
  Waiting,
  Mark: GeminiMark,
  guests: true,
  column: 'max-w-[760px]',
  answerText: 'text-[16px] leading-[27px]',
  bubble: 'rounded-3xl rounded-tr-md bg-(--bubble) px-5 py-3 text-(--bubble-ink)',
  words: { newChat: 'New chat', recents: 'Recent', newProject: 'New project' },
  menu: 'rounded-3xl! p-2!',
  menuItem: 'rounded-full! px-4!'
};

const Gemini = (props: SurfaceProps): React.JSX.Element => (
  <ChatApp {...props} productId='gemini' skin={skin} />
);
export default Gemini;
