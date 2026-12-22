import cn from 'clsx';
import { useMemo } from 'react';
import { fileNameOf, paperOf } from '../engine/paper/forms';
import { pdfUrl } from '../engine/paper/pdf';
import { PaperView } from './paper-view';
import styles from './law.module.css';
import type { CaseEntry, LegalCase } from '@/contracts/law';
import type { PaperLayout } from '../engine/paper/layout';

/** How a browser shows a PDF. */
export function PdfViewer({
  layout,
  name,
  back,
  className
}: {
  layout: PaperLayout;
  name: string;
  back?: { label: string; go: () => void };
  className?: string;
}): React.JSX.Element {
  const { length } = layout.pages;
  return (
    <div className={cn('bg-[#525659] text-white', className)}>
      <div
        className={cn(
          styles.arial,
          'sticky top-0 z-10 flex h-11 items-center gap-3 bg-[#323639] px-4 text-[14px]'
        )}
      >
        <span className='min-w-0 flex-1 truncate'>{name}</span>
        <span className='shrink-0 text-white/70'>
          {length} {length === 1 ? 'page' : 'pages'}
        </span>
        <a
          style={{ color: '#fff' }}
          className='rounded px-2 py-1 hover:bg-white/10'
          href={pdfUrl(layout)}
          download={name}
        >
          Download
        </a>
        {back && (
          <button className='rounded px-2 py-1 hover:bg-white/10' onClick={back.go}>
            {back.label}
          </button>
        )}
      </div>
      <PaperView layout={layout} className='px-2 py-3 @2xl:px-6' />
    </div>
  );
}

export function CaseDocument({
  file,
  entry,
  onBack,
  className
}: {
  file: LegalCase;
  entry: CaseEntry;
  onBack: () => void;
  className?: string;
}): React.JSX.Element {
  const layout = useMemo(() => paperOf(file, entry), [file, entry]);
  return (
    <PdfViewer
      layout={layout}
      name={fileNameOf(file, entry)}
      back={{ label: 'Case', go: onBack }}
      className={className}
    />
  );
}
