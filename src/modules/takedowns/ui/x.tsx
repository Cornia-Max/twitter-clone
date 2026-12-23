import { useState } from 'react';
import cn from 'clsx';
import { ArrowRight, ChevronDown, Plus } from 'lucide-react';
import { useAccount } from '@/world/accounts';
import { BrandLogo } from '@/ui/brand-logo';
import { Choice, Field, Form, Tick, useKnown, When, type Skin, type Values } from './form';
import { Go } from './link';
import { plain } from './route';
import { removedHere, sendCounter, sendNotice, type Sent } from './send';
import type { SurfaceProps } from '@/contracts/module';
import type { ReactNode } from 'react';

const SKIN: Skin = {
  field: 'mb-6',
  label: 'mb-1.5 block text-[15px] leading-5 font-bold',
  hint: 'mb-2 text-sm leading-5 text-[#536471]',
  input:
    'block h-12 w-full rounded-sm border border-[#cfd9de] bg-white px-3 text-[17px] text-[#0f1419] outline-none placeholder:text-[#8b98a5] focus:border-[#1d9bf0] focus:ring-1 focus:ring-[#1d9bf0]',
  area: 'h-auto resize-y py-2.5 leading-6',
  bad: 'border-[#f4212e]',
  error: 'mt-1.5 text-sm text-[#f4212e]',
  option: 'flex items-start gap-3 py-2 text-[17px] leading-6',
  box: 'mt-[3px] size-[18px] shrink-0 accent-[#0f1419]',
  optional: ' (optional)'
};
const LAW = 'https://www.law.cornell.edu/uscode/text/17/512';
const POLICY = 'https://help.x.com/en/rules-and-policies/copyright-policy';
const LINK = 'text-[#1d9bf0] underline-offset-2 hover:underline';

const Submit = (
  <button
    type='submit'
    className='h-12 rounded-full bg-[#0f1419] px-8 text-[17px] font-bold text-white hover:bg-[#272c30]'
  >
    Submit
  </button>
);
const problem = (text: string): ReactNode => (
  <p className='mb-5 rounded-sm border-l-4 border-[#f4212e] bg-[#fef0f1] px-4 py-3'>{text}</p>
);

const Title = ({ children, lead }: { children: ReactNode; lead?: ReactNode }): React.JSX.Element => (
  <>
    <h1 className='mb-4 text-[31px] leading-9 font-extrabold @3xl:text-[42px] @3xl:leading-[50px]'>
      {children}
    </h1>
    {lead && <div className='mb-8 text-[17px] leading-6 text-[#536471]'>{lead}</div>}
  </>
);
const Part = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <h2 className='mt-10 mb-5 border-t border-[#eff3f4] pt-8 text-[23px] leading-7 font-extrabold'>
    {children}
  </h2>
);

function Contact({ about }: { about: string }): React.JSX.Element {
  return (
    <>
      <Part>Your contact information</Part>
      <p className='mb-6 text-[15px] leading-5 text-[#536471]'>{about}</p>
      <Field name='name' label='Full name' autoComplete='name' message='Enter your full name.' />
      <Field name='email' label='Email address' type='email' autoComplete='email' />
      <Field name='address' label='Street address, city, postal code and country' rows={3} />
      <Field name='phone' label='Phone number' type='tel' autoComplete='tel' />
    </>
  );
}

/** One field for each Post: a list of links in one box is what gets sent back. */
function Links({ what }: { what: string }): React.JSX.Element {
  const [more, setMore] = useState(0);
  return (
    <div className='mb-6'>
      <Field
        name='urls'
        className='mb-3'
        label={what}
        hint='Copy the link of the Post itself, for example https://x.com/username/status/1234567890. A link to a profile is not enough.'
        placeholder='https://x.com/'
        type='url'
      />
      {Array.from({ length: more }, (_, index) => (
        <Field
          key={index}
          optional
          name={`url${index}`}
          aria-label={`Link ${index + 2}`}
          className='mb-3'
          placeholder='https://x.com/'
          type='url'
        />
      ))}
      {more < 9 && (
        <button
          type='button'
          onClick={() => setMore(more + 1)}
          className={cn('flex items-center gap-1 text-[15px]', LINK)}
        >
          <Plus className='size-4' /> Add another link
        </button>
      )}
    </div>
  );
}
const withLinks = (values: Values): Values => ({
  ...values,
  urls: [values.urls, ...Array.from({ length: 9 }, (_, i) => values[`url${i}`])].filter(Boolean).join('\n')
});

