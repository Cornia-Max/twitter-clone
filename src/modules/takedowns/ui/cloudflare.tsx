import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { BrandLogo } from '@/ui/brand-logo';
import { HOST_ONLY } from '../engine/houses';
import { Choice, Field, Form, Tick, useKnown, type Skin, type Values } from './form';
import { Go } from './link';
import { plain } from './route';
import { sendNotice } from './send';
import type { SurfaceProps } from '@/contracts/module';
import type { TakedownCase } from '@/contracts/takedowns';

const SKIN: Skin = {
  field: 'mb-6',
  label: 'mb-1.5 block text-sm leading-5 font-semibold',
  hint: 'mb-2 text-sm leading-5 text-[#595959] dark:text-[#b6b6b6]',
  input:
    'block h-9 w-full rounded-[5px] border border-[#8d8d8d] bg-white px-2.5 text-sm text-[#1d1d1d] outline-none focus:border-[#0051c3] focus:ring-2 focus:ring-[#0051c3]/30 dark:border-[#5e5e5e] dark:bg-[#1d1d1d] dark:text-[#e2e2e2]',
  area: 'h-auto resize-y py-2 leading-5',
  bad: 'border-[#b81d24] dark:border-[#fc574a]',
  error: 'mt-1.5 text-sm text-[#b81d24] dark:text-[#fc574a]',
  option: 'flex items-start gap-2.5 py-1 text-sm leading-5',
  box: 'mt-0.5 size-4 shrink-0 accent-[#0051c3]',
  optional: ' (optional)'
};
const LINK = 'text-[#0051c3] underline dark:text-[#82b6ff]';

const KINDS: [string, string, string][] = [
  [
    'dmca',
    'Copyright infringement & DMCA violations',
    'You own the copyright of content on a website that uses Cloudflare, or act for the owner.'
  ],
  ['trademark', 'Trademark infringement', 'A website that uses Cloudflare uses your registered trademark.']
];

/** Same as in Cloudflare's own form: all addresses in one report belong to one website. */
const oneSite = (urls: string): boolean =>
  new Set(urls.split('\n').map((url) => /^https?:\/\/([^/\s]+)/i.exec(url.trim())?.[1] ?? '')).size <= 1;

