import { useState } from 'react';
import { Check } from 'lucide-react';
import { useAccount } from '@/world/accounts';
import { BrandLogo } from '@/ui/brand-logo';
import { Choice, Field, Form, Tick, useKnown, When, type Skin, type Values } from './form';
import { Go } from './link';
import { plain, queryOf } from './route';
import { removedHere, sendCounter, sendNotice } from './send';
import type { SurfaceProps } from '@/contracts/module';
import type { TakedownCase } from '@/contracts/takedowns';
import type { ReactNode } from 'react';

const SKIN: Skin = {
  field: 'mb-3',
  label: 'mb-1 block text-[13px] leading-5 text-gray-600 dark:text-gray-400',
  hint: 'mb-1 text-[13px] text-gray-500',
  input:
    'block h-11 w-full rounded-md border-2 border-gray-200 bg-white px-3 text-base text-black shadow-xs outline-none placeholder:text-gray-400 focus:border-blue-300 focus:ring-3 focus:ring-blue-200/60 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-200 dark:focus:border-blue-700 dark:focus:ring-blue-900/50',
  area: 'h-auto resize-y py-2.5',
  bad: 'border-red-400 dark:border-red-700',
  error: 'mt-1 text-sm text-red-600 dark:text-red-400',
  option: 'flex items-start gap-2 py-1.5 leading-6 text-black dark:text-gray-200',
  box: 'mt-[5px] size-3.5 shrink-0 accent-blue-500',
  optional: ' (optional)'
};

const Section = ({ title, children }: { title: string; children: ReactNode }): React.JSX.Element => (
  <section className='mt-7'>
    <h2 className='mb-1 font-semibold text-black dark:text-gray-100'>{title}</h2>
    {children}
  </section>
);

const Contact = (): React.JSX.Element => (
  <Section title='Contact information'>
    <Field name='name' label='Name' autoComplete='name' />
    <Field name='email' label='Email address' type='email' autoComplete='email' />
    <Field name='phone' label='Phone number' type='tel' autoComplete='tel' />
    <Field name='address' label='Physical address' rows={3} autoComplete='street-address' />
  </Section>
);

const Submit = (
  <button
    type='submit'
    className='mt-9 h-[38px] rounded-lg border border-gray-200 bg-linear-to-b from-white to-gray-100 px-4 font-semibold text-gray-800 shadow-xs hover:shadow-none dark:border-gray-700 dark:from-gray-800 dark:to-gray-950 dark:text-gray-200'
  >
    Submit
  </button>
);
const problem = (text: string): ReactNode => (
  <p className='mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'>
    {text}
  </p>
);

const ISSUES: [string, string][] = [
  'Direct copy/reproduction',
  'Missing attribution required by license',
  'License violation (e.g. incompatible reuse terms)',
  'Third-party ToS violation',
  'Unauthorized derivative work',
  'Other (specify)'
].map((issue) => [issue, issue]);

