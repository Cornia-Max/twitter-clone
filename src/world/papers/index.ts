import { bus } from '@/kernel/bus';
import { startMaking } from './make';
import { answered } from './requests';
import type { Unsubscribe } from '@/contracts/common';

/*
 * Papers of the player's companies: what exists, what can be made or ordered, what somebody asked for, and what whoever
 * receives a paper reads in it. Apps use this folder; the Company app shows it, mail and chats attach from it.
 */

export { cabinet, answerTo, keepsSignatures, known, signatureOf, tell } from './state';
export type { Paper, PaperOrder } from './state';
export { bankOf, companyById, companyFor, factsOf, ownersOf, signerOf } from './facts';
export { GROUPS, KINDS, kindOf, kindsFor, waitText } from './kinds';
export type { Kind } from './kinds';
export { isOrganisation, organisationOf } from './organisation';
export { dropCabinet, dropOrder, legalPath, lineOf, makePaper, newestOf, orderPaper } from './make';
export type { Line, OrderInput } from './make';
export { PaperQuestion, planPaper } from './write';
export type { Plan } from './write';
export {
  gather,
  impostor,
  outgrown,
  piecesOf,
  putAway,
  questionsOf,
  readRequest,
  requests
} from './requests';
export type { Asked, Gathered, Message, Need, Piece } from './requests';
export { checkFiles, readFiles, wordsIn } from './read';
export type { Sent } from './read';

export const startPapers = (): Unsubscribe[] => [
  ...startMaking(),
  bus.on('mail.sent', ({ threadId }) => answered(`/thread/${threadId}`))
];