interface PageProps {
  known: Values;
  done: (sent: Sent) => Values | undefined;
}

function Copyright({ known, done }: PageProps): React.JSX.Element {
  return (
    <>
      <Title
        lead={
          <>
            Use this form to report content that you believe infringes your copyright. Please think about
            whether the use may be a fair use before you send it. Under{' '}
            <Go to={LAW} className={LINK}>
              17 U.S.C. § 512(f)
            </Go>{' '}
            you may be liable for damages, including costs and attorneys&apos; fees, if you knowingly
            misrepresent that material is infringing.{' '}
            <Go to={POLICY} className={LINK}>
              Learn more about our copyright policy
            </Go>
          </>
        }
      >
        Report copyright infringement
      </Title>
      <Form
        skin={SKIN}
        initial={known}
        submit={Submit}
        problem={problem}
        onSend={(values) => done(sendNotice('x', withLinks(values)))}
      >
        <Choice
          name='relation'
          label='What is your relationship to the copyright holder?'
          options={[
            ['owner', 'I am the copyright holder'],
            ['agent', 'I am an authorized representative of the copyright holder']
          ]}
        />
        <When name='relation' is='agent'>
          <Field name='behalfOf' label='Name of the copyright holder' />
        </When>
        <Contact about='We provide a copy of your report, with your full name, email, street address and other information you include, to the person who posted the content. A copy may also be sent to Lumen, which publishes it without your personal contact information.' />
        <Part>Your work</Part>
        <Field
          name='work'
          label='Description of original work'
          hint='For example: a photo I took, a text I wrote, a song I recorded.'
          rows={4}
        />
        <Field name='workUrl' label='Link(s) to original work' type='url' optional />
        <Part>The infringing content</Part>
        <Links what='Link to the Post that contains the infringing content' />
        <Field name='claim' label='Description of infringement' rows={4} />
        <Part>Statements</Part>
        <Tick name='liable'>
          I understand that under 17 U.S.C. § 512(f), I may be liable for any damages, including costs and
          attorneys&apos; fees, if I knowingly materially misrepresent that reported material or activity is
          infringing.
        </Tick>
        <Tick name='goodFaith'>
          I have good faith belief that use of the material in the manner complained of is not authorized by
          the copyright owner, its agent, or the law.
        </Tick>
        <Tick name='perjury'>
          The information in this notification is accurate, and I state under penalty of perjury that I am
          authorized to act on behalf of the copyright owner.
        </Tick>
        <Field
          name='signature'
          label='Signature'
          hint='Typing your full name in this box will act as your digital signature.'
          message='Type your full name.'
        />
      </Form>
    </>
  );
}

function Counter({ known, done }: PageProps): React.JSX.Element {
  const removed = removedHere('x');
  return (
    <>
      <Title
        lead={
          <>
            If you believe that your content was removed by mistake or misidentification, you can send us a
            counter-notice. We forward it, with your contact information, to the person who sent the original
            notice. The content may be restored 10 to 14 business days later unless they show us that they
            asked a court for an order. If you are not sure, talk to a lawyer first.{' '}
            <Go to={LAW} className={LINK}>
              17 U.S.C. § 512(g)
            </Go>
          </>
        }
      >
        Send a counter-notice
      </Title>
      {!removed.length && (
        <p className='mb-8 rounded-sm bg-[#f7f9f9] px-4 py-3 text-[15px]'>
          No content of yours is withheld because of a copyright notice at the moment.
        </p>
      )}
      <Form
        skin={SKIN}
        initial={{ ...known, urls: removed[0]?.material.url }}
        submit={Submit}
        problem={problem}
        onSend={(values) => done(sendCounter('x', withLinks(values)))}
      >
        <Links what='Link to the content that was removed' />
        <Field name='reason' label='Why do you believe that this was a mistake?' rows={5} />
        <Contact about='The person who reported you receives everything you write here.' />
        <Part>Statements</Part>
        <Tick name='perjury'>
          I swear, under penalty of perjury, that I have a good faith belief that the material was removed or
          disabled as a result of mistake or misidentification of the material to be removed or disabled.
        </Tick>
        <Tick name='jurisdiction'>
          I consent to the jurisdiction of the Federal District Court for the judicial district in which my
          address is located, or, if my address is outside of the United States, for any judicial district in
          which X may be found, and I will accept service of process from the person who provided the original
          notification or their agent.
        </Tick>
        <Field
          name='signature'
          label='Signature'
          hint='Typing your full name in this box will act as your digital signature.'
          message='Type your full name.'
        />
      </Form>
    </>
  );
}

