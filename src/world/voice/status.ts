import { useEffect, useState } from 'react';
import { canListen, cutIn, earState, retryEar, speechService } from './ear';
import { mouthState, unlockVoices } from './mouth';
import { voiceSettings } from './settings';

export interface MicrophoneLine {
  /** What to tell the player about their microphone. */
  text: string;
  /** What a tap on it does. */
  onTap?: () => void;
  /** They are being listened to right now. */
  open: boolean;
  /** Something keeps them from being heard. */
  trouble: boolean;
  /** What they are saying at this moment. */
  words: string;
}

/** Where the words of the player go. Said before they speak for the first time. */
export const whereItGoes = (): string =>
  `${speechService()} turns your voice into text, and the text goes to Claude.`;

/** One line on the microphone, the same for every room in which people talk. */
export function useMicrophoneLine(muted: boolean): MicrophoneLine {
  const { status, words } = earState.use();
  const { told, microphone } = voiceSettings.use();
  const { blocked } = mouthState.use();
  const [explain] = useState(!told);
  useEffect(() => {
    if (status === 'on') voiceSettings.set((s) => void (s.told = true));
  }, [status]);
  const line = (text: string, onTap?: () => void, trouble = false): MicrophoneLine => ({
    text,
    onTap,
    trouble,
    words,
    open: status === 'on' && !muted
  });
  if (blocked) return line('Tap to turn the sound on', unlockVoices, true);
  if (muted) return line('You are muted');
  if (!canListen() || status === 'missing')
    return line('This browser cannot understand speech. Type instead.', undefined, true);
  if (status === 'denied')
    return line(
      'The microphone is blocked. Allow it for this page in your browser, then tap here.',
      retryEar,
      true
    );
  if (status === 'silent') return line('No microphone found. Tap to try again.', retryEar, true);
  if (!microphone) return line('Tap to talk', retryEar);
  if (status === 'asking') return line(`Allow the microphone, then just talk. ${whereItGoes()}`);
  if (status === 'waiting') return line('Tap to get a word in', cutIn);
  return line(explain ? `Just talk. ${whereItGoes()}` : 'Just talk');
}
