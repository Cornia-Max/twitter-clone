import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { clock, SECOND } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import {
  earState,
  heardOf,
  holdFloor,
  hush,
  inRoom,
  joinRoom,
  leaveRoom,
  openMicrophone,
  peopleIn,
  say,
  speakerOf,
  stayAwake,
  unlockVoices,
  voiceSettings
} from '@/world/voice';
import { spokenAloud } from '../engine/direction';
import { cutShort, everythingHeard, speak } from '../engine/scene';
import type { Speaker } from '@/world/voice';
import type { Scene, SceneLine, ScenePerson } from '../engine/types';

function voiceOf(person: ScenePerson): Speaker | undefined {
  const actor = person.actorId ? getActor(person.actorId) : person.stranger;
  if (!actor) return undefined;
  const { presents } = person.look;
  return {
    ...speakerOf(actor),
    // Whom the player sees and whom they hear are the same person.
    ...(presents !== 'neutral' && {
      gender: presents === 'feminine' ? ('female' as const) : ('male' as const)
    })
  };
}
const voicesOf = (scene: Scene): Speaker[] =>
  scene.people.filter(({ present }) => present).flatMap((person) => voiceOf(person) ?? []);

export interface SceneVoices {
  /** What has been said and done so far, at the pace of speech. */
  lines: SceneLine[];
  /** The person whose words can be heard this moment. */
  speaking?: string;
  sound: boolean;
  microphone: boolean;
  setSound: (on: boolean) => void;
  setMicrophone: (on: boolean) => void;
}

/**
 * People take turns: what arrives together is heard one after the other. Where they really talk to the player (an officer
 * at the door, a judge) they do it aloud, and the player simply answers; cutting in cuts them off.
 */
export function useVoices(scene: Scene, { skip, to }: { skip: boolean; to?: string }): SceneVoices {
  const room = useId();
  const [aloud] = useState(() => spokenAloud(scene));
  const [sound, setSound] = useState(aloud);
  const [microphone, setMicrophone] = useState(() => aloud && voiceSettings.get().microphone);
  const all = scene.lines;
  // Whoever comes back to a scene has heard what was said; whoever is new hears it from the beginning.
  const [count, setCount] = useState(() =>
    aloud && clock.now() - scene.startedAt < 6 * SECOND ? 0 : all.length
  );
  const [speaking, setSpeaking] = useState<string>();
  /** The line being spoken, and how much of it was heard. */
  const current = useRef<{ id: string; heard: string } | null>(null);
  /** What the player said while the others were still thinking about the last thing. */
  const kept = useRef<string[]>([]);
  const now = useRef({ scene, to, sound });
  useEffect(() => {
    now.current = { scene, to, sound };
  });

  // A sentence that was cut off takes the ones after it along.
  const shown = Math.min(count, all.length);
  const next = all[shown];
  const last = all[shown - 1];
  // The last words, a sentence above all, are heard to their end even when the scene is over with them.
  const busy = (scene.status !== 'over' || shown < all.length || !!speaking) && (sound || microphone);

  useEffect(() => {
    if (!next || current.current) return;
    const person = scene.people.find(({ id }) => id === next.by);
    const who = person && voiceOf(person);
    if (next.say && who && sound && !skip) {
      const mine = { id: next.id, heard: '' };
      const { say: words } = next;
      const timer = setTimeout(
        () => {
          current.current = mine;
          setSpeaking(next.by);
          setCount(shown + 1);
          say({
            text: words,
            who,
            // A phone call has the loudspeaker.
            silent: !inRoom(room),
            onProgress: (chars) => void (mine.heard = heardOf(words, chars)),
            onEnd: () => {
              if (current.current !== mine) return;
              current.current = null;
              setSpeaking(undefined);
            }
          });
        },
        last?.do && !last.say ? Math.min(2200, 500 + last.do.length * 22) : 180
      );
      return () => clearTimeout(timer);
    }
    const wait =
      skip || next.by === 'player' || last?.by === 'player' || (sound && !last?.say && !last?.do)
        ? 0
        : sound && last?.say
          ? 250
          : Math.min(4200, 700 + ((last?.say?.length ?? 0) + (last?.do?.length ?? 0) * 0.6) * 38);
    const timer = setTimeout(() => setCount(shown + 1), wait);
    return () => clearTimeout(timer);
    // `speaking` ends when a line has been heard: then the next one begins.
  }, [next, last, shown, all.length, skip, sound, speaking, scene.people, room]);

  const heardAll = shown >= all.length && !speaking;
  useEffect(() => {
    if (heardAll && scene.status === 'live') everythingHeard(now.current.scene.id);
  }, [heardAll, scene.status]);

  /** They stop where they are. What nobody heard was not said. */
  const cut = useCallback((): void => {
    const mine = current.current;
    if (!mine) return;
    current.current = null;
    if (inRoom(room)) hush();
    setSpeaking(undefined);
    cutShort(now.current.scene.id, mine.id, mine.heard);
  }, [room]);

  const tell = useCallback((words: string): void => {
    const { scene: here, to: whom } = now.current;
    if (here.status !== 'live') return;
    if (here.thinking) return void kept.current.push(words);
    void speak(words, { to: whom });
  }, []);
  useEffect(() => {
    if (scene.thinking || scene.status !== 'live' || !kept.current.length) return;
    const words = kept.current.splice(0).join(' ');
    void speak(words, { to: now.current.to });
  }, [scene.thinking, scene.status]);

  useEffect(() => holdFloor(busy && (scene.thinking || !heardAll)), [busy, scene.thinking, heardAll]);

  const first = useRef(microphone);
  useEffect(() => {
    if (!busy) return;
    joinRoom({
      id: room,
      people: voicesOf(now.current.scene),
      open: first.current,
      hear: { onSpeech: cut, onTurn: tell },
      away: cut
    });
    stayAwake(true);
    return () => {
      current.current = null;
      // Nobody will report the end of this sentence any more, and the next line waits for it.
      setSpeaking(undefined);
      holdFloor(false);
      leaveRoom(room);
      stayAwake(false);
    };
  }, [busy, cut, room, tell]);
  useEffect(() => {
    first.current = microphone;
    if (busy) openMicrophone(room, microphone);
  }, [busy, microphone, room]);
  const names = scene.people
    .filter(({ present }) => present)
    .map(({ id }) => id)
    .join();
  useEffect(() => {
    if (busy) peopleIn(room, voicesOf(now.current.scene));
  }, [busy, names, room]);

  return {
    lines: all.slice(0, shown),
    speaking,
    sound,
    microphone,
    setSound: (on) => {
      if (on) unlockVoices();
      else if (current.current) {
        // The rest is read instead of heard.
        current.current = null;
        hush();
        setSpeaking(undefined);
      }
      setSound(on);
    },
    setMicrophone: (on) => {
      if (on) {
        unlockVoices();
        voiceSettings.set((s) => void (s.microphone = true));
      }
      setMicrophone(on);
    }
  };
}

/** Somebody is in the middle of a sentence, on either side. */
export const wordsInTheAir = (): boolean => !!earState.get().words;
