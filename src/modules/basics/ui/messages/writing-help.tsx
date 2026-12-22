import { useState } from 'react';
import { AnswerChips, HelperPanel, useHelperOn } from '@/ui/helper';

const TONE = '[--ai:var(--primary)] [--ai-on:var(--on-primary)]';

interface Props {
  talk: string;
  version?: string;
  text: string;
  write: (text: string) => void;
}

/** Suggested answers above the keyboard, and the panel for words of one's own. */
export function WritingHelp(props: Props): React.JSX.Element | null {
  const on = useHelperOn();
  const [open, setOpen] = useState(false);
  if (!on) return null;
  return open ? (
    <HelperPanel
      {...props}
      app='messages'
      tone={TONE}
      focus
      onClose={() => setOpen(false)}
      className='mb-2 px-1 pt-1.5'
    />
  ) : (
    <AnswerChips {...props} app='messages' tone={TONE} onWish={() => setOpen(true)} className='mb-2 px-1' />
  );
}
