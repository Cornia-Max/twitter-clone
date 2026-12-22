import { useEffect, useRef, useState } from 'react';
import { toast } from '@/os/api';

interface Heard {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: Heard) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start: () => void;
  abort: () => void;
}
const Listener = (): (new () => Recognition) | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;

/** Speaking instead of typing. `supported` is false in browsers that cannot listen. */
export function useDictation(onWords: (words: string) => void): {
  supported: boolean;
  listening: boolean;
  toggle: () => void;
} {
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const say = useRef(onWords);
  useEffect(() => {
    say.current = onWords;
  });
  useEffect(() => () => recognition.current?.abort(), []);

  const toggle = (): void => {
    if (recognition.current) return recognition.current.abort();
    const Class = Listener();
    if (!Class) return;
    const mine = new Class();
    recognition.current = mine;
    mine.continuous = true;
    mine.interimResults = false;
    mine.lang = navigator.language || 'en-US';
    mine.onresult = ({ results, resultIndex }) => {
      for (let i = resultIndex; i < results.length; i++)
        if (results[i].isFinal) say.current(results[i][0].transcript.trim());
    };
    mine.onerror = ({ error }) => {
      if (error === 'not-allowed') toast('Allow the microphone in your browser to dictate.');
      else if (error === 'network') toast('Speech recognition is not reachable right now.');
    };
    mine.onend = () => {
      recognition.current = null;
      setListening(false);
    };
    mine.start();
    setListening(true);
  };
  return { supported: Boolean(Listener()), listening, toggle };
}