function Takedown({ known, done }: { known: Values; done: (item: TakedownCase) => void }): React.JSX.Element {
  return (
    <Form
      skin={SKIN}
      initial={known}
      submit={Submit}
      problem={problem}
      onSend={(values) => {
        const sent = sendNotice('huggingface', {
          ...values,
          claim: `${values.issue}. ${values.more ?? ''}`.trim(),
          files: values.scope === 'parts' ? values.files : ''
        });
        if (sent.case) done(sent.case);
        return sent.problems;
      }}
    >
      <Contact />
      <Section title='Identification of the copyrighted work'>
        <Field
          name='work'
          rows={4}
          aria-label='Copyrighted work'
          placeholder='Describe the copyrighted work you believe has been infringed'
          className='mt-2'
        />
        <Field name='workUrl' label='URL or registration number' optional />
      </Section>
      <Section title='Identification of the allegedly infringing material'>
        <Field name='user' label='Hugging Face username or organization name associated with the content' />
        <Field name='urls' label='Link to the repository' placeholder='https://huggingface.co/…' />
        <Choice
          name='scope'
          options={[
            ['all', 'The entire repository infringes on my copyright'],
            ['parts', 'Specific file(s), commit(s) or component(s) infringe on my copyright']
          ]}
        />
        <When name='scope' is='parts'>
          <Field name='files' label='File(s), commit(s) or component(s), one per line' rows={3} />
        </When>
      </Section>
      <Section title='Issue type'>
        <Choice name='issue' options={ISSUES} />
        <Field name='more' label='Explain further' optional rows={4} />
      </Section>
      <Section title='Remedy sought'>
        <Field
          name='remedy'
          rows={4}
          label='What would resolve your claim? (e.g., delete specific files, add attribution, remove entire repo)'
        />
      </Section>
      <div className='mt-7'>
        <Tick name='guide'>
          I have read and understand Hugging Face&apos;s{' '}
          <Go to='https://huggingface.co/dmca-policy' className='underline'>
            Guide to Filing a DMCA Takedown Notice
          </Go>
          .
        </Tick>
        <Tick name='owner'>I am the copyright owner / I am authorized to act on behalf of the owner.</Tick>
        <Tick name='fairUse'>
          I have considered whether the use of the copyrighted material could constitute fair use, and I do
          not believe that it does.
        </Tick>
        <Tick name='goodFaith'>
          I have a good faith belief that use of the copyrighted material described above is not authorized by
          the copyright owner, its agent, or the law.
        </Tick>
        <Tick name='perjury'>
          I swear, under penalty of perjury, that the information in this notification is accurate and that I
          am the copyright owner, or am authorized to act on behalf of the owner, of an exclusive right that
          is allegedly infringed.
        </Tick>
      </div>
      <Section title='Electronic signature'>
        <Field name='signature' aria-label='Electronic signature' placeholder='Full name' className='mt-2' />
      </Section>
    </Form>
  );
}

function Counter({ known, done }: { known: Values; done: (item: TakedownCase) => void }): React.JSX.Element {
  return (
    <Form
      skin={SKIN}
      initial={known}
      submit={Submit}
      problem={problem}
      onSend={(values) => {
        const sent = sendCounter('huggingface', values);
        if (sent.case) done(sent.case);
        return sent.problems;
      }}
    >
      <Contact />
      <Section title='Identification of the removed content and its prior location'>
        <Field
          name='reason'
          rows={4}
          aria-label='Removed content'
          placeholder='Describe the content that was removed or disabled'
          className='mt-2'
        />
        <Field name='urls' label='URL where the content was located before it was disabled' />
      </Section>
      <div className='mt-7'>
        <Tick name='guide'>
          I have read and understand Hugging Face&apos;s{' '}
          <Go to='https://huggingface.co/dmca-policy' className='underline'>
            Guide to Filing a DMCA Counter Notice
          </Go>
          .
        </Tick>
        <Tick name='perjury'>
          I swear, under penalty of perjury, that I have a good-faith belief that the material was removed or
          disabled as a result of a mistake or misidentification of the material to be removed or disabled.
        </Tick>
        <Tick name='jurisdiction'>
          I consent to the jurisdiction of Federal District Court for the judicial district in which my
          address is located (if in the United States, otherwise the District of New York where Hugging Face
          is located), and I will accept service of process from the person who provided the DMCA notification
          or an agent of such person.
        </Tick>
      </div>
      <Section title='Electronic signature'>
        <Field name='signature' aria-label='Electronic signature' placeholder='Full name' className='mt-2' />
      </Section>
    </Form>
  );
}

const NAV: [string, string][] = [
  ['Models', '/models'],
  ['Datasets', '/datasets'],
  ['Spaces', '/spaces'],
  ['Docs', '/docs'],
  ['Pricing', '/pricing']
];

