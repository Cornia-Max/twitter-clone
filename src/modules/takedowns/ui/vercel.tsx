import { useState } from 'react';
import { BrandLogo } from '@/ui/brand-logo';
import { Field, Form, Pick, Tick, useKnown, When, type Skin, type Values } from './form';
import { Go } from './link';
import { queryOf } from './route';
import { sendNotice } from './send';
import type { SurfaceProps } from '@/contracts/module';
import type { TakedownCase } from '@/contracts/takedowns';

const SKIN: Skin = {
  field: 'mb-5',
  label: 'mb-2 block text-[13px] leading-4 text-[#666] dark:text-[#a1a1a1]',
  hint: 'mb-2 text-[13px] leading-5 text-[#666] dark:text-[#a1a1a1]',
  input:
    'block h-10 w-full rounded-md border border-[#eaeaea] bg-white px-3 text-sm text-[#171717] outline-none placeholder:text-[#8f8f8f] focus:border-[#8f8f8f] focus:ring-4 focus:ring-black/8 dark:border-[#2e2e2e] dark:bg-[#0a0a0a] dark:text-[#ededed] dark:focus:ring-white/15',
  area: 'h-auto resize-y py-2.5 leading-5',
  bad: 'border-[#e5484d] dark:border-[#e5484d]',
  error: 'mt-2 text-[13px] text-[#cb2a2f] dark:text-[#ff6166]',
  option: 'flex items-start gap-3 text-sm leading-5 text-[#4d4d4d] dark:text-[#a1a1a1]',
  box: 'mt-0.5 size-4 shrink-0 accent-[#171717] dark:accent-[#ededed]',
  optional: ' (optional)'
};

const TYPES: [string, string][] = [
  ['dmca', 'Copyright infringement (DMCA)'],
  ['trademark', 'Trademark violations']
];
const LINK = 'text-[#0068d6] hover:underline dark:text-[#52a8ff]';

