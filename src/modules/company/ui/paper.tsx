import cn from 'clsx';
import { usePlayer } from '@/world/player';
import { playerEmail } from '@/world/comms';
import { tryService } from '@/kernel/services';
import { textOn } from '../engine/colour';
import { DEED, inkOf, SIGNATURE } from './look';
import { Mark } from './mark';
import { Rosette, Seal } from './rosette';
import type { Logo } from '../engine/state';
import type { Sheet } from '@/world/companies';

/* The three things people picture when they think of their company. Each is drawn in units of its own width, so it looks
   the same large and small. */

export interface Face {
  name: string;
  legalName: string;
  logo: Logo | null | undefined;
  src?: string;
  colour: string;
  what: string;
  /** How to reach it: the owner's own address until it has one. */
  contact?: string;
}

const UNNAMED = 'Your company';

export function BusinessCard({ face, width }: { face: Face; width: number }): React.JSX.Element {
  const me = usePlayer();
  const u = width / 100;
  const height = width / 1.75;
  const named = !!face.name;
  const handle = tryService('social')
    ?.mine()
    .find(({ companyId }) => !companyId)?.handle;
  const long = Math.max(...(face.name || UNNAMED).split(' ').map((w) => w.length), face.name.length * 0.55);
  return (
    <div className='relative' style={{ width, height: height * 1.12 }}>
      <div
        className='absolute overflow-hidden shadow-[0_1px_2px_rgb(10_14_22/.25)]'
        style={{
          width: width * 0.94,
          height: height * 0.94,
          right: 0,
          top: 0,
          borderRadius: u * 1.6,
          background: face.colour,
          color: textOn(face.colour),
          transform: 'rotate(4.5deg)'
        }}
      >
        <Rosette
          name={face.name}
          size={width * 0.9}
          className='absolute -right-[22%] -bottom-[62%] opacity-35'
        />
      </div>
      <div
        className='absolute flex flex-col justify-between bg-white text-[#15181d] shadow-[0_2px_3px_rgb(10_14_22/.12),0_14px_28px_-8px_rgb(10_14_22/.35)]'
        style={{
          width: width * 0.94,
          height: height * 0.94,
          left: 0,
          bottom: 0,
          borderRadius: u * 1.6,
          padding: u * 6,
          transform: 'rotate(-1.5deg)'
        }}
      >
        <div className='flex items-start justify-between' style={{ gap: u * 4 }}>
          <span
            className={cn(
              'min-w-0 font-google font-semibold text-balance [overflow-wrap:anywhere]',
              !named && 'text-[#b5bbc6]'
            )}
            style={{
              fontSize: u * (long > 16 ? 5.6 : long > 11 ? 7 : 8.8),
              lineHeight: 1.04,
              letterSpacing: '-0.025em'
            }}
          >
            {face.name || UNNAMED}
          </span>
          <Mark
            logo={face.logo}
            src={face.src}
            name={face.name}
            size={u * 17}
            bare
            className={face.logo?.mark ? '' : 'rounded-[18%]'}
          />
        </div>
        <div className='flex items-end justify-between font-google' style={{ gap: u * 4, fontSize: u * 3.5 }}>
          <span className='min-w-0'>
            <span className='block font-semibold'>{me ? `${me.firstName} ${me.lastName}` : ''}</span>
            <span className='block text-[#5a616d]'>Founder</span>
          </span>
          <span className='min-w-0 text-right text-[#5a616d]'>
            <span className='block truncate'>{me?.phone}</span>
            <span className='block truncate'>
              {face.contact ?? (handle ? `@${handle}` : (playerEmail()?.email ?? me?.home.city))}
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}

/** The top of a profile on X, in X's own type and measures. */
export function ProfileCard({
  face,
  width,
  handle,
  dark
}: {
  face: Face;
  width: number;
  handle: string;
  dark: boolean;
}): React.JSX.Element {
  const u = width / 100;
  return (
    <div
      className={cn(
        'overflow-hidden font-chirp shadow-[0_14px_28px_-8px_rgb(10_14_22/.4)]',
        dark ? 'bg-black text-[#e7e9ea]' : 'bg-white text-[#0f1419]'
      )}
      style={{ width, borderRadius: u * 5 }}
    >
      <div
        className='relative overflow-hidden'
        style={{ height: u * 19, background: face.colour, color: textOn(face.colour) }}
      >
        <Rosette name={face.name} size={u * 70} className='absolute -top-[120%] -right-[10%] opacity-25' />
      </div>
      <div style={{ padding: `0 ${u * 5}px ${u * 5}px` }}>
        <div className='relative flex items-end justify-between' style={{ marginTop: u * -10 }}>
          <span
            className={cn('block rounded-full', dark ? 'bg-black' : 'bg-white')}
            style={{ padding: u * 1.2 }}
          >
            <Mark logo={face.logo} src={face.src} name={face.name} size={u * 20} className='rounded-full' />
          </span>
          <span
            className={cn(
              'rounded-full font-bold',
              dark ? 'bg-[#eff3f4] text-[#0f1419]' : 'bg-[#0f1419] text-white'
            )}
            style={{ fontSize: u * 4, padding: `${u * 1.6}px ${u * 4.4}px` }}
          >
            Follow
          </span>
        </div>
        <div
          className='truncate font-extrabold'
          style={{ fontSize: u * 6, lineHeight: 1.2, marginTop: u * 1.5 }}
        >
          {face.name || UNNAMED}
        </div>
        <div className='text-[#71767b]' style={{ fontSize: u * 4.2 }}>
          @{handle || 'yourcompany'}
        </div>
        <p className='line-clamp-1' style={{ fontSize: u * 4.2, marginTop: u * 1.6, minHeight: u * 6 }}>
          {face.what}
        </p>
      </div>
    </div>
  );
}

const dayOf = (at: number, style: 'long' | 'short'): string =>
  new Date(at).toLocaleDateString(
    'en-US',
    style === 'long' ? { dateStyle: 'long' } : { month: 'short', day: 'numeric', year: 'numeric' }
  );

export function CertificateCard({
  face,
  width,
  kind,
  country,
  number,
  at,
  signature,
  strokes,
  stamp = 'none',
  className
}: {
  face: Face;
  width: number;
  kind: string;
  /** Not Delaware: what the paper is called there. It bears no seal. */
  country?: Sheet;
  number?: string;
  at: number;
  signature: string;
  strokes?: string | null;
  stamp?: 'none' | 'press' | 'there';
  className?: string;
}): React.JSX.Element {
  const u = width / 100;
  const ink = inkOf(face.colour);
  const llc = kind === 'LLC';
  const size = face.legalName.length;
  return (
    <div
      className={cn(
        'relative bg-white text-[#15181d] shadow-[0_2px_3px_rgb(10_14_22/.12),0_18px_36px_-10px_rgb(10_14_22/.45)]',
        className
      )}
      style={{ width, padding: u * 3 }}
    >
      <div
        className='relative overflow-hidden'
        style={{ border: `${Math.max(1, u * 0.5)}px solid ${ink}`, padding: u * 0.9 }}
      >
        <div
          className='relative flex flex-col items-center text-center'
          style={{ border: `1px solid ${ink}`, padding: `${u * 5}px ${u * 6}px ${u * 4}px` }}
        >
          <Rosette
            name={face.name}
            size={u * 96}
            className='pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-[.07]'
          />
          <span style={{ fontFamily: DEED, fontSize: u * 4.6 }}>
            {country ? country.name : 'State of Delaware'}
          </span>
          <span style={{ fontFamily: DEED, fontSize: u * 7.4, lineHeight: 1.1, marginTop: u * 1.5 }}>
            {country ? country.papers.certificate : `Certificate of ${llc ? 'Formation' : 'Incorporation'}`}
          </span>
          <span
            className={cn(
              'flex w-full items-center justify-center font-google font-semibold text-balance [overflow-wrap:anywhere]',
              !face.name && 'text-[#b5bbc6]'
            )}
            style={{
              fontSize: u * (size > 34 ? 4.6 : size > 22 ? 5.8 : 7.6),
              lineHeight: 1.1,
              letterSpacing: '-0.02em',
              minHeight: u * 17,
              padding: `${u * 3}px 0`
            }}
          >
            {face.legalName || UNNAMED}
          </span>
          <span className='font-source text-[#5a616d]' style={{ fontSize: u * 3.5, lineHeight: 1.35 }}>
            {stamp === 'none'
              ? `Presented for filing on ${dayOf(at, 'long')}.`
              : `Filed ${dayOf(at, 'long')}. File number ${number ?? ''}.`}
          </span>
          <div className='flex w-full items-end justify-between' style={{ marginTop: u * 3, height: u * 26 }}>
            <span className='text-left' style={{ width: '58%' }}>
              <span
                className='flex items-end overflow-hidden border-b border-[#9aa1ad] whitespace-nowrap'
                style={{ height: u * 12, fontFamily: SIGNATURE, fontSize: u * 7.4, lineHeight: 1.15 }}
              >
                {strokes ? (
                  <svg viewBox='0 0 300 60' className='h-full w-full' preserveAspectRatio='xMinYMax meet'>
                    <path
                      d={strokes}
                      fill='none'
                      stroke='currentColor'
                      strokeWidth={3}
                      strokeLinecap='round'
                      strokeLinejoin='round'
                    />
                  </svg>
                ) : (
                  signature
                )}
              </span>
              <span className='font-source text-[#5a616d]' style={{ fontSize: u * 3.1 }}>
                Authorized person
              </span>
            </span>
            {stamp !== 'none' && !country && (
              <span
                className={cn('block', stamp === 'press' && 'company-press')}
                style={{ color: ink, transform: 'rotate(-9deg)' }}
              >
                <Seal name={face.name} size={u * 25} date={dayOf(at, 'short')} />
              </span>
            )}
          </div>
          <span className='text-[#7b8290]' style={{ fontSize: u * 2.1, marginTop: u * 2.4 }}>
            Simulated document. It has no legal effect.
          </span>
        </div>
      </div>
    </div>
  );
}
