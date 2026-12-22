import { useState } from 'react';
import { useAccount } from '@/world/accounts';
import { Choice, Field, Form, Tick, useKnown, When, type Skin, type Values } from '../form';
import { Go } from '../link';
import { plain } from '../route';
import { removedHere, sendCounter, sendNotice } from '../send';
import { BUTTON, Frame, LINE, LINK, MUTED } from './frame';
import type { SurfaceProps } from '@/contracts/module';
import type { TakedownCase } from '@/contracts/takedowns';
import type { ReactNode } from 'react';

const SKIN: Skin = {
  field: 'mb-6',
  label: 'mb-1.5 block font-semibold',
  hint: 'mb-1.5 text-xs leading-[18px] text-[#59636e] dark:text-[#9198a1]',
  input:
    'block h-8 w-full rounded-md border border-[#d1d9e0] bg-white px-3 text-sm outline-none focus:border-[#0969da] focus:ring-1 focus:ring-[#0969da] dark:border-[#3d444d] dark:bg-[#0d1117] dark:focus:border-[#1f6feb]',
  area: 'h-auto resize-y py-[5px]',
  bad: 'border-[#cf222e] dark:border-[#f85149]',
  error: 'mt-1 text-xs font-semibold text-[#cf222e] dark:text-[#f85149]',
  option: 'flex items-start gap-2 py-1',
  box: 'mt-1 size-[13px] shrink-0 accent-[#0969da]',
  optional: ' (optional)'
};
const GUIDE =
  'https://docs.github.com/en/site-policy/content-removal-policies/guide-to-submitting-a-dmca-takedown-notice';
const COUNTER_GUIDE =
  'https://docs.github.com/en/site-policy/content-removal-policies/guide-to-submitting-a-dmca-counter-notice';

const problem = (text: string): ReactNode => (
  <p className='mb-4 rounded-md border border-[#ff818266] bg-[#ffebe9] px-4 py-3 dark:border-[#f8514966] dark:bg-[#f851491a]'>
    {text}
  </p>
);
const Submit = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <button
    type='submit'
    className='h-8 rounded-md border border-black/15 bg-[#1f883d] px-3 font-medium text-white hover:bg-[#1c8139] dark:bg-[#238636] dark:hover:bg-[#29903b]'
  >
    {children}
  </button>
);
const yesNo: [string, string][] = [
  ['yes', 'Yes'],
  ['no', 'No']
];

interface PageProps {
  known: Values;
  done: (item: TakedownCase) => void;
}

