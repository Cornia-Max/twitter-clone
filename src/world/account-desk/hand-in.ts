import { clock, SECOND } from '@/kernel/clock';
import { hurried } from '../pace';
import { checkFiles, readFiles } from '../papers/read';
import { changeFile, fileOf } from './files';
import { tellDesk } from './settle';
import type { HandedIn } from '@/contracts/account-desk';
import type { Id } from '@/contracts/common';

/** The player hands papers in where they see their record: in the console, or in the customer area of the website. */
export async function handIn(actorId: Id, things: HandedIn[], where: string): Promise<void> {
  if (!fileOf(actorId) || !things.length) return;
  const at = clock.now();
  const lines = await Promise.all(
    things.map(async ({ requirementId, name, url, mime = '', sizeBytes = 0, text }) => {
      const wanted = fileOf(actorId)?.requirements.find(({ id }) => id === requirementId);
      const what = url ? await readFiles([{ name, url, mime, sizeBytes }]) : `Written: ${text ?? ''}`;
      return `${wanted ? `For "${wanted.text}": ` : ''}${what}`;
    })
  );
  const files = things.flatMap(({ name, url, mime = '', sizeBytes = 0 }) =>
    url ? [{ name, url, mime, sizeBytes }] : []
  );
  const checked = files.length ? await checkFiles(files).catch(() => '') : '';
  changeFile(actorId, (file) => {
    for (const { requirementId, name, url } of things) {
      const one = file.requirements.find(({ id }) => id === requirementId);
      const what = url ? name : 'answer';
      if (one) Object.assign(one, { state: 'received', at, why: undefined, from: `${where}, ${what}` });
      file.log.push({
        at,
        by: 'player',
        text: `Handed in ${what}${one ? ` for ${one.text}` : ''}`.slice(0, 300)
      });
    }
  });
  // Several files in a row are looked at once.
  tellDesk(
    actorId,
    `Handed in by the customer ${where}:\n${[...lines, checked].filter(Boolean).join('\n')}`,
    (hurried() ? 12 : 90) * SECOND
  );
}
