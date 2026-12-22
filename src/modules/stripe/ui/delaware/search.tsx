import { useEffect, useState } from 'react';
import { searchNames, searchNumber } from '../../registry/register';
import { A, parsePath, useNav } from '../kit/nav';
import type { ReactNode } from 'react';
import type { RegisteredEntity } from '../../registry/state';

/** The state's old entity search, as it has looked for twenty years. */

const LINK = 'text-[#003399] underline';
const RED = 'text-[#ff0000]';
const CORP = 'https://corp.delaware.gov';

export function IcisFrame({ children }: { children: ReactNode }): React.JSX.Element {
  const { go } = useNav();
  return (
    <div
      className='light @container h-full overflow-y-auto bg-white text-[13px] leading-[15px] text-black'
      style={{ fontFamily: 'Arial, Verdana, sans-serif' }}
    >
      <div className='flex h-5 items-center justify-between px-[7px] text-[12px] text-[#444]'>
        <A to='https://delaware.gov/' className='hover:underline'>
          Delaware.gov
        </A>
        <span className='hidden gap-1 pr-12 @2xl:flex'>
          {[
            ['Governor', 'https://governor.delaware.gov/'],
            ['General Assembly', 'https://legis.delaware.gov/'],
            ['Courts', 'https://courts.delaware.gov/'],
            ['Elected Officials', 'https://delaware.gov/guides/elected-officials/'],
            ['State Agencies', 'https://delaware.gov/directory/']
          ].map(([label, to], i) => (
            <span key={label}>
              {i > 0 && '| '}
              <A to={to} className='hover:underline'>
                {label}
              </A>
            </span>
          ))}
        </span>
      </div>
      <div
        className='relative h-[140px] border-y border-black bg-[#2c3e50] bg-cover bg-left'
        style={{ backgroundImage: 'url(https://delaware.gov/images/hdr.jpg)' }}
      >
        {}
        <img
          src='https://delaware.gov/images/hdr_txt.gif'
          alt='State of Delaware. The Official Website of the First State'
          className='absolute top-[18px] left-[16px]'
        />
      </div>
      <div className='h-[26px] bg-[#dddbdb]' />
      <div className='flex items-end justify-between pt-1 pb-px pl-2.5'>
        <strong className='pb-4 text-[12px]'>Department of State: Division of Corporations</strong>
        <A to={`${CORP}/allowable-characters/`} className={LINK}>
          Allowable Characters
        </A>
      </div>
      <div className='h-[5px] border-y border-[#777] bg-[#969293]' />
      <div className='flex min-h-[400px]'>
        <div className='hidden w-[310px] shrink-0 border-r border-[#c8c8c8] pt-4 pl-2.5 text-[11px] font-bold text-[#333] @4xl:block'>
          <button type='button' onClick={() => go(`${CORP}/`)}>
            HOME
          </button>
        </div>
        <div className='min-w-0 flex-1 px-[3px] pt-1'>{children}</div>
      </div>
      <div className='h-[5px] border-y border-[#777] bg-[#969293]' />
      <p className='py-1 pb-8'>
        For help on a particular field click on the Field Tag to take you to the help area.
      </p>
    </div>
  );
}

const Star = (): React.JSX.Element => (
  <span className={`${RED} px-0.5 text-[18px] leading-none font-black`}>*</span>
);