/** vercel.com/abuse */
export default function VercelAbuse({ path, navigate }: SurfaceProps): React.JSX.Element {
  const [sent, setSent] = useState<TakedownCase>();
  const known = useKnown('vercel');
  const asked = queryOf(path).get('abuseType') ?? '';
  const send = (values: Values): Values | undefined => {
    const mark = values.type === 'trademark';
    const result = sendNotice(
      'vercel',
      { ...values, ...(mark && { work: values.mark }) },
      mark ? 'trademark' : 'copyright'
    );
    if (result.case) setSent(result.case);
    return result.problems;
  };
  return (
    <div className='@container h-full overflow-x-hidden overflow-y-auto bg-[#fafafa] font-sans text-[#171717] dark:bg-black dark:text-[#ededed] dark:[color-scheme:dark]'>
      <header className='flex h-16 items-center gap-6 border-b border-[#eaeaea] bg-white px-6 dark:border-[#1f1f1f] dark:bg-black'>
        <Go to='/' navigate={navigate} className='flex items-center gap-2 text-lg font-semibold'>
          <BrandLogo brand='vercel' size={20} mono />
          Vercel
        </Go>
        <nav className='ml-auto flex gap-5 text-sm text-[#666] dark:text-[#a1a1a1]'>
          <Go to='/help' navigate={navigate} className='hover:text-[#171717] dark:hover:text-white'>
            Help
          </Go>
          <Go
            to='/legal/dmca-policy'
            navigate={navigate}
            className='hover:text-[#171717] dark:hover:text-white'
          >
            DMCA Policy
          </Go>
        </nav>
      </header>
      <main className='mx-auto w-full max-w-[600px] px-6 pt-14 pb-24 @3xl:pt-20'>
        {sent ? (
          <div className='rounded-xl border border-[#eaeaea] bg-white p-8 dark:border-[#1f1f1f] dark:bg-[#0a0a0a]'>
            <h1 className='text-2xl font-semibold tracking-[-0.04em]'>Report submitted</h1>
            <p className='mt-3 text-sm leading-6 text-[#666] dark:text-[#a1a1a1]'>
              Thank you. The reference is <span className='font-mono'>{sent.number}</span>. We sent a
              confirmation to {sent.claimant.email} and will write to you there.
            </p>
          </div>
        ) : (
          <>
            <h1 className='text-[32px] leading-10 font-semibold tracking-[-0.04em] @3xl:text-[40px] @3xl:leading-[48px]'>
              Report abuse on Vercel
            </h1>
            <p className='mt-3 mb-10 text-base leading-6 text-[#666] dark:text-[#a1a1a1]'>
              Report illegal or malicious activity on a site deployed on Vercel.
            </p>
            <div className='rounded-xl border border-[#eaeaea] bg-white p-6 dark:border-[#1f1f1f] dark:bg-[#0a0a0a]'>
              <Form
                skin={SKIN}
                initial={{ ...known, type: TYPES.some(([id]) => id === asked) ? asked : '' }}
                onSend={send}
                problem={(text) => (
                  <p className='mb-5 rounded-md border border-[#ffcdce] bg-[#fff0f0] px-3 py-2.5 text-sm text-[#cb2a2f] dark:border-[#561414] dark:bg-[#2a1314] dark:text-[#ff6166]'>
                    {text}
                  </p>
                )}
                submit={
                  <>
                    <p className='mb-5 text-[13px] leading-5 text-[#666] dark:text-[#a1a1a1]'>
                      By clicking Submit Report, I acknowledge I have read Vercel&apos;s{' '}
                      <Go to='https://vercel.com/legal/privacy-policy' className={LINK}>
                        Privacy Notice
                      </Go>
                      , and I confirm that I have a bona fide belief the information and allegations contained
                      in this report are accurate and complete.
                    </p>
                    <button
                      type='submit'
                      className='h-10 w-full rounded-md bg-[#171717] text-sm font-medium text-white hover:bg-[#383838] dark:bg-[#ededed] dark:text-black dark:hover:bg-[#ccc]'
                    >
                      Submit report
                    </button>
                  </>
                }
              >
                <Field name='name' label='Full name' autoComplete='name' />
                <Field name='email' label='Email address' type='email' autoComplete='email' />
                <Pick name='type' label='Abuse type' placeholder='Select abuse type' options={TYPES} />
                <When name='type' is={['dmca', 'trademark']}>
                  <Field
                    name='urls'
                    label='URL of the infringing content'
                    hint='The full address on the site, one per line.'
                    placeholder='https://example.vercel.app/page'
                    rows={2}
                  />
                  <Field name='address' label='Physical address' rows={2} />
                  <Field name='phone' label='Phone number' type='tel' autoComplete='tel' />
                </When>
                <When name='type' is='dmca'>
                  <Field name='work' label='Description of the copyrighted work' rows={3} />
                  <Field name='workUrl' label='URL of the original work' type='url' optional />
                  <Field name='claim' label='How it infringes your copyright' rows={4} />
                  <Tick name='goodFaith'>
                    I have a good faith belief that the use is not authorized by the copyright owner, its
                    agent, or the law.
                  </Tick>
                  <Tick name='perjury'>
                    The information in this notice is accurate and, under penalty of perjury, I am the owner
                    or authorized to act on behalf of the owner of the exclusive right that is allegedly
                    infringed.
                  </Tick>
                </When>
                <When name='type' is='trademark'>
                  <Field name='mark' label='Trademark' />
                  <Field name='registration' label='Registration number' />
                  <Field name='office' label='Registration office' placeholder='USPTO' />
                  <Field name='goods' label='Goods or services it covers' />
                  <Field name='claim' label='How the site confuses people about who is behind it' rows={4} />
                  <Tick name='goodFaith'>
                    I have a good faith belief that the use is not authorized by the trademark owner, its
                    agent, or the law.
                  </Tick>
                </When>
                <When name='type' is={['dmca', 'trademark']}>
                  <Field name='signature' label='Electronic signature' placeholder='Full name' />
                </When>
              </Form>
            </div>
            <p className='mt-6 text-[13px] leading-5 text-[#666] dark:text-[#a1a1a1]'>
              Was your site blocked after a notice? Send your counter-notice to{' '}
              <Go to='mailto:dmca@vercel.com' className={LINK}>
                dmca@vercel.com
              </Go>
              . Our{' '}
              <Go to='/legal/dmca-policy' navigate={navigate} className={LINK}>
                DMCA policy
              </Go>{' '}
              says what it has to contain.
            </p>
          </>
        )}
      </main>
    </div>
  );
}
