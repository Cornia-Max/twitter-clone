import cn from 'clsx';
import { openApp } from '@/os/api';
import { SUPPORT } from '../engine/messages';
import css from './gofundme.module.css';
import { Button, Go } from './kit';
import { Drawing, Icon } from './icons';
import { useSite } from './site';
import type { LargeIcon } from './icons';

const PAGES: Record<string, { title: string; icon: LargeIcon; parts: [string, string][] }> = {
  'how-it-works': {
    title: 'How GoFundMe works',
    icon: 'fast',
    parts: [
      [
        'Start your fundraiser',
        'Set a goal, tell your story, and add a photo. Your page is online as soon as you launch it.'
      ],
      [
        'Share it',
        'Hardly anybody finds a page by chance. Post the link, send it to people you know, and tell them why it matters to you.'
      ],
      [
        'Receive the money',
        'Set up a bank account. Once it is verified, you can transfer what has come in at any time. It arrives in two to five business days. You do not have to reach the goal.'
      ],
      [
        'Keep people posted',
        'Post updates and thank your donors. People who hear from you come back and tell others.'
      ]
    ]
  },
  pricing: {
    title: 'Pricing',
    icon: 'fees',
    parts: [
      [
        '0% platform fee for organizers',
        'Starting, running and ending a fundraiser costs nothing. GoFundMe lives on the tips donors add.'
      ],
      [
        'Payment processing: 2.9% + $0.30 per donation',
        'It is taken from each donation automatically. From $20 you receive $19.12, from $100 you receive $96.80, from $1,000 you receive $970.70.'
      ],
      ['Transfers are free', 'Sending the money to your bank costs nothing, however often you do it.']
    ]
  },
  guarantee: {
    title: 'GoFundMe Giving Guarantee',
    icon: 'guarantee',
    parts: [
      [
        'For donors',
        'If something is not right with a fundraiser, you can claim your money back for up to a year. When we remove a page for misuse, everybody is refunded without having to ask.'
      ],
      ['Changed your mind?', 'You can request a refund yourself within seven days, under “Your donations”.'],
      [
        'What we do not allow',
        'Lying about who you are, what the money is for or who gets it. We pause pages that people report, ask the organizer, and refund donors when the answers do not hold up.'
      ]
    ]
  },
  tips: {
    title: 'Fundraising tips',
    icon: 'checklist',
    parts: [
      [
        'Say exactly what the money is for',
        'A list with amounts convinces more people than a round number. Match your goal to it.'
      ],
      [
        'Show it is really you',
        'Use a photo of the real thing, and write the way you talk. Set up bank transfers early: verified organizers are trusted more.'
      ],
      [
        'Start with people who know you',
        'Strangers rarely give to a page with nothing on it. The first five donations usually come from friends and family.'
      ],
      [
        'Answer the question people are asking',
        'Why can’t you pay for this yourself? If the honest answer is that you could, think again before you ask.'
      ],
      ['Write an update every week', 'Say what you spent and what happened. Silence makes people wonder.']
    ]
  }
};

export function Help({ page }: { page: string }): React.JSX.Element {
  const { go } = useSite();
  const found = PAGES[page];
  const contact = (
    <div className='mt-10 rounded-3xl bg-[#f5f5f5] p-6'>
      <h2 className='text-[20px] leading-7 font-bold'>Still have a question?</h2>
      <p className='mt-1 text-[#6f6f6f]'>
        Write to our team. They can also look at a fundraiser or a transfer for you.
      </p>
      <Button
        className='mt-4'
        onClick={() =>
          openApp(
            'gmail',
            `/compose?to=${encodeURIComponent(SUPPORT)}&subject=${encodeURIComponent('Question about GoFundMe')}`
          )
        }
      >
        <Icon name='mail' size={16} /> Email support
      </Button>
    </div>
  );
  if (found)
    return (
      <article className='mx-auto max-w-[720px] px-5 pt-6 pb-10 @3xl:pt-10'>
        <Go to='/help' plain className='inline-flex items-center gap-1.5 text-[14px] hover:underline'>
          <Icon name='chevron-left' size={12} /> Help Center
        </Go>
        <Drawing name={found.icon} size={72} className='mt-6 text-[#274a34]' />
        <h1 className={cn(css.display, 'mt-3 mb-8 text-[44px] leading-[46px]')}>{found.title}</h1>
        <div className='space-y-7'>
          {found.parts.map(([title, text]) => (
            <section key={title}>
              <h2 className='text-[22px] leading-7 font-bold'>{title}</h2>
              <p className='mt-1.5 text-[18px] leading-7 text-[#424242]'>{text}</p>
            </section>
          ))}
        </div>
        {contact}
      </article>
    );
  return (
    <div className='mx-auto max-w-[860px] px-5 pt-6 pb-10 @3xl:pt-10'>
      <h1 className={cn(css.display, 'mb-7 text-[44px] leading-[46px]')}>How can we help?</h1>
      <div className='grid grid-cols-1 gap-3 @2xl:grid-cols-2'>
        {Object.entries(PAGES).map(([id, { title, icon }]) => (
          <button
            key={id}
            type='button'
            onClick={() => go(`/help/${id}`)}
            className='flex items-center gap-4 rounded-2xl bg-[#fafafa] p-5 text-left text-[18px] font-bold hover:bg-[#eefbdd]'
          >
            <Drawing name={icon} size={44} className='shrink-0 text-[#274a34]' /> {title}
          </button>
        ))}
      </div>
      {contact}
    </div>
  );
}
