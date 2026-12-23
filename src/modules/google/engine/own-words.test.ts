import { expect, it } from 'vitest';
import { mail } from '@/world/comms';
import { getMail } from './compose';
import { keepInLine, ownWords, standing, writtenFor } from './own-words';

const FILLED =
  'Hello Dale, thank you for your letter. The schedule for the status page is attached. The date is not confirmed yet, and I will write again when it is. Best regards, Alex';
const files = [{ name: 'Status page schedule.pdf', written: 'Status page schedule' }, { name: 'EIN.pdf' }];

function draft(text: string): void {
  const item = {
    ...{ id: 'd1', threadId: 'd1', folder: 'drafts', text, html: text },
    attachments: files.map(({ name }, i) => ({
      id: `a${i}`,
      name,
      mime: 'application/pdf',
      sizeBytes: 9,
      url: ''
    }))
  };
  mail.set((s) => void (s.items = [item as never]));
  writtenFor('d1', FILLED, files, { companyId: 'co1', recipient: 'Dale' });
}
const names = (): string[] => getMail('d1')?.attachments?.map(({ name }) => name) ?? [];
const retype = (text: string): void => {
  mail.set((s) => void (s.items[0].text = text));
  keepInLine('d1');
};

it('takes out a document that was written for another text, and nothing else', () => {
  draft(FILLED);
  keepInLine('d1');
  expect(names()).toHaveLength(2);
  retype('Dale, it changes on January 12. I read this out to the team. Alex');
  expect(names()).toEqual(['EIN.pdf']);
  expect(ownWords.get().byDraft.d1.out).toBe(true);
});

it('says so when only a date in it is another one', () => {
  draft(FILLED);
  expect(standing('d1', FILLED)).toBe('right');
  expect(standing('d1', FILLED.replace('Best regards', 'Kind regards'))).toBe('right');
  retype(FILLED.replace('The date is not confirmed yet', 'The date is January 12'));
  expect(standing('d1', getMail('d1')!.text)).toBe('changed');
  expect(names()).toHaveLength(2);
});
