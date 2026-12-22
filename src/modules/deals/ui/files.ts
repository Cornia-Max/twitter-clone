import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { getApp, openApp, toast } from '@/os/api';
import { freePath, PHONE } from '@/ui/phone-files';
import { fileNameOf, pdfOf, usDate } from '../engine/document';
import type { Agreement } from '@/contracts/agreements';

export async function downloadPdf(agreement: Agreement): Promise<void> {
  const path = await freePath(PHONE, `/Download/${fileNameOf(agreement)}`);
  await vfs.write(PHONE, path, pdfOf(agreement));
  toast(
    `Saved ${path.slice(1)}`,
    getApp('files') && { label: 'Open', run: () => openApp('files', '/Download') }
  );
}

/** The browser's own print dialog, with the paper and nothing else. */
export function printPaper(paper: HTMLElement | null): void {
  if (!paper) return;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:absolute;width:0;height:0;border:0';
  document.body.append(frame);
  const target = frame.contentWindow;
  if (!target) return frame.remove();
  target.document.body.style.cssText = 'font:11pt/1.5 Arial,sans-serif;margin:0';
  target.document.body.append(target.document.importNode(paper, true));
  target.addEventListener('afterprint', () => frame.remove());
  target.focus();
  target.print();
}

export const today = (): string => usDate(clock.now());
