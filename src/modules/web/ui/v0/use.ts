import { useEffect, useState } from 'react';
import { clock, DAY } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { useAccount } from '@/world/accounts';
import { siteOf, useWiring } from '@/world/connect';
import { textsOf } from '../../engine/v0/project';
import { v0 } from '../../engine/v0/state';
import { useProject } from '../../engine';
import type { Site } from '@/contracts/connect';
import type { Id } from '@/contracts/common';
import type { HostingProject } from '@/contracts/web';
import type { Chat } from '../../engine/v0/state';

/** A conversation, or the one of a project it went on in. */
export const useChat = (id: Id): Chat | undefined =>
  v0.use((s) => ({ chat: s.chats[s.chats[id]?.movedTo ?? id] })).chat;
/** The one conversation of a project. */
export const useChatOf = (projectId: Id | undefined): Chat | undefined =>
  v0.use((s) => ({
    chat: projectId ? Object.values(s.chats).find((one) => one.projectId === projectId) : undefined
  })).chat;
/**
 * The conversation on the pages that belong to no project: the one that was opened, and after a reload the newest that
 * nobody put aside. One about a project is only still on their mind for a day.
 */
export function useLooseChat(chatId: Id | undefined): Chat | undefined {
  const accountId = useAccount('vercel')?.id;
  return v0.use((s) => {
    const opened = chatId ? s.chats[s.chats[chatId]?.movedTo ?? chatId] : undefined;
    const newest = Object.values(s.chats)
      .filter((one) => one.accountId === accountId && one.messages.length && !one.movedTo)
      .sort((a, b) => b.at - a.at)[0];
    const onTheirMind =
      newest && !newest.aside && (!newest.projectId || clock.now() - newest.at < DAY) ? newest : undefined;
    return { chat: opened ?? onTheirMind };
  }).chat;
}
export const useChats = (accountId: Id | undefined): Chat[] =>
  v0
    .use((s) =>
      Object.values(s.chats).filter(
        (chat) => chat.accountId === accountId && !chat.movedTo && (chat.messages.length || !chat.foreign)
      )
    )
    .sort((a, b) => b.at - a.at);

/** The project the way connectors see it, renewed when its code, environment or address changes. */
export function useSite(chat: Chat): Site | null {
  const project = useProject(chat.projectId);
  return useProjectSite(project, chat.site?.name ?? chat.title);
}

export function useProjectSite(project: HostingProject | undefined, name: string): Site | null {
  const [site, setSite] = useState<Site | null>(null);
  const { attached } = useWiring(project?.id);
  const turns = useVolume(project?.volume);
  const { id, volume, root, env, defaultHost, domains } = project ?? {};
  useEffect(() => {
    if (!id || !volume) return;
    let alive = true;
    void textsOf(volume, root).then((files) => alive && setSite(siteOf(id, name, files)));
    return () => {
      alive = false;
    };
  }, [id, volume, root, name, env, defaultHost, domains, attached, turns]);
  return site?.projectId === id ? site : null;
}

/** Counts up a moment after files in a volume changed. */
export function useVolume(volume: string | undefined): number {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!volume) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = vfs.watch(volume, () => {
      clearTimeout(timer);
      timer = setTimeout(() => setTurn((n) => n + 1), 250);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [volume]);
  return turn;
}
