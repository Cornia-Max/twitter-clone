import { BookOpen, CircleHelp } from 'lucide-react';
import { openUrl } from '@/os/api';
import { SupportChat } from '../../shared/chat';
import { usePlan } from '../engine/plan';
import { SUPPORT } from '../engine/support';
import { Card, PageTitle } from '../kit/surface';

export function SupportPage(): React.JSX.Element {
  const { plan } = usePlan();
  return (
    <>
      <PageTitle
        title='Support'
        text={
          plan === 'pro'
            ? 'Pro teams usually get an answer within a few hours.'
            : 'On the Hobby plan an answer can take a day.'
        }
      />
      <div className='mt-6 grid items-start gap-6 @4xl:grid-cols-[minmax(0,1fr)_300px]'>
        <Card className='overflow-hidden'>
          <SupportChat
            desk={SUPPORT}
            className='h-[520px]'
            empty='Describe what happens, what you expected, and name the project or domain.'
            placeholder='How can we help?'
            look={{
              mine: 'bg-(--primary) text-(--primary-ink)',
              theirs: 'bg-(--hover)',
              field:
                'rounded-md bg-(--card) shadow-[0_0_0_1px_var(--edge)] focus:shadow-[0_0_0_1px_var(--faint)] placeholder:text-(--faint)',
              send: 'rounded-md bg-(--primary) text-(--primary-ink)',
              note: 'text-(--muted)'
            }}
          />
        </Card>
        <div className='grid gap-3'>
          {[
            {
              icon: <BookOpen size={18} />,
              title: 'Documentation',
              text: 'Guides for every part of Vercel.',
              url: 'https://vercel.com/docs'
            },
            {
              icon: <CircleHelp size={18} />,
              title: 'Troubleshooting builds',
              text: 'What the usual build errors mean.',
              url: 'https://vercel.com/docs/deployments/troubleshoot-a-build'
            }
          ].map((link) => (
            <button
              key={link.title}
              type='button'
              onClick={() => openUrl(link.url)}
              className='flex gap-3 rounded-xl bg-(--card) p-4 text-left shadow-[0_0_0_1px_var(--edge)] hover:shadow-[0_0_0_1px_var(--faint)]'
            >
              <span className='text-(--muted)'>{link.icon}</span>
              <span>
                <span className='block font-medium'>{link.title}</span>
                <span className='text-(--muted)'>{link.text}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