function Trademark({ known, done }: PageProps): React.JSX.Element {
  return (
    <>
      <Title
        lead={
          <>
            Use this form if somebody uses your registered trademark in a way that confuses people about who
            is behind an account or a Post. A mark in a review, in news, by a reseller or in a parody is
            usually allowed.
          </>
        }
      >
        Report trademark infringement
      </Title>
      <Form
        skin={SKIN}
        initial={known}
        submit={Submit}
        problem={problem}
        onSend={(values) => done(sendNotice('x', withLinks({ ...values, work: values.mark }), 'trademark'))}
      >
        <Links what='Link to the Post that uses your trademark' />
        <Field
          name='claim'
          label='How is the use likely to mislead or confuse people?'
          hint='Say what you ask for as well: a change, or the removal.'
          rows={4}
        />
        <Part>Your trademark</Part>
        <Field name='mark' label='Trademark word, symbol, etc.' />
        <Field name='registration' label='Trademark registration number' />
        <Field name='office' label='Trademark registration office' placeholder='USPTO' />
        <Field name='goods' label='Goods or services it is registered for' />
        <Contact about='We may pass your report on to the person it is about.' />
        <Part>Statements</Part>
        <Tick name='goodFaith'>
          I have a good faith belief that the use of the trademark described above is not authorized by the
          trademark owner, its agent, or the law, and I am authorized to act for the owner.
        </Tick>
        <Field name='signature' label='Signature' message='Type your full name.' />
      </Form>
    </>
  );
}

const TOPICS: [string, string, string][] = [
  [
    'I need to report possible copyright infringement',
    '/en/forms/ipi/dmca',
    'My work was posted without my permission.'
  ],
  [
    'I need to report possible trademark infringement',
    '/en/forms/ipi/trademark',
    'My registered mark is used in a confusing way.'
  ],
  [
    'My content was removed because of a copyright notice',
    '/en/forms/ipi/dmca/counter-notice',
    'I believe it was a mistake and want to send a counter-notice.'
  ]
];

function Done({ sent, counter }: { sent: Sent; counter: boolean }): React.JSX.Element {
  return (
    <>
      <Title>Thank you</Title>
      <p className='text-[17px] leading-7'>
        We received your {counter ? 'counter-notice' : 'report'}. The reference number is{' '}
        <strong>{sent.case?.number}</strong>.
      </p>
      <p className='mt-4 text-[17px] leading-7'>
        {counter
          ? 'We forward it to the person who sent the original notice. You will hear from us by email.'
          : 'We sent a confirmation to your email address and will write to you there. To add something, reply to that email.'}
      </p>
      <Go to='https://x.com/home' className={cn('mt-8 inline-block text-[17px]', LINK)}>
        Back to X
      </Go>
    </>
  );
}

const NAV: [string, string][] = [
  ['Using X', '/en/using-x'],
  ['Managing your account', '/en/managing-your-account'],
  ['Safety and security', '/en/safety-and-security'],
  ['Rules and policies', '/en/rules-and-policies']
];

