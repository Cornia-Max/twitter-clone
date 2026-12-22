import {
  ArrowRight,
  Award,
  BadgeCheck,
  Banknote,
  ChartNoAxesCombined,
  FileSearch,
  FileText,
  HandCoins,
  Monitor
} from 'lucide-react';
import { useNav } from '../kit/nav';
import { EcorpFrame, PRIMARY, SERVICES } from './ecorp-frame';

const TILES = [
  {
    label: 'Annual Reports',
    icon: ChartNoAxesCombined,
    to: 'https://icis.corp.delaware.gov/Ecorp/logintax.aspx'
  },
  { label: 'Electronic Filing and Certificate Request', icon: FileText, to: `${SERVICES}/filing` },
  {
    label: 'Entity Search',
    icon: FileSearch,
    to: 'https://icis.corp.delaware.gov/Ecorp/EntitySearch/NameSearch.aspx'
  },
  { label: 'Good Standing Certificate', icon: Award, to: `${SERVICES}/good-standing` },
  { label: 'Name Reservation', icon: Monitor, to: `${SERVICES}/name-reservation` },
  { label: 'Pay taxes', icon: HandCoins, to: 'https://icis.corp.delaware.gov/Ecorp/logintax.aspx' },
  { label: 'Payment Center', icon: Banknote, to: `${SERVICES}/my-filings` },
  { label: 'Validate a certificate', icon: BadgeCheck, to: `${SERVICES}/validate` },
  { label: 'More Services', icon: ArrowRight, to: 'https://corp.delaware.gov/' }
];

export function EcorpHome(): React.JSX.Element {
  const { go } = useNav();
  return (
    <EcorpFrame>
      <div className='grid items-center gap-8 pb-16 @3xl:grid-cols-2 @3xl:pt-10 @3xl:gap-16'>
        {}
        <img
          src='https://icis.corp.delaware.gov/ecorp2/assets/images/hero-image.jpg'
          alt=''
          className='aspect-[3/2] w-full bg-[#dfe7ea] object-cover'
        />
        <div className='px-4 @3xl:pr-16 @3xl:pl-0'>
          <p className='text-[18px] leading-8 text-[#595959] @3xl:text-[20px] @3xl:leading-10'>
            Your new online portal for all your corporations needs
          </p>
          <h1 className='my-3 text-[36px] leading-[1.3] font-semibold @3xl:my-4 @3xl:text-[47.67px] @3xl:leading-[1.5]'>
            Welcome to eCorp 2.0!
          </h1>
          <p className='text-[16px] leading-7 @3xl:text-[18px] @3xl:leading-[32.4px]'>
            eCorp 2.0 offers a streamlined experience for managing your corporate requirements, allowing you
            to pay annual taxes, file reports, and submit UCC documents online. You can also reserve names and
            check the status and history of entities conveniently.
          </p>
          <button type='button' onClick={() => go(SERVICES)} className={`${PRIMARY} mt-8`}>
            Our services <ArrowRight size={18} />
          </button>
        </div>
      </div>
      <Services />
    </EcorpFrame>
  );
}

function Services(): React.JSX.Element {
  const { go } = useNav();
  return (
    <div className='bg-[#e7f7fe] py-14'>
      <section className='mx-auto w-[calc(100%-24px)] max-w-[1116px] rounded-lg border-l-[10px] border-[#005f85] bg-white p-5 @3xl:px-9 @3xl:pt-8 @3xl:pb-12'>
        <h2 className='mb-7 flex items-center gap-9 px-3 text-[30px] font-semibold @3xl:text-[39.67px] @3xl:leading-[59.5px]'>
          Our Services
          <span aria-hidden className='hidden gap-7 @2xl:flex'>
            {[0, 1, 2].map((i) => (
              <span key={i} className='size-[17px] rotate-45 rounded-[2px] bg-[#e6d480]' />
            ))}
          </span>
        </h2>
        <div className='grid gap-5 @2xl:grid-cols-2 @4xl:grid-cols-3 @4xl:gap-9'>
          {TILES.map(({ label, icon: Icon, to }) => (
            <button
              key={label}
              type='button'
              onClick={() => go(to)}
              className='flex h-[102px] items-stretch overflow-hidden rounded-lg border-[3px] border-[#b0d9ec] text-left hover:border-[#005f85]'
            >
              <span className='grid w-[97px] shrink-0 place-items-center bg-[#b0d9ec]'>
                <Icon size={46} strokeWidth={1.7} />
              </span>
              <span className='flex items-center px-3.5 text-[18px] leading-[26px] font-bold @3xl:text-[20px]'>
                {label}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

export const EcorpServices = (): React.JSX.Element => (
  <EcorpFrame>
    <Services />
  </EcorpFrame>
);
