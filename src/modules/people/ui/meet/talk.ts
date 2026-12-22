import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { BrainError } from '@/brain';
import { SECOND } from '@/kernel/clock';
import { followSpeed, holdTime } from '@/kernel/time';
import { getActor } from '@/world/actors';
import {
  agentSpeaker,
  earState,
  heardOf,
  holdFloor,
  hush,
  inRoom,
  joinRoom,
  leaveRoom,
  openMicrophone,
  say as sayAloud,
  speakerOf,
  takeWords
} from '@/world/voice';
import { candidateSaid, hearCandidate, speak } from '../../engine/interviews';
import type { Id } from '@/contracts/common';

/** One turn of the applicant, from the first word they think of to the last one that is heard. */
interface Turn {
  stop: AbortController;
  /** What has been heard of every sentence so far. */
  heard: string[];
  sentences: string[];
  open: number;
  written: boolean;
}

export interface InterviewTalk {
  state: 'thinking' | 'talking' | 'idle' | 'failed';
  /** What the applicant has said of this turn by now. */
  caption: string;
  /** The player says something, typed or spoken. */
  tell: (text: string) => void;
  retry: () => void;
  /** Before the call is left: the last words still count. */
  finish: () => void;
}

/** A job interview as it is spoken: both can be heard, both can cut in, and nobody presses a button to talk. */
export function useInterviewTalk(
  { candidateId, interviewId, actorId }: { candidateId: Id; interviewId: Id; actorId: Id },
  {
    muted,
    waiting
  }: { muted: boolean; /** The applicant has something to answer, or to say hello. */ waiting: boolean }
): InterviewTalk {
  // The same meeting in two tabs: only the one that was opened last talks.
  const room = useId();
  const [state, setState] = useState<InterviewTalk['state']>(waiting ? 'thinking' : 'idle');
  const [caption, setCaption] = useState('');
  const turn = useRef<Turn | null>(null);
  const quiet = useRef<ReturnType<typeof setTimeout>>(undefined);
  const silences = useRef(0);
  const again = useRef<(silent: boolean) => void>(() => undefined);

  /** They stop where they are. Only what was heard has been said. */
  const cut = useCallback((): void => {
    const mine = turn.current;
    turn.current = null;
    if (!mine) return;
    mine.stop.abort();
    if (inRoom(room)) hush();
    const heard = mine.heard.filter(Boolean).join(' ');
    candidateSaid(candidateId, interviewId, heard && `${heard} —`);
    setState('idle');
  }, [candidateId, interviewId, room]);

  const answer = useCallback(
    (silent = false): void => {
      clearTimeout(quiet.current);
      cut();
      const mine: Turn = { stop: new AbortController(), heard: [], sentences: [], open: 0, written: false };
      turn.current = mine;
      setState('thinking');
      setCaption('');
      holdFloor(true);
      const listen = (): void => {
        clearTimeout(quiet.current);
        // Whoever has to type needs longer than somebody who only has to open their mouth.
        const talks = ['on', 'waiting'].includes(earState.get().status);
        quiet.current = setTimeout(
          () => {
            if (turn.current || silences.current > 1) return;
            if (earState.get().words || !inRoom(room) || document.hidden) return listen();
            silences.current++;
            again.current(true);
          },
          (talks ? 10 : 50) * SECOND
        );
      };
      const over = (): void => {
        if (turn.current !== mine || !mine.written || mine.open) return;
        turn.current = null;
        holdFloor(false);
        candidateSaid(candidateId, interviewId, mine.sentences.join(' '));
        setState('idle');
        listen();
      };
      const actor = getActor(actorId);
      const who = actor ? speakerOf(actor) : agentSpeaker(actorId);
      const hear = (sentence: string): void => {
        if (turn.current !== mine) return;
        const at = mine.sentences.push(sentence) - 1;
        const show = (text: string): void => {
          mine.heard[at] = text;
          if (turn.current === mine) setCaption(mine.heard.join(' '));
        };
        mine.open++;
        sayAloud({
          text: sentence,
          who,
          // Somebody else has the loudspeaker: a phone call.
          silent: !inRoom(room),
          onStart: () => {
            setState('talking');
            show(heardOf(sentence, 0));
          },
          onProgress: (chars) => show(heardOf(sentence, chars)),
          onEnd: () => {
            show(sentence);
            mine.open--;
            over();
          }
        });
      };
      hearCandidate(candidateId, interviewId, { hear, signal: mine.stop.signal, silent }).then(
        () => {
          mine.written = true;
          over();
        },
        (error: unknown) => {
          if (turn.current !== mine) return;
          if (error instanceof BrainError && error.problem === 'aborted') return;
          cut();
          setState('failed');
        }
      );
      // A tap or a cough stops them. When nothing follows they take the word again.
      if (!silent) silences.current = 0;
      listen();
    },
    [actorId, candidateId, interviewId, cut, room]
  );

  const tell = useCallback(
    (text: string): void => {
      cut();
      speak(candidateId, interviewId, text);
      answer();
    },
    [answer, candidateId, cut, interviewId]
  );

  const first = useRef({ muted, waiting });
  useEffect(() => {
    again.current = answer;
    const actor = getActor(actorId);
    joinRoom({
      id: room,
      people: actor ? [speakerOf(actor)] : [],
      open: !first.current.muted,
      hear: { onSpeech: cut, onTurn: tell },
      away: cut
    });
    // People talk at the speed of people, however fast the days go by.
    const stopHolding = holdTime(room, () => ({ why: 'You are in an interview' }));
    followSpeed();
    // They say hello first, and answer what was said before the page was left.
    if (first.current.waiting) answer();
    return () => {
      clearTimeout(quiet.current);
      cut();
      leaveRoom(room);
      stopHolding();
      followSpeed();
    };
  }, [actorId, answer, cut, room, tell]);
  useEffect(() => {
    if (first.current.muted === muted) return;
    first.current.muted = muted;
    openMicrophone(room, !muted);
  }, [muted, room]);

  const finish = useCallback((): void => {
    const words = takeWords();
    cut();
    if (words) speak(candidateId, interviewId, words);
  }, [candidateId, cut, interviewId]);
  return { state, caption, tell, retry: () => answer(), finish };
}
