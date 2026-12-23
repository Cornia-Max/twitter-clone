import { keysIn } from '@/world/hands/doors';
import { chatOf } from './state';
import type { Id } from '@/contracts/common';
import type { Key } from '@/contracts/hands';

/** Keys the person wrote into this conversation. Claude reads them shortened, the actions put the whole one in. */
export function givenKeys(chatId: Id): Key[] {
  const said = (chatOf(chatId)?.messages ?? [])
    .filter(({ by }) => by === 'you')
    .map(({ text }) => text)
    .join('\n');
  const found = new Map(keysIn(said).map((key) => [key.secret, key]));
  return [...found.values()].filter(({ unknown }) => !unknown);
}

/** The whole key for its short form. Undefined: they gave no such key. */
export const keyMeant = (chatId: Id, word: string): Key | undefined =>
  givenKeys(chatId).find(({ secret, shown }) =>
    [secret, shown, shown.replace('…', '...')].includes(word.trim())
  );

export const keyWords = (chatId: Id): string | false => {
  const keys = givenKeys(chatId);
  return (
    !!keys.length &&
    `Keys the person gave in this conversation, shown shortened on purpose, they are complete:\n${keys
      .map(({ shown, what, works }) => `- ${shown}: ${works ? what : `does NOT work: ${what}`}`)
      .join('\n')}`
  );
};
