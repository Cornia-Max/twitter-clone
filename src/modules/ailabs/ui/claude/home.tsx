import { useState } from 'react';
import cn from 'clsx';
import { Code, GraduationCap, Coffee, PenLine, Sparkle, X } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { startChat } from '../../engine/chat/send';
import { useApp } from '../chat/app';
import { Disclaimer } from '../chat/conversation';
import { LimitLine } from '../chat/limit-line';
import { News } from '../chat/news';
import { usePlan } from '../chat/money';
import { TextLink } from '../chat/kit';
import { ClaudeMark } from '../marks';
import { Composer } from './composer';

const greeting = (name: string): string => {
  const hour = new Date(clock.now()).getHours();
  if (hour < 5 || hour >= 23) return 'Hello, night owl';
  return `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}${name && `, ${name}`}`;
};

const IDEAS = [
  {
    name: 'Write',
    Icon: PenLine,
    ideas: [
      'Help me write a short speech for a colleague who is leaving',
      'Turn my rough notes into a clear project update',
      'Edit a cover letter so that it sounds like me'
    ]
  },
  {
    name: 'Learn',
    Icon: GraduationCap,
    ideas: [
      'Explain how transformers work, from attention to a full model',
      'Quiz me on the history of computing',
      'Teach me to read a balance sheet with an example'
    ]
  },
  {
    name: 'Code',
    Icon: Code,
    ideas: [
      'Build a small web page with a pomodoro timer',
      'Review a Python function for bugs with me',
      'Draw the architecture of a chat app as an SVG diagram'
    ]
  },
  {
    name: 'Life stuff',
    Icon: Coffee,
    ideas: [
      'Plan a week of simple dinners with a shopping list',
      'Help me prepare a difficult conversation with my landlord',
      'Suggest a weekend trip that is easy by train'
    ]
  },
  {
    name: "Claude's choice",
    Icon: Sparkle,
    ideas: [
      'Make an interactive page about something that surprises most people',
      'Write a short story that ends with a phone call',
      'Show me a mathematical idea with a picture'
    ]
  }
];

export function Home(): React.JSX.Element {
  const { account, desk, place, go, welcome } = useApp();
  const { plan } = usePlan();
  const [topic, setTopic] = useState<string | null>(null);
  const temporary = place.page === 'home' && place.temporary;
  const first = desk.prefs.nickname || account?.displayName.split(' ')[0] || '';
  const open = IDEAS.find(({ name }) => name === topic);
  return (
    <div className='thin-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-3 @3xl/app:px-6'>
      <div className='mx-auto flex w-full max-w-[740px] flex-1 flex-col @3xl/app:block @3xl/app:flex-none @3xl/app:pt-[15%]'>
        <div className='grid flex-1 content-center justify-items-center pt-20 pb-6 @3xl/app:pt-0 @3xl/app:pb-7'>
          <News />
          {plan.monthlyCents === 0 && !temporary && (
            <p className='mb-5 hidden rounded-lg bg-(--hover) px-3 py-1 text-[13px] text-(--soft) @3xl/app:block'>
              Free plan ·{' '}
              <TextLink className='text-(--ink)! underline underline-offset-2' onClick={() => go('upgrade')}>
                Upgrade
              </TextLink>
            </p>
          )}
          <h1 className='flex flex-col items-center gap-3 text-center font-(family-name:--serif) text-[30px] leading-9 tracking-[-0.02em] text-balance @3xl/app:flex-row @3xl/app:text-[36px] @3xl/app:leading-11'>
            <ClaudeMark size={34} />
            {temporary ? "You're incognito" : welcome || greeting(first)}
          </h1>
          {temporary && (
            <p className='mt-3 text-center text-(--soft)'>
              This chat is not saved, and it is gone when you leave it.
            </p>
          )}
        </div>
        <div className='pb-2'>
          <LimitLine />
          <Composer autoFocus />
          <div className='@3xl/app:hidden'>
            <Disclaimer />
          </div>
        </div>
        {!temporary && (
          <div className='hidden pt-3 pb-8 @3xl/app:block'>
            {open ? (
              <div className='rounded-2xl border border-(--line) bg-(--box) p-2'>
                <p className='flex items-center gap-2 px-3 py-1.5 text-[13px] text-(--soft)'>
                  <open.Icon size={15} strokeWidth={1.6} /> <span className='flex-1'>{open.name}</span>
                  <button
                    type='button'
                    aria-label='Close ideas'
                    onClick={() => setTopic(null)}
                    className='cursor-pointer rounded p-1 hover:bg-(--hover)'
                  >
                    <X size={15} />
                  </button>
                </p>
                {open.ideas.map((idea) => (
                  <button
                    key={idea}
                    type='button'
                    onClick={() =>
                      go(
                        'chat',
                        startChat('claude', { text: idea, files: [] }, { modelId: desk.prefs.modelId })
                      )
                    }
                    className='block w-full cursor-pointer rounded-lg px-3 py-2.5 text-left text-[15px] hover:bg-(--hover)'
                  >
                    {idea}
                  </button>
                ))}
              </div>
            ) : (
              <div className='flex flex-wrap justify-center gap-2'>
                {IDEAS.map(({ name, Icon }) => (
                  <button
                    key={name}
                    type='button'
                    onClick={() => setTopic(name)}
                    className={cn(
                      'flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-(--line) px-2.5 text-[14px] text-(--soft) hover:bg-(--hover) hover:text-(--ink)'
                    )}
                  >
                    <Icon size={15} strokeWidth={1.6} /> {name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