function Notice({ known, done }: PageProps): React.JSX.Element {
  return (
    <Form
      skin={SKIN}
      initial={known}
      problem={problem}
      submit={<Submit>Submit DMCA takedown notice</Submit>}
      onSend={(values) => {
        if (values.owner === 'no')
          return {
            owner: 'Only the copyright holder or somebody who is authorized by them can send a notice.'
          };
        const licence =
          values.licensed === 'yes' ? `The work is under an open source license: ${values.licence}. ` : '';
        const access =
          values.measures === 'yes' ? ` Technological measures that control access: ${values.access}` : '';
        const sent = sendNotice('github', {
          ...values,
          claim: `${licence}${values.claim}${access}`,
          files: values.scope === 'files' ? values.files : ''
        });
        if (sent.case) done(sent.case);
        return sent.problems;
      }}
    >
      <Choice
        name='owner'
        label="Are you the copyright holder or authorized to act on the copyright owner's behalf?"
        hint="If you are submitting this notice on behalf of a company, please be sure to use an email address on the company's domain."
        options={yesNo}
      />
      <Field name='behalfOf' label='On whose behalf, if it is not your own work?' optional />
      <Field
        name='work'
        label='Please provide a detailed description of the original copyrighted work that has allegedly been infringed.'
        rows={4}
      />
      <Field
        name='workUrl'
        label='If the original work referenced above is available online, please provide a URL.'
        type='url'
        optional
      />
      <Field
        name='urls'
        label='What repository or files are infringing? Please provide the full URL.'
        placeholder='https://github.com/owner/repository'
      />
      <Choice
        name='scope'
        label='Is the entire repository infringing, or only specific files?'
        hint='We ask that a DMCA takedown notice list every specific file in the repository that is infringing, unless the entire contents of the repository are infringing on your copyright.'
        options={[
          ['all', 'The entire repository is infringing'],
          ['files', 'Specific files within the repository are infringing']
        ]}
      />
      <When name='scope' is='files'>
        <Field name='files' label='Infringing files, one per line' rows={4} />
      </When>
      <Choice name='licensed' label='Is the work licensed under an open source license?' options={yesNo} />
      <When name='licensed' is='yes'>
        <Field name='licence' label='Which license?' />
      </When>
      <Field
        name='claim'
        label='Describe how the content infringes and, if there is a license, how it is violated.'
        rows={5}
      />
      <Choice
        name='measures'
        label='Do you have any technological measures in place to control access to your copyrighted content?'
        options={yesNo}
      />
      <When name='measures' is='yes'>
        <Field name='access' label='Which ones, and how does the project circumvent them?' rows={3} />
      </When>
      <Field
        name='remedy'
        label='What would be the best solution for the alleged infringement? Are there specific changes the other person can make other than removal?'
        rows={3}
      />
      <Tick name='goodFaith'>
        I have a good faith belief that use of the copyrighted materials described above on the infringing web
        pages is not authorized by the copyright owner, or its agent, or the law.
      </Tick>
      <Tick name='fairUse'>
        I have taken{' '}
        <Go to='https://www.lumendatabase.org/topics/22' className={LINK}>
          fair use
        </Go>{' '}
        into consideration.
      </Tick>
      <Tick name='perjury'>
        I swear, under penalty of perjury, that the information in this notification is accurate and that I am
        the copyright owner, or am authorized to act on behalf of the owner, of an exclusive right that is
        allegedly infringed.
      </Tick>
      <Tick name='guide'>
        I have read and understand GitHub&apos;s{' '}
        <Go to={GUIDE} className={LINK}>
          Guide to Submitting a DMCA Takedown Notice
        </Go>
        .
      </Tick>
      <Field name='name' label='Name' autoComplete='name' />
      <Field name='email' label='Email' type='email' autoComplete='email' />
      <Field name='address' label='Physical address' rows={2} autoComplete='street-address' />
      <Field name='phone' label='Telephone number' type='tel' autoComplete='tel' />
      <Field name='signature' label='Please type your full name for your signature.' />
    </Form>
  );
}

function Counter({ known, done }: PageProps): React.JSX.Element {
  return (
    <Form
      skin={SKIN}
      initial={known}
      problem={problem}
      submit={<Submit>Submit DMCA counter notice</Submit>}
      onSend={(values) => {
        if (values.owner === 'no')
          return { owner: 'Only the owner of the content or somebody they authorized can dispute a notice.' };
        if (values.want === 'changes')
          return {
            want: 'To make changes, reply to our email about the notice. A counter notice disputes it.'
          };
        const sent = sendCounter('github', values);
        if (sent.case) done(sent.case);
        return sent.problems;
      }}
    >
      <Choice
        name='owner'
        label="Are you the owner of the content that has been disabled, or authorized to act on the owner's behalf?"
        options={yesNo}
      />
      <Field
        name='urls'
        label="What files were taken down? Please provide URLs for each file, or if the entire repository, the repository's URL."
        rows={2}
      />
      <Choice
        name='want'
        label='Do you want to make changes to your repository or do you want to dispute the notice?'
        options={[
          ['changes', 'Make changes'],
          ['dispute', 'Dispute the notice']
        ]}
      />
      <Field
        name='reason'
        label='Is there anything else you think we should know about why you believe the material was removed as a result of a mistake?'
        rows={5}
      />
      <Tick name='perjury'>
        I swear, under penalty of perjury, that I have a good-faith belief that the material was removed or
        disabled as a result of a mistake or misidentification of the material to be removed or disabled.
      </Tick>
      <Tick name='jurisdiction'>
        I consent to the jurisdiction of Federal District Court for the judicial district in which my address
        is located (if in the United States, otherwise the Northern District of California where GitHub is
        located), and I will accept service of process from the person who provided the DMCA notification or
        an agent of such person.
      </Tick>
      <Tick name='guide'>
        I have read and understand GitHub&apos;s{' '}
        <Go to={COUNTER_GUIDE} className={LINK}>
          Guide to Submitting a DMCA Counter Notice
        </Go>
        .
      </Tick>
      <Field name='name' label='Name' autoComplete='name' />
      <Field name='email' label='Email' type='email' autoComplete='email' />
      <Field name='address' label='Physical address' rows={2} autoComplete='street-address' />
      <Field name='phone' label='Telephone number' type='tel' autoComplete='tel' />
      <Field name='signature' label='Please type your full legal name below to sign this request.' />
    </Form>
  );
}