/** huggingface.co/private-report */
export default function PrivateReport({ path, navigate }: SurfaceProps): React.JSX.Element {
  const asked = queryOf(path).get('form');
  const [form, setForm] = useState(asked === 'counter' ? 'counter' : asked === 'takedown' ? 'takedown' : '');
  const [sent, setSent] = useState<{ item: TakedownCase; form: string }>();
  const account = useAccount('huggingface');
  const known = useKnown('huggingface');
  const removed = removedHere('huggingface')[0];
  const go = (to: string): void => navigate(to);
  return (
    <div
      data-path={plain(path)}
      className='@container flex h-full flex-col overflow-x-hidden overflow-y-auto bg-white font-source text-base text-black dark:bg-[#0b0f19] dark:text-gray-300 dark:[color-scheme:dark]'
    >
      <header className='flex h-16 shrink-0 items-center gap-6 border-b border-gray-100 px-4 dark:border-gray-800'>
        <Go to='/' navigate={go} className='flex items-center gap-2 text-lg font-bold'>
          <BrandLogo brand='huggingface' size={28} />
          Hugging Face
        </Go>
        <nav className='ml-auto hidden items-center gap-5 @3xl:flex'>
          {NAV.map(([label, to]) => (
            <Go key={to} to={to} navigate={go} className='hover:underline'>
              {label}
            </Go>
          ))}
        </nav>
        {account ? (
          <Go to={`/${account.username ?? ''}`} navigate={go} className='ml-auto font-semibold @3xl:ml-0'>
            {account.username}
          </Go>
        ) : (
          <Go
            to='/login'
            navigate={go}
            className='ml-auto rounded-full bg-gray-900 px-3 py-0.5 text-white @3xl:ml-0 dark:bg-gray-100 dark:text-black'
          >
            Log In
          </Go>
        )}
      </header>
      <main className='mx-auto w-full max-w-[768px] flex-1 px-4 py-10 @3xl:py-16'>
        <h1 className='mb-4 text-2xl font-bold'>Submit a private report</h1>
        {sent ? (
          <section className='rounded-xl border border-gray-200 p-6 dark:border-gray-800'>
            <p className='flex items-center gap-2 font-semibold'>
              <Check className='size-5 text-green-600' />
              Your {sent.form === 'counter' ? 'counter-notice' : 'report'} was submitted
            </p>
            <p className='mt-3 text-gray-600 dark:text-gray-400'>
              Reference {sent.item.number}. We wrote to the email address you gave. Please reply to that
              message if you want to add something.
              {sent.form === 'counter' &&
                ' We forward your counter-notice to the person who sent the original notice. The content comes back in 10 to 14 business days unless they show us that they went to court.'}
            </p>
            <button
              type='button'
              className='mt-4 underline'
              onClick={() => {
                setSent(undefined);
                setForm('');
              }}
            >
              Submit another report
            </button>
          </section>
        ) : (
          <>
            <p className='mb-4 text-gray-500 dark:text-gray-400'>
              This form is used to submit content reports privately to Hugging Face. Please select the form
              you are interested in:
            </p>
            {[
              ['takedown', 'DMCA Takedown'],
              ['counter', 'DMCA Counter-Notice']
            ].map(([value, label]) => (
              <label key={value} className={SKIN.option}>
                <input
                  type='radio'
                  name='form'
                  checked={form === value}
                  onChange={() => setForm(value)}
                  className={SKIN.box}
                />
                {label}
              </label>
            ))}
            {form === 'takedown' && (
              <Takedown key='takedown' known={known} done={(item) => setSent({ item, form })} />
            )}
            {form === 'counter' && (
              <Counter
                key='counter'
                known={{ ...known, urls: removed?.material.url }}
                done={(item) => setSent({ item, form })}
              />
            )}
          </>
        )}
      </main>
      <footer className='flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-gray-100 px-4 py-3 text-sm text-gray-500 dark:border-gray-800'>
        {[
          ['TOS', '/terms-of-service'],
          ['Privacy', '/privacy'],
          ['About', '/huggingface'],
          ['Models', '/models'],
          ['Datasets', '/datasets'],
          ['Spaces', '/spaces'],
          ['Pricing', '/pricing'],
          ['Docs', '/docs']
        ].map(([label, to]) => (
          <Go key={to} to={to} navigate={go} className='hover:underline'>
            {label}
          </Go>
        ))}
      </footer>
    </div>
  );
}
