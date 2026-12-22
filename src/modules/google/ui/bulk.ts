import {
  archive,
  deleteForever,
  markImportant,
  markRead,
  moveToInbox,
  mute,
  notSpam,
  reportSpam,
  snooze,
  star,
  trash,
  unsnooze
} from '../engine/actions';
import { cancelSend } from '../engine/compose';
import { clock } from '@/kernel/clock';
import { spokenDate, snack, undoable } from './shared';
import type { Thread } from '../engine/threads';
import type { Id, Ms } from '@/contracts/common';

const many = (n: number, one: string, more: string): string => (n === 1 ? one : more.replace('%', String(n)));
const said = (ids: Id[], what: string): string =>
  many(ids.length, `Conversation ${what}`, `% conversations ${what}`);

/** What the buttons, menus, swipes and shortcuts do, each with its confirmation and "Undo". */
export const bulk = {
  archive: (ids: Id[]) => undoable(said(ids, 'archived'), archive(ids)),
  trash: (ids: Id[]) => undoable(said(ids, 'moved to Trash'), trash(ids)),
  spam: (ids: Id[]) => undoable(said(ids, 'marked as spam'), reportSpam(ids)),
  notSpam: (ids: Id[]) => undoable(said(ids, 'moved to Inbox'), notSpam(ids)),
  inbox: (ids: Id[]) => undoable(said(ids, 'moved to Inbox'), moveToInbox(ids)),
  read: (ids: Id[], read: boolean) =>
    undoable(said(ids, `marked as ${read ? 'read' : 'unread'}`), markRead(ids, read)),
  important: (ids: Id[], on: boolean) =>
    undoable(said(ids, `marked as ${on ? 'important' : 'not important'}`), markImportant(ids, on)),
  star: (ids: Id[], on: boolean) => undoable(said(ids, on ? 'starred' : 'unstarred'), star(ids, on)),
  mute: (ids: Id[], on: boolean) => undoable(said(ids, on ? 'muted' : 'unmuted'), mute(ids, on)),
  snooze: (ids: Id[], until: Ms) =>
    undoable(`${said(ids, 'snoozed')} until ${spokenDate(until, clock.now())}`, snooze(ids, until)),
  unsnooze: (ids: Id[]) => undoable(said(ids, 'unsnoozed'), unsnooze(ids)),
  forever: (ids: Id[]) => {
    const gone = new Set(ids);
    deleteForever((item) => gone.has(item.threadId) && (item.folder === 'trash' || item.folder === 'spam'));
    snack(said(ids, 'deleted forever'));
  },
  unschedule: (threads: Thread[]) => {
    threads
      .flatMap(({ messages }) => messages)
      .forEach(({ id, folder }) => folder === 'scheduled' && cancelSend(id));
    snack('Send canceled. The message is in Drafts.');
  }
};
