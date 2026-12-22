import { ChatApp } from '../chat/shell';
import css from '../chat/look.module.css';
import { OpenAiMark } from '../marks';
import { Composer } from './composer';
import { Head } from './head';
import { Home } from './home';
import { Side } from './side';
import type { SurfaceProps } from '@/contracts/module';
import type { Skin } from '../chat/app';

const Waiting = (): React.JSX.Element => (
  <span className={`${css.pulse} my-1.5 ml-1 inline-block size-3 rounded-full bg-(--ink)`} />
);

const skin: Skin = {
  Side,
  Home,
  Head,
  Composer,
  Waiting,
  Mark: OpenAiMark,
  guests: true,
  column: 'max-w-[768px]',
  answerText: 'text-[16px] leading-[26px]',
  bubble: 'rounded-[22px] bg-(--bubble) px-4 py-2.5 text-(--bubble-ink)',
  words: { newChat: 'New chat', recents: 'Recents', newProject: 'New project' },
  menu: 'rounded-2xl!',
  menuItem: 'rounded-[10px]!'
};

const ChatGpt = (props: SurfaceProps): React.JSX.Element => (
  <ChatApp {...props} productId='chatgpt' skin={skin} />
);
export default ChatGpt;
