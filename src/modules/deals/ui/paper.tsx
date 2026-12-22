import cn from 'clsx';
import { Markdown } from '@/ui/markdown';
import { usePlayer } from '@/world/player';
import { partyName } from '../engine/parties';
import { counterSignature } from '../engine/document';
import { today } from './files';
import { usDate } from './parts';
import { handOf, SignedBlock } from './signature';
import css from './deals.module.css';
import type { Ref } from 'react';
import type { Agreement } from '@/contracts/agreements';
import type { Envelope, SignatureStyle } from '../engine/state';

/** Lines that fit on a Letter page at this type size, headings and gaps included. */
const LINES = 44;

/** Splits a contract into sheets at paragraph borders. */
export function sheetsOf(text: string): string[] {
  const sheets: string[][] = [[]];
  let used = 0;
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 88)), 0);
    const needed = lines + (/^#/.test(block) ? 1.6 : 0.8);
    if (used + needed > LINES && sheets[sheets.length - 1].length) {
      // A heading stays with the paragraph it belongs to.
      const last = sheets[sheets.length - 1];
      const moved = /^#/.test(last[last.length - 1]) && last.length > 1 ? [last.pop()!] : [];
      sheets.push(moved);
      used = moved.length * 2.6;
    }
    sheets[sheets.length - 1].push(block);
    used += needed;
  }
  return sheets.map((blocks) => blocks.join('\n\n'));
}

export interface Signing {
  /** Keys of the fields that are filled in: 'initial:0', 'sign'. */
  filled: Set<string>;
  style: SignatureStyle | null;
  onField: (key: string) => void;
}

const Tag = ({
  id,
  kind,
  onClick
}: {
  id: string;
  kind: 'Sign' | 'Initial';
  onClick: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    data-field={id}
    onClick={onClick}
    aria-label={kind === 'Sign' ? 'Sign here' : 'Initial here'}
    className={cn(
      'inline-flex flex-col items-center justify-center rounded-[2px] border border-[#c99c1f] bg-[#ffd65b] font-[Arial] font-bold text-[#111] shadow-sm hover:bg-[#ffcb2e]',
      kind === 'Sign' ? 'h-[46px] w-[76px] text-[14px]' : 'h-[40px] w-[52px] text-[11px]'
    )}
  >
    {kind}
    <svg viewBox='0 0 16 12' width='15' height='11' aria-hidden>
      <path d='M8 12 1 4h4V0h6v4h4z' fill='#111' />
    </svg>
  </button>
);

/** The document: Letter sheets with the envelope number on top, signatures at the end. */
export function Paper({
  agreement,
  envelope,
  signing,
  zoom = 1,
  ref
}: {
  agreement: Agreement;
  envelope?: Envelope;
  /** While the player is signing. */
  signing?: Signing;
  zoom?: number;
  ref?: Ref<HTMLDivElement>;
}): React.JSX.Element {
  const me = usePlayer();
  const sheets = sheetsOf(agreement.text);
  const style = envelope?.signedAt ? envelope.style : (signing?.style ?? undefined);
  const id = envelope?.signatureId ?? envelope?.number.replace(/-/g, '').slice(0, 15) ?? '';
  const signed = (key: string): boolean => !!envelope?.signedAt || !!signing?.filled.has(key);
  const mineIsFirst = agreement.sentBy === 'player';
  const theirsAt = mineIsFirst ? agreement.signedAt : agreement.offeredAt;
  const theirHand = handOf(agreement.counterpartyName);

  const field = (key: string, kind: 'Sign' | 'Initial'): React.JSX.Element | null =>
    signed(key) && style ? (
      <span data-field={key} data-done>
        <SignedBlock style={style} id={id} initials={kind === 'Initial'} />
      </span>
    ) : signing ? (
      <Tag id={key} kind={kind} onClick={() => signing.onField(key)} />
    ) : null;

  const party = (name: string, who: string, date: string, mark: React.ReactNode): React.JSX.Element => (
    <div className='min-w-0 text-[1em]'>
      <p className='mb-3 truncate font-bold'>{name}</p>
      <div className='flex h-[54px] items-end'>{mark}</div>
      <div className='mt-1 border-t border-[#111] pt-1.5 leading-[1.7]'>
        <p className='truncate'>Name: {who}</p>
        <p>Date: {date}</p>
      </div>
    </div>
  );

  return (
    <div ref={ref} className='mx-auto w-full' style={{ maxWidth: 816 * zoom }}>
      {sheets.map((sheet, i) => {
        const last = i === sheets.length - 1;
        return (
          <section
            key={i}
            data-sheet={i}
            aria-label={`Page ${i + 1} of ${sheets.length}`}
            className={cn(
              css.paper,
              'relative mb-3 bg-white px-6 pt-9 pb-8 shadow-[0_1px_4px_rgba(19,0,50,0.18)] @2xl:mb-4 @2xl:px-[88px] @2xl:pt-[70px] @2xl:pb-[56px] @2xl:[min-height:var(--sheet)]'
            )}
            style={{ '--sheet': `${1056 * zoom}px`, fontSize: 14.5 * zoom } as React.CSSProperties}
          >
            <p className='absolute top-2 left-3 text-[9px] text-[#444]'>
              Docusign Envelope ID: {envelope?.number ?? '-'}
            </p>
            <Markdown text={sheet} className='text-[1em] leading-[1.5]' />
            {last ? (
              <div className='mt-10 grid grid-cols-1 gap-8 @2xl:grid-cols-2'>
                {party(
                  partyName(agreement.companyId),
                  style?.fullName ?? (me ? `${me.firstName} ${me.lastName}` : ''),
                  envelope?.signedAt ? usDate(envelope.signedAt) : signed('sign') ? today() : '',
                  field('sign', 'Sign')
                )}
                {party(
                  agreement.counterpartyName,
                  theirsAt ? `Authorized signatory` : '',
                  theirsAt ? usDate(theirsAt) : '',
                  theirsAt ? <SignedBlock style={theirHand} id={counterSignature(agreement)} /> : null
                )}
              </div>
            ) : (
              <div className='mt-8 flex justify-end'>{field(`initial:${i}`, 'Initial')}</div>
            )}
            <p className='mt-8 text-center text-[10px] text-[#666]'>{i + 1}</p>
          </section>
        );
      })}
    </div>
  );
}

/** What has to be filled in, in reading order. */
export const fieldsOf = (text: string): string[] => {
  const pages = sheetsOf(text).length;
  return [...Array.from({ length: pages - 1 }, (_, i) => `initial:${i}`), 'sign'];
};