/** github.com/contact/dmca and github.com/contact/dmca-counter-notice. Both ask for a login first. */
export default function GitHubForms({ path, navigate }: SurfaceProps): React.JSX.Element {
  const [sent, setSent] = useState<TakedownCase>();
  const me = useAccount('github');
  const known = useKnown('github');
  const isCounter = plain(path).endsWith('counter-notice');
  const removed = removedHere('github')[0];
  return (
    <Frame navigate={navigate} crumb={<span className='font-semibold'>Contact GitHub</span>}>
      <main className='mx-auto w-full max-w-[768px] px-4 pt-8 pb-20'>
        {sent ? (
          <div className={`rounded-md border p-6 ${LINE}`}>
            <h1 className='text-xl font-semibold'>
              Thanks, we have received your {isCounter ? 'counter notice' : 'notice'}
            </h1>
            <p className='mt-3'>
              Reference {sent.number}.{' '}
              {isCounter
                ? 'We forward it to the person who sent the notice. If they do not tell us within 10 to 14 business days that they started a legal action, the content is enabled again.'
                : 'Someone reads it and writes to your email address. If only some files are concerned, the owner first has about one business day to make changes.'}
            </p>
            <p className={`mt-3 ${MUTED}`}>
              We publish the {isCounter ? 'counter notices' : 'notices'} we act on, without personal
              information, in{' '}
              <Go to='/github/dmca' navigate={navigate} className={LINK}>
                github/dmca
              </Go>
              .
            </p>
          </div>
        ) : (
          <>
            <h1 className={`mb-4 border-b pb-3 text-2xl ${LINE}`}>
              {isCounter ? 'DMCA counter notice' : 'Copyright claims (DMCA)'}
            </h1>
            <p className='mb-3'>
              {isCounter
                ? 'Use this form if GitHub disabled your content because of a DMCA takedown notice and you believe that it was a mistake. The person who sent the notice receives your counter notice with your contact information.'
                : 'Use this form to report content on GitHub that you believe infringes your copyright. Before you send it, please contact the owner of the content directly: many problems are solved that way.'}
            </p>
            <p className={`mb-6 border-b pb-6 ${LINE}`}>
              Whoever knowingly misrepresents that material is infringing, or that it was removed by mistake,
              may be liable for damages (
              <Go to='https://www.law.cornell.edu/uscode/text/17/512' className={LINK}>
                17 U.S.C. § 512(f)
              </Go>
              ). If you are not sure about your rights, ask a lawyer.
            </p>
            {!me ? (
              <div className={`rounded-md border p-6 text-center ${LINE}`}>
                <p className='mb-4'>
                  You need a GitHub account to use this form. You can also write to copyright@github.com.
                </p>
                <Go
                  to={`/login?return_to=${encodeURIComponent(path)}`}
                  navigate={navigate}
                  className={BUTTON}
                >
                  Sign in to GitHub
                </Go>
              </div>
            ) : isCounter ? (
              <Counter known={{ ...known, urls: removed?.material.url }} done={setSent} />
            ) : (
              <Notice known={known} done={setSent} />
            )}
          </>
        )}
      </main>
    </Frame>
  );
}