/** The intellectual property forms of the X Help Center, under help.x.com/en/forms/ipi. */
export default function XForms({ path, navigate }: SurfaceProps): React.JSX.Element {
  const [sent, setSent] = useState<Sent>();
  const [open, setOpen] = useState(false);
  const known = useKnown('x');
  const me = useAccount('x');
  const page = plain(path)
    .replace(/^\/forms/, '/en/forms')
    .replace(/forms\/(dmca|trademark)$/, 'forms/ipi/$1');
  const done = (result: Sent): Values | undefined => {
    if (result.case) setSent(result);
    return result.problems;
  };
  const go = (to: string): void => navigate(to);
  return (
    <div className='@container light flex h-full flex-col overflow-x-hidden overflow-y-auto bg-white font-chirp text-[#0f1419]'>
      <header className='sticky top-0 z-10 shrink-0 border-b border-[#eff3f4] bg-white'>
        <div className='mx-auto flex h-16 max-w-[1200px] items-center gap-6 px-4 @3xl:px-8'>
          <Go to='/en' navigate={go} className='flex items-center gap-3 text-[17px] font-bold'>
            <BrandLogo brand='x' size={24} mono />
            Help Center
          </Go>
          <nav className='ml-auto hidden gap-6 text-[15px] @4xl:flex'>
            {NAV.map(([label, to]) => (
              <Go key={to} to={to} navigate={go} className='hover:underline'>
                {label}
              </Go>
            ))}
          </nav>
          <button
            type='button'
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className='ml-auto flex items-center gap-1 text-[15px] font-bold @4xl:hidden'
          >
            Menu <ChevronDown className={cn('size-4', open && 'rotate-180')} />
          </button>
          {me && <span className='hidden text-[15px] text-[#536471] @3xl:block'>@{me.username}</span>}
        </div>
        {open && (
          <nav className='flex flex-col border-t border-[#eff3f4] px-4 py-2 @4xl:hidden'>
            {NAV.map(([label, to]) => (
              <Go key={to} to={to} navigate={go} className='py-2.5 text-[17px]'>
                {label}
              </Go>
            ))}
          </nav>
        )}
      </header>
      <main className='mx-auto w-full max-w-[680px] flex-1 shrink-0 px-4 pt-10 pb-20 @3xl:pt-16'>
        {page !== '/en/forms/ipi' && !sent && (
          <Go to='/en/forms/ipi' navigate={go} className={cn('mb-6 inline-block text-[15px]', LINK)}>
            Intellectual property issues
          </Go>
        )}
        {sent ? (
          <Done sent={sent} counter={page.endsWith('counter-notice')} />
        ) : page.endsWith('/counter-notice') ? (
          <Counter known={known} done={done} />
        ) : page.endsWith('/dmca') ? (
          <Copyright known={known} done={done} />
        ) : page.endsWith('/trademark') ? (
          <Trademark known={known} done={done} />
        ) : (
          <>
            <Title lead='Tell us what it is about, and we show you the right form.'>
              Report an intellectual property issue
            </Title>
            <ul className='border-t border-[#eff3f4]'>
              {TOPICS.map(([label, to, text]) => (
                <li key={to} className='border-b border-[#eff3f4]'>
                  <Go to={to} navigate={go} className='flex items-center gap-4 py-5 hover:bg-[#f7f9f9]'>
                    <span className='flex-1'>
                      <span className='block text-[17px] leading-6 font-bold'>{label}</span>
                      <span className='text-[15px] leading-5 text-[#536471]'>{text}</span>
                    </span>
                    <ArrowRight className='size-5 shrink-0' />
                  </Go>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
      <footer className='shrink-0 bg-black px-4 py-10 text-sm text-white @3xl:px-8'>
        <div className='mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-6 gap-y-3'>
          <BrandLogo brand='x' size={20} mono />
          {[
            ['Terms of Service', 'https://x.com/en/tos'],
            ['Privacy Policy', 'https://x.com/en/privacy'],
            ['Copyright policy', POLICY]
          ].map(([label, to]) => (
            <Go key={to} to={to} className='hover:underline'>
              {label}
            </Go>
          ))}
        </div>
      </footer>
    </div>
  );
}
