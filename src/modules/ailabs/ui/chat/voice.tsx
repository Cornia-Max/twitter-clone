import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { AudioLines, Mic, MicOff, X } from 'lucide-react';
import { createSlice } from '@/kernel/slice';
import {
  agentSpeaker,
  askForMicrophone,
  closeEar,
  cutIn,
  earState,
  enterRoom,
  holdFloor,
  hush,
  mouthState,
  openEar,
  pauseEar,
  resumeEar,
  retryEar,
  say as sayAloud,
  sentencesOf,
  speakable,
  speechService,
  stayAwake,
  unlockVoices,
  voiceSettings
} from '@/world/voice';
import { partsOf } from '../../engine/chat/parse';
import { say, startChat, stop } from '../../engine/chat/send';
import { live } from '../../engine/chat/store';
import { useApp } from './app';
import { RING } from './kit';
import css from './look.module.css';
import type { Speaker } from '@/world/voice';
import type { ProductId } from '../../engine/chat/products';

/* Talking instead of typing. It is the same chat: what is said stands in it, and the answers are read aloud. */

const voice = createSlice('ailabs_voice', () => ({ on: null as ProductId | null, muted: false }), {
  persist: false
});
export const useVoice = (): boolean => {
  const { product } = useApp();
  return voice.use((s) => s.on === product.id);
};
const setMuted = (muted: boolean): void => {
  voice.set((s) => void (s.muted = muted));
  if (muted) pauseEar();
  else resumeEar();
};
const end = (): void => voice.set((s) => void (s.on = null));

const SPEAKERS: Record<ProductId, Speaker> = {
  claude: agentSpeaker('claude-voice', 'James', 'London'),
  chatgpt: agentSpeaker('chatgpt-voice', 'Emma', 'New York'),
  gemini: agentSpeaker('gemini-voice', 'Laura', 'San Francisco'),
  grok: agentSpeaker('grok-voice', 'Emily', 'Austin')
};

/** What of an answer is said: its words, not the pages and programs in it. */
const wordsIn = (text: string): string =>
  partsOf(text)
    .flatMap((part) => (part.type === 'text' ? [part.text.replace(/```[\s\S]*?(```|$)/g, ' ')] : []))
    .join(' ');

/** Listens and speaks for as long as voice mode is on, whichever page of the app is open. */
export function VoiceSession(): null {
  const { product, chat, desk, place, go } = useApp();
  const state = live.use((s) => (chat ? s.byChat[chat.id] : undefined));
  const now = useRef({ chat, desk, place, go });
  useEffect(() => {
    now.current = { chat, desk, place, go };
  });
  const said = useRef({ id: '', count: 0 });

  useEffect(() => {
    enterRoom([SPEAKERS[product.id]]);
    stayAwake(true);
    // What was answered before is not read out.
    const { chat: before } = now.current;
    said.current = { id: before?.leaf ?? '', count: Number.MAX_SAFE_INTEGER };
    let later: ReturnType<typeof setTimeout> | undefined;
    const turn = (text: string): void => {
      const { chat: current, desk: mine, place: here, go: open } = now.current;
      if (current && live.get().byChat[current.id]) {
        // The answer they talked over is just being given up.
        later = setTimeout(turn, 250, text);
        return;
      }
      const draft = { text, files: [], spoken: true };
      if (current) say(product.id, current.id, draft);
      else
        open(
          'chat',
          startChat(product.id, draft, {
            modelId: mine.prefs.modelId,
            temporary: here.page === 'home' && here.temporary
          })
        );
    };
    openEar({
      onSpeech: () => {
        hush();
        said.current.count = Number.MAX_SAFE_INTEGER;
        if (now.current.chat) stop(now.current.chat.id);
      },
      onTurn: turn
    });
    return () => {
      clearTimeout(later);
      closeEar();
      hush();
      enterRoom();
      stayAwake(false);
      voice.reset();
    };
  }, [product.id]);

  const leaf = chat?.leaf ? chat.messages[chat.leaf] : undefined;
  const answer = state ?? (leaf?.role === 'assistant' ? leaf : undefined);
  const id = state?.messageId ?? leaf?.id;
  const text = answer?.text ?? '';
  const failed = !state && leaf?.failed;
  useEffect(() => {
    if (!id) return;
    if (said.current.id !== id) said.current = { id, count: 0 };
    holdFloor(Boolean(state));
    // The chat says what went wrong and what helps.
    if (failed && failed !== 'stopped') return end();
    const { ready } = sentencesOf(speakable(wordsIn(text)), !state);
    for (const sentence of ready.slice(said.current.count))
      sayAloud({ text: sentence, who: SPEAKERS[product.id] });
    said.current.count = Math.max(said.current.count, ready.length);
  }, [id, text, state, failed, product.id]);
  return null;
}