/** abuse.cloudflare.com */
export default function CloudflareAbuse({ path, navigate }: SurfaceProps): React.JSX.Element {
  const [sent, setSent] = useState<TakedownCase>();
  const known = useKnown('cloudflare');
  const page = plain(path).slice(1);
  const kind = KINDS.find(([id]) => id === page);
  const mark = page === 'trademark';
  const send = (values: Values): Values | undefined => {
    if (values.email !== values.email2) return { email2: 'The email addresses do not match.' };
    if (!oneSite((values.urls ?? '').trim()))
      return { urls: 'All URLs have to be on the same hostname. Send one report for each website.' };
    if (values.signature?.trim() !== values.name?.trim())
      return { signature: 'The signature has to be the same as your full name.' };
    const result = sendNotice(
      'cloudflare',
      {
        ...values,
        address: [values.street, values.city, values.state, values.country].filter(Boolean).join(', '),
        perjury: values.agree,
        goodFaith: values.agree,
        remedy: values.host === 'host' ? HOST_ONLY : undefined,
        ...(mark && { work: values.mark })
      },
      mark ? 'trademark' : 'copyright'
    );
    if (result.case) setSent(result.case);
    return result.problems;
  };
  return (
    <div className='@container h-full overflow-x-hidden overflow-y-auto bg-white font-sans text-[#1d1d1d] dark:bg-[#1d1d1d] dark:text-[#e2e2e2] dark:[color-scheme:dark]'>
      <header className='flex h-14 items-center gap-3 border-b border-[#d9d9d9] px-4 @3xl:px-8 dark:border-[#3b3b3b]'>
        <Go to='/' navigate={navigate} className='flex items-center gap-2 font-semibold'>
          <BrandLogo brand='cloudflare' size={32} />
          Cloudflare
        </Go>
        <span className='text-sm text-[#595959] dark:text-[#b6b6b6]'>Abuse reports</span>
      </header>
      <main className='mx-auto w-full max-w-[720px] px-4 pt-10 pb-24'>
        {sent ? (
          <>
            <h1 className='text-[28px] leading-9 font-semibold'>Your report has been submitted</h1>
            <p className='mt-4 text-sm leading-6'>
              The report ID is <span className='font-mono'>{sent.number}</span>. We sent a copy to{' '}
              {sent.claimant.email}. Depending on what you chose, your report is forwarded to the website
              owner and to the hosting provider, and we tell you who the hosting provider is.
            </p>
          </>
        ) : kind ? (
          <>
            <Go to='/' navigate={navigate} className={`text-sm ${LINK}`}>
              Report abuse
            </Go>
            <h1 className='mt-3 mb-3 text-[28px] leading-9 font-semibold'>{kind[1]}</h1>
            <p className='mb-8 text-sm leading-6'>
              Cloudflare offers network services such as a content delivery network and security. For most
              websites Cloudflare is not the hosting provider and cannot remove their content. We pass
              complete reports on to those who can. Reports may be sent to{' '}
              <Go to='https://lumendatabase.org/' className={LINK}>
                Lumen
              </Go>
              .
            </p>
            <Form
              skin={SKIN}
              initial={known}
              onSend={send}
              problem={(text) => (
                <p className='mb-5 rounded-[5px] border border-[#b81d24] bg-[#fdf0f0] px-3 py-2 text-sm text-[#8b1016] dark:bg-[#3b1213] dark:text-[#ffb3ad]'>
                  {text}
                </p>
              )}
              submit={
                <button
                  type='submit'
                  className='h-9 rounded-[5px] bg-[#0051c3] px-4 text-sm font-semibold text-white hover:bg-[#003e9b]'
                >
                  Submit
                </button>
              }
            >
              <div className='grid gap-x-5 @xl:grid-cols-2'>
                <Field name='name' label='Your full name' autoComplete='name' />
                <Field
                  name='behalfOf'
                  label={mark ? 'Trademark holder' : "Copyright holder's name"}
                  optional
                />
                <Field name='email' label='Your email address' type='email' autoComplete='email' />
                <Field name='email2' label='Confirm email address' type='email' />
                <Field name='title' label='Title' optional />
                <Field name='company' label='Company name' optional />
                <Field name='phone' label='Telephone' type='tel' autoComplete='tel' />
                <Field name='street' label='Street address' autoComplete='street-address' />
                <Field name='city' label='City' autoComplete='address-level2' />
                <Field name='state' label='State or province' />
                <Field name='country' label='Country' autoComplete='country-name' />
              </div>
              <Field
                name='urls'
                label='Infringing URLs'
                hint='Enter one URL per line. All of them have to be on the same hostname.'
                rows={3}
              />
              {mark ? (
                <>
                  <div className='grid gap-x-5 @xl:grid-cols-2'>
                    <Field name='mark' label='Trademark symbol' />
                    <Field name='registration' label='Trademark number' />
                    <Field name='office' label='Trademark office' />
                    <Field name='goods' label='Goods or services' />
                  </div>
                  <Field name='claim' label='Justification' rows={4} />
                </>
              ) : (
                <>
                  <Field
                    name='work'
                    label='Original work'
                    hint='What it is and where the authorized version can be seen.'
                    rows={3}
                  />
                  <Field name='workUrl' label='URL of the original work' type='url' optional />
                  <Field name='claim' label='Comments' rows={4} />
                </>
              )}
              <Choice
                name='host'
                label='Who should be notified?'
                options={[
                  ['both', "Forward my report to the website's hosting provider and owner"],
                  ['host', HOST_ONLY]
                ]}
              />
              <Tick name='agree'>
                {mark
                  ? 'I have a good faith belief that the use of the mark is not authorized by its owner, an agent, or the law, and the information in this report is accurate.'
                  : 'I understand that under 17 U.S.C. § 512(f) I am liable for damages if I knowingly misrepresent that material is infringing. I have a good faith belief that the use is not authorized by the owner, its agent, or the law. The information is accurate and, under penalty of perjury, I am authorized to act on behalf of the owner.'}
              </Tick>
              <Field name='signature' label='Digital signature' hint='Type your full name as above.' />
            </Form>
          </>
        ) : (
          <>
            <h1 className='text-[28px] leading-9 font-semibold'>Report abuse</h1>
            <p className='mt-3 mb-8 text-sm leading-6'>
              Choose what your report is about. Somebody on our Trust &amp; Safety team reads every complete
              report.
            </p>
            <ul className='divide-y divide-[#d9d9d9] rounded-[5px] border border-[#d9d9d9] dark:divide-[#3b3b3b] dark:border-[#3b3b3b]'>
              {KINDS.map(([id, label, text]) => (
                <li key={id}>
                  <Go
                    to={`/${id}`}
                    navigate={navigate}
                    className='flex items-center gap-3 px-4 py-4 hover:bg-[#f2f2f2] dark:hover:bg-[#2b2b2b]'
                  >
                    <span className='flex-1'>
                      <span className='block text-sm font-semibold'>{label}</span>
                      <span className='text-sm text-[#595959] dark:text-[#b6b6b6]'>{text}</span>
                    </span>
                    <ChevronRight className='size-4' />
                  </Go>
                </li>
              ))}
            </ul>
            <p className='mt-6 text-sm leading-6'>
              For everything else see{' '}
              <Go to='https://www.cloudflare.com/trust-hub/reporting-abuse/' className={LINK}>
                how Cloudflare handles abuse
              </Go>
              .
            </p>
          </>
        )}
      </main>
    </div>
  );
}