export function EntitySearch(): React.JSX.Element {
  const { path, go } = useNav();
  const { query } = parsePath(path);
  const asked = query.get('name') ?? '';
  const askedNumber = query.get('file') ?? '';
  const [name, setName] = useState(asked);
  const [file, setFile] = useState(askedNumber);
  const key = `${asked}|${askedNumber}`;
  const [result, setResult] = useState<{ key: string; entities: RegisteredEntity[]; online: boolean } | null>(
    null
  );
  useEffect(() => {
    if (key === '|') return;
    let stale = false;
    const answer = askedNumber
      ? searchNumber(askedNumber).then((e) => ({ entities: e ? [e] : [], online: true }))
      : searchNames(asked.replace(/"/g, ''));
    void answer.then((found) => {
      if (!stale) setResult({ key, ...found });
    });
    return () => {
      stale = true;
    };
  }, [key, asked, askedNumber]);
  const found = result?.key === key ? result : null;
  const faq = `${CORP}/faqs/`;
  return (
    <IcisFrame>
      <div className='max-w-[552px]'>
        <A to={faq} className={LINK}>
          Frequently Asked Questions
        </A>
        <div className={`${RED} mt-1.5 space-y-[15px]`}>
          <p>
            To retrieve information on a Delaware entity, Key in the name of the entity you are searching. The
            search results will return both active and inactive entities from our database. This is not an
            indication of the current status of an entity. The information provided in this application is
            real time and reflects the information on our database as of the date of the search. When the list
            of names is returned click the name and the information page will be returned.
          </p>
          <p>
            The entity information provided on this website, free of charge, consists of the entity name, file
            number, incorporation/formation date, registered agent name, address, phone number and residency.
          </p>
          <p>However, additional information can be obtained for a fee.</p>
          <p>
            To order a Certificate of Status, or a Certified Copy or Plain copy of a filed document, contact a{' '}
            <A to={`${CORP}/agents/`} className={LINK}>
              Delaware online agent
            </A>{' '}
            or submit a request using the{' '}
            <A to='https://icis.corp.delaware.gov/ecorp2/services' className={LINK}>
              Document Filing and Certificate Request Service
            </A>
            .
          </p>
          <p>
            For more information please read the{' '}
            <A to={faq} className={LINK}>
              Frequently Asked Questions
            </A>{' '}
            page.
          </p>
        </div>
        <p className='mt-2.5 border-y border-black py-[7px] text-center'>General Information Name Search</p>
        <form
          className='pt-4'
          onSubmit={(event) => {
            event.preventDefault();
            const wanted = file.trim()
              ? `file=${encodeURIComponent(file.trim())}`
              : `name=${encodeURIComponent(name.trim())}`;
            if (file.trim() || name.trim()) go(`/search?${wanted}`);
          }}
        >
          <p className={RED}>
            <Star /> Required Field
          </p>
          <div className='grid grid-cols-2 gap-1 pt-1'>
            <label>
              <Star /> Entity Name:
              <input
                value={name}
                onChange={(event) => (setName(event.target.value), setFile(''))}
                className='mt-0.5 h-[21px] w-full rounded-[2px] border border-[#767676] px-0.5'
              />
            </label>
            <label>
              <Star /> File Number:
              <input
                value={file}
                inputMode='numeric'
                onChange={(event) => (setFile(event.target.value.replace(/\D/g, '')), setName(''))}
                className='mt-0.5 h-[21px] w-full rounded-[2px] border border-[#767676] px-0.5'
              />
            </label>
          </div>
          <p className='pl-1'>or</p>
          <p className='pl-2 text-[10px]'>[This field is not case sensitive.]</p>
          <p className='pl-2 text-[10px]'>[For exact searches use quotation marks.]</p>
          <div className='py-6 text-center'>
            <button
              type='submit'
              className='h-[35px] w-[78px] rounded border-2 border-[#003399] bg-[#efefef] hover:bg-[#e2e2e2]'
            >
              Search
            </button>
          </div>
        </form>
      </div>
      <table className='mt-3 w-full max-w-[794px] border-separate border-spacing-x-[3px] border-spacing-y-px'>
        <thead>
          <tr className='bg-[#d6d6d6] text-left'>
            <th className='w-[170px] p-[3px]'>FILE NUMBER</th>
            <th className='p-[3px]'>ENTITY NAME</th>
          </tr>
        </thead>
        <tbody>
          {found?.entities.map((e) => (
            <tr key={e.fileNumber}>
              <td className='p-[3px]'>{e.fileNumber}</td>
              <td className='p-[3px]'>
                <A to={`/entity/${e.fileNumber}`} className={LINK}>
                  {e.name}
                </A>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {key !== '|' && !found && <p className='p-1'>Searching...</p>}
      {found?.entities.length === 0 && <p className={`p-1 ${RED}`}>No Records Found.</p>}
      {found && !found.online && (
        <p className={`p-1 ${RED}`}>
          The full register cannot be reached right now. Only entities seen before are listed.
        </p>
      )}
      <p className={`mt-5 mb-1 max-w-[545px] ${RED}`}>
        The intent of this tool is to provide general entity details. The Division of Corporations strictly
        prohibits mining data. Excessive and repeated searches that may have a negative impact on our systems
        and customer experience are also prohibited. Use of automated tools in any form may result in the
        suspension of your access to utilize this service.
      </p>
    </IcisFrame>
  );
}

const date = (at?: number): string =>
  at
    ? new Date(at).toLocaleDateString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC'
      })
    : '';

export function EntityDetail({ file }: { file: string }): React.JSX.Element {
  const { go } = useNav();
  const [entity, setEntity] = useState<RegisteredEntity | null>();
  useEffect(() => {
    let stale = false;
    void searchNumber(file).then((e) => {
      if (!stale) setEntity(e);
    });
    return () => {
      stale = true;
    };
  }, [file]);
  const cell = (label: string, value: string): React.JSX.Element => (
    <>
      <span className='text-right'>
        <span className='text-[#003399] underline'>{label}</span>:
      </span>
      <strong className='min-w-0 break-words'>{value}</strong>
    </>
  );
  return (
    <IcisFrame>
      <p className='border-b border-black py-[7px] text-center text-[14px] font-bold'>Entity Details</p>
      {entity === undefined && <p className='p-4 text-center'>Loading...</p>}
      {entity === null && <p className={`p-4 text-center ${RED}`}>No Records Found.</p>}
      {entity && (
        <div className='max-w-[700px]'>
          <p className={`${RED} py-3 text-center`}>THIS IS NOT A STATEMENT OF GOOD STANDING</p>
          <div className='grid grid-cols-[auto_1fr] gap-x-2 gap-y-2.5 @xl:grid-cols-[auto_1fr_auto_1fr]'>
            {cell('File Number', entity.fileNumber)}
            {cell(
              'Incorporation Date / Formation Date',
              `${date(entity.formedAt)}${entity.formedAt ? ' (mm/dd/yyyy)' : 'Not listed'}`
            )}
          </div>
          <div className='mt-2.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-2.5'>
            {cell('Entity Name', entity.name)}
          </div>
          <div className='mt-2.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-2.5 @xl:grid-cols-[auto_1fr_auto_1fr]'>
            {cell('Entity Kind', entity.kind)}
            {cell('Entity Type', entity.active ? 'General' : 'Dissolved')}
            {cell('Residency', entity.residency)}
            {cell('State', entity.state)}
          </div>
          <p className='mt-5 mb-2 border-y border-black py-1.5 font-bold'>REGISTERED AGENT INFORMATION</p>
          <div className='grid grid-cols-[auto_1fr] gap-x-2 gap-y-2.5'>
            {cell('Name', entity.agent?.name ?? 'NOT LISTED')}
            {cell('Address', entity.agent?.address ?? '')}
          </div>
          <div className='mt-2.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-2.5 @xl:grid-cols-[auto_1fr_auto_1fr]'>
            {cell('City', entity.agent?.city ?? '')}
            {cell('State', entity.agent?.state ?? '')}
            {cell('Postal Code', entity.agent?.zip ?? '')}
          </div>
          <p className='mt-5'>
            Additional Information is available for a fee. You can order a certificate of good standing for
            your own entity or pay its taxes online.
          </p>
        </div>
      )}
      <div className='flex flex-wrap justify-center gap-3 py-6'>
        {(
          [
            ['Back to Entity Search', '/search'],
            ['File Annual Report / Pay Tax', `https://corp.delaware.gov/paytaxes?file=${file}`]
          ] as const
        ).map(([label, to]) => (
          <button
            key={label}
            type='button'
            onClick={() => go(to)}
            className='h-[30px] rounded border-2 border-[#003399] bg-[#efefef] px-3 hover:bg-[#e2e2e2]'
          >
            {label}
          </button>
        ))}
      </div>
    </IcisFrame>
  );
}