/** What stands in place of the message box: the microphone, the model and the way out. */
export function VoiceBar({ model }: { model?: React.ReactNode }): React.JSX.Element {
  const { chat, product } = useApp();
  const { muted } = voice.use((s) => s);
  const { status, words } = earState.use((s) => s);
  const { speaking, blocked } = mouthState.use((s) => s);
  const { microphone, told } = voiceSettings.use((s) => s);
  const busy = live.use((s) => Boolean(chat && s.byChat[chat.id]));
  useEffect(() => () => voiceSettings.set((s) => void (s.told = true)), []);

  let line = 'Start talking';
  let act = (): void => setMuted(!muted);
  if (blocked) [line, act] = ['Tap to turn the sound on', unlockVoices];
  else if (status === 'missing') line = 'This browser cannot understand speech. Close this and type instead.';
  else if (status === 'denied')
    [line, act] = ['Allow the microphone for this page in your browser, then tap here', retryEar];
  else if (status === 'silent') [line, act] = ['No microphone found. Tap to try again', retryEar];
  else if (!microphone) [line, act] = ['Tap to talk', retryEar];
  else if (muted) line = 'You are muted';
  else if (speaking) [line, act] = ['Tap to interrupt', cutIn];
  else if (words) line = words;
  else if (busy) line = 'Thinking';
  else if (chat && status === 'on') line = 'Listening';
  const off = muted || ['denied', 'missing', 'silent'].includes(status);
  const loud = speaking || (Boolean(words) && !muted);
  return (
    <div className='relative grid justify-items-center gap-3 pt-6 pb-1' role='group' aria-label='Voice mode'>
      <p
        aria-live='polite'
        className={cn(
          'max-w-full truncate px-4 text-center text-[15px] leading-5 text-(--soft)',
          line === 'Thinking' && css.shimmer
        )}
      >
        {line}
      </p>
      {!told && (
        <p className='max-w-xs text-center text-xs leading-4 text-(--faint)'>
          {speechService()} turns your voice into text, and the text goes to Claude.
        </p>
      )}
      <button
        type='button'
        aria-label={speaking ? 'Interrupt' : muted ? 'Unmute' : 'Mute'}
        onClick={act}
        className={cn(
          'relative grid size-18 cursor-pointer place-items-center rounded-full',
          RING,
          product.id === 'claude'
            ? 'border border-(--line) bg-(--box) text-(--ink) shadow-[0_2px_18px_rgb(0_0_0/0.10)]'
            : cn(css.ball, 'text-white'),
          loud && css.loud
        )}
      >
        {off ? (
          <MicOff size={26} strokeWidth={1.6} />
        ) : product.id === 'claude' || !speaking ? (
          <Mic size={26} strokeWidth={1.6} />
        ) : (
          <AudioLines size={28} strokeWidth={1.8} />
        )}
      </button>
      <div className='flex w-full items-center justify-between'>
        <span className='size-11' />
        <span className='flex min-w-0 rounded-full bg-(--box) shadow-[0_2px_12px_rgb(0_0_0/0.08)] empty:hidden'>
          {model}
        </span>
        <button
          type='button'
          aria-label='End voice mode'
          onClick={end}
          className={cn(
            'grid size-11 cursor-pointer place-items-center rounded-full bg-(--button) text-(--button-ink)',
            RING
          )}
        >
          <X size={20} strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
}

/** Light along the edges while voice mode is on. */
export const VoiceGlow = (): React.JSX.Element => {
  const { speaking } = mouthState.use((s) => s);
  return <div aria-hidden className={cn(css.edges, speaking && css.loud)} />;
};

export const startVoice = (product: ProductId): void => {
  unlockVoices();
  askForMicrophone();
  voice.set((s) => {
    s.on = product;
    s.muted = false;
  });
};
