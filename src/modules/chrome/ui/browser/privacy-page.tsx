import { useState } from 'react';
import { tryService } from '@/kernel/services';

const WHY: Record<string, (host: string) => string> = {
  'NET::ERR_CERT_DATE_INVALID': (host) =>
    `This server could not prove that it is ${host}; its security certificate has expired. This may be caused by a misconfiguration or an attacker intercepting your connection.`,
  'NET::ERR_CERT_AUTHORITY_INVALID': (host) =>
    `This server could not prove that it is ${host}; its security certificate is not trusted by your device’s operating system. This may be caused by a misconfiguration or an attacker intercepting your connection.`,
  'NET::ERR_CERT_COMMON_NAME_INVALID': (host) =>
    `This server could not prove that it is ${host}; its security certificate is from another name. This may be caused by a misconfiguration or an attacker intercepting your connection.`
};

/** Chrome's full-page warning for a certificate that does not fit, with the way round it. */
export function PrivacyPage({
  code,
  host,
  onReload,
  onBack
}: {
  code: string;
  host: string;
  onReload: () => void;
  onBack: () => void;
}): React.JSX.Element {
  const [more, setMore] = useState(false);
  return (
    <div
      data-page-title='Privacy error'
      className='flex h-full flex-col overflow-y-auto bg-white font-sans text-[#5f6368] dark:bg-[#202124] dark:text-[#9aa0a6]'
    >
      <div className='mx-auto flex w-full max-w-[600px] flex-1 flex-col px-6 pt-16 pb-6 @2xl:flex-none @2xl:px-0 @2xl:pt-[100px]'>
        <svg width='72' height='72' viewBox='0 0 72 72' aria-hidden>
          <path d='M36 6 70 65H2z' fill='#d93025' />
          <path d='M36 26v20M36 52v5' stroke='#fff' strokeWidth='6' />
        </svg>
        <h1 className='mt-9 text-[22.5px] leading-7 font-medium text-[#202124] @2xl:text-2xl dark:text-[#e8eaed]'>
          Your connection is not private
        </h1>
        <p className='mt-4 text-[14.25px] leading-6 @2xl:text-[15px]'>
          Attackers might be trying to steal your information from{' '}
          <strong className='font-semibold break-all'>{host}</strong> (for example, passwords, messages, or
          credit cards).
        </p>
        <p className='mt-4 text-xs leading-6'>{code}</p>
        {more && (
          <div className='mt-4 text-[14.25px] leading-6 @2xl:text-[15px]'>
            <p>{WHY[code]?.(host) ?? WHY['NET::ERR_CERT_AUTHORITY_INVALID'](host)}</p>
            <button
              className='mt-4 min-h-11 text-left underline'
              onClick={() => {
                tryService('web')?.proceedTo?.(host);
                onReload();
              }}
            >
              Proceed to {host} (unsafe)
            </button>
          </div>
        )}
        <div className='mt-auto flex flex-col-reverse gap-2 pt-8 @2xl:mt-10 @2xl:flex-row @2xl:justify-between @2xl:pt-0'>
          <button
            aria-expanded={more}
            onClick={() => setMore(!more)}
            className='h-12 rounded-full border border-[#dadce0] px-4 text-sm font-medium text-[#1a73e8] @2xl:h-8 @2xl:text-[13px] dark:border-[#5f6368] dark:text-[#8ab4f8]'
          >
            {more ? 'Hide advanced' : 'Advanced'}
          </button>
          <button
            onClick={onBack}
            className='h-12 rounded-full bg-[#1a73e8] px-4 text-sm font-medium text-white @2xl:h-8 @2xl:text-[13px] dark:bg-[#8ab4f8] dark:text-[#202124]'
          >
            Back to safety
          </button>
        </div>
      </div>
    </div>
  );
}
